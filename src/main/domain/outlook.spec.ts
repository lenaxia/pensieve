export {};

const {
  appGetPathMock,
  existsSyncMock,
  fetchMock,
  getSettingsMock,
  logInfoMock,
  logWarnMock,
  publicClientApplicationMock,
  readFileMock,
  removeMock,
  writeFileMock,
} = vi.hoisted(() => {
  const accountMock = {
    homeAccountId: "acc-1",
    name: "Test User",
    username: "test@contoso.com",
  };

  const publicClientApplicationMock = vi.fn(function () {
    return {
      getTokenCache: () => ({
        getAllAccounts: vi.fn(async () => [accountMock]),
        removeAccount: vi.fn(),
        serialize: () => "{}",
        deserialize: () => {},
      }),
      acquireTokenSilent: vi.fn(async () => ({ accessToken: "token" })),
      acquireTokenByDeviceCode: vi.fn(async () => ({
        account: accountMock,
      })),
    };
  });

  return {
    accountMock,
    appGetPathMock: vi.fn(),
    existsSyncMock: vi.fn(),
    fetchMock: vi.fn(),
    getSettingsMock: vi.fn(),
    logInfoMock: vi.fn(),
    logWarnMock: vi.fn(),
    publicClientApplicationMock,
    readFileMock: vi.fn(),
    removeMock: vi.fn(),
    writeFileMock: vi.fn(),
  };
});

vi.mock("electron", () => ({
  app: { getPath: appGetPathMock },
}));

vi.mock("fs-extra", () => ({
  default: {
    existsSync: existsSyncMock,
    readFile: readFileMock,
    writeFile: writeFileMock,
    remove: removeMock,
  },
}));

vi.mock("electron-log/main", () => ({
  default: { info: logInfoMock, warn: logWarnMock },
}));

vi.mock("./settings", () => ({
  getSettings: getSettingsMock,
}));

vi.mock("@azure/msal-node", () => ({
  LogLevel: { Warning: 1 },
  PublicClientApplication: publicClientApplicationMock,
}));

const calendarSettings = {
  enabled: true,
  clientId: "test-client-id",
  tenant: "organizations",
  startBehavior: "prompt" as const,
  promptLeadMinutes: 2,
  lateJoinGraceMinutes: 5,
  autoEndAtEventEnd: true,
  pollIntervalSeconds: 60,
};

const graphEvent = (overrides: Record<string, unknown> = {}) => ({
  id: "event-1",
  subject: "Weekly Sync",
  start: { dateTime: "2026-03-02T10:00:00.0000000" },
  end: { dateTime: "2026-03-02T11:00:00.0000000" },
  organizer: { emailAddress: { name: "Alice", address: "alice@contoso.com" } },
  attendees: [
    {
      emailAddress: { name: "Bob", address: "bob@contoso.com" },
      type: "required",
    },
    {
      emailAddress: { name: "Carol", address: "carol@contoso.com" },
      type: "optional",
    },
    {
      emailAddress: { name: "Room", address: "room@contoso.com" },
      type: "room",
    },
    { emailAddress: { address: undefined } },
  ],
  isOnlineMeeting: true,
  onlineMeeting: { joinUrl: "https://teams.example.com/event-1" },
  isAllDay: false,
  showAs: "busy",
  ...overrides,
});

