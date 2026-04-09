#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Command } from "commander";
import { createRequire } from "node:module";
import { resolveAuthToken } from "./plaud-api.js";
import { readObsidianConfig, readGitHubConfig } from "./config.js";
import { syncRecordings } from "./sync.js";

// ── Load .env file from project root if present ───────────────────────────────
(function loadDotEnv() {
  try {
    const dir = path.dirname(fileURLToPath(import.meta.url));
    const envPath = path.join(dir, "..", ".env");
    if (!fs.existsSync(envPath)) return;
    const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq < 1) continue;
      const key = trimmed.slice(0, eq).trim();
      const raw = trimmed.slice(eq + 1).trim();
      // Strip surrounding quotes if present
      const value = raw.replace(/^(['"])(.*)\1$/, "$2");
      if (key && !(key in process.env)) {
        process.env[key] = value;
      }
    }
  } catch {
    // silently ignore — .env is optional
  }
})();

function getVersion(): string {
  try {
    const require = createRequire(import.meta.url);
    const pkg = require("../package.json") as { version?: unknown };
    return typeof pkg?.version === "string" ? pkg.version : "0.0.0";
  } catch {
    return "0.0.0";
  }
}

function splitCsv(value: string): string[] {
  return value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function printJson(obj: unknown): void {
  console.log(JSON.stringify(obj, null, 2));
}

const program = new Command();
program
  .name("plaud-obsidian")
  .description("Sync Plaud recordings (transcripts, AI summaries) to an Obsidian vault")
  .version(getVersion());

// ── sync ─────────────────────────────────────────────────────────────────────

program
  .command("sync")
  .description("Fetch recordings from Plaud and write notes to your Obsidian vault")
  .option("--id <ids>", "Comma-separated recording IDs to sync")
  .option("--last <duration>", "Sync recordings from the last N days/weeks/months (e.g. 7d, 2w, 1m)")
  .option("--since <iso>", "Sync recordings on or after this ISO date (e.g. 2026-01-01)")
  .option("--until <iso>", "Sync recordings on or before this ISO date")
  .option("--vault <path>", "Obsidian vault path (overrides OBSIDIAN_VAULT_PATH env var)")
  .option("--folder <name>", "Target folder inside the vault (default: Plaud Recordings)")
  .option(
    "--types <list>",
    'Comma-separated note types to generate: transcript, ai-summaries (default: "transcript,ai-summaries")',
    "transcript,ai-summaries",
  )
  .option("--force", "Overwrite existing notes", false)
  .option("--batch-size <n>", "Number of recordings to fetch per API request", (v) => Number(v), 10)
  .option("--delay-ms <n>", "Delay between API batches in ms", (v) => Number(v), 300)
  .option(
    "--target <target>",
    'Where to write notes: "local" (default) or "github" (requires GITHUB_TOKEN, GITHUB_OWNER, GITHUB_REPO env vars)',
    "local",
  )
  .option("--json", "Print JSON summary to stdout (progress goes to stderr)", false)
  .action(
    async (opts: {
      id?: string;
      last?: string;
      since?: string;
      until?: string;
      vault?: string;
      folder?: string;
      types: string;
      force: boolean;
      batchSize: number;
      delayMs: number;
      target: string;
      json: boolean;
    }) => {
      const token = await resolveAuthToken();
      if (!token) {
        const msg = "No Plaud auth token. Run `plaud auth login` (from the plaud CLI) first.";
        if (opts.json) {
          printJson({ ok: false, error: { code: "AUTH_MISSING", message: msg, retryable: false } });
        } else {
          process.stderr.write(`[plaud-obsidian] Error: ${msg}\n`);
        }
        process.exitCode = 2;
        return;
      }

      const obsidianCfg = readObsidianConfig();
      const vaultPath = opts.vault ?? obsidianCfg.vaultPath;
      const folder = opts.folder ?? obsidianCfg.defaultFolder;
      const ids = opts.id ? splitCsv(opts.id) : undefined;
      const isGitHub = opts.target === "github";

      let githubCfg;
      if (isGitHub) {
        githubCfg = readGitHubConfig();
        if (!githubCfg) {
          const msg = "--target github requires GITHUB_TOKEN, GITHUB_OWNER, and GITHUB_REPO environment variables.";
          if (opts.json) {
            printJson({ ok: false, error: { code: "CONFIG_MISSING", message: msg, retryable: false } });
          } else {
            process.stderr.write(`[plaud-obsidian] Error: ${msg}\n`);
          }
          process.exitCode = 2;
          return;
        }
      }

      const log = (msg: string) => process.stderr.write(`[plaud-obsidian] ${msg}\n`);

      if (!opts.json) {
        if (isGitHub) {
          log(`Target: github (${githubCfg!.owner}/${githubCfg!.repo}@${githubCfg!.branch})`);
        } else {
          log(`Target: local`);
          log(`Vault: ${vaultPath}`);
        }
        log(`Folder: ${folder}`);
        log(`Types: ${opts.types}`);
      }

      try {
        const summary = await syncRecordings({
          token,
          vaultPath,
          folder,
          ids,
          last: opts.last,
          since: opts.since,
          until: opts.until,
          types: opts.types,
          force: opts.force,
          batchSize: opts.batchSize,
          delayMs: opts.delayMs,
          target: isGitHub ? "github" : "local",
          github: githubCfg,
          onProgress: opts.json ? undefined : log,
        });

        if (opts.json) {
          printJson({ ok: true, data: summary });
        } else {
          log(
            `Done. Written: ${summary.notesWritten}, Skipped: ${summary.notesSkipped}, Failed: ${summary.notesFailed}`,
          );
        }
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        if (opts.json) {
          printJson({ ok: false, error: { code: "UNKNOWN", message, retryable: false } });
        } else {
          log(`Error: ${message}`);
        }
        process.exitCode = 1;
      }
    },
  );

// ── config ───────────────────────────────────────────────────────────────────

program
  .command("config")
  .description("Show resolved configuration (vault path, default folder, auth status)")
  .option("--json", "Print JSON")
  .action(async (opts: { json?: boolean }) => {
    const token = await resolveAuthToken();
    const obsidianCfg = readObsidianConfig();
    const githubCfg = readGitHubConfig();
    const data = {
      vaultPath: obsidianCfg.vaultPath,
      defaultFolder: obsidianCfg.defaultFolder,
      authToken: token ? `${token.slice(0, 6)}…${token.slice(-4)}` : null,
      hasToken: !!token,
      tokenSource: process.env.PLAUD_AUTH_TOKEN
        ? "env:PLAUD_AUTH_TOKEN"
        : token
          ? "~/.config/plaud/config.json"
          : null,
      github: githubCfg
        ? { owner: githubCfg.owner, repo: githubCfg.repo, branch: githubCfg.branch, hasToken: true }
        : null,
    };

    if (opts.json) {
      printJson({ ok: true, data });
    } else {
      console.log(`Vault path:      ${data.vaultPath}`);
      console.log(`Default folder:  ${data.defaultFolder}`);
      console.log(`Auth token:      ${data.authToken ?? "(none — run plaud auth login)"}`);
      if (githubCfg) {
        console.log(`GitHub target:   ${githubCfg.owner}/${githubCfg.repo}@${githubCfg.branch}`);
      } else {
        console.log(`GitHub target:   (not configured — set GITHUB_TOKEN, GITHUB_OWNER, GITHUB_REPO)`);
      }
    }
  });

program.parseAsync(process.argv).catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(`[plaud-obsidian] Fatal: ${message}\n`);
  process.exitCode = 1;
});
