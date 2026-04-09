# Plaud → Obsidian — Claude Code Instructions

This project provides a CLI tool (`plaud-obsidian`) that syncs Plaud AI recorder
recordings (transcripts and AI summaries) to an Obsidian vault — either locally
on disk or via the GitHub Contents API for a portable cloud vault.

## Tool

```
node "C:/Repos/Plaud to Obsidian/dist/cli.js" <command> [options]
```

Or if installed globally: `plaud-obsidian <command> [options]`

## Prerequisites

- Node.js 22+
- Plaud auth token set via `plaud auth login` (stored in `~/.config/plaud/config.json`)
- `.env` file at `C:/Repos/Plaud to Obsidian/.env` with GitHub credentials (for `--target github`)

Check config before syncing:
```
node "C:/Repos/Plaud to Obsidian/dist/cli.js" config
```

## Sync Commands

### By ID
```
node "C:/Repos/Plaud to Obsidian/dist/cli.js" sync --id <recording-id>
```

### By date range
```
node "C:/Repos/Plaud to Obsidian/dist/cli.js" sync --since 2026-03-23 --until 2026-03-28
```

### Last N days/weeks
```
node "C:/Repos/Plaud to Obsidian/dist/cli.js" sync --last 7d
node "C:/Repos/Plaud to Obsidian/dist/cli.js" sync --last 2w
```

### Target a specific folder
```
node "C:/Repos/Plaud to Obsidian/dist/cli.js" sync --last 7d --folder "Meetings/Weekly"
```

### GitHub target (portable vault)
```
node "C:/Repos/Plaud to Obsidian/dist/cli.js" sync --last 7d --target github --folder "Plaud Recordings"
```

### Note types
```
# Transcript only
node "C:/Repos/Plaud to Obsidian/dist/cli.js" sync --id <id> --types transcript

# AI summaries only
node "C:/Repos/Plaud to Obsidian/dist/cli.js" sync --id <id> --types ai-summaries

# Both (default)
node "C:/Repos/Plaud to Obsidian/dist/cli.js" sync --id <id> --types transcript,ai-summaries
```

### Force overwrite
```
node "C:/Repos/Plaud to Obsidian/dist/cli.js" sync --id <id> --force
```

### JSON output (for scripting)
```
node "C:/Repos/Plaud to Obsidian/dist/cli.js" sync --last 7d --json
```

## Notes Created

Each recording produces one or more `.md` files in the vault folder:
- `YYYY-MM-DD-Recording-Title_transcript.md` — timestamped speaker-labelled transcript
- `YYYY-MM-DD-Recording-Title_ai-<type>.md` — AI summary (one file per summary type)

## Must / Avoid / Prefer

### Must
- Run `config` first to verify auth and target
- Use `--json` when parsing output programmatically
- Use `--force` when re-syncing to overwrite existing notes

### Avoid
- Hard-coding recording IDs from memory — always list or let the user provide them
- Running `--force` without confirming the user wants to overwrite

### Prefer
- `--target github` for multi-device vault access
- `--last 7d` for routine weekly syncs
- Folder names that match the event or context (e.g. `Events/MVP Summit 2026`)
