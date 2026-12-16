import path from "path";
import { QueryKeys } from "../../query-keys";

export {};

const {
  appGetPathMock,
  appendFileMock,
  ensureDirMock,
  existsSyncMock,
  getCurrentEmbeddingConfigurationKeyMock,
  getDurationMock,
  getSettingsMock,
  hasCompatibleRecordingEmbeddingMock,
  invalidateUiKeysMock,
  invalidateSemanticSearchStoreMock,
  moveMock,
  openPathMock,
  outputFileMock,
  pathExistsMock,
  readJsonMock,
  readdirMock,
  removeMock,
  removeRecordingFromIndexMock,
  saveSettingsMock,
  simpleTranscodeMock,
  statMock,
  updateRecordingNameMock,
  writeFileMock,
  writeJsonMock,
  writeJSONMock,
} = vi.hoisted(() => ({
  appGetPathMock: vi.fn(),
  appendFileMock: vi.fn(async () => undefined),
  ensureDirMock: vi.fn(),
  existsSyncMock: vi.fn(),
  getCurrentEmbeddingConfigurationKeyMock: vi.fn(),
  getDurationMock: vi.fn(),
  getSettingsMock: vi.fn(),
  hasCompatibleRecordingEmbeddingMock: vi.fn(),
  invalidateUiKeysMock: vi.fn(),
  invalidateSemanticSearchStoreMock: vi.fn(),
  moveMock: vi.fn(),
  openPathMock: vi.fn(),
  outputFileMock: vi.fn(),
  pathExistsMock: vi.fn(),
  readJsonMock: vi.fn(),
  readdirMock: vi.fn<(folderPath: string) => Promise<string[]>>(),
  removeMock: vi.fn(async () => undefined),
  removeRecordingFromIndexMock: vi.fn(),
  saveSettingsMock: vi.fn(),
  simpleTranscodeMock: vi.fn(),
  statMock: vi.fn(),
  updateRecordingNameMock: vi.fn(),
  writeFileMock: vi.fn(),
  writeJsonMock: vi.fn(),
  writeJSONMock: vi.fn(),
}));

vi.mock("electron", () => ({
  app: { getPath: appGetPathMock },
  shell: { openPath: openPathMock },
}));

vi.mock("fs-extra", () => ({
  default: {
    appendFile: appendFileMock,
    ensureDir: ensureDirMock,
    existsSync: existsSyncMock,
    move: moveMock,
    outputFile: outputFileMock,
    pathExists: pathExistsMock,
    readJson: readJsonMock,
    readdir: readdirMock,
    remove: removeMock,
    stat: statMock,
    writeFile: writeFileMock,
    writeJson: writeJsonMock,
    writeJSON: writeJSONMock,
  },
}));

vi.mock("../ipc/invalidate-ui", () => ({
  invalidateUiKeys: invalidateUiKeysMock,
}));

vi.mock("./search", () => ({
  removeRecordingFromIndex: removeRecordingFromIndexMock,
  updateRecordingName: updateRecordingNameMock,
}));

vi.mock("./ffmpeg", () => ({
  getDuration: getDurationMock,
  simpleTranscode: simpleTranscodeMock,
}));

vi.mock("./settings", () => ({
  getSettings: getSettingsMock,
  saveSettings: saveSettingsMock,
}));

vi.mock("./embeddings", () => ({
  getCurrentEmbeddingConfigurationKey: getCurrentEmbeddingConfigurationKeyMock,
  hasCompatibleRecordingEmbedding: hasCompatibleRecordingEmbeddingMock,
  invalidateSemanticSearchStore: invalidateSemanticSearchStoreMock,
}));

