import type { RecordingDetails, TranscriptSegment } from "./plaud-api.js";

// ── Filename utilities ────────────────────────────────────────────────────────

export function sanitizeFilename(filename: unknown): string {
  return String(filename || "untitled")
    .replace(/[<>:"/\\|?*,]/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 180);
}

function formatDate(timestamp: unknown): string {
  if (!timestamp) return "";
  const date = new Date(timestamp as string | number);
  if (Number.isNaN(date.getTime())) return "";
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatIso(timestamp: unknown): string {
  if (!timestamp) return "";
  const date = new Date(timestamp as string | number);
  if (Number.isNaN(date.getTime())) return "";
  return date.toISOString();
}

export function buildBaseFilename(details: RecordingDetails): string {
  const timestamp = details.start_time || details.edit_time;
  const datePrefix = formatDate(timestamp); // "2026-04-07"
  const sanitized = sanitizeFilename(details.filename || details.id || "untitled");

  if (!datePrefix) return sanitized;

  // Title already has full YYYY-MM-DD — use as-is
  if (sanitized.startsWith(datePrefix)) return sanitized;

  // Title starts with MM-DD (e.g. "04-07-Weekly-Meeting…") — replace with full date
  const monthDay = datePrefix.slice(5); // "04-07"
  if (sanitized.startsWith(monthDay)) {
    return `${datePrefix}-${sanitized.slice(monthDay.length).replace(/^-/, "")}`;
  }

  return `${datePrefix}-${sanitized}`;
}

// ── Duration formatting ───────────────────────────────────────────────────────

function getDurationMs(details: RecordingDetails): number | null {
  const v =
    details.duration_ms ??
    details.duration ??
    details.audio_duration_ms ??
    details.audio_duration ??
    null;
  return typeof v === "number" ? v : null;
}

function formatDuration(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function formatTimestamp(milliseconds: unknown): string {
  const totalSeconds = Math.floor(Number(milliseconds || 0) / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

// ── Speaker extraction ────────────────────────────────────────────────────────

function extractSpeakers(details: RecordingDetails): string[] {
  const segments = details.trans_result;
  if (!Array.isArray(segments)) return [];
  const seen = new Set<string>();
  for (const seg of segments) {
    const label = seg.speaker || seg.original_speaker;
    if (label) seen.add(String(label));
  }
  return Array.from(seen);
}

// ── AI summary field discovery ────────────────────────────────────────────────

export type AiSummaryEntry = {
  key: string;       // raw field name, e.g. "ai_content", "ai_meeting_notes"
  label: string;     // human-readable label, e.g. "AI Summary", "Meeting Notes"
  content: string;
};

function aiFieldLabel(key: string): string {
  return key
    .replace(/^ai_?/i, "")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim() || "AI Summary";
}

/**
 * The Plaud API (with support_mul_summ=true) stores summaries as a JSON-encoded
 * array of objects shaped like:
 *   [{ ai_content: "## Meeting Notes\n...", header: "Meeting Notes",
 *      summ_type: "meeting_notes", category: "...", ... }]
 *
 * Each element in the array is a separate summary type (Meeting Notes, Action
 * Items, Key Points, etc.).  This function expands them into distinct entries so
 * each summary type becomes its own Obsidian note.
 *
 * Plain markdown strings (not JSON) are returned as a single entry.
 */
function expandAiField(fieldKey: string, raw: string): AiSummaryEntry[] {
  const trimmed = raw.trim();
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      const arr = Array.isArray(parsed) ? parsed : [parsed];
      const expanded: AiSummaryEntry[] = [];
      for (let i = 0; i < arr.length; i++) {
        const item = arr[i];
        if (!item || typeof item !== "object") continue;
        const obj = item as Record<string, unknown>;

        // The actual markdown lives under "ai_content" within each array element
        const content = typeof obj["ai_content"] === "string" ? obj["ai_content"].trim() : "";
        if (!content) continue;

        // Use header as the human-readable label; fall back to summ_type or generic
        const rawLabel =
          (typeof obj["header"] === "string" && obj["header"].trim()) ||
          (typeof obj["summ_type"] === "string" && obj["summ_type"].trim()) ||
          (typeof obj["category"] === "string" && obj["category"].trim()) ||
          "";

        // Build a stable slug key: prefer summ_type over header
        const slug =
          (typeof obj["summ_type"] === "string" && obj["summ_type"].trim()) ||
          (typeof obj["category"] === "string" && obj["category"].trim()) ||
          (rawLabel ? rawLabel.toLowerCase().replace(/\s+/g, "_") : null) ||
          `summary_${i}`;
        const entryKey = `ai_${slug}`;

        const label = rawLabel
          ? rawLabel.replace(/\b\w/g, (c) => c.toUpperCase())
          : aiFieldLabel(entryKey);

        expanded.push({ key: entryKey, label, content });
      }
      if (expanded.length > 0) return expanded;
    } catch {
      // not valid JSON — fall through to plain-text path
    }
  }
  return [{ key: fieldKey, label: aiFieldLabel(fieldKey), content: trimmed }];
}

export function extractAiSummaries(details: RecordingDetails): AiSummaryEntry[] {
  const seen = new Set<string>();
  const allEntries: AiSummaryEntry[] = [];

  // Collect and expand all top-level fields that look like AI summaries.
  // The API is called with support_mul_summ=true so multiple fields may appear.
  for (const [key, value] of Object.entries(details)) {
    if (
      (key.startsWith("ai_") || key === "ai_content") &&
      typeof value === "string" &&
      value.trim().length > 0
    ) {
      for (const entry of expandAiField(key, value)) {
        if (!seen.has(entry.key)) {
          seen.add(entry.key);
          allEntries.push(entry);
        }
      }
    }
  }

  // Put ai_content first if present, then preserve insertion order
  const primary = allEntries.find((e) => e.key === "ai_content");
  const rest = allEntries.filter((e) => e.key !== "ai_content");
  return primary ? [primary, ...rest] : allEntries;
}

// ── YAML frontmatter ─────────────────────────────────────────────────────────

function yamlString(value: string): string {
  // Quote if it contains special chars; otherwise bare string is fine
  if (/[:#\[\]{}&*!|>'"%@`,]/.test(value) || value.includes("\n")) {
    return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  }
  return value;
}

function yamlStringList(items: string[]): string {
  if (items.length === 0) return "[]";
  return `[${items.map((s) => yamlString(s)).join(", ")}]`;
}

type FrontmatterData = {
  details: RecordingDetails;
  noteType: string; // e.g. "transcript", "ai-summary", "meeting-notes"
  aiLabel?: string;
};

function buildFrontmatter({ details, noteType, aiLabel }: FrontmatterData): string {
  const timestamp = details.start_time || details.edit_time;
  const isoDate = timestamp ? formatIso(timestamp) : "";
  const dateOnly = timestamp ? formatDate(timestamp) : "";
  const durationMs = getDurationMs(details);
  const speakers = extractSpeakers(details);
  const title = String(details.filename || details.id || "Untitled Recording");
  const displayType = aiLabel ?? noteType;

  const lines = [
    "---",
    `title: ${yamlString(title)}`,
    `note_type: ${yamlString(displayType)}`,
    `recording_id: ${yamlString(String(details.id || ""))}`,
  ];

  if (dateOnly) lines.push(`date: ${dateOnly}`);
  if (isoDate) lines.push(`recorded_at: ${isoDate}`);
  if (durationMs !== null) lines.push(`duration: ${yamlString(formatDuration(durationMs))}`);
  if (speakers.length > 0) lines.push(`speakers: ${yamlStringList(speakers)}`);
  lines.push(`source: plaud`);
  lines.push("---");

  return lines.join("\n");
}

// ── Note formatters ──────────────────────────────────────────────────────────

export function formatTranscriptNote(details: RecordingDetails): string {
  const frontmatter = buildFrontmatter({ details, noteType: "transcript" });
  const title = String(details.filename || details.id || "Untitled Recording");
  const segments: TranscriptSegment[] = Array.isArray(details.trans_result)
    ? details.trans_result
    : [];

  const body =
    segments.length > 0
      ? segments
          .map((seg) => {
            const time = formatTimestamp(seg.start_time);
            const speaker = seg.speaker || seg.original_speaker || "Speaker";
            const content = seg.content || "";
            return `[${time}] **${speaker}**: ${content}`;
          })
          .join("\n\n")
      : "_No transcript available._";

  return [frontmatter, "", `# ${title}`, "", body, ""].join("\n");
}

export function formatAiSummaryNote(
  details: RecordingDetails,
  summary: AiSummaryEntry,
): string {
  const frontmatter = buildFrontmatter({
    details,
    noteType: "ai-summary",
    aiLabel: summary.label,
  });
  const title = String(details.filename || details.id || "Untitled Recording");

  return [frontmatter, "", `# ${title} — ${summary.label}`, "", summary.content, ""].join("\n");
}
