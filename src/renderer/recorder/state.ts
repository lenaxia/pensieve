import { create } from "zustand";
import { useCallback } from "react";
import { historyApi, mainApi, recorderIpcApi, windowsApi } from "../api";
import { blobToBuffer } from "../../utils";
import {
  RecordingConfig,
  RecordingIpcState,
  RecordingMeta,
  RecordingStreamName,
} from "../../types";
import { createRecorder } from "./create-recorder";
import { resolveRecordingAutoEndAt } from "./resolve-recording-auto-end";

type RecorderState = {
  recorder?: { screen: MediaRecorder | null; mic: MediaRecorder | null };
  meta: RecordingMeta;
  recordingConfig: RecordingConfig;
  isPaused: boolean;
  isRecording: boolean;

  getCurrentTime: () => number;
  setMeta: (meta: Partial<RecordingMeta>) => void;
  setConfig: (config: Partial<RecordingConfig>) => void;
  startRecording: () => Promise<void>;
  reset: () => void;
  pause: () => void;
  resume: () => void;
  addHighlight: () => void;
  addTimestampedNote: (note: string) => void;
  addScreenshot: (fileName: string) => void;
};

const recordingTimesliceMs = 1000;

let scheduledRecordingEndTimeout: ReturnType<typeof setTimeout> | undefined;

type ActiveRecordingStream = {
  key: string;
  queues: Record<RecordingStreamName, Promise<void>>;
};

let activeRecordingStream: ActiveRecordingStream | undefined;

const syncRecorderIpcState = (stateUpdate: Partial<RecorderState>) => {
  const ipcState: Partial<RecordingIpcState> = {};

  if ("meta" in stateUpdate) {
    ipcState.meta = stateUpdate.meta;
  }
  if (stateUpdate.isRecording !== undefined) {
    ipcState.isRecording = stateUpdate.isRecording;
  }
  if (stateUpdate.isPaused !== undefined) {
    ipcState.isPaused = stateUpdate.isPaused;
  }
  if (stateUpdate.recordingConfig !== undefined) {
    ipcState.enableRecordingOverlay =
      stateUpdate.recordingConfig.enableRecordingOverlay;
  }

  if (Object.keys(ipcState).length > 0) {
    recorderIpcApi.setState(ipcState);
  }
};

const clearScheduledRecordingEnd = () => {
  if (scheduledRecordingEndTimeout) {
    clearTimeout(scheduledRecordingEndTimeout);
    scheduledRecordingEndTimeout = undefined;
  }
};

const stopRecorderIfActive = (recorder: MediaRecorder | null | undefined) => {
  if (recorder && recorder.state !== "inactive") {
    try {
      recorder.stop();
    } catch {
      // Recorder was already inactive.
    }
  }
};

/**
 * Stops a recorder and waits until the `stop` event has fired. Per spec the
 * final `dataavailable` event is delivered before `stop`, so after this
 * resolves every chunk — including the last one — has entered the append
 * queues.
 */
const stopRecorderAsync = (
  recorder: MediaRecorder | null | undefined,
): Promise<void> => {
  if (!recorder || recorder.state === "inactive") {
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    recorder.addEventListener("stop", () => resolve(), { once: true });
    try {
      recorder.stop();
    } catch {
      resolve();
    }
  });
};

const flushActiveStream = async () => {
  if (!activeRecordingStream) return;
  await Promise.allSettled(Object.values(activeRecordingStream.queues));
};

const attachChunkStreamer = (
  recorder: MediaRecorder | null,
  stream: RecordingStreamName,
  key: string,
) => {
  if (!recorder) return;
  const target = recorder;
  target.ondataavailable = (event) => {
    if (!event.data || event.data.size === 0) return;

    const previous = activeRecordingStream?.queues[stream] ?? Promise.resolve();
    const next = previous
      .then(async () => {
        if (!activeRecordingStream || activeRecordingStream.key !== key) {
          return;
        }
        const buffer = await blobToBuffer(event.data);
        await historyApi.appendRecordingChunk(
          key,
          stream,
          new Uint8Array(buffer),
        );
      })
      .catch((error) => {
        console.error(`Failed to append ${stream} recording chunk`, error);
      });

    if (activeRecordingStream) {
      activeRecordingStream.queues[stream] = next;
    }
  };
};

