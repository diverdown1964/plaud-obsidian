---
name: plaud-obsidian
description: >
  Sync Plaud AI recorder recordings (transcripts and AI summaries) to an Obsidian vault.
  Use when the user wants to: (1) send Plaud recordings to Obsidian, (2) sync recordings
  by date range or ID, (3) push recordings to a GitHub-backed Obsidian vault,
  (4) choose note types (transcript / AI summaries), or (5) check Plaud sync config.
  Triggers: "sync Plaud", "send to Obsidian", "Plaud recordings", "recording to Obsidian",
  "last week's recordings", "sync meeting notes to Obsidian", "plaud notes".
---

# Plaud → Obsidian Skill

Sync Plaud recordings to an Obsidian vault as formatted markdown notes with YAML frontmatter.

## Prerequisites

- Auth token must be set. Check with:
  ```
  plaud-obsidian config --json
  ```
  If `hasToken` is false, instruct the user to run `plaud auth login` (from the `plaud` CLI).

- **Local target** (default): write notes directly to disk.
  - The vault path defaults to `C:\Obsidian\MyNotes` (or `OBSIDIAN_VAULT_PATH` env var).
  - The default target folder is `Plaud Recordings` (or `OBSIDIAN_TARGET_FOLDER` env var).

- **GitHub target** (portable — works from any machine):
  - Requires three env vars: `GITHUB_TOKEN`, `GITHUB_OWNER`, `GITHUB_REPO`
  - Optionally: `GITHUB_BRANCH` (default: `main`)
  - Use the Obsidian Git plugin on each device to auto-pull from the repo.

## Default workflow

1. Check config: `plaud-obsidian config --json`
2. List recent recordings (use the `plaud` CLI): `plaud files list --json --limit 25`
3. Sync selected recordings to Obsidian

## Sync invocations

### Sync a single recording
```
plaud-obsidian sync --id <recording-id> --json
```

### Sync multiple specific recordings
```
plaud-obsidian sync --id <id1>,<id2>,<id3> --json
```

### Sync last N days/weeks
```
plaud-obsidian sync --last 7d --json
plaud-obsidian sync --last 2w --json
```

### Sync by date range
```
plaud-obsidian sync --since 2026-03-01 --until 2026-03-31 --json
```

### Sync to GitHub (portable)
```
plaud-obsidian sync --last 7d --target github --folder "Plaud Recordings" --json
```
Requires `GITHUB_TOKEN`, `GITHUB_OWNER`, `GITHUB_REPO` env vars (and optionally `GITHUB_BRANCH`).

### Override vault path and folder (local only)
```
plaud-obsidian sync --last 7d --vault "C:\Obsidian\Work" --folder "Meetings" --json
```

### Choose note types
```
# Transcript only
plaud-obsidian sync --id <id> --types transcript --json

# AI summaries only
plaud-obsidian sync --id <id> --types ai-summaries --json

# Both (default)
plaud-obsidian sync --id <id> --types transcript,ai-summaries --json
```

### Force overwrite existing notes
```
plaud-obsidian sync --id <id> --force --json
```

## Output (JSON envelope)

Success:
```json
{
  "ok": true,
  "data": {
    "syncDate": "2026-04-08T12:00:00.000Z",
    "recordingsFetched": 3,
    "recordingsProcessed": 3,
    "notesWritten": 6,
    "notesSkipped": 0,
    "notesFailed": 0,
    "results": [...]
  }
}
```

Failure:
```json
{
  "ok": false,
  "error": { "code": "AUTH_MISSING", "message": "...", "retryable": false }
}
```

## Note file structure

Each recording produces one or more `.md` files in the vault folder:
- `YYYY-MM-DD-Recording-Title_transcript.md` — timestamped speaker-labelled transcript
- `YYYY-MM-DD-Recording-Title_ai-content.md` — AI summary (and additional AI fields if available)

Each note has YAML frontmatter:
```yaml
---
title: "My Meeting"
note_type: "transcript"
recording_id: "abc123"
date: 2026-04-08
recorded_at: 2026-04-08T09:30:00.000Z
duration: "45:12"
speakers: ["Alice", "Bob"]
source: plaud
---
```

## Agent guidance

- Always use `--json` for reliable parsing.
- If the user says "send my latest recordings to Obsidian", use `--last 7d`.
- If the user specifies a folder like "Meetings" or "Work Notes", pass `--folder <name>`.
- If the user specifies a recording by name, first use `plaud files list --json` to find the ID.
- Notes are skipped (not overwritten) by default — use `--force` only if the user explicitly asks to overwrite.
- The `results` array in the output lists every note's `status` (written/skipped/error) and `path`.
- Progress messages go to stderr; JSON goes to stdout — safe to capture stdout only.

## Hard constraints (security)

- Never print or log full auth tokens.
- Never pass tokens via CLI flags — they are read from `~/.config/plaud/config.json` or `PLAUD_AUTH_TOKEN` env var automatically.
