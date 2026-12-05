"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { OverlayRecapResponse } from "@/app/api/live/overlay/recap/route";
import type { OverlayMasteryPayload } from "@/lib/live/overlayMasteryTypes";
import type { OverlayDayPayload } from "@/lib/live/overlayTypes";
import type { OverlayRecap } from "@/lib/live/recap";
import { recapRemainingMs, recapSecsFromParam } from "@/lib/live/recapWindow";
import { ObsDayScoreFace } from "./ObsDayScoreFace";
import { ObsMasteryFace } from "./ObsMasteryFace";
import { ObsRecapFace } from "./ObsRecapFace";

type CardId = "day" | "mastery" | "recap";
const ALL_CARDS: CardId[] = ["day", "mastery", "recap"];
const POLL_MS = 10_000;
const FADE_MS = 500;

function parseCards(raw: string | null): CardId[] {
  if (!raw) return ALL_CARDS;
  const picked = raw
    .split(",")
    .map((s) => s.trim())
    .filter((s): s is CardId => (ALL_CARDS as string[]).includes(s));
  return picked.length ? picked : ALL_CARDS;
}

async function getJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/**
 * Um Browser Source que alterna placar do dia, maestria e resumo da partida.
 * ?cards=day,mastery,recap · ?every=15 (s) · ?masteryId= (champ fora de partida)
 * · ?recapSecs=60 (quanto tempo o resumo fica no rodízio depois de aparecer).
 * Card sem dado no momento sai do rodízio.
 */
export function ObsRotatorOverlay({ ddragonVersion }: { ddragonVersion: string }) {
  const search = useSearchParams();
  const cards = useMemo(() => parseCards(search.get("cards")), [search]);
  const everyMs = Math.max(5, Number(search.get("every")) || 15) * 1000;
  const masteryId = Number(search.get("masteryId")) || 0;
  const recapSecs = recapSecsFromParam(search.get("recapSecs"));

  const [day, setDay] = useState<OverlayDayPayload | null>(null);
  const [mastery, setMastery] = useState<OverlayMasteryPayload | null>(null);
  const [recap, setRecap] = useState<OverlayRecap | null>(null);
  const [tick, setTick] = useState(0);
  const [visible, setVisible] = useState(true);
  const [pinned, setPinned] = useState<CardId | null>(null);
  const lastRecapId = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const poll = async () => {
      const [d, m, r] = await Promise.all([
        cards.includes("day") ? getJson<OverlayDayPayload>("/api/live/overlay") : null,
        cards.includes("mastery")
          ? getJson<OverlayMasteryPayload | { waiting: true }>("/api/live/overlay/mastery?mode=live")
          : null,
        cards.includes("recap") ? getJson<OverlayRecapResponse>("/api/live/overlay/recap") : null,
      ]);
      let masteryData = m && "championId" in m ? m : null;
      if (!masteryData && masteryId > 0 && cards.includes("mastery")) {
        const manual = await getJson<OverlayMasteryPayload>(
          `/api/live/overlay/mastery?mode=manual&championId=${masteryId}`,
        );
        masteryData = manual && "championId" in manual ? manual : null;
      }
      if (cancelled) return;
      setDay(d && "active" in d ? d : null);
      setMastery(masteryData);
      const fresh = r?.recap ?? null;
      const nextRecap =
        fresh && recapRemainingMs(fresh.matchId, recapSecs) > 0 ? fresh : null;
      setRecap(nextRecap);
      // Resumo novo pula a fila uma vez.
      if (nextRecap && nextRecap.matchId !== lastRecapId.current) {
        lastRecapId.current = nextRecap.matchId;
        setPinned("recap");
      }
    };
    void poll();
    const id = window.setInterval(() => void poll(), POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [cards, masteryId, recapSecs]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setVisible(false);
      window.setTimeout(() => {
        setPinned(null);
        setTick((t) => t + 1);
        setVisible(true);
      }, FADE_MS);
    }, everyMs);
    return () => window.clearInterval(id);
  }, [everyMs]);

  const available = cards.filter((c) =>
    c === "day" ? day != null : c === "mastery" ? mastery != null : recap != null,
  );
  const current: CardId | null =
    pinned && available.includes(pinned)
      ? pinned
      : available.length
        ? available[tick % available.length]
        : null;

  return (
    <div
      className="transition-opacity ease-out"
      style={{ opacity: visible && current ? 1 : 0, transitionDuration: `${FADE_MS}ms` }}
    >
      {current === "day" && day ? (
        <ObsDayScoreFace label={day.active.queueLabel} row={day.active} size="overlay" />
      ) : current === "mastery" && mastery ? (
        <ObsMasteryFace data={mastery} ddragonVersion={ddragonVersion} size="overlay" />
      ) : current === "recap" && recap ? (
        <ObsRecapFace data={recap} ddragonVersion={ddragonVersion} />
      ) : null}
    </div>
  );
}
