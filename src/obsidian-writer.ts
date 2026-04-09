import fs from "node:fs/promises";
import path from "node:path";

export type WriteNoteOptions = {
  vaultPath: string;
  folder: string;
  filename: string;
  content: string;
  force?: boolean;
};

export type WriteNoteResult =
  | { status: "written"; path: string }
  | { status: "skipped"; path: string; reason: "exists" }
  | { status: "error"; path: string; error: string };

async function ensureDir(dir: string): Promise<void> {
  await fs.mkdir(dir, { recursive: true });
}

async function fileExists(p: string): Promise<boolean> {
  try {
    await fs.stat(p);
    return true;
  } catch {
    return false;
  }
}

export async function writeNote({
  vaultPath,
  folder,
  filename,
  content,
  force = false,
}: WriteNoteOptions): Promise<WriteNoteResult> {
  const targetDir = path.join(vaultPath, folder);
  const targetPath = path.join(targetDir, filename);

  try {
    await ensureDir(targetDir);

    if (!force && (await fileExists(targetPath))) {
      return { status: "skipped", path: targetPath, reason: "exists" };
    }

    await fs.writeFile(targetPath, content, "utf8");
    return { status: "written", path: targetPath };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return { status: "error", path: targetPath, error: message };
  }
}

export async function noteExists({
  vaultPath,
  folder,
  filename,
}: {
  vaultPath: string;
  folder: string;
  filename: string;
}): Promise<boolean> {
  const targetPath = path.join(vaultPath, folder, filename);
  return fileExists(targetPath);
}
