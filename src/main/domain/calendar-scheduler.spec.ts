export {};

const {
  dialogMock,
  getMainWindowMock,
  getSettingsMock,
  getStatusMock,
  getUpcomingMeetingsMock,
  getStateMock,
  listRecordingsMock,
  logInfoMock,
  logWarnMock,
  sendEventMock,
} = vi.hoisted(() => ({
  dialogMock: vi.fn(),
  getMainWindowMock: vi.fn(),
  getSettingsMock: vi.fn(),
  getStatusMock: vi.fn(),
  getUpcomingMeetingsMock: vi.fn(),
  getStateMock: vi.fn(),
  listRecordingsMock: vi.fn(),
  logInfoMock: vi.fn(),
  logWarnMock: vi.fn(),
  sendEventMock: vi.fn(),
}));

vi.mock("electron", () => ({
  dialog: { showMessageBox: dialogMock },
}));

vi.mock("electron-log/main", () => ({
  default: { info: logInfoMock, warn: logWarnMock },
}));

vi.mock("./settings", () => ({
  getSettings: getSettingsMock,
}));

vi.mock("./outlook", () => ({
  getUpcomingMeetings: getUpcomingMeetingsMock,
  getStatus: getStatusMock,
}));

vi.mock("./recorder-ipc", () => ({
  sendEvent: sendEventMock,
  getState: getStateMock,
}));

vi.mock("./history", () => ({
  listRecordings: listRecordingsMock,
}));

vi.mock("./windows", () => ({
  getMainWindow: getMainWindowMock,
}));

const meetingStart = new Date("2026-03-02T10:00:00.000Z");
const meeting = {
  eventId: "event-1",
  subject: "Weekly Sync",
  organizer: "alice@contoso.com",
  start: meetingStart.toISOString(),
  end: new Date("2026-03-02T11:00:00.000Z").toISOString(),
  attendees: [
    { name: "Bob", email: "bob@contoso.com", type: "required" as const },
  ],
  joinUrl: "https://teams.example.com/event-1",
};

const calendarSettings = (overrides: Record<string, unknown> = {}) => ({
  enabled: true,
  clientId: "test-client-id",
  tenant: "organizations",
  startBehavior: "prompt",
  promptLeadMinutes: 2,
  lateJoinGraceMinutes: 5,
  autoEndAtEventEnd: true,
  pollIntervalSeconds: 60,
  ...overrides,
});

const toLocalTimeInput = (date: Date) =>
  `${`${date.getHours()}`.padStart(2, "0")}:${`${date.getMinutes()}`.padStart(2, "0")}`;

