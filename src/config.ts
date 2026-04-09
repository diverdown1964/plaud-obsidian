import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export type PlaudConfig = {
  authToken?: string;
};

export type ObsidianConfig = {
  vaultPath: string;
  defaultFolder: string;
};

export type GitHubConfig = {
  token: string;
  owner: string;
  repo: string;
  branch: string;
};

// ── Plaud auth config (reuses ~/.config/plaud/config.json from the plaud CLI) ──

function getPlaudConfigDir(): string {
  const xdg = process.env.XDG_CONFIG_HOME;
  return xdg && xdg.trim() ? xdg : path.join(os.homedir(), ".config");
}

function getPlaudConfigPath(): string {
  return path.join(getPlaudConfigDir(), "plaud", "config.json");
}

export async function readConfig(): Promise<PlaudConfig> {
  try {
    const raw = await fs.readFile(getPlaudConfigPath(), "utf8");
    const parsed = JSON.parse(raw) as unknown;
    return typeof parsed === "object" && parsed !== null ? (parsed as PlaudConfig) : {};
  } catch {
    return {};
  }
}

// ── Obsidian config (from env vars with sensible defaults) ──

export function readObsidianConfig(): ObsidianConfig {
  const vaultPath =
    process.env.OBSIDIAN_VAULT_PATH ||
    path.join(os.homedir(), "ObsidianVault");

  const defaultFolder =
    process.env.OBSIDIAN_TARGET_FOLDER || "Plaud Recordings";

  return { vaultPath, defaultFolder };
}

// ── GitHub config (for portable cloud-based vault sync) ──

export function readGitHubConfig(): GitHubConfig | null {
  const token = process.env.GITHUB_TOKEN ?? "";
  const owner = process.env.GITHUB_OWNER ?? "";
  const repo = process.env.GITHUB_REPO ?? "";
  const branch = process.env.GITHUB_BRANCH ?? "main";

  if (!token || !owner || !repo) return null;
  return { token, owner, repo, branch };
}

export function requireGitHubConfig(): GitHubConfig {
  const cfg = readGitHubConfig();
  if (!cfg) {
    throw new Error(
      "GitHub target requires GITHUB_TOKEN, GITHUB_OWNER, and GITHUB_REPO environment variables to be set.",
    );
  }
  return cfg;
}
