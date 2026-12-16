import { datahookMarkdownTemplate } from "./datahooks-defaults";
import type { TagDefinition } from "./tagging";

export type RecordingConfig = {
  recordScreenAudio?: boolean;
  mic?: MediaDeviceInfo;
  autoEndTime?: string;
  askBeforeAutoEnd?: boolean;
  enableRecordingOverlay?: boolean;
};

export type RemoteWhisperConfig = {
  serverUrl: string;
  authToken?: string;
  timeout?: number;
};

export type RecordingStreamName = "mic" | "screen";

export type RecordingStreams = {
  mic: boolean;
  screen: boolean;
};

export type RecordingData = {
  /** Staging key that identifies the streamed .pending-* folder. */
  key: string;
  meta: RecordingMeta;
};

export type CalendarAttendee = {
  name?: string;
  email: string;
  type?: "required" | "optional" | "resource";
};

export type CalendarEventMeta = {
  eventId: string;
  subject?: string;
  organizer?: string;
  start: string;
  end: string;
  joinUrl?: string;
};

export type OutlookMeeting = {
  eventId: string;
  subject: string;
  organizer?: string;
  start: string;
  end: string;
  attendees: CalendarAttendee[];
  joinUrl?: string;
};

export type CalendarStatus = {
  enabled: boolean;
  clientIdConfigured: boolean;
  signedIn: boolean;
  account: { name?: string; email?: string } | null;
  deviceCodeMessage: string | null;
  error: string | null;
};

export type RecordingMeta = {
  started: string;
  duration?: number;
  fileSizeBytes?: number;
  name?: string;
  tags?: string[];
  isPostProcessed?: boolean;
  hasEmbedding?: boolean;
  isImported?: boolean;
  hasRawRecording?: boolean;
  hasMic?: boolean;
  hasScreen?: boolean;
  language?: string;
  notes?: string;
  attendees?: CalendarAttendee[];
  calendarEvent?: CalendarEventMeta;
  timestampedNotes?: Record<number, string>;
  highlights?: number[];
  screenshots?: Record<number, string>;
  summary?: {
    summary?: string | null;
    actionItems?: { isMe: boolean; action: string; time: number }[] | null;
    sentenceSummary?: string | null;
  };
  isPinned?: boolean;
};

export type RecordingTranscript = {
  result: { language: string };
  transcription: RecordingTranscriptItem[];
};

export type RecordingTranscriptItem = {
  timestamps: { from: string; to: string };
  offsets: { from: number; to: number };
  text: string;
  speaker: string;
};

export type PostProcessingStep =
  | "modelDownload"
  | "wav"
  | "mp3"
  | "whisper"
  | "embedding"
  | "summary"
  | "datahooks";

export type HistoryItemDetailsMode =
  | "none"
  | "summaryOrDuration"
  | "duration"
  | "dateTime"
  | "technicalDetails";

export type PostProcessingJob = {
  recordingId: string;
  steps?: PostProcessingStep[];
  error?: string;
  isDone?: boolean;
  isRunning?: boolean;
};

export const defaultSettings = {
  // Resolved to userData/recordings in the main-process settings
  // normalization; kept empty here so this module stays importable outside
  // Electron (renderer code and tests).
  core: { recordingsFolder: "" },
  ui: {
    dark: true,
    autoStart: true,
    trayRunningNotificationShown: false,
    recorderAdvancedSettingsOpen: false,
    useOverlayTool: true,
    historyGroupBy: "day" as "none" | "day" | "week" | "month",
    historyItemDetails: "summaryOrDuration" as HistoryItemDetailsMode,
  },
  tags: {} as Record<string, TagDefinition["color"]>,
  providers: {
    ollama: {
      baseUrl: "http://localhost:11434",
    },
    openai: {
      apiKey: "YOUR_API_KEY",
      useCustomUrl: false,
      baseURL: undefined as string | undefined,
    },
    bedrock: {
      region: "us-east-1",
      profile: "",
    },
  },
  llm: {
    enabled: true,
    prompt: "",
    features: {
      summary: true,
      actionItems: true,
      sentenceSummary: true,
    },
    provider: "ollama" as "ollama" | "openai" | "bedrock",
    models: {
      ollama: "gemma3:4b",
      openai: "gpt-5.4",
      bedrock: "us.anthropic.claude-sonnet-4-5-20250929-v1:0",
    },
  },
  chat: {
    enabled: false,
    provider: "ollama" as "ollama" | "openai" | "bedrock",
    models: {
      ollama: "gemma3:4b",
      openai: "gpt-5.4",
      bedrock: "us.anthropic.claude-sonnet-4-5-20250929-v1:0",
    },
  },
  embeddings: {
    enabled: false,
    provider: "ollama" as "ollama" | "openai" | "bedrock",
    models: {
      ollama: "mxbai-embed-large",
      openai: "text-embedding-3-small",
      bedrock: "amazon.titan-embed-text-v2:0",
    },
  },
  calendar: {
    enabled: false,
    clientId: "",
    tenant: "organizations",
    startBehavior: "prompt" as "off" | "prompt" | "auto",
    promptLeadMinutes: 2,
    lateJoinGraceMinutes: 5,
    autoEndAtEventEnd: true,
    pollIntervalSeconds: 60,
  },
  mcp: {
    enabled: false,
    port: 3921,
  },
  ffmpeg: {
    removeRawRecordings: true,
    autoTriggerPostProcess: true,

    stereoWavFilter:
      "[0:a][1:a] amerge=inputs=2, pan=stereo|c0<c0+c1|c1<c2+c3, highpass=f=300, lowpass=f=3000 [a]",
    mp3Filter: "amix=inputs=2:duration=longest",
  },
  whisper: {
    model: "ggml-base-q5_1",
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
    language: "auto",
  },
  useRemoteWhisper: false,
  remoteWhisper: null as RemoteWhisperConfig | null,
  datahooks: {
    enabled: false,
    features: {
      exportMarkdown: true,
      exportJson: false,
      exportMp3: true,
      exportAssets: true,
      callCmdlet: false,
    },
    markdownTemplate: datahookMarkdownTemplate,
    markdownPath:
      "{{homedir}}\\Desktop\\Pensieve Recordings\\\\{{keydate date}} - {{pathsafe name}}.md",
    jsonPath:
      "{{homedir}}\\Desktop\\Pensieve Recordings\\\\{{keydate date}}.json",
    mp3Path:
      "{{homedir}}\\Desktop\\Pensieve Recordings\\\\{{keydate date}} - {{pathsafe name}}.mp3",
    assetPath:
      "{{homedir}}\\Desktop\\Pensieve Recordings\\assets\\\\{{keydate date}}_{{timestamp}}{{ext}}",
    callCmdlet: 'echo "Recording stored to {{date}}."',
  },
};

export type Settings = typeof defaultSettings;

export type ScreenshotArea = {
  displayId: string;
  x: number;
  y: number;
  width: number;
  height: number;
};

export type RecordingIpcState = {
  meta: RecordingMeta | undefined;
  isRecording: boolean;
  isPaused: boolean;
  enableRecordingOverlay?: boolean;
};

export type RecordingStartInit = {
  meta?: Partial<RecordingMeta>;
  autoEndTime?: string;
  askBeforeAutoEnd?: boolean;
};

export type RecordingIpcEvents = {
  start: (init?: RecordingStartInit) => void;
  addTimestampedNote: () => void;
  addHighlight: () => void;
  addScreenshot: () => void;
  setMeta: (meta: Partial<RecordingMeta>) => void;
  abort: () => void;
  pause: () => void;
  resume: () => void;
  stop: () => void;
};