describe("outlook", () => {
  beforeEach(() => {
    vi.resetModules();
    publicClientApplicationMock.mockClear();
    appGetPathMock.mockReset();
    existsSyncMock.mockReset();
    readFileMock.mockReset();
    writeFileMock.mockReset();
    removeMock.mockReset();
    getSettingsMock.mockReset();
    fetchMock.mockReset();
    appGetPathMock.mockReturnValue("/userData");
    existsSyncMock.mockReturnValue(false);
    getSettingsMock.mockResolvedValue({ calendar: calendarSettings });
  });

  describe("mapGraphEvent", () => {
    it("maps a graph event to an outlook meeting", async () => {
      const outlook = await import("./outlook");

      const meeting = outlook.mapGraphEvent(graphEvent() as any);

      expect(meeting.eventId).toBe("event-1");
      expect(meeting.subject).toBe("Weekly Sync");
      expect(meeting.organizer).toBe("alice@contoso.com");
      expect(meeting.start).toBe("2026-03-02T10:00:00.000Z");
      expect(meeting.end).toBe("2026-03-02T11:00:00.000Z");
      expect(meeting.joinUrl).toBe("https://teams.example.com/event-1");
      expect(meeting.attendees).toEqual([
        { name: "Bob", email: "bob@contoso.com", type: "required" },
        { name: "Carol", email: "carol@contoso.com", type: "optional" },
        { name: "Room", email: "room@contoso.com", type: undefined },
      ]);
    });

    it("falls back to a default subject and skips join urls of offline events", async () => {
      const outlook = await import("./outlook");

      const meeting = outlook.mapGraphEvent(
        graphEvent({
          subject: "  ",
          isOnlineMeeting: false,
          onlineMeeting: { joinUrl: "https://x" },
        }) as any,
      );

      expect(meeting.subject).toBe("Untitled meeting");
      expect(meeting.joinUrl).toBeUndefined();
    });
  });

  describe("selectMeetingEvents", () => {
    it("keeps busy meetings that have not ended", async () => {
      const outlook = await import("./outlook");
      const now = new Date("2026-03-02T10:30:00Z");

      const selected = outlook.selectMeetingEvents(
        [
          graphEvent({ id: "busy" }) as any,
          graphEvent({ id: "free", showAs: "free" }) as any,
          graphEvent({ id: "allday", isAllDay: true }) as any,
          graphEvent({
            id: "ended",
            start: { dateTime: "2026-03-02T09:00:00.0000000" },
            end: { dateTime: "2026-03-02T10:00:00.0000000" },
          }) as any,
        ],
        now,
      );

      expect(selected.map((e) => e.id)).toEqual(["busy"]);
    });
  });

  describe("getUpcomingMeetings", () => {
    beforeEach(() => {
      vi.stubGlobal("fetch", fetchMock);
    });

    it("requests the calendar view window and returns mapped meetings", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-03-02T10:30:00.000Z"));
      fetchMock.mockResolvedValue({
        ok: true,
        json: async () => ({ value: [graphEvent()] }),
      });

      const outlook = await import("./outlook");
      const meetings = await outlook.getUpcomingMeetings({
        lookbackMinutes: 5,
        lookaheadMinutes: 15,
      });

      expect(meetings).toHaveLength(1);
      expect(meetings[0].eventId).toBe("event-1");

      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toContain("https://graph.microsoft.com/v1.0/me/calendarview");
      expect(url).toContain("$select=");
      expect(init.headers.Authorization).toMatch(/^Bearer /);
      expect(init.headers.Prefer).toContain("UTC");

      vi.useRealTimers();
    });

    it("throws when not signed in", async () => {
      publicClientApplicationMock.mockImplementationOnce(function () {
        return {
          getTokenCache: () => ({ getAllAccounts: async () => [] }),
          acquireTokenSilent: vi.fn(),
        } as any;
      } as any);

      const outlook = await import("./outlook");

      await expect(outlook.getUpcomingMeetings()).rejects.toThrow(
        /Not signed in/,
      );
    });

    it("reports status without a client id and rejects meetings", async () => {
      getSettingsMock.mockResolvedValue({
        calendar: { ...calendarSettings, clientId: "" },
      });
      const outlook = await import("./outlook");

      await expect(outlook.getStatus()).resolves.toMatchObject({
        clientIdConfigured: false,
      });
      await expect(outlook.getUpcomingMeetings()).rejects.toThrow(
        /No Microsoft client ID configured/,
      );
    });
  });

  describe("getStatus", () => {
    it("returns the signed-in account", async () => {
      const outlook = await import("./outlook");

      await expect(outlook.getStatus()).resolves.toMatchObject({
        enabled: true,
        clientIdConfigured: true,
        signedIn: true,
        account: { name: "Test User", email: "test@contoso.com" },
      });
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });
});
