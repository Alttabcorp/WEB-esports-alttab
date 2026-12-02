/** Clips comuns do Ornn (e fallbacks amigáveis). */
export const MASCOT_ANIM_OPTIONS = [
  { id: "DanceLoop", label: "Dança (loop)" },
  { id: "Idle1_Base", label: "Idle 1" },
  { id: "Idle2_Base", label: "Idle 2" },
  { id: "Joke", label: "Piada" },
  { id: "Laugh", label: "Risada" },
  { id: "Taunt", label: "Provocação" },
  { id: "Forge", label: "Forja" },
] as const;

export type MascotAnimId = string;

export const DEFAULT_MASCOT_ANIM = "DanceLoop";

export function parseMascotAnim(raw: string | null): MascotAnimId {
  const v = (raw ?? "").trim();
  return v || DEFAULT_MASCOT_ANIM;
}

export function labelForAnim(id: string): string {
  const known = MASCOT_ANIM_OPTIONS.find((o) => o.id === id);
  return known?.label ?? id;
}
