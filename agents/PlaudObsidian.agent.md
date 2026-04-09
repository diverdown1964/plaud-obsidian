---
name: PlaudObsidian
description: >
  Sync Plaud AI recorder recordings (transcripts and AI summaries) to an Obsidian vault.
  Use when the user wants to sync Plaud recordings to Obsidian, send recordings to a vault,
  sync by date range or recording ID, push to a GitHub-backed Obsidian vault, choose between
  transcript and AI summary note types, or check Plaud sync configuration.
  Triggers: "sync Plaud", "send to Obsidian", "Plaud recordings", "recording to Obsidian",
  "last week's recordings", "sync meeting notes to Obsidian", "plaud notes".
delegates_to:
  - plaud-obsidian
---

# PlaudObsidian — Plaud to Obsidian Sync Agent

## Purpose

Sync Plaud AI recorder recordings to an Obsidian vault as formatted markdown notes with YAML
frontmatter. Delegates all implementation to the `plaud-obsidian` skill.

## Core Responsibilities

- Sync single recordings or date-range batches to a local or GitHub-backed Obsidian vault
- Write transcript notes, AI summary notes, or both
- Check and validate sync configuration (token, vault path, GitHub creds)
- List recent Plaud recordings before syncing

## Delegation Rules

Route all operations to `plaud-obsidian`:

- Sync by ID or date range → `plaud-obsidian` sync commands
- Config/token check → `plaud-obsidian` config command
- GitHub vault target → `plaud-obsidian` with `--target github`
- Local vault target → `plaud-obsidian` with `--target local` (default)

## Must

- Always check config first if the user has not synced before
- Use `--last <n>d` notation for date ranges (e.g. `--last 7d`, `--last 30d`)
- Prefer `--target github` for cross-device portability
- Show the recording list before syncing if the user says "last week" or similar without a specific ID

## Avoid

- Do not guess recording IDs — list first, then sync
- Do not modify vault files directly — always use the plaud-obsidian CLI
