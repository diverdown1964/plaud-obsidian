import {
  listRecordings,
  getRecordingDetailsBatch,
  type RecordingDetails,
  type RecordingListItem,
} from "./plaud-api.js";
import {
  buildBaseFilename,
  formatTranscriptNote,
  formatAiSummaryNote,
  extractAiSummaries,
} from "./format-notes.js";
import { writeNote, type WriteNoteResult } from "./obsidian-writer.js";
import { writeNoteToGitHub, type GitHubWriterConfig } from "./github-writer.js";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ── Note type selection ───────────────────────────────────────────────────────

export type NoteType = "transcript" | "ai-summaries";

export function parseNoteTypes(input: string): Set<NoteType> {
  const parts = String(input || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const valid = new Set<NoteType>(["transcript", "ai-summaries"]);
  const result = new Set<NoteType>();

  for (const p of parts) {
    if (p === "all") {
      return new Set<NoteType>(["transcript", "ai-summaries"]);
    }
    if (valid.has(p as NoteType)) result.add(p as NoteType);
  }

  return result.size > 0 ? result : new Set<NoteType>(["transcript", "ai-summaries"]);
}

// ── Date range helpers ────────────────────────────────────────────────────────

function parseIsoDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function parseDuration(value: string): number | null {
  // Accepts: "7d", "2w", "1m" (days/weeks/months)
  const match = /^(\d+)(d|w|m)$/i.exec(value.trim());
  if (!match) return null;
  const n = parseInt(match[1], 10);
  const unit = match[2].toLowerCase();
  const msPerDay = 86_400_000;
  if (unit === "d") return n * msPerDay;
  if (unit === "w") return n * 7 * msPerDay;
  if (unit === "m") return n * 30 * msPerDay;
  return null;
}

function filterByDate(
  recordings: RecordingListItem[],
  opts: { since?: string | null; until?: string | null; last?: string | null },
): RecordingListItem[] {
  const sinceDate = parseIsoDate(opts.since ?? null);
  let untilDate = parseIsoDate(opts.until ?? null);

  if (opts.last) {
    const ms = parseDuration(opts.last);
    if (ms !== null) {
      const cutoff = new Date(Date.now() - ms);
      // "last" overrides since
      if (!sinceDate || cutoff > sinceDate) {
        return recordings.filter((r) => {
          const ts = r.start_time || r.edit_time;
          if (!ts) return false;
          const d = new Date(ts as string | number);
          return !Number.isNaN(d.getTime()) && d >= cutoff;
        });
      }
    }
  }

  return recordings.filter((r) => {
    const ts = r.start_time || r.edit_time;
    if (!ts) return true;
    const d = new Date(ts as string | number);
    if (Number.isNaN(d.getTime())) return true;
    if (sinceDate && d < sinceDate) return false;
    if (untilDate && d > untilDate) return false;
    return true;
  });
}

// ── Sync result types ─────────────────────────────────────────────────────────

export type NoteWriteResult = WriteNoteResult & {
  recordingId: string;
  noteType: string;
  filename: string;
};

export type SyncSummary = {
  syncDate: string;
  recordingsFetched: number;
  recordingsProcessed: number;
  notesWritten: number;
  notesSkipped: number;
  notesFailed: number;
  results: NoteWriteResult[];
};

// ── Core sync orchestrator ────────────────────────────────────────────────────

export async function syncRecordings({
  token,
  vaultPath,
  folder,
  ids,
  last,
  since,
  until,
  types = "transcript,ai-summaries",
  force = false,
  batchSize = 10,
  delayMs = 300,
  target = "local",
  github,
  onProgress,
}: {
  token: string;
  vaultPath: string;
  folder: string;
  ids?: string[];
  last?: string;
  since?: string;
  until?: string;
  types?: string;
  force?: boolean;
  batchSize?: number;
  delayMs?: number;
  /** "local" writes to disk; "github" writes via GitHub Contents API */
  target?: "local" | "github";
  github?: GitHubWriterConfig;
  onProgress?: (msg: string) => void;
}): Promise<SyncSummary> {
  const noteTypes = parseNoteTypes(types);
  const log = (msg: string) => onProgress?.(msg);

  // ── Unified write helper ────────────────────────────────────────────────
  async function writeNoteUnified(filename: string, content: string): Promise<WriteNoteResult> {
    if (target === "github" && github) {
      const r = await writeNoteToGitHub({ config: github, folder, filename, content, force });
      // Normalise GitHub result to the same WriteNoteResult shape
      if (r.status === "written") return { status: "written", path: r.path };
      if (r.status === "skipped") return { status: "skipped", path: r.path, reason: "exists" };
      return { status: "error", path: r.path, error: r.error };
    }
    return writeNote({ vaultPath, folder, filename, content, force });
  }

  // ── 1. Resolve which recordings to process ──────────────────────────────

  let toProcess: RecordingListItem[];

  if (ids && ids.length > 0) {
    // Explicit IDs — create minimal list items; details fetched below
    toProcess = ids.map((id) => ({ id }));
    log(`Targeting ${ids.length} recording(s) by ID`);
  } else {
    log("Fetching recording list from Plaud…");
    const all = await listRecordings({ token });
    toProcess = filterByDate(all, { since, until, last });
    log(`Found ${toProcess.length} recording(s) after filtering (${all.length} total)`);
  }

  const summary: SyncSummary = {
    syncDate: new Date().toISOString(),
    recordingsFetched: toProcess.length,
    recordingsProcessed: 0,
    notesWritten: 0,
    notesSkipped: 0,
    notesFailed: 0,
    results: [],
  };

  // ── 2. Fetch details in batches ─────────────────────────────────────────

  for (let i = 0; i < toProcess.length; i += batchSize) {
    const batch = toProcess.slice(i, i + batchSize);
    const batchIds = batch.map((r) => r.id).filter(Boolean);

    log(`Fetching details for batch ${Math.floor(i / batchSize) + 1} (${batchIds.length} recordings)…`);

    let detailsList: RecordingDetails[] = [];
    try {
      detailsList = await getRecordingDetailsBatch({ token, ids: batchIds });
    } catch {
      // Fall back to single requests
      for (const id of batchIds) {
        try {
          const single = await getRecordingDetailsBatch({ token, ids: [id] });
          detailsList.push(...single);
        } catch {
          // leave missing — will be reported as failed below
        }
      }
    }

    const detailsById = new Map(detailsList.map((d) => [d.id, d]));

    // ── 3. Format and write notes for each recording ──────────────────────

    for (const listItem of batch) {
      const details = detailsById.get(listItem.id);
      if (!details) {
        log(`⚠ Could not fetch details for ${listItem.id}, skipping`);
        continue;
      }

      summary.recordingsProcessed++;
      const baseFilename = buildBaseFilename(details);

      // Transcript
      if (noteTypes.has("transcript")) {
        const filename = `${baseFilename}_transcript.md`;
        const content = formatTranscriptNote(details);
        const result = await writeNoteUnified(filename, content);
        const noteResult: NoteWriteResult = {
          ...result,
          recordingId: details.id,
          noteType: "transcript",
          filename,
        };
        summary.results.push(noteResult);
        if (result.status === "written") {
          summary.notesWritten++;
          log(`✓ ${filename}`);
        } else if (result.status === "skipped") {
          summary.notesSkipped++;
          log(`- ${filename} (already exists)`);
        } else {
          summary.notesFailed++;
          log(`✗ ${filename}: ${result.error}`);
        }
      }

      // AI summaries
      if (noteTypes.has("ai-summaries")) {
        const aiSummaries = extractAiSummaries(details);

        if (aiSummaries.length === 0) {
          log(`  (no AI summaries for ${details.filename || details.id})`);
        }

        for (const summary_ of aiSummaries) {
          const safeKey = summary_.key.replace(/^ai_?/i, "").replace(/_/g, "-") || "summary";
          const filename = `${baseFilename}_ai-${safeKey}.md`;
          const content = formatAiSummaryNote(details, summary_);
          const result = await writeNoteUnified(filename, content);
          const noteResult: NoteWriteResult = {
            ...result,
            recordingId: details.id,
            noteType: summary_.key,
            filename,
          };
          summary.results.push(noteResult);
          if (result.status === "written") {
            summary.notesWritten++;
            log(`✓ ${filename}`);
          } else if (result.status === "skipped") {
            summary.notesSkipped++;
            log(`- ${filename} (already exists)`);
          } else {
            summary.notesFailed++;
            log(`✗ ${filename}: ${result.error}`);
          }
        }
      }
    }

    if (i + batchSize < toProcess.length) {
      await sleep(delayMs);
    }
  }

  return summary;
}
