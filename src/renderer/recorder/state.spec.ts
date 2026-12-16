import { act, renderHook } from "@testing-library/react";
import { useRecorderState, useStopRecording } from "./state";

const {
  appendChunkMock,
  beginStreamMock,
  discardStreamMock,
  saveRecordingMock,
} = vi.hoisted(() => ({
  appendChunkMock: vi.fn(
    async (_key: string, _stream: string, _chunk: Uint8Array) => undefined,
  ),
  beginStreamMock: vi.fn(
    async (_key: string, _started: string, _streams: unknown) => undefined,
  ),
  discardStreamMock: vi.fn(async (_key: string) => undefined),
  saveRecordingMock: vi.fn(
    async (_recording: {
      key: string;
      meta: { started: string; name?: string };
    }) => "recording-id",
  ),
}));

vi.mock("../api", () => ({
  historyApi: {
    beginRecordingStream: beginStreamMock,
    appendRecordingChunk: appendChunkMock,
    discardRecordingStream: discardStreamMock,
    saveRecording: saveRecordingMock,
    storeUnassociatedScreenshot: vi.fn(),
  },
  mainApi: {},
  recorderIpcApi: {
    setState: vi.fn(async () => undefined),
    sendEvent: vi.fn(),
    getState: vi.fn(() => ({
      isRecording: false,
      isPaused: false,
      meta: undefined,
    })),
  },
  windowsApi: {
    confirmDialog: vi.fn(),
  },
}));

type DataAvailableListener = (event: { data: Blob }) => void;

/**
 * Minimal MediaRecorder double. Mirrors the platform contract that matters
 * here: the final `dataavailable` event is emitted asynchronously after
 * `stop()` and before the `stop` event.
 */
class FakeMediaRecorder {
  static instances: FakeMediaRecorder[] = [];

  state = "inactive";

  timeslice: number | undefined;

  ondataavailable: DataAvailableListener | null = null;

  private stopListeners: Array<() => void> = [];

  constructor(
    private readonly label: string,
    private readonly emit: (data: Blob) => void,
  ) {
    FakeMediaRecorder.instances.push(this);
  }

  start(timeslice?: number) {
    this.state = "recording";
    this.timeslice = timeslice;
  }

  stop() {
    if (this.state === "inactive") return;
    this.state = "inactive";
    setTimeout(() => {
      this.emit(new Blob([`${this.label}-final`]));
      const listeners = [...this.stopListeners];
      this.stopListeners = [];
      listeners.forEach((listener) => listener());
    }, 0);
  }

  addEventListener(_type: "stop", listener: () => void) {
    this.stopListeners.push(listener);
  }

  emitChunk(text: string) {
    this.ondataavailable?.({ data: new Blob([text]) });
  }
}

const textToBytes = (text: string) =>
  Array.from(new TextEncoder().encode(text));

describe("recorder streaming state", () => {
  let recorders: Map<string, FakeMediaRecorder>;

  beforeEach(async () => {
    vi.clearAllMocks();
    FakeMediaRecorder.instances.length = 0;
    recorders = new Map();

    (globalThis as any).MediaRecorder = class {
      constructor(_stream: unknown, _options: unknown) {
        const label = recorders.has("screen") ? "mic" : "screen";
        const recorder = new FakeMediaRecorder(label, (data) => {
          // Route chunks (including the final one) to the recorder's handler,
          // exactly like the platform does.
          recorder.ondataavailable?.({ data });
        });
        recorders.set(label, recorder);
        return recorder;
      }
    };

    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        enumerateDevices: async () => [
          { kind: "audioinput", deviceId: "mic-1" },
        ],
        getUserMedia: async () => ({
          getVideoTracks: () => [{ label: "video" }],
          removeTrack: () => {},
        }),
      },
    });

    await act(async () => {
      await useRecorderState.getState().reset();
    });
  });

  const startBothTracks = async () => {
    await act(async () => {
      useRecorderState.getState().setConfig({ mic: {} as MediaDeviceInfo });
      await useRecorderState.getState().startRecording();
    });
    return FakeMediaRecorder.instances;
  };

  it("streams chunks in order and includes the final chunk before saving", async () => {
    await startBothTracks();

    expect(beginStreamMock).toHaveBeenCalledTimes(1);
    expect(beginStreamMock).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(String),
      { mic: true, screen: true },
    );

    const screenRecorder = recorders.get("screen");
    const micRecorder = recorders.get("mic");
    expect(screenRecorder?.state).toBe("recording");
    expect(micRecorder?.state).toBe("recording");

    await act(async () => {
      screenRecorder?.emitChunk("screen-1");
      micRecorder?.emitChunk("mic-1");
      micRecorder?.emitChunk("mic-2");
    });

    const stopRecording = renderHook(() => useStopRecording()).result.current;
    await act(async () => {
      await stopRecording();
    });

    // Final chunks are emitted asynchronously on stop() and must be
    // persisted before saveRecording moves the staged files.
    expect(appendChunkMock).toHaveBeenCalledTimes(5);
    const appendedBytes = appendChunkMock.mock.calls.map((call) =>
      Array.from(call[2] as Uint8Array),
    );
    expect(appendedBytes).toContainEqual(textToBytes("screen-1"));
    expect(appendedBytes).toContainEqual(textToBytes("mic-1"));
    expect(appendedBytes).toContainEqual(textToBytes("mic-2"));
    expect(appendedBytes).toContainEqual(textToBytes("screen-final"));
    expect(appendedBytes).toContainEqual(textToBytes("mic-final"));

    const lastAppendOrder = Math.max(
      ...appendChunkMock.mock.invocationCallOrder,
    );
    expect(saveRecordingMock).toHaveBeenCalledTimes(1);
    expect(saveRecordingMock.mock.invocationCallOrder[0]).toBeGreaterThan(
      lastAppendOrder,
    );

    const { key, meta } = saveRecordingMock.mock.calls[0][0];
    expect(key).toBe(beginStreamMock.mock.calls[0][0]);
    expect(meta.started).toBe(beginStreamMock.mock.calls[0][1]);
  });

  it("does not save and discards the staging folder on abort", async () => {
    await startBothTracks();

    const { discardActiveRecording } = await import("./state");
    await act(async () => {
      await discardActiveRecording();
    });

    expect(discardStreamMock).toHaveBeenCalledTimes(1);
    expect(discardStreamMock.mock.calls[0][0]).toBe(
      beginStreamMock.mock.calls[0][0],
    );
    expect(saveRecordingMock).not.toHaveBeenCalled();
  });

  it("passes the recording timeslice to MediaRecorder.start", async () => {
    await startBothTracks();
    for (const recorder of FakeMediaRecorder.instances) {
      expect(recorder.timeslice).toBeGreaterThan(0);
    }
  });
});
