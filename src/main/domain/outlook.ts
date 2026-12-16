import path from "path";
import fs from "fs-extra";
import log from "electron-log/main";
import { app } from "electron";
import {
  type AccountInfo,
  Configuration,
  type ICachePlugin,
  LogLevel,
  PublicClientApplication,
  type TokenCacheContext,
} from "@azure/msal-node";
import * as settings from "./settings";
import type { CalendarStatus, OutlookMeeting } from "../../types";

export type { OutlookMeeting };

const graphBaseUrl = "https://graph.microsoft.com/v1.0";
const calendarScopes = ["Calendars.Read", "User.Read", "offline_access"];

let pca: PublicClientApplication | null = null;
let pcaClientId: string | null = null;
let pcaTenant: string | null = null;
let currentAccountId: string | null = null;
let deviceCodeMessage: string | null = null;
let lastError: string | null = null;

const tokenCacheFile = () =>
  path.join(app.getPath("userData"), "msal-token-cache.json");

const fileCachePlugin: ICachePlugin = {
  beforeCacheAccess: async (cacheContext: TokenCacheContext) => {
    try {
      if (fs.existsSync(tokenCacheFile())) {
        cacheContext.tokenCache.deserialize(
          await fs.readFile(tokenCacheFile(), "utf-8"),
        );
      }
    } catch (e) {
      log.warn("Failed to read MSAL token cache", e);
    }
  },
  afterCacheAccess: async (cacheContext: TokenCacheContext) => {
    if (!cacheContext.hasChanged) return;
    try {
      await fs.writeFile(
        tokenCacheFile(),
        cacheContext.tokenCache.serialize(),
        "utf-8",
      );
    } catch (e) {
      log.warn("Failed to persist MSAL token cache", e);
    }
  },
};

const resetClient = () => {
  pca = null;
  pcaClientId = null;
  pcaTenant = null;
};

const getClient = async () => {
  const { calendar } = await settings.getSettings();
  const clientId = calendar.clientId?.trim();
  const tenant = calendar.tenant?.trim() || "organizations";

  if (!clientId) {
    throw new Error(
      "No Microsoft client ID configured. Register an Entra ID app (public client) and set the client ID in Settings > Calendar.",
    );
  }

  if (pca && pcaClientId === clientId && pcaTenant === tenant) {
    return pca;
  }

  const configuration: Configuration = {
    auth: {
      clientId,
      authority: `https://login.microsoftonline.com/${tenant}`,
    },
    cache: { cachePlugin: fileCachePlugin },
    system: {
      loggerOptions: {
        loggerCallback: (_level, message) => log.info(`msal: ${message}`),
        piiLoggingEnabled: false,
        logLevel: LogLevel.Warning,
      },
    },
  };

  pca = new PublicClientApplication(configuration);
  pcaClientId = clientId;
  pcaTenant = tenant;
  return pca;
};

const getAllAccounts = async (client: PublicClientApplication) => {
  const accounts = await client.getTokenCache().getAllAccounts();
  if (accounts.length === 0) return [];
  const active =
    accounts.find((a) => a.homeAccountId === currentAccountId) ?? accounts[0];
  return [active, ...accounts.filter((a) => a !== active)];
};

const getAccountInfo = (account?: AccountInfo | null) =>
  account ? { name: account.name, email: account.username } : null;

export const signIn = async () => {
  const client = await getClient();
  lastError = null;
  deviceCodeMessage = null;

  const result = await client.acquireTokenByDeviceCode({
    scopes: calendarScopes,
    deviceCodeCallback: (response) => {
      deviceCodeMessage = response.message;
      log.info(`msal device code: ${response.message}`);
    },
  });

  if (!result) {
    throw new Error("Microsoft sign-in did not return an account.");
  }

  currentAccountId = result.account?.homeAccountId ?? null;
  deviceCodeMessage = null;
  return getAccountInfo(result.account);
};

export const signOut = async () => {
  try {
    const client = await getClient();
    const cache = client.getTokenCache();
    for (const account of await cache.getAllAccounts()) {
      await cache.removeAccount(account);
    }
  } catch (e) {
    log.warn("Error while signing out of Microsoft account", e);
  }
  currentAccountId = null;
  deviceCodeMessage = null;
  resetClient();
  await fs.remove(tokenCacheFile()).catch(() => {});
};

