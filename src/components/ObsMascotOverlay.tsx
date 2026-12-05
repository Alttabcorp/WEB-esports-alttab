"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { LiveClientSnapshot } from "@/lib/live/clientData";
import { parseMascotAnim } from "@/lib/live/mascotAnims";
import { DEFAULT_MASCOT_PUBLIC } from "@/lib/live/mascotPublic";
import {
  eventKey,
  myEventNames,
  reactionFor,
  type MascotReaction,
} from "@/lib/live/mascotReact";
import { ObsMascotScene } from "./ObsMascotScene";

const EVENT_POLL_MS = 2_000;

/**
 * Overlay full-viewport. ?anim=… é a animação base; reage a abate, morte,
 * multikill, ace e fim de jogo (desliga com ?react=0).
 */
export function ObsMascotOverlay() {
  const search = useSearchParams();
  const baseAnim = parseMascotAnim(search.get("anim"));
  const reactEnabled = search.get("react") !== "0";
  const [modelUrl, setModelUrl] = useState(DEFAULT_MASCOT_PUBLIC);
  const [reaction, setReaction] = useState<MascotReaction | null>(null);
  const seen = useRef<Set<string> | null>(null);

  const refreshModel = useCallback(async () => {
    try {
      const res = await fetch("/api/live/mascot", { cache: "no-store" });
      const json = (await res.json()) as { modelUrl?: string };
      if (res.ok && json.modelUrl) setModelUrl(json.modelUrl);
    } catch {
      // mantém default
    }
  }, []);

  useEffect(() => {
    void refreshModel();
    const id = window.setInterval(() => void refreshModel(), 15_000);
    return () => window.clearInterval(id);
  }, [refreshModel]);

  useEffect(() => {
    if (!reactEnabled) return;
    const poll = async () => {
      try {
        const res = await fetch("/api/live/client", { cache: "no-store" });
        const json = (await res.json()) as { snapshot?: LiveClientSnapshot | null };
        const snap = json.snapshot ?? null;
        if (!snap || snap.phase !== "inGame") {
          seen.current = null;
          return;
        }
        const events = snap.recentEvents ?? [];
        // Primeira leitura (ou partida nova): só memoriza, não comemora o passado.
        if (!seen.current) {
          seen.current = new Set(events.map(eventKey));
          return;
        }
        const known = seen.current;
        const fresh = events.filter((e) => !known.has(eventKey(e)));
        for (const e of fresh) known.add(eventKey(e));
        const myTeam = snap.players.find((p) => p.isMe)?.team ?? null;
        const next = reactionFor(fresh, myEventNames(snap), myTeam);
        if (next) {
          setReaction((cur) => (cur && cur.priority > next.priority ? cur : next));
        }
      } catch {
        // sem conexão — tenta no próximo ciclo
      }
    };
    void poll();
    const id = window.setInterval(() => void poll(), EVENT_POLL_MS);
    return () => window.clearInterval(id);
  }, [reactEnabled]);

  useEffect(() => {
    if (!reaction) return;
    const id = window.setTimeout(() => setReaction(null), reaction.ms);
    return () => window.clearTimeout(id);
  }, [reaction]);

  return (
    <div className="obs-overlay-shell h-dvh w-dvw overflow-hidden">
      <ObsMascotScene
        key={modelUrl}
        anim={reaction?.anim ?? baseAnim}
        modelUrl={modelUrl}
        heightClass="h-full w-full"
      />
    </div>
  );
}
