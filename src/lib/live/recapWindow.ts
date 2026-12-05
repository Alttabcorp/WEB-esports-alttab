export const DEFAULT_RECAP_SECS = 60;
export const RECAP_SECS_OPTIONS = [30, 60, 120] as const;

export function recapSecsFromParam(raw: string | null): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_RECAP_SECS;
  return Math.min(900, Math.max(10, Math.round(n)));
}

/**
 * Milissegundos que o resumo desta partida ainda fica na tela. Conta a partir da
 * primeira vez que apareceu; fica no localStorage para um refresh da fonte no
 * OBS não reexibir.
 */
const seenInMemory = new Map<string, number>();

export function recapRemainingMs(matchId: string, secs: number, now = Date.now()): number {
  const key = `obs-recap-seen:${matchId}`;
  let first = seenInMemory.get(key) ?? 0;
  try {
    const saved = Number(window.localStorage.getItem(key));
    if (saved > 0) first = saved;
    else window.localStorage.setItem(key, String(first || now));
  } catch {
    // sem storage: vale só a memória desta aba
  }
  if (!first) first = now;
  seenInMemory.set(key, first);
  return Math.max(0, first + secs * 1000 - now);
}