export const getStatus = async (): Promise<CalendarStatus> => {
  const { calendar } = await settings.getSettings();
  const clientIdConfigured = !!calendar.clientId?.trim();

  if (!clientIdConfigured) {
    return {
      enabled: calendar.enabled,
      clientIdConfigured: false,
      signedIn: false,
      account: null,
      deviceCodeMessage,
      error: null,
    };
  }

  let signedIn = false;
  let account: CalendarStatus["account"] = null;
  let error: string | null = lastError;

  try {
    const client = await getClient();
    const accounts = await getAllAccounts(client);
    signedIn = accounts.length > 0;
    account = accounts[0] ? getAccountInfo(accounts[0]) : null;
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }

  return {
    enabled: calendar.enabled,
    clientIdConfigured,
    signedIn,
    account,
    deviceCodeMessage,
    error,
  };
};

type GraphEmailAddress = {
  name?: string;
  address?: string;
};

type GraphEvent = {
  id: string;
  subject?: string;
  start?: { dateTime?: string; timeZone?: string };
  end?: { dateTime?: string; timeZone?: string };
  organizer?: { emailAddress?: GraphEmailAddress };
  attendees?: {
    emailAddress?: GraphEmailAddress;
    type?: string;
  }[];
  isOnlineMeeting?: boolean;
  onlineMeeting?: { joinUrl?: string };
  isAllDay?: boolean;
  showAs?: string;
};

/**
 * Graph returns "dateTime" strings without a timezone suffix. The request sets
 * the `Prefer: outlook.timezone="UTC"` header, so values are UTC.
 */
const toIso = (value?: string) =>
  value ? new Date(`${value}Z`).toISOString() : new Date(0).toISOString();

export const mapGraphEvent = (event: GraphEvent): OutlookMeeting => ({
  eventId: event.id,
  subject: event.subject?.trim() || "Untitled meeting",
  organizer: event.organizer?.emailAddress?.address,
  start: toIso(event.start?.dateTime),
  end: toIso(event.end?.dateTime),
  attendees: (event.attendees ?? [])
    .filter((a) => !!a.emailAddress?.address)
    .map((a) => ({
      name: a.emailAddress?.name,
      email: a.emailAddress?.address!,
      type:
        a.type === "required" || a.type === "optional" || a.type === "resource"
          ? a.type
          : undefined,
    })),
  joinUrl: event.isOnlineMeeting ? event.onlineMeeting?.joinUrl : undefined,
});

/**
 * Keeps only real meetings inside the scheduling window: skips free/all-day
 * events and events that already ended.
 */
export const selectMeetingEvents = (
  events: GraphEvent[],
  now: Date,
): GraphEvent[] => {
  const nowMs = now.getTime();
  return events.filter((event) => {
    if (event.isAllDay) return false;
    if (event.showAs && event.showAs !== "busy") return false;
    const end = toIso(event.end?.dateTime);
    return new Date(end).getTime() > nowMs;
  });
};

const graphRequest = async <T>(requestPath: string): Promise<T> => {
  const client = await getClient();
  const accounts = await getAllAccounts(client);
  if (accounts.length === 0) {
    throw new Error(
      "Not signed in to Microsoft. Sign in from Settings > Calendar.",
    );
  }

  const result = await client.acquireTokenSilent({
    scopes: calendarScopes,
    account: accounts[0],
  });
  const token = result.accessToken;

  const response = await fetch(`${graphBaseUrl}${requestPath}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Prefer: 'outlook.timezone="UTC"',
    },
  });

  if (!response.ok) {
    lastError = `Graph request failed: ${response.status} ${response.statusText}`;
    throw new Error(lastError);
  }

  lastError = null;
  return (await response.json()) as T;
};

export const getUpcomingMeetings = async ({
  lookbackMinutes = 5,
  lookaheadMinutes = 15,
}: {
  lookbackMinutes?: number;
  lookaheadMinutes?: number;
} = {}): Promise<OutlookMeeting[]> => {
  const now = new Date();
  const start = new Date(now.getTime() - lookbackMinutes * 60_000);
  const end = new Date(now.getTime() + lookaheadMinutes * 60_000);

  const requestPath =
    `/me/calendarview?startDateTime=${encodeURIComponent(start.toISOString())}` +
    `&endDateTime=${encodeURIComponent(end.toISOString())}` +
    `&$top=25` +
    `&$select=id,subject,start,end,organizer,attendees,isOnlineMeeting,onlineMeeting,isAllDay,showAs`;

  const data = await graphRequest<{ value?: GraphEvent[] }>(requestPath);
  const inWindow = selectMeetingEvents(data.value ?? [], now);
  return inWindow.map(mapGraphEvent);
};