const stopRecordingAndSave = async () => {
  // eslint-disable-next-line @typescript-eslint/no-use-before-define
  const { recorder, meta, reset } = useRecorderState.getState();
  if (!recorder || !meta) return;

  const streamKey = activeRecordingStream?.key;
  await Promise.all([
    stopRecorderAsync(recorder.mic),
    stopRecorderAsync(recorder.screen),
  ]);
  await flushActiveStream();
  await reset();
  await historyApi.saveRecording({ key: streamKey ?? meta.started, meta });
};

/**
 * Stops the active recorders and throws away the streamed audio without
 * saving (used when a recording is aborted).
 */
export const discardActiveRecording = async () => {
  // eslint-disable-next-line @typescript-eslint/no-use-before-define
  const { recorder } = useRecorderState.getState();
  await Promise.all([
    stopRecorderAsync(recorder?.mic),
    stopRecorderAsync(recorder?.screen),
  ]);
  const key = activeRecordingStream?.key;
  activeRecordingStream = undefined;
  if (key) {
    await historyApi.discardRecordingStream(key).catch(() => {});
  }
};

const onScheduledRecordingEnd = async () => {
  clearScheduledRecordingEnd();

  // eslint-disable-next-line @typescript-eslint/no-use-before-define
  const { recorder, meta, recordingConfig } = useRecorderState.getState();
  if (!recorder || !meta) return;

  if (recordingConfig.askBeforeAutoEnd) {
    const shouldStop = await windowsApi.confirmDialog(
      "End recording now?",
      "The selected meeting end time has been reached. Stop and save the recording now?",
      "Yes, stop and save",
      "No, keep recording",
    );

    if (!shouldStop) return;
  }

  await stopRecordingAndSave();
};

const scheduleRecordingEnd = (
  startedAt: string,
  recordingConfig: RecordingConfig,
) => {
  clearScheduledRecordingEnd();

  const autoEndAt = resolveRecordingAutoEndAt(
    startedAt,
    recordingConfig.autoEndTime,
  );
  if (!autoEndAt) return;

  const delay = Math.max(0, new Date(autoEndAt).getTime() - Date.now());
  scheduledRecordingEndTimeout = setTimeout(() => {
    onScheduledRecordingEnd().catch(() => {});
  }, delay);
};

export const useRecorderState = create<RecorderState>()((_set, get) => {
  const set: typeof _set = (newState) => {
    if (typeof newState === "function") {
      _set((state) => {
        const result = newState(state);
        syncRecorderIpcState(result);
        return result;
      });
      return;
    }

    _set(newState);
    syncRecorderIpcState(newState);
  };

  return {
    recordingConfig: { recordScreenAudio: true, askBeforeAutoEnd: true },
    meta: { started: new Date().toISOString() },
    isRecording: false,
    isPaused: false,

    getCurrentTime: () =>
      new Date().getTime() - new Date(get().meta.started).getTime(),

    setMeta: (meta: Partial<RecordingMeta>) =>
      set({ meta: { ...get().meta, ...meta } }),
    setConfig: (config) =>
      set({ recordingConfig: { ...get().recordingConfig, ...config } }),
    startRecording: async () => {
      const { recordingConfig } = get();
      const recorder = await createRecorder(recordingConfig);
      const startedAt = new Date().toISOString();

      activeRecordingStream = {
        key: startedAt,
        queues: { mic: Promise.resolve(), screen: Promise.resolve() },
      };
      await historyApi.beginRecordingStream(startedAt, startedAt, {
        mic: !!recorder.mic,
        screen: !!recorder.screen,
      });
      attachChunkStreamer(recorder.mic, "mic", activeRecordingStream.key);
      attachChunkStreamer(recorder.screen, "screen", activeRecordingStream.key);
      recorder.mic?.start(recordingTimesliceMs);
      recorder.screen?.start(recordingTimesliceMs);

      set({
        recorder,
        meta: { ...get().meta, started: startedAt },
        isRecording: true,
        isPaused: false,
      });

      scheduleRecordingEnd(startedAt, recordingConfig);
    },
    reset: async () => {
      clearScheduledRecordingEnd();

      const { recorder } = get();
      stopRecorderIfActive(recorder?.mic);
      stopRecorderIfActive(recorder?.screen);
      activeRecordingStream = undefined;

      set({
        recordingConfig: {
          recordScreenAudio: true,
          askBeforeAutoEnd: true,
          enableRecordingOverlay: undefined,
          mic: (await navigator.mediaDevices.enumerateDevices()).find(
            (d) => d.kind === "audioinput",
          ),
        },
        recorder: undefined,
        meta: undefined,
        isRecording: false,
        isPaused: false,
      });
    },
    pause: () => {
      get().recorder?.mic?.pause();
      get().recorder?.screen?.pause();
      set({ isPaused: true });
    },
    resume: () => {
      get().recorder?.mic?.resume();
      get().recorder?.screen?.resume();
      set({ isPaused: false });
    },
    addHighlight: () => {
      set({
        meta: {
          ...get().meta,
          highlights: [
            ...(get().meta.highlights ?? []),
            get().getCurrentTime(),
          ],
        },
      });
    },
    addTimestampedNote: (note: string) => {
      set({
        meta: {
          ...get().meta,
          timestampedNotes: {
            ...get().meta.timestampedNotes,
            [get().getCurrentTime()]: note,
          },
        },
      });
    },
    addScreenshot: (url: string) => {
      set({
        meta: {
          ...get().meta,
          screenshots: {
            ...get().meta.screenshots,
            [get().getCurrentTime()]: url,
          },
        },
      });
    },
  };
});

