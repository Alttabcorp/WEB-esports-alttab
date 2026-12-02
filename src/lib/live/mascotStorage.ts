import { existsSync } from "fs";
import { mkdir, readFile, rename, rm, stat, writeFile } from "fs/promises";
import path from "path";
import { DEFAULT_MASCOT_PUBLIC } from "@/lib/live/mascotPublic";

export { DEFAULT_MASCOT_PUBLIC };
export const MAX_MASCOT_BYTES = 40 * 1024 * 1024; // 40 MB

export type MascotMeta = {
  originalName: string;
  sizeBytes: number;
  uploadedAt: string;
  /** Clips lidos do GLB no upload. */
  animations: string[];
};

function dataDir(): string {
  return (
    process.env.MASCOT_DATA_DIR?.trim() ||
    path.join(process.cwd(), "data", "mascot")
  );
}

export function mascotGlbPath(): string {
  return path.join(dataDir(), "active.glb");
}

export function mascotMetaPath(): string {
  return path.join(dataDir(), "meta.json");
}

export async function ensureMascotDir(): Promise<void> {
  await mkdir(dataDir(), { recursive: true });
}

export function hasCustomMascot(): boolean {
  return existsSync(mascotGlbPath());
}

export async function readMascotMeta(): Promise<MascotMeta | null> {
  try {
    const raw = await readFile(mascotMetaPath(), "utf8");
    return JSON.parse(raw) as MascotMeta;
  } catch {
    return null;
  }
}

/** Extrai nomes de animações do GLB (chunk JSON). */
export function parseGlbAnimationNames(buf: Buffer): string[] {
  if (buf.length < 20) return [];
  const magic = buf.toString("utf8", 0, 4);
  if (magic !== "glTF") return [];
  const jsonLen = buf.readUInt32LE(12);
  const jsonStart = 20;
  if (jsonStart + jsonLen > buf.length) return [];
  try {
    const json = JSON.parse(
      buf.slice(jsonStart, jsonStart + jsonLen).toString("utf8"),
    ) as { animations?: { name?: string }[] };
    return (json.animations ?? [])
      .map((a, i) => a.name?.trim() || `Anim_${i}`)
      .filter(Boolean);
  } catch {
    return [];
  }
}

export async function saveCustomMascot(input: {
  buffer: Buffer;
  originalName: string;
}): Promise<MascotMeta> {
  await ensureMascotDir();
  const tmp = path.join(dataDir(), `upload-${Date.now()}.glb`);
  await writeFile(tmp, input.buffer);
  await rename(tmp, mascotGlbPath());
  const animations = parseGlbAnimationNames(input.buffer);
  const meta: MascotMeta = {
    originalName: input.originalName,
    sizeBytes: input.buffer.length,
    uploadedAt: new Date().toISOString(),
    animations,
  };
  await writeFile(mascotMetaPath(), JSON.stringify(meta, null, 2), "utf8");
  return meta;
}

export async function clearCustomMascot(): Promise<void> {
  await ensureMascotDir();
  await rm(mascotGlbPath(), { force: true });
  await rm(mascotMetaPath(), { force: true });
}

export async function readCustomMascotFile(): Promise<{
  buffer: Buffer;
  mtimeMs: number;
} | null> {
  const p = mascotGlbPath();
  if (!existsSync(p)) return null;
  const [buffer, st] = await Promise.all([readFile(p), stat(p)]);
  return { buffer, mtimeMs: st.mtimeMs };
}