describe("history", () => {
  const recordingsFolder = "C:\\Recordings";
  const userDataFolder = "C:\\Users\\tester\\AppData\\Roaming\\Pensieve";

  beforeEach(() => {
    vi.resetModules();
    appGetPathMock.mockReset();
    appendFileMock.mockReset();
    pathExistsMock.mockReset();
    ensureDirMock.mockReset();
    existsSyncMock.mockReset();
    getCurrentEmbeddingConfigurationKeyMock.mockReset();
    getDurationMock.mockReset();
    getSettingsMock.mockReset();
    saveSettingsMock.mockReset();
    hasCompatibleRecordingEmbeddingMock.mockReset();
    invalidateUiKeysMock.mockReset();
    invalidateSemanticSearchStoreMock.mockReset();
    moveMock.mockReset();
    openPathMock.mockReset();
    outputFileMock.mockReset();
    readJsonMock.mockReset();
    readdirMock.mockReset();
    removeMock.mockReset();
    removeRecordingFromIndexMock.mockReset();
    simpleTranscodeMock.mockReset();
    statMock.mockReset();
    updateRecordingNameMock.mockReset();
    writeFileMock.mockReset();
    writeJsonMock.mockReset();
    writeJSONMock.mockReset();
    readdirMock.mockResolvedValue([]);

    appGetPathMock.mockReturnValue(userDataFolder);
    getCurrentEmbeddingConfigurationKeyMock.mockResolvedValue("embedding-key");
    getSettingsMock.mockResolvedValue({
      core: { recordingsFolder },
      tags: {
        Existing: "red",
        Team: "blue",
        Review: "teal",
      },
    });
    hasCompatibleRecordingEmbeddingMock.mockResolvedValue(false);
  });

  it("reads and initializes the recordings folders", async () => {
    const history = await import("./history");

    await expect(history.getRecordingsFolder()).resolves.toBe(recordingsFolder);
    await history.init();

    expect(ensureDirMock).toHaveBeenCalledWith(recordingsFolder);
    expect(history.getUnassociatedImagesFolder()).toBe(
      path.join(userDataFolder, "unassociated-images"),
    );
  });

  it("stores unassociated screenshots and rejects non-png files", async () => {
    const history = await import("./history");
    const data = new Uint8Array([1, 2, 3]);

    await history.storeUnassociatedScreenshot("capture.png", data);

    expect(outputFileMock).toHaveBeenCalledWith(
      path.join(userDataFolder, "unassociated-images", "capture.png"),
      data,
    );

    await expect(
      history.storeUnassociatedScreenshot("capture.jpg", data),
    ).rejects.toThrow("Only PNG files are supported");
  });

  it("streams recording chunks into a staging folder", async () => {
    const history = await import("./history");
    const key = "2024-01-02T03:04:05";
    const pendingFolder = path.join(
      recordingsFolder,
      `.pending-${key.replace(/[^\w-]/g, "-")}`,
    );

    await history.beginRecordingStream(key, key, {
      mic: true,
      screen: false,
    });

    expect(ensureDirMock).toHaveBeenCalledWith(pendingFolder);
    expect(writeJSONMock).toHaveBeenCalledWith(
      path.join(pendingFolder, "pending.json"),
      { started: key, streams: { mic: true, screen: false } },
    );
    expect(writeFileMock).toHaveBeenCalledWith(
      path.join(pendingFolder, "mic.webm"),
      expect.any(Buffer),
    );
    expect(writeFileMock).not.toHaveBeenCalledWith(
      path.join(pendingFolder, "screen.webm"),
      expect.anything(),
    );

    const chunk = new Uint8Array([1, 2, 3]);
    await history.appendRecordingChunk(key, "mic", chunk);

    expect(appendFileMock).toHaveBeenCalledWith(
      path.join(pendingFolder, "mic.webm"),
      Buffer.from(chunk),
    );

    await history.discardRecordingStream(key);
    expect(removeMock).toHaveBeenCalledWith(pendingFolder);
  });

  it("saves streamed recordings by moving staging files and screenshots", async () => {
    vi.spyOn(Date, "now").mockReturnValue(
      new Date("2024-01-02T03:04:15").getTime(),
    );

    const history = await import("./history");
    const recordingId = "2024-1-2_3-4-5";
    const folder = path.join(recordingsFolder, recordingId);
    const key = "2024-01-02T03:04:05";
    const pendingFolder = path.join(
      recordingsFolder,
      `.pending-${key.replace(/[^\w-]/g, "-")}`,
    );
    pathExistsMock.mockResolvedValue(true);

    await expect(
      history.saveRecording({
        key,
        meta: {
          started: "2024-01-02T03:04:05",
          name: "Daily Sync",
          screenshots: { 5: "capture.png" },
        },
      }),
    ).resolves.toBe(recordingId);

    expect(ensureDirMock).toHaveBeenCalledWith(folder);
    expect(moveMock).toHaveBeenCalledWith(
      path.join(pendingFolder, "mic.webm"),
      path.join(folder, "mic.webm"),
    );
    expect(moveMock).toHaveBeenCalledWith(
      path.join(pendingFolder, "screen.webm"),
      path.join(folder, "screen.webm"),
    );
    expect(writeJSONMock).toHaveBeenCalledWith(
      path.join(folder, "meta.json"),
      expect.objectContaining({
        duration: 10000,
        hasMic: true,
        hasRawRecording: true,
        hasScreen: true,
        isPostProcessed: false,
        name: "Daily Sync",
      }),
      { spaces: 2 },
    );
    expect(moveMock).toHaveBeenCalledWith(
      path.join(userDataFolder, "unassociated-images", "capture.png"),
      path.join(folder, "capture.png"),
    );
    expect(removeMock).toHaveBeenCalledWith(pendingFolder);
    expect(updateRecordingNameMock).toHaveBeenCalledWith(
      recordingId,
      "Daily Sync",
    );
    expect(invalidateUiKeysMock).toHaveBeenCalledWith(QueryKeys.History);
  });

  it("marks streams without staging files as absent when saving", async () => {
    vi.spyOn(Date, "now").mockReturnValue(
      new Date("2024-01-02T03:04:15").getTime(),
    );

    const history = await import("./history");
    pathExistsMock.mockResolvedValue(false);

    await history.saveRecording({
      key: "2024-01-02T03:04:05",
      meta: {
        started: "2024-01-02T03:04:05",
        name: "Audio-less",
      },
    });

    expect(moveMock).not.toHaveBeenCalled();
    expect(writeJSONMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        hasMic: false,
        hasScreen: false,
      }),
      { spaces: 2 },
    );
  });

  it("recovers streamed recordings left behind by a crash", async () => {
    const pendingDirName = ".pending-2024-01-02T03-04-05";
    const pendingFolder = path.join(recordingsFolder, pendingDirName);
    readdirMock.mockImplementation(async (folderPath: string) => {
      if (folderPath === recordingsFolder) return [pendingDirName];
      return ["mic.webm", "pending.json"];
    });
    statMock.mockResolvedValue({ size: 2048, isDirectory: () => false });
    readJsonMock.mockImplementation(async (filePath: string) => {
      if (filePath.includes("pending.json")) {
        return { started: "2024-01-02T03:04:05" };
      }
      return {};
    });
    getDurationMock.mockResolvedValue(12345);
    pathExistsMock.mockImplementation(async (filePath: string) =>
      filePath.endsWith("mic.webm"),
    );
    vi.spyOn(Date, "now").mockReturnValue(
      new Date("2024-01-02T04:04:05").getTime(),
    );

    const history = await import("./history");
    await history.init();

    expect(writeJSONMock).toHaveBeenCalledWith(
      path.join(recordingsFolder, "2024-1-2_3-4-5", "meta.json"),
      expect.objectContaining({
        name: "Recovered recording",
        duration: 12345,
        hasMic: true,
        hasScreen: false,
        hasRawRecording: true,
        isPostProcessed: false,
      }),
      { spaces: 2 },
    );
    expect(moveMock).toHaveBeenCalledWith(
      path.join(pendingFolder, "mic.webm"),
      path.join(recordingsFolder, "2024-1-2_3-4-5", "mic.webm"),
    );
  });

  it("removes empty staging folders without recovering them", async () => {
    const pendingDirName = ".pending-2024-01-02T03-04-05";
    const pendingFolder = path.join(recordingsFolder, pendingDirName);
    readdirMock.mockImplementation(async (folderPath: string) => {
      if (folderPath === recordingsFolder) return [pendingDirName];
      return ["pending.json"];
    });
    statMock.mockResolvedValue({ size: 2048, isDirectory: () => false });

    const history = await import("./history");
    await history.init();

    expect(removeMock).toHaveBeenCalledWith(pendingFolder);
    expect(writeJSONMock).not.toHaveBeenCalled();
  });

  it("skips recordings with unreadable meta.json instead of failing the listing", async () => {
    readdirMock.mockImplementation(async (folderPath: string) => {
      if (folderPath === recordingsFolder) {
        return ["broken-recording", "2024-1-2_2-0-0"];
      }
      return ["meta.json", "recording.mp3"];
    });
    statMock.mockResolvedValue({
      isDirectory: () => true,
      size: 0,
    });
    readJsonMock.mockImplementation(async (filePath: string) => {
      if (filePath.includes("broken-recording")) {
        throw new Error("Unexpected token in JSON");
      }
      return { started: "2024-01-02T02:00:00.000Z", name: "Healthy" };
    });

    const history = await import("./history");
    const result = await history.listRecordings();

    expect(Object.keys(result)).toEqual(["2024-1-2_2-0-0"]);
    expect(result["2024-1-2_2-0-0"]).toEqual(
      expect.objectContaining({ name: "Healthy" }),
    );
  });

  it("imports recordings and writes imported metadata", async () => {
    getDurationMock.mockResolvedValue(42);

    const history = await import("./history");
    const recordingId = "2024-2-3_4-5-6";
    const folder = path.join(recordingsFolder, recordingId);
    const meta = {
      started: "2024-02-03T04:05:06",
      name: "Imported recording",
    };

    await expect(
      history.importRecording("C:\\temp\\input.webm", meta),
    ).resolves.toBe(recordingId);

    expect(ensureDirMock).toHaveBeenCalledWith(folder);
    expect(simpleTranscodeMock).toHaveBeenCalledWith(
      "C:\\temp\\input.webm",
      path.join(folder, "screen.webm"),
    );
    expect(writeJSONMock).toHaveBeenCalledWith(
      path.join(folder, "meta.json"),
      expect.objectContaining({
        duration: 42,
        hasMic: false,
        hasRawRecording: true,
        hasScreen: true,
        isImported: true,
        isPostProcessed: false,
        name: "Imported recording",
      }),
      { spaces: 2 },
    );
  });

  it("lists recordings from visible directories in reverse order", async () => {
    const olderRecordingFolder = path.join(recordingsFolder, "2024-1-1_1-0-0");
    const newerRecordingFolder = path.join(recordingsFolder, "2024-1-2_2-0-0");

    hasCompatibleRecordingEmbeddingMock.mockImplementation(
      async (recordingId: string) => recordingId === "2024-1-2_2-0-0",
    );
    readdirMock.mockImplementation(async (folderPath: string) => {
      if (folderPath === recordingsFolder) {
        return ["2024-1-1_1-0-0", ".DS_Store", "notes.txt", "2024-1-2_2-0-0"];
      }

      if (folderPath === olderRecordingFolder) {
        return ["meta.json", "screen.webm"];
      }

      if (folderPath === newerRecordingFolder) {
        return ["meta.json", "recording.mp3"];
      }

      return [];
    });
    statMock.mockImplementation(async (folderPath: string) => ({
      isDirectory: () =>
        folderPath === olderRecordingFolder ||
        folderPath === newerRecordingFolder,
      size: folderPath.endsWith("screen.webm")
        ? 2048
        : folderPath.endsWith("recording.mp3")
          ? 4096
          : 100,
    }));
    readJsonMock.mockImplementation(async (filePath: string) =>
      filePath.includes("2024-1-1_1-0-0")
        ? { started: "2024-01-01T01:00:00.000Z", name: "Older" }
        : { started: "2024-01-02T02:00:00.000Z", name: "Newer" },
    );

    const history = await import("./history");
    const result = await history.listRecordings();

    expect(Object.keys(result)).toEqual(["2024-1-2_2-0-0", "2024-1-1_1-0-0"]);
    expect(result["2024-1-2_2-0-0"]).toEqual(
      expect.objectContaining({
        fileSizeBytes: 4196,
        hasEmbedding: true,
        name: "Newer",
      }),
    );
    expect(result["2024-1-1_1-0-0"]).toEqual(
      expect.objectContaining({
        fileSizeBytes: 2148,
        hasEmbedding: false,
        name: "Older",
      }),
    );
  });

  it("reads meta, transcript, and generated audio files", async () => {
    readdirMock.mockResolvedValue(["meta.json", "recording.mp3"]);
    readJsonMock
      .mockResolvedValueOnce({ started: "2024-01-01T01:00:00.000Z" })
      .mockResolvedValueOnce({ transcription: [] });
    statMock.mockImplementation(async (filePath: string) => ({
      isDirectory: () => false,
      size: filePath.endsWith("recording.mp3") ? 4096 : 120,
    }));
    existsSyncMock
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true)
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);

    const history = await import("./history");

    await expect(history.getRecordingMeta("recording-1")).resolves.toEqual({
      fileSizeBytes: 4216,
      hasEmbedding: false,
      started: "2024-01-01T01:00:00.000Z",
    });
    await expect(
      history.getRecordingTranscript("recording-1"),
    ).resolves.toBeNull();
    await expect(
      history.getRecordingTranscript("recording-1"),
    ).resolves.toEqual({
      transcription: [],
    });
    await expect(
      history.getRecordingAudioFile("recording-1"),
    ).resolves.toBeNull();
    await expect(history.getRecordingAudioFile("recording-1")).resolves.toBe(
      `file://${path.join(recordingsFolder, "recording-1", "recording.mp3")}`,
    );
  });

  it("updates recording metadata and invalidates both list and item queries", async () => {
    readJsonMock
      .mockResolvedValueOnce({
        started: "2024-01-01T01:00:00.000Z",
        name: "Original",
        notes: "before",
        tags: ["Existing", "Team"],
      })
      .mockResolvedValueOnce({
        started: "2024-01-01T01:00:00.000Z",
        name: "Renamed",
        notes: "after",
        tags: ["Team", "Review"],
      });
    readdirMock.mockResolvedValue(["recording-1"]);
    statMock.mockResolvedValue({ isDirectory: () => true });

    const history = await import("./history");

    await history.updateRecording("recording-1", {
      name: "Renamed",
      notes: "after",
      tags: [" Team ", "team", "Review"],
    });

    expect(writeJsonMock).toHaveBeenCalledWith(
      path.join(recordingsFolder, "recording-1", "meta.json"),
      {
        started: "2024-01-01T01:00:00.000Z",
        name: "Renamed",
        notes: "after",
        tags: ["Team", "Review"],
      },
      { spaces: 2 },
    );
    expect(updateRecordingNameMock).toHaveBeenCalledWith(
      "recording-1",
      "Renamed",
    );
    expect(saveSettingsMock).toHaveBeenCalledWith({
      tags: {
        Team: "blue",
        Review: "teal",
      },
    });
    expect(invalidateUiKeysMock).toHaveBeenNthCalledWith(
      1,
      QueryKeys.History,
      "recording-1",
    );
    expect(invalidateUiKeysMock).toHaveBeenNthCalledWith(2, QueryKeys.History);
  });

  it("opens and removes recording folders", async () => {
    readdirMock.mockResolvedValue([]);
    const history = await import("./history");

    await history.openRecordingFolder("recording-1");
    await history.removeRecording("recording-1");

    expect(openPathMock).toHaveBeenCalledWith(
      path.join(recordingsFolder, "recording-1"),
    );
    expect(removeMock).toHaveBeenCalledWith(
      path.join(recordingsFolder, "recording-1"),
    );
    expect(removeRecordingFromIndexMock).toHaveBeenCalledWith("recording-1");
    expect(invalidateSemanticSearchStoreMock).toHaveBeenCalledTimes(1);
    expect(saveSettingsMock).toHaveBeenCalledWith({ tags: {} });
    expect(invalidateUiKeysMock).toHaveBeenCalledWith(QueryKeys.History);
  });
});
