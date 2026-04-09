# Plaud → Obsidian Agent Instructions

This repo contains the `plaud-obsidian` CLI tool for syncing Plaud AI recorder
recordings (transcripts and AI summaries) to an Obsidian vault.

## Tool invocation

```
node "C:/Repos/Plaud to Obsidian/dist/cli.js" sync [options]
node "C:/Repos/Plaud to Obsidian/dist/cli.js" config
```

## Key options

| Flag | Description |
|------|-------------|
| `--id <id,...>` | Sync specific recording(s) by ID |
| `--last <n>d\|w` | Sync last N days or weeks |
| `--since <date>` | Start date (YYYY-MM-DD) |
| `--until <date>` | End date (YYYY-MM-DD) |
| `--folder <path>` | Target folder in vault (supports subfolders with /) |
| `--target local\|github` | Write to local disk or GitHub repo |
| `--types transcript,ai-summaries` | Note types to create |
| `--force` | Overwrite existing notes |
| `--json` | Machine-readable output |

## Prerequisites

- Plaud auth: `plaud auth login` (writes to `~/.config/plaud/config.json`)
- `.env` at repo root with `GITHUB_TOKEN`, `GITHUB_OWNER`, `GITHUB_REPO` for GitHub target

## Output files

- `YYYY-MM-DD-Title_transcript.md` — full transcript with speaker labels and timestamps
- `YYYY-MM-DD-Title_ai-<type>.md` — one file per AI summary type (Meeting Notes, Action Items, etc.)