describe("calendar-scheduler", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-02T09:59:30.000Z"));
    dialogMock.mockReset();
    getMainWindowMock.mockReset();
    getSettingsMock.mockReset();
    getUpcomingMeetingsMock.mockReset();
    getStateMock.mockReset();
    listRecordingsMock.mockReset();
    sendEventMock.mockReset();
    getSettingsMock.mockResolvedValue({ calendar: calendarSettings() });
    getUpcomingMeetingsMock.mockResolvedValue([meeting]);
    getStatusMock.mockResolvedValue({
      enabled: true,
      clientIdConfigured: true,
      signedIn: true,
      account: null,
      deviceCodeMessage: null,
      error: null,
    });
    getStateMock.mockReturnValue({
      isRecording: false,
      isPaused: false,
      meta: undefined,
    });
    listRecordingsMock.mockResolvedValue([]);
    getMainWindowMock.mockReturnValue({});
    dialogMock.mockResolvedValue({ response: 0 });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("auto-starts recordings for upcoming meetings", async () => {
    getSettingsMock.mockResolvedValue({
      calendar: calendarSettings({ startBehavior: "auto" }),
    });
    const scheduler = await import("./calendar-scheduler");

    await scheduler.checkCalendarAndPrompt();

    expect(sendEventMock).toHaveBeenCalledTimes(1);
    expect(sendEventMock).toHaveBeenCalledWith(
      "start",
      expect.objectContaining({
        meta: expect.objectContaining({
          name: "Weekly Sync",
          attendees: meeting.attendees,
          calendarEvent: expect.objectContaining({
            eventId: "event-1",
            joinUrl: meeting.joinUrl,
          }),
        }),
        autoEndTime: toLocalTimeInput(new Date(meeting.end)),
        askBeforeAutoEnd: false,
      }),
    );
    expect(dialogMock).not.toHaveBeenCalled();
  });

  it("prompts and starts only when confirmed", async () => {
    const scheduler = await import("./calendar-scheduler");

    dialogMock.mockResolvedValue({ response: 1 });
    await scheduler.checkCalendarAndPrompt();
    expect(sendEventMock).not.toHaveBeenCalled();

    dialogMock.mockResolvedValue({ response: 0 });
    await scheduler.checkCalendarAndPrompt();
    expect(sendEventMock).not.toHaveBeenCalled();

    await scheduler.resetPromptedEvents();
    dialogMock.mockResolvedValue({ response: 0 });
    await scheduler.checkCalendarAndPrompt();
    expect(sendEventMock).toHaveBeenCalledTimes(1);
  });

  it("does not re-prompt a skipped meeting", async () => {
    const scheduler = await import("./calendar-scheduler");

    dialogMock.mockResolvedValue({ response: 1 });
    await scheduler.checkCalendarAndPrompt();
    await scheduler.checkCalendarAndPrompt();

    expect(dialogMock).toHaveBeenCalledTimes(1);
  });

  it("skips prompting while a recording is running", async () => {
    getStateMock.mockReturnValue({
      isRecording: true,
      isPaused: false,
      meta: undefined,
    });
    const scheduler = await import("./calendar-scheduler");

    await scheduler.checkCalendarAndPrompt();

    expect(dialogMock).not.toHaveBeenCalled();
    expect(sendEventMock).not.toHaveBeenCalled();

    // The event is not marked as prompted, so it can be prompted later.
    getStateMock.mockReturnValue({
      isRecording: false,
      isPaused: false,
      meta: undefined,
    });
    await scheduler.checkCalendarAndPrompt();
    expect(dialogMock).toHaveBeenCalledTimes(1);
  });

  it("does not prompt for the meeting that is already being recorded", async () => {
    getStateMock.mockReturnValue({
      isRecording: true,
      isPaused: false,
      meta: { calendarEvent: { eventId: "event-1" } },
    });
    const scheduler = await import("./calendar-scheduler");

    await scheduler.checkCalendarAndPrompt();
    await scheduler.checkCalendarAndPrompt();

    expect(dialogMock).not.toHaveBeenCalled();
    expect(sendEventMock).not.toHaveBeenCalled();
  });

  it("skips meetings that already have a recording", async () => {
    listRecordingsMock.mockResolvedValue({
      "2026-3-2_9-59-0": { calendarEvent: { eventId: "event-1" } },
    });
    const scheduler = await import("./calendar-scheduler");

    await scheduler.checkCalendarAndPrompt();

    expect(dialogMock).not.toHaveBeenCalled();
    expect(sendEventMock).not.toHaveBeenCalled();
  });

  it("does nothing when disabled or off", async () => {
    const scheduler = await import("./calendar-scheduler");

    getSettingsMock.mockResolvedValue({
      calendar: calendarSettings({ enabled: false }),
    });
    await scheduler.checkCalendarAndPrompt();

    getSettingsMock.mockResolvedValue({
      calendar: calendarSettings({ startBehavior: "off" }),
    });
    await scheduler.checkCalendarAndPrompt();

    expect(getUpcomingMeetingsMock).not.toHaveBeenCalled();
    expect(sendEventMock).not.toHaveBeenCalled();
  });

  it("tolerates calendar errors", async () => {
    getUpcomingMeetingsMock.mockRejectedValue(new Error("token expired"));
    const scheduler = await import("./calendar-scheduler");

    await expect(scheduler.checkCalendarAndPrompt()).resolves.toBeUndefined();
    expect(logWarnMock).toHaveBeenCalled();
    expect(sendEventMock).not.toHaveBeenCalled();
  });

  it("stays quiet without polling while signed out", async () => {
    getStatusMock.mockResolvedValue({
      enabled: true,
      clientIdConfigured: true,
      signedIn: false,
      account: null,
      deviceCodeMessage: null,
      error: null,
    });
    const scheduler = await import("./calendar-scheduler");

    await scheduler.checkCalendarAndPrompt();

    expect(getUpcomingMeetingsMock).not.toHaveBeenCalled();
    expect(logWarnMock).not.toHaveBeenCalled();
    expect(sendEventMock).not.toHaveBeenCalled();
  });

  it("coerces numeric settings saved as strings", async () => {
    getSettingsMock.mockResolvedValue({
      calendar: calendarSettings({
        promptLeadMinutes: "2",
        lateJoinGraceMinutes: "5",
        pollIntervalSeconds: "60",
        startBehavior: "auto",
      }),
    });
    const scheduler = await import("./calendar-scheduler");

    await scheduler.checkCalendarAndPrompt();

    expect(sendEventMock).toHaveBeenCalledTimes(1);
  });

  it("starts and stops the polling loop from settings", async () => {
    getSettingsMock.mockResolvedValue({
      calendar: calendarSettings({ startBehavior: "auto" }),
    });
    const scheduler = await import("./calendar-scheduler");

    await scheduler.syncFromSettings();
    // The first check runs fire-and-forget; flush its promise chain.
    const flush = async () => {
      for (let i = 0; i < 10; i++) {
        await Promise.resolve();
      }
    };
    await flush();
    expect(sendEventMock).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(1);

    scheduler.stop();
    expect(vi.getTimerCount()).toBe(0);

    getSettingsMock.mockResolvedValue({
      calendar: calendarSettings({ enabled: false }),
    });
    await scheduler.syncFromSettings();
    expect(vi.getTimerCount()).toBe(0);
  });
});
