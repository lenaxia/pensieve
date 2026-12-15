import { app, desktopCapturer, shell } from "electron";
import path from "path";
import * as settings from "../domain/settings";
import * as screenshot from "../domain/screenshot";
import { mcpServer } from "../domain/mcp";
import * as calendarScheduler from "../domain/calendar-scheduler";
import { RemoteWhisperConfig } from "../../types";
import {
  getAudioServerPort,
  getAudioServerSecret,
} from "../domain/audio-server";

const updateExe = path.resolve(
  path.dirname(process.execPath),
  "..",
  "Update.exe",
);
const exeName = path.basename(process.execPath);

export const mainApi = {
  getAppVersion: async () => app.getVersion(),

  getSources: async () => {
    return desktopCapturer.getSources({ types: ["window"] });
  },

  getAudioPort: async () => {
    return getAudioServerPort();
  },

  getAudioSecret: async () => {
    return getAudioServerSecret();
  },

  setAutoStart: async (value: boolean) => {
    app.setLoginItemSettings({
      openAtLogin: value,
      path: updateExe,
      args: [
        "--processStart",
        `"${exeName}"`,
        "--process-start-args",
        '"--hidden --autostart"',
      ],
    });
  },

  openLogFiles: async () => {
    const folder = path.join(app.getPath("userData"), "logs");
    await shell.openPath(folder);
  },

  openModelsFolder: async () => {
    const folder = path.join(app.getPath("userData"), "models");
    await shell.openPath(folder);
  },

  openWeb: async (url: string) => {
    await shell.openExternal(url);
  },

  requestScreenshotArea: screenshot.requestScreenshot,
  completeScreenshotArea: screenshot.completeScreenshot,
  abortScreenshotArea: screenshot.abortScreenshot,

  testRemoteWhisperConnection: async (config: RemoteWhisperConfig) => {
    try {
      const response = await fetch(config.serverUrl, {
        method: "POST",
        headers: {
          "Content-Type": "audio/wav",
          ...(config.authToken
            ? { Authorization: `Bearer ${config.authToken}` }
            : {}),
        },
        body: new ArrayBuffer(0),
        ...(config.timeout
          ? { signal: AbortSignal.timeout(config.timeout) }
          : {}),
      });
      return response.ok;
    } catch (error) {
      throw new Error(
        `Remote Whisper server error: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  },

  getSettings: settings.getSettings,
  saveSettings: async (...args: Parameters<typeof settings.saveSettings>) => {
    await settings.saveSettings(...args);
    await mcpServer.syncFromSettings();
    await calendarScheduler.syncFromSettings();
  },
  resetSettings: async () => {
    await settings.reset();
    await mcpServer.syncFromSettings();
    await calendarScheduler.syncFromSettings();
  },
};
