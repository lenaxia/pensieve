# Pensieve

> Desktop app for recording meetings or memos from locally running apps and transcribing and summarizing them with a local LLM

<div align="center">
    <a href="https://github.com/lukasbach/pensieve/releases/latest">
        Download the latest release
    </a>
</div>
<br />

# API for desktop recording

If you’re looking for a hosted desktop recording API, consider checking out [Recall.ai](https://www.recall.ai/?utm_source=github&utm_medium=sponsorship&utm_campaign=pensieve), an API that records Zoom, Google Meet, Microsoft Teams, In-person meetings, and more.

# Pensieve App

<div align="center">
    <img src="https://github.com/lukasbach/pensieve/raw/main/images/preview.png" alt="Preview image of Pensieve" />
</div>
<br />

Pensieve is a local-only desktop app for recording meetings, discussions, memos or other audio
snippets from locally running applications for you to always go back and review your
previous discussions. Audio is streamed to disk while you speak, so an interrupted
session or crash does not lose the recording — leftover fragments are recovered into
your history on the next start. Once you have recorded some meetings, you can use an included Chat
view to ask questions about your recordings, or use a built-in MCP server to integrate with
external tools.

It uses a bundled Whisper instance to transcribe the audio locally, and optionally
summarizes the transcriptions with an LLM. You can connect a local Ollama instance to
be used for summarization, or provide an OpenAI key and have ChatGPT summarize the
transcriptions for you.

If you choose Ollama for summarization (or disable summarization entirely), all your
data stays on your machine and is never sent to any external service. You can record
as many meetings as you want, and manage your data yourself without any external
providers involved.

Pensieve automatically registers a tray icon and runs in the background, which
makes it easy to start and stop recordings at any time. You can also configure
Pensieve in many ways, like customizing which models to use for transcription
and summarization, or various audio processing settings.

<div align="center">
    <a href="https://github.com/lukasbach/pensieve/releases/latest">
        Download the latest release
    </a>
</div>

# MacOS Setup Notes

Pensieve requires FFmpeg and Whisper to be installed on macOS. The easiest way to install these dependencies is using Homebrew:

### Prerequisites

1. **Install Homebrew** (if not already installed):

   ```bash
   /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
   ```

2. **Install FFmpeg**:

   ```bash
   brew install ffmpeg
   ```

3. **Install Whisper**:
   ```bash
   brew install whisper-cpp
   ```

### Verification

After installation, verify that both tools are available:

```bash
ffmpeg -version
whisper-cpp --help
```

### Alternative Installation Methods

If you prefer not to use Homebrew:

- **FFmpeg**: Download from [https://ffmpeg.org/download.html](https://ffmpeg.org/download.html)
- **Whisper**: Download from [https://github.com/ggerganov/whisper.cpp](https://github.com/ggerganov/whisper.cpp)

### Troubleshooting

If Pensieve shows warning dialogs about missing dependencies:

1. Ensure the tools are installed and available in your PATH
2. Restart Pensieve after installation
3. Check that the tools are accessible from the terminal

## Remote Whisper server

Transcription can be delegated to a remote Whisper server instead of running
whisper.cpp locally. The request is a JSON `POST` to the configured URL with
the shape `{ audio: <base64 wav>, encoding: "base64", options: <whisper
options> }` and an optional `Authorization: Bearer <token>` header; the
expected response is `{ language, segments: [{ start, end, start_offset,
end_offset, text, speaker }] }`. Configure the server URL, token, and
timeout in *Settings → Audio Transcription → Remote Whisper Server* and use
the "Test connection" button to verify reachability. If the remote server
fails, Pensieve automatically falls back to the local Whisper installation.

## Issue reporting

If you encounter any issues or bugs with Pensieve, please report them as issue.
Please provide the log files from your local installation, which is stored in
the `%USERPROFILE%\AppData\Roaming\Pensieve\logs\main.log` folder.

## AWS Bedrock (federated credentials)

Pensieve can use AWS Bedrock for summarization, chat, and embeddings in
addition to Ollama and OpenAI. Pensieve never stores AWS credentials: the
model calls resolve credentials through the standard AWS SDK credential
chain, which supports every non-long-lived token pattern:

- **AWS IAM Identity Center (SSO)** — run `aws sso login` and configure a
  profile in `~/.aws/config`. Optionally set that profile name in
  *Settings → General → AWS Bedrock Settings* (leave empty to use the default
  chain).
- **`credential_process`** — e.g. the `aws_signing` helper used by
  **IAM Roles Anywhere**, or any custom short-lived token provider.
- **Web identity federation** — `AssumeRoleWithWebIdentity` via
  `~/.aws/config` role settings or environment variables.

Configure the AWS region and select *AWS Bedrock* as the backend in the
Summarization, Chat, or Embeddings settings tabs. Model IDs are free-text, so
both plain model IDs and inference-profile IDs (e.g.
`us.anthropic.claude-sonnet-4-5-20250929-v1:0`,
`amazon.titan-embed-text-v2:0`) work.

## Outlook Calendar integration

Pensieve can read your Outlook calendar (Microsoft Graph) to:

- **Fill in recording details** — pick a current/upcoming meeting in the
  recorder and the meeting name and invitees are stored with the recording.
- **Prompt to record** — when a scheduled meeting is about to start, Pensieve
  asks whether to start recording (lead time configurable).
- **Auto-start recordings** — optionally start recordings for scheduled
  meetings without prompting.
- **Auto-stop** — the automatic stop timer can be set to the scheduled meeting
  end time.

Setup (one-time):

1. Sign in to the [Azure portal](https://portal.azure.com) and create an
   **App registration** (Microsoft Entra ID).
2. Under *Authentication*, add a **Mobile and desktop applications** platform
   with the redirect URI `https://login.microsoftonline.com/common/oauth2/nativeclient`
   (used by the device-code flow), and enable *Allow public client flows*.
3. Under *API permissions*, add delegated **`Calendars.Read`** and
   **`User.Read`** permissions (grant admin consent if your tenant requires
   it).
4. Copy the **Application (client) ID** into *Settings → Outlook Calendar*,
   enable the integration, and click **Sign in with Microsoft**. Sign-in uses
   a device-code flow, and tokens are cached locally — no passwords or
   long-lived secrets are stored.
