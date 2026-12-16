export {};

const { fetchMock, getSettingsMock, logErrorMock } = vi.hoisted(() => ({
  fetchMock: vi.fn(),
  getSettingsMock: vi.fn(),
  logErrorMock: vi.fn(),
}));

vi.mock("electron", () => ({
  dialog: { showMessageBox: vi.fn() },
  shell: { openExternal: vi.fn() },
}));

// The real whisper.ts resolves bundled-vs-system whisper at module load and
// reads process.resourcesPath (Electron-only) on win32; pin the platform so
// the spec runs identically on every CI OS.
vi.mock("os", () => ({
  default: { platform: () => "linux" },
  platform: () => "linux",
}));

vi.mock("electron-log/main", () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: logErrorMock },
}));

vi.mock("./models", () => ({
  getModelPath: vi.fn(() => "/models/ggml-base-q5_1.bin"),
}));

vi.mock("./ffmpeg", () => ({
  getDuration: vi.fn(async () => 60000),
}));

vi.mock("./runner", () => ({
  execute: vi.fn(() => ({
    stdout: { on: vi.fn() },
  })),
}));

vi.mock("./postprocess", () => ({
  setStep: vi.fn(),
  setProgress: vi.fn(),
}));

vi.mock("./settings", () => ({
  getSettings: getSettingsMock,
}));

const remoteResponse = {
  language: "en",
  segments: [
    {
      start: "00:00:00.000",
      end: "00:00:02.000",
      start_offset: 0,
      end_offset: 2000,
      text: " Hello world",
      speaker: 0,
    },
    {
      start: "00:00:02.000",
      end: "00:00:04.000",
      start_offset: 2000,
      end_offset: 4000,
      text: " How are you",
    },
    { start: "00:00:04.000", end: "00:00:06.000" },
  ],
};

describe("whisper", () => {
  beforeEach(() => {
    vi.resetModules();
    fetchMock.mockReset();
    getSettingsMock.mockReset();
    logErrorMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    getSettingsMock.mockResolvedValue({
      whisper: {
        model: "ggml-base-q5_1",
        language: "auto",
        threads: 4,
        processors: 1,
        maxContext: -1,
        maxLen: 0,
        splitOnWord: false,
        bestOf: 5,
        beamSize: 5,
        audioCtx: 0,
        wordThold: 0.01,
        entropyThold: 2.4,
        logprobThold: -1,
        translate: false,
        diarize: true,
        noFallback: false,
      },
      useRemoteWhisper: true,
      remoteWhisper: {
        serverUrl: "http://localhost:9000/asr",
        authToken: "secret",
        timeout: 60000,
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe("mapRemoteWhisperResponse", () => {
    it("maps server segments to transcript items", async () => {
      const whisper = await import("./whisper");

      const transcript = whisper.mapRemoteWhisperResponse(remoteResponse);

      expect(transcript.result).toEqual({ language: "en" });
      expect(transcript.transcription).toHaveLength(2);
      expect(transcript.transcription[0]).toEqual({
        timestamps: { from: "00:00:00.000", to: "00:00:02.000" },
        offsets: { from: 0, to: 2000 },
        text: " Hello world",
        speaker: "0",
      });
      expect(transcript.transcription[1].speaker).toBe("1");
    });

    it("produces an empty transcript without segments", async () => {
      const whisper = await import("./whisper");

      const transcript = whisper.mapRemoteWhisperResponse({});

      expect(transcript.result).toEqual({ language: "auto" });
      expect(transcript.transcription).toEqual([]);
    });
  });

  describe("processWavFile with remote whisper", () => {
    it("sends the wav to the remote server and writes the transcript", async () => {
      const fsMock = await import("fs");
      const readFileSpy = vi
        .spyOn(fsMock.promises, "readFile")
        .mockResolvedValue(Buffer.from("wav-bytes"));
      const writeFileSpy = vi
        .spyOn(fsMock.promises, "writeFile")
        .mockResolvedValue(undefined);
      fetchMock.mockResolvedValue({
        ok: true,
        json: async () => remoteResponse,
      });

      const whisper = await import("./whisper");
      await whisper.processWavFile(
        "/recordings/id/whisper-input.wav",
        "/recordings/id/transcript.json",
        "ggml-base-q5_1",
      );

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe("http://localhost:9000/asr");
      expect(init.headers.Authorization).toBe("Bearer secret");
      const payload = JSON.parse(init.body);
      expect(payload.options.model).toBe("ggml-base-q5_1");
      expect(payload.encoding).toBe("base64");
      expect(payload.audio).toBe(Buffer.from("wav-bytes").toString("base64"));
      expect(writeFileSpy).toHaveBeenCalledWith(
        "/recordings/id/transcript.json",
        expect.stringContaining("Hello world"),
        "utf-8",
      );

      readFileSpy.mockRestore();
      writeFileSpy.mockRestore();
    });

    it("falls back to local whisper when the remote server fails", async () => {
      fetchMock.mockRejectedValue(new Error("connection refused"));

      const whisper = await import("./whisper");
      const runner = await import("./runner");
      await whisper.processWavFile(
        "/recordings/id/whisper-input.wav",
        "/recordings/id/transcript.json",
        "ggml-base-q5_1",
      );

      expect(logErrorMock).toHaveBeenCalled();
      // Local whisper was attempted via the tracked execa runner.
      expect(runner.execute).toHaveBeenCalledTimes(1);
    });
  });
});
