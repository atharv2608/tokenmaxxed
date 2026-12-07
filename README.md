# tokenmaxxed

> Your year in AI tokens. Were you tokenmaxxing?

A year-in-review image of your AI coding usage, in one command: total tokens, tokens per month, top models, busiest weekday, peak hour, conversations, longest streak, biggest day and top tool. It also adds a few engineering jokes: your token total in Linux kernels, a job-title "rank", stat stickers (your top model's share, API value, weekend share), and one-line quips for your busiest day and peak hour. You get a 1080×1920 PNG that's ready for a story.

```bash
npx tokenmaxxed
```

(Or run the latest code straight from GitHub: `npx github:atharv2608/tokenmaxxed`.)

You don't need anything set up first. The command installs [Token Tracker](https://github.com/xiufengsun/TokenTracker) (`tokentracker-cli`) as a dependency. Token Tracker reads the usage logs that Claude Code, Codex, Cursor, Gemini CLI and other tools already keep on your machine.

## Options

```bash
npx tokenmaxxed --year 2025          # another year
npx tokenmaxxed --out ~/Desktop/me.png
npx tokenmaxxed --no-sync            # skip re-reading logs, use what's already collected
```

## Requirements

- Node 20+
- Chrome, Edge, Brave or Chromium, to render the PNG. If it isn't in a standard location, set `CHROME_PATH`. If no browser is found, the tool prints the path to an HTML page that you can screenshot yourself.

## What leaves your machine

The image contains only totals, model names and dates. It never includes project names, file paths or prompts. Every number is worked out locally.

The tool runs `tokentracker sync` (pinned to an exact, reviewed version of `tokentracker-cli`) to collect your logs:

- **Token Tracker's heartbeat is turned off** for this sync (`TOKENTRACKER_NO_TELEMETRY=1`).
- **Your usage is only uploaded** if you've signed in to Token Tracker's cloud yourself.
- **If you use Cursor:** Cursor keeps no usage log on disk, so sync reads Cursor's saved login from its local database and uses it to download your usage from cursor.com. It's sent only to Cursor's own servers.
- **API value:** to price the "API value" sticker, tokenmaxxed fetches the public model price list (LiteLLM, on GitHub) at most once a day. If that fails, it falls back to a bundled copy.

## Caveats

- Claude Code deletes transcripts older than 30 days unless you raise `cleanupPeriodDays` in `~/.claude/settings.json`. If you never ran Token Tracker before, months older than that can look empty.
- The current month is grey because it's still in progress.

## Develop

```bash
npm install
npm test      # quick self-check
npm start     # renders tokenmaxxed-<this year>.png
```
