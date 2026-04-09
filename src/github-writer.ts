/**
 * Writes markdown notes to a GitHub repository using the GitHub Contents API.
 * This is the portable alternative to local file writes — works from any machine
 * as long as GITHUB_TOKEN, GITHUB_OWNER, and GITHUB_REPO are set.
 *
 * API reference: https://docs.github.com/en/rest/repos/contents#create-or-update-file-contents
 */

export type GitHubWriterConfig = {
  token: string;
  owner: string;
  repo: string;
  branch?: string; // default: "main"
};

export type GitHubWriteResult =
  | { status: "written"; path: string; url: string; sha: string }
  | { status: "skipped"; path: string; reason: "exists" }
  | { status: "error"; path: string; error: string };

type GitHubFileResponse = {
  sha: string;
  content?: string;
  encoding?: string;
  html_url?: string;
};

type GitHubApiError = Error & { status?: number };

async function githubRequest({
  token,
  method,
  url,
  body,
}: {
  token: string;
  method: string;
  url: string;
  body?: unknown;
}): Promise<unknown> {
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
      "User-Agent": "plaud-obsidian/0.1.0",
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (response.status === 404) {
    const err = new Error("Not found") as GitHubApiError;
    err.status = 404;
    throw err;
  }

  if (!response.ok) {
    let message = `GitHub API error: HTTP ${response.status}`;
    try {
      const data = (await response.json()) as { message?: string };
      if (data?.message) message = `GitHub API error: ${data.message}`;
    } catch {
      // ignore parse error
    }
    const err = new Error(message) as GitHubApiError;
    err.status = response.status;
    throw err;
  }

  // 204 No Content
  if (response.status === 204) return null;
  return response.json();
}

/**
 * Gets the current SHA of a file in the repo, or null if it doesn't exist.
 */
async function getFileSha({
  token,
  owner,
  repo,
  branch,
  path,
}: {
  token: string;
  owner: string;
  repo: string;
  branch: string;
  path: string;
}): Promise<string | null> {
  try {
    const data = (await githubRequest({
      token,
      method: "GET",
      url: `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodePath(path)}?ref=${encodeURIComponent(branch)}`,
    })) as GitHubFileResponse;
    return data?.sha ?? null;
  } catch (err: unknown) {
    if ((err as GitHubApiError).status === 404) return null;
    throw err;
  }
}

function encodePath(filePath: string): string {
  // Encode each segment separately, preserving forward slashes
  return filePath
    .split("/")
    .map((s) => encodeURIComponent(s))
    .join("/");
}

export async function writeNoteToGitHub({
  config,
  folder,
  filename,
  content,
  force = false,
}: {
  config: GitHubWriterConfig;
  folder: string;
  filename: string;
  content: string;
  force?: boolean;
}): Promise<GitHubWriteResult> {
  const { token, owner, repo, branch = "main" } = config;
  // GitHub paths use forward slashes regardless of OS
  const filePath = folder ? `${folder}/${filename}` : filename;

  try {
    const existingSha = await getFileSha({ token, owner, repo, branch, path: filePath });

    if (existingSha && !force) {
      return { status: "skipped", path: filePath, reason: "exists" };
    }

    const base64Content = Buffer.from(content, "utf8").toString("base64");
    const commitMessage = existingSha
      ? `Update ${filename}`
      : `Add ${filename}`;

    const body: Record<string, unknown> = {
      message: commitMessage,
      content: base64Content,
      branch,
    };
    if (existingSha) body["sha"] = existingSha;

    const response = (await githubRequest({
      token,
      method: "PUT",
      url: `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodePath(filePath)}`,
      body,
    })) as { content?: { sha?: string; html_url?: string } };

    const sha = response?.content?.sha ?? "";
    const url = response?.content?.html_url ?? `https://github.com/${owner}/${repo}/blob/${branch}/${filePath}`;

    return { status: "written", path: filePath, url, sha };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return { status: "error", path: filePath, error: message };
  }
}
