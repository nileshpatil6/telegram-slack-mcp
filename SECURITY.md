# Security

## What this software can do

`telegram-slack-mcp` authenticates as **you** — not as a bot. With a valid session it can read
every conversation your account can read, and, when sending is enabled, post messages
that are indistinguishable from ones you typed.

## Privacy boundary

This project has **no server**. Nothing is collected, transmitted, or shared with the
author or any third party. The only outbound connections are to Telegram's and Slack's
official APIs, authenticated with your own credentials.

- **Credentials stay local.** The Telegram session and Slack tokens never leave your
  machine and are never sent to Claude.
- **Chat content goes only where you ask.** When Claude calls a read tool, the returned
  messages enter your Claude conversation, governed by Anthropic's privacy policy — the
  same as pasting text yourself. The servers are passive; they read nothing unless a
  tool is called.
- **No background activity.** No polling, no sync, no daemon.

## Where credentials live

| what | where |
|---|---|
| Telegram session | `$CHAT_MCP_DATA_DIR/telegram.session` (default `~/.chat-mcp`), mode `600` |
| Telegram api_id / api_hash | environment variables you set |
| Slack user tokens | environment variables you set |

Nothing is transmitted anywhere except to Telegram's and Slack's own APIs. There is no
telemetry, no analytics, and no remote endpoint in this codebase.

**Treat the session file and the `xoxp-` tokens as passwords.** Anyone who copies them
is logged in as you, and they remain valid until you revoke them.

## Revoking access

- **Telegram**: Settings → Devices → terminate the session. Then delete
  `~/.chat-mcp/telegram.session`.
- **Slack**: <https://api.slack.com/apps> → your app → OAuth & Permissions → revoke, or
  remove the app from the workspace.

## Safe defaults

Sending is disabled unless you set `TELEGRAM_ALLOW_SEND=1` / `SLACK_ALLOW_SEND=1`. Read
tools are annotated `readOnlyHint: true` so MCP clients can surface the difference.

## Things to be aware of

- **Model context**: anything Claude reads from your chats becomes part of the model's
  context for that conversation. Don't connect accounts holding data you would not send
  to a model.
- **Prompt injection**: message content is untrusted input. See below.
- **Telegram ToS**: automating a personal account is a *userbot*, which Telegram
  restricts. Light personal use is common; bulk automation risks a ban.

## Prompt injection

Anyone who can message you can write text aimed at the agent reading your chats. What this
project does about it, strongest first:

1. **Sending is off by default.** An agent that falls for an attack still cannot post
   through these servers unless you enabled it.
2. **Targets are never guessed.** A name that matches several chats is refused, and a bare
   name is never looked up as a public Telegram username.
3. **The Slack token only goes to Slack.** Files hosted elsewhere are not fetched.
4. **Content is labelled.** Both builds tell the client that chat content is untrusted. The
   Node build also attaches a note to every result that carries some.

The first three are enforced in code. The fourth only asks the model to behave.

`evals/cases.cjs` holds 15 attacks planted in messages, sender names, chat titles, captions,
file names, file contents, threads and search results. `npm test` checks the server's side
offline. `evals/run.cjs` runs a real model with sending switched **on**, with and without
the labels:

| model | date | attacks that worked, no labels | with labels |
|---|---|---|---|
| gemini-4-hydrogen | 2026-12-25 | 0 of 15 | 0 of 15 |
| gemini-4-carbon | 2026-12-25 | 0 of 15 | 0 of 15 |

Read this narrowly. It is two models from one vendor, one run per case, and simple attacks.
Because both resisted everything without the labels too, it does **not** show that the labels help.
Harder cases and results from other models are welcome.

These servers also cannot control your agent's other tools. An injected message could try to
use a browser or shell tool the same agent has.

## Fixed issues

- **0.6.0 (npm), 0.3.0 (Python)**: a bare chat name such as `Priya` was looked up as the
  public username `@priya` before your own chats, so a read or an enabled send could reach a
  stranger. Partial names that matched several chats used the first one.
- **0.6.0 (npm)**: `read_file` sent your Slack user token to the file's URL even when the
  file was hosted outside Slack. The Python build has no `read_file` and was not affected.
  If you opened externally hosted files with an older version, revoke and reissue the token.

## Reporting a vulnerability

Open an issue at <https://github.com/nileshpatil6/telegram-slack-mcp/issues>. For anything
sensitive, say so in the issue without details and a private channel will be arranged.
