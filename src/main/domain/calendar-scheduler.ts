import { dialog } from "electron";
import log from "electron-log/main";
import * as settings from "./settings";
import * as outlook from "./outlook";
import * as recorderIpc from "./recorder-ipc";
import * as history from "./history";
import { getMainWindow } from "./windows";
import { RecordingStartInit, Settings } from "../../types";

let timer: ReturnType<typeof setInterval> | undefined;
let promptedEventIds = new Set<string>();

const minPollIntervalSeconds = 15;

const toNonNegativeNumber = (value: unknown, fallback: number) => {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
};

const toTimeInputValue = (date: Date) => {
  const hours = `${date.getHours()}`.padStart(2, "0");
  const minutes = `${date.getMinutes()}`.padStart(2, "0");
  return `${hours}:${minutes}`;
};

const buildStartInit = (
  meeting: outlook.OutlookMeeting,
  autoEndAtEventEnd: boolean,
): RecordingStartInit => ({
  meta: {
    name: meeting.subject,
    attendees: meeting.attendees,
    calendarEvent: {
      eventId: meeting.eventId,
      subject: meeting.subject,
      organizer: meeting.organizer,
      start: meeting.start,
      end: meeting.end,
      joinUrl: meeting.joinUrl,
    },
  },
  ...(autoEndAtEventEnd
    ? {
        autoEndTime: toTimeInputValue(new Date(meeting.end)),
        askBeforeAutoEnd: false,
      }
    : {}),
});

const triggerRecording = (
  meeting: outlook.OutlookMeeting,
  autoEndAtEventEnd: boolean,
) => {
  recorderIpc.sendEvent("start", buildStartInit(meeting, autoEndAtEventEnd));
};

const findCandidateMeetings = async (
  now: Date,
  promptLeadMinutes: number,
  lateJoinGraceMinutes: number,
  pollIntervalSeconds: number,
) => {
  // Window covers meetings that already started (within the late-join grace)
  // and meetings starting soon (within the lead time), plus slack for the
  // polling interval so no start is missed between ticks.
  const lookbackMinutes = Math.max(lateJoinGraceMinutes, 1);
  const lookaheadMinutes = promptLeadMinutes + pollIntervalSeconds / 60 + 1;
  const meetings = await outlook.getUpcomingMeetings({
    lookbackMinutes,
    lookaheadMinutes,
  });

  const startCutoff = now.getTime() + promptLeadMinutes * 60_000;
  return meetings.filter((meeting) => {
    const startedAt = new Date(meeting.start).getTime();
    const startedLongAgo = startedAt < now.getTime() - lookbackMinutes * 60_000;
    return startedAt <= startCutoff && !startedLongAgo;
  });
};

const considerMeeting = async (
  meeting: outlook.OutlookMeeting,
  calendar: Settings["calendar"],
) => {
  if (promptedEventIds.has(meeting.eventId)) return;

  const state = recorderIpc.getState();
  if (state.isRecording) {
    // If the user already records this meeting manually, don't prompt again.
    if (state.meta?.calendarEvent?.eventId === meeting.eventId) {
      promptedEventIds.add(meeting.eventId);
    }
    return;
  }

  const existingRecordings = Object.values(await history.listRecordings());
  if (
    existingRecordings.some((r) => r.calendarEvent?.eventId === meeting.eventId)
  ) {
    promptedEventIds.add(meeting.eventId);
    return;
  }

  promptedEventIds.add(meeting.eventId);

  if (calendar.startBehavior === "auto") {
    log.info(`Auto-starting recording for "${meeting.subject}"`);
    triggerRecording(meeting, calendar.autoEndAtEventEnd);
    return;
  }

  const mainWindow = getMainWindow();
  if (!mainWindow) {
    log.warn("No main window available for calendar recording prompt");
    return;
  }

  const attendeeCount = meeting.attendees.length;
  const { response } = await dialog.showMessageBox(mainWindow, {
    type: "question",
    title: "Start recording?",
    message: `Start recording "${meeting.subject}"?`,
    detail:
      attendeeCount > 0
        ? `${attendeeCount} invitee${attendeeCount === 1 ? "" : "s"} will be stored with the recording.`
        : "The meeting name and invitees will be stored with the recording.",
    buttons: ["Start recording", "Skip"],
    defaultId: 0,
    cancelId: 1,
  });

  if (response === 0) {
    log.info(`Starting recording for "${meeting.subject}" after prompt`);
    triggerRecording(meeting, calendar.autoEndAtEventEnd);
  } else {
    log.info(`Skipped recording for "${meeting.subject}"`);
  }
};

export const checkCalendarAndPrompt = async () => {
  const currentSettings = await settings.getSettings();
  const { calendar } = currentSettings;

  if (!calendar.enabled || calendar.startBehavior === "off") {
    return;
  }

  // Stay quiet (no log spam per poll) while not signed in or unconfigured.
  const status = await outlook.getStatus().catch(() => null);
  if (!status?.clientIdConfigured || !status?.signedIn) {
    return;
  }

  let meetings: outlook.OutlookMeeting[];
  try {
    meetings = await findCandidateMeetings(
      new Date(),
      toNonNegativeNumber(calendar.promptLeadMinutes, 2),
      toNonNegativeNumber(calendar.lateJoinGraceMinutes, 5),
      toNonNegativeNumber(calendar.pollIntervalSeconds, 60),
    );
  } catch (e) {
    log.warn("Calendar poll failed", e);
    return;
  }

  for (const meeting of meetings) {
    await considerMeeting(meeting, calendar);
  }
};

export const syncFromSettings = async () => {
  const { calendar } = await settings.getSettings();
  const shouldRun = calendar.enabled && calendar.startBehavior !== "off";

  if (timer) {
    clearInterval(timer);
    timer = undefined;
  }

  if (!shouldRun) {
    return;
  }

  const intervalMs =
    Math.max(
      toNonNegativeNumber(calendar.pollIntervalSeconds, 60),
      minPollIntervalSeconds,
    ) * 1000;
  timer = setInterval(() => {
    checkCalendarAndPrompt().catch((e) => log.warn("Calendar check failed", e));
  }, intervalMs);

  checkCalendarAndPrompt().catch((e) => log.warn("Calendar check failed", e));
  log.info(`Calendar scheduler active, polling every ${intervalMs / 1000}s`);
};

export const stop = () => {
  if (timer) {
    clearInterval(timer);
    timer = undefined;
  }
};

export const resetPromptedEvents = () => {
  promptedEventIds = new Set();
};
