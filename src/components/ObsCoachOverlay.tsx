"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { LiveClientSnapshot } from "@/lib/live/clientData";
import { buildInGameDecision } from "@/lib/live/lcdSignals";

type LiveGamePayload = {
  inGame: boolean;
  me: { championId: number } | null;
  enemyLaner: { championId: number } | null;
};

/**
 * Overlay leve para 2º monitor / Browser Source.
 * Só decisão + glance — sem nav/shell.
 */
export function ObsCoachOverlay({
  platform,
  puuid,
}: {
  platform: string;
  puuid: string;
}) {
  const [lcd, setLcd] = useState<LiveClientSnapshot | null>(null);
  const [live, setLive] = useState<LiveGamePayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [clientRes, gameRes] = await Promise.all([
        fetch(`/api/live/client?puuid=${encodeURIComponent(puuid)}`, {
          cache: "no-store",
        }),
        fetch(
          `/api/live/game?region=${encodeURIComponent(platform)}&puuid=${encodeURIComponent(puuid)}`,
          { cache: "no-store" },
        ),
      ]);
      const clientJson = (await clientRes.json()) as {
        snapshot?: LiveClientSnapshot | null;
        error?: string;
      };
      const gameJson = (await gameRes.json()) as LiveGamePayload & {
        error?: string;
      };
      if (!clientRes.ok && !gameRes.ok) {
        setError(clientJson.error ?? gameJson.error ?? "Falha");
        return;
      }
      setError(null);
      setLcd(clientJson.snapshot ?? null);
      if (gameRes.ok) setLive(gameJson);
    } catch {
      setError("Sem conexão");
    }
  }, [platform, puuid]);

  useEffect(() => {
    void refresh();
    const id = window.setInterval(() => void refresh(), 4_000);
    return () => window.clearInterval(id);
  }, [refresh]);

  const decision = useMemo(
    () => buildInGameDecision(lcd, {}),
    [lcd],
  );

  const phase = lcd?.phase ?? (live?.inGame ? "inGame" : "idle");
  const me = lcd?.me;

  if (error && !lcd && !live) {
    return (
      <div className="obs-coach p-4 text-base font-semibold text-rose-200">
        {error}
      </div>
    );
  }

  return (
    <div className="obs-coach max-w-md space-y-3 p-4 text-white">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-white/55">
          Persua · Coach
        </p>
        <p className="text-[11px] tabular text-white/45">
          {phase === "inGame"
            ? "In-game"
            : phase === "draft"
              ? "Draft"
              : phase === "loading"
                ? "Loading"
                : "Fora de partida"}
        </p>
      </div>

      {me ? (
        <p className="text-sm text-white/80">
          {me.championName} · {me.kills}/{me.deaths}/{me.assists}
          {me.currentGold != null ? (
            <span className="text-white/50">
              {" "}
              · {Math.round(me.currentGold).toLocaleString("pt-BR")}g
            </span>
          ) : null}
        </p>
      ) : (
        <p className="text-sm text-white/50">
          Bridge offline ou sem snapshot — abra o coach completo.
        </p>
      )}

      {live?.enemyLaner ? (
        <p className="text-xs text-white/55">
          Laner (auto): champ #{live.enemyLaner.championId}
        </p>
      ) : null}

      {decision ? (
        <div className="rounded-lg bg-black/55 px-3 py-3 ring-1 ring-white/15 backdrop-blur-sm">
          <p className="text-lg font-semibold leading-tight text-white">
            {decision.verb}
          </p>
          <p className="mt-1 text-sm text-white/70">{decision.detail}</p>
        </div>
      ) : (
        <p className="text-sm text-white/45">Sem decisão ativa.</p>
      )}
    </div>
  );
}
