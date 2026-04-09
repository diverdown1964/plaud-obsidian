import { readConfig } from "./config.js";

const BASE_URL = "https://api.plaud.ai";

type PlaudApiError = Error & { status?: number; data?: unknown };

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function cleanToken(token: string): string {
  return String(token || "")
    .trim()
    .replace(/^bearer\s+/i, "");
}

export async function resolveAuthToken(): Promise<string> {
  if (process.env.PLAUD_AUTH_TOKEN) return cleanToken(process.env.PLAUD_AUTH_TOKEN);
  const config = await readConfig();
  if (config?.authToken) return cleanToken(config.authToken);
  return "";
}

async function readJsonOrThrow(response: Response): Promise<unknown> {
  let data: unknown;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (response.ok) return data;

  const d = data as Record<string, unknown> | null;
  const detail = (d && typeof d === "object" && (d["detail"] || d["msg"] || d["message"])) || "";
  const message = detail ? String(detail) : `HTTP ${response.status} ${response.statusText}`;
  const error = new Error(message) as PlaudApiError;
  error.status = response.status;
  error.data = data;
  throw error;
}

export async function plaudRequest({
  token,
  endpoint,
  method = "GET",
  body,
  timeoutMs = 30_000,
  retries = 4,
}: {
  token: string;
  endpoint: string;
  method?: string;
  body?: unknown;
  timeoutMs?: number;
  retries?: number;
}): Promise<unknown> {
  const url = `${BASE_URL}${endpoint}`;
  const headers: Record<string, string> = {
    accept: "application/json, text/plain, */*",
    "accept-language": "en-US,en;q=0.9",
    "app-platform": "web",
    authorization: `bearer ${cleanToken(token)}`,
    "content-type": "application/json",
    dnt: "1",
    "edit-from": "web",
    origin: "https://app.plaud.ai",
    referer: "https://app.plaud.ai/",
  };

  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
      return await readJsonOrThrow(response);
    } catch (error: unknown) {
      const err = error as PlaudApiError & { name?: string };
      const isLast = attempt === retries;
      const status = err?.status;
      const transient =
        err?.name === "AbortError" ||
        status === 429 ||
        (typeof status === "number" && status >= 500);
      if (isLast || !transient) throw error;
      const backoffMs = Math.min(10_000, 500 * 2 ** attempt);
      await sleep(backoffMs);
    } finally {
      clearTimeout(timeout);
    }
  }

  throw new Error("Request failed");
}

export async function getMe({ token }: { token: string }): Promise<unknown> {
  return await plaudRequest({ token, endpoint: "/user/me", timeoutMs: 15_000, retries: 1 });
}

function parseFileListResponse(listResponse: unknown): RecordingListItem[] {
  if (!listResponse || typeof listResponse !== "object") return [];
  const res = listResponse as Record<string, unknown>;

  if (res["detail"] && String(res["detail"]).toLowerCase().includes("token")) {
    throw new Error("Auth token expired/invalid. Re-run `plaud auth login`.");
  }

  if (res["status"] !== undefined && res["status"] !== 0) {
    throw new Error(String(res["msg"] || res["message"] || "API error"));
  }

  const candidates = [
    res["data_file_list"],
    res["files"],
    res["data"],
    res["dataFileList"],
    res["list"],
    res["file_list"],
    res["items"],
    res["records"],
  ];

  for (const c of candidates) {
    if (Array.isArray(c)) return c as RecordingListItem[];
  }

  return [];
}

export type RecordingListItem = {
  id: string;
  filename?: string;
  name?: string;
  start_time?: string | number;
  edit_time?: string | number;
  duration?: number;
  duration_ms?: number;
  audio_duration?: number;
  audio_duration_ms?: number;
  [key: string]: unknown;
};

export type RecordingDetails = {
  id: string;
  filename?: string;
  start_time?: string | number;
  edit_time?: string | number;
  timezone?: number;
  duration?: number;
  duration_ms?: number;
  audio_duration?: number;
  audio_duration_ms?: number;
  trans_result?: TranscriptSegment[];
  ai_content?: string;
  extra_data?: {
    tranConfig?: {
      language?: string;
      diarization?: boolean;
      llm?: string;
      type?: string;
      type_type?: string;
    };
    aiContentHeader?: {
      used_template?: { template_id?: string; template_type?: string };
      usedTemplate?: { template_id?: string; template_type?: string };
      language_code?: string;
      languageCode?: string;
    };
  };
  [key: string]: unknown;
};

export type TranscriptSegment = {
  start_time?: number;
  speaker?: string;
  original_speaker?: string;
  content?: string;
};

export async function listRecordings({
  token,
  includeTrash = false,
  sortBy = "start_time",
  isDesc = true,
  pageSize = 200,
  max = Infinity,
}: {
  token: string;
  includeTrash?: boolean;
  sortBy?: string;
  isDesc?: boolean;
  pageSize?: number;
  max?: number;
}): Promise<RecordingListItem[]> {
  const isTrash = includeTrash ? 2 : 0;
  const recordings: RecordingListItem[] = [];
  let skip = 0;

  while (recordings.length < max) {
    const limit = Math.min(pageSize, max - recordings.length);
    const res = await plaudRequest({
      token,
      endpoint: `/file/simple/web?skip=${skip}&limit=${limit}&is_trash=${isTrash}&sort_by=${encodeURIComponent(
        String(sortBy || "start_time"),
      )}&is_desc=${isDesc ? "true" : "false"}`,
    });
    const batch = parseFileListResponse(res);
    if (batch.length === 0) break;
    recordings.push(...batch);
    skip += batch.length;
    if (batch.length < limit) break;
  }

  return recordings;
}

export async function getRecordingDetailsBatch({
  token,
  ids,
}: {
  token: string;
  ids: string[];
}): Promise<RecordingDetails[]> {
  if (!Array.isArray(ids) || ids.length === 0) return [];
  const res = await plaudRequest({
    token,
    endpoint: "/file/list?support_mul_summ=true",
    method: "POST",
    body: ids,
  }) as Record<string, unknown>;

  if (res?.["status"] === 0 && Array.isArray(res?.["data_file_list"])) {
    return res["data_file_list"] as RecordingDetails[];
  }
  return [];
}