export const useStopRecording = () => {
  return useCallback(async () => {
    await stopRecordingAndSave();
  }, []);
};

export const useMakeScreenshot = () => {
  const { recorder, addScreenshot } = useRecorderState();
  return useCallback(async () => {
    if (!recorder?.screen) return;
    const videoStream = recorder.screen.stream.getVideoTracks()[0];
    const imageCapturer = new ImageCapture(videoStream);

    const frame = await imageCapturer.grabFrame();
    const canvas = document.createElement("canvas");
    canvas.width = frame.width;
    canvas.height = frame.height;
    const ctx = canvas.getContext("bitmaprenderer");
    if (!ctx) throw new Error("no bitmaprenderer");
    ctx.transferFromImageBitmap(frame);
    const blob = await new Promise<Blob | null>((r) => {
      canvas.toBlob(r);
    });
    canvas.remove();
    if (!blob) throw new Error("no blob");

    /* const blob = await imageCapturer.takePhoto({
      imageWidth: videoStream.getSettings().width,
      imageHeight: videoStream.getSettings().height,
    }); */

    const buffer = await blobToBuffer(blob);
    const fileName = `${new Date().getTime()}.png`;
    await historyApi.storeUnassociatedScreenshot(fileName, buffer);
    addScreenshot(fileName);
  }, [addScreenshot, recorder?.screen]);
};

export const useMakeRegionScreenshot = () => {
  const { addScreenshot } = useRecorderState();
  return useCallback(async () => {
    const area = await mainApi.requestScreenshotArea();
    if (!area) return;

    // @ts-ignore
    const displayMedia = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        // @ts-ignore
        mandatory: {
          chromeMediaSource: "screen",
          chromeMediaSourceId: area.displayId,
          minWidth: 1280,
          minHeight: 720,
          maxFrameRate: 1,
        },
      },
    });
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    const video = document.createElement("video");

    if (!ctx) throw new Error("no 2d context");

    video.srcObject = displayMedia;
    canvas.width = area.width;
    canvas.height = area.height;
    video.play();
    await new Promise<any>((r) => {
      video.requestVideoFrameCallback(r);
    });

    ctx.drawImage(
      video,
      area.x,
      area.y,
      area.width,
      area.height,
      0,
      0,
      area.width,
      area.height,
    );
    const blob = await new Promise<Blob | null>((r) => {
      canvas.toBlob(r);
    });
    canvas.remove();
    video.remove();
    displayMedia.getTracks().forEach((t) => t.stop());
    if (!blob) throw new Error("no blob");

    const buffer = await blobToBuffer(blob);
    const fileName = `${new Date().getTime()}.png`;
    await historyApi.storeUnassociatedScreenshot(fileName, buffer);
    addScreenshot(fileName);
  }, [addScreenshot]);
};
