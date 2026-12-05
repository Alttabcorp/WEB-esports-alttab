"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  itemIconUrl,
  resolveChampionKey,
  type ItemCatalogEntry,
  type RuneCatalog,
} from "@/lib/ddragon";
import { pct } from "@/lib/format";
import type { AdaptTips } from "@/lib/live/coach";
import type { LiveClientSnapshot, LivePhase } from "@/lib/live/clientData";
import type { LiveGamePayload } from "@/lib/live/coach";
import type { SavedChampionBuildView } from "@/lib/db/persist";
import {
  resolveDynamicBuild,
  sampleLabel,
  savedBuildToCandidate,
  toBuildCandidate,
} from "@/lib/live/dynamicBuild";
import {
  bestDefensiveBuys,
  combineThreats,
  ehpGainFromStats,
  enemyThreat,
  evaluateDefense,
} from "@/lib/live/defenseValue";
import { planPurchase } from "@/lib/live/buyNow";
import { playStyleFromItems, situationalItems } from "@/lib/live/situational";
import { guessLanerFromTags } from "@/lib/live/guessLanerTags";
import { adaptBuildOrder } from "@/lib/live/itemAdapt";
import { historyBuild, MIN_HISTORY_GAMES, type ItemGame } from "@/lib/live/itemPath";
import type { CommunityBuildResponse } from "@/app/api/live/community-build/route";
import {
  buildGoldGlance,
  buildInGameDecision,
} from "@/lib/live/lcdSignals";
import type { SessionAdvice } from "@/lib/live/sessionAdvice";
import type { DraftRecommendation } from "@/lib/stats/draft";
import { evaluateDodgeAdvice } from "@/lib/stats/dodgeEv";
import { ROLE_LABELS, type RoleKey } from "@/lib/stats/roles";
import { toDecisionFromSessionAdvice } from "@/lib/alerts/decision";
import { ChampionIcon } from "./ChampionIcon";
import { ConfidenceBadge } from "./ConfidenceBadge";
import { DecisionCard } from "./DecisionCard";
import { ItemAdherence } from "./ItemAdherence";
import { RunePageIcons } from "./RunePageIcons";
import { SessionAdviceAlert } from "./SessionAdviceAlert";
import { StaleLpHint } from "./StaleLpHint";
import { Button, EmptyState, Stat } from "@/components/ui";

type Props = {
  platform: string;
  puuid: string;
  riotId: string;
  queue: string;
  matchCount: number;
  preferredRole: RoleKey;
  ddragonVersion: string;
  idToKey: Record<number, string>;
  keyToId: Record<string, number>;
  runeCatalog: RuneCatalog;
  /** Catálogo DDragon (tags) para reordenação leve de itens. */
  itemCatalog?: ItemCatalogEntry[];
  /** Tags por championId (Fighter/Mage/…) para auto-laner. */
  championTags?: Record<number, string[]>;
  /** Fração física 0–1 do dano por championId (DDragon info) — prior sem itens. */
  championPhysical?: Record<number, number>;
  draftHref: string;
  prepHref?: string;
  timingHref?: string;
};

type UiPhase = LivePhase | "postGame";

const PHASES: { id: UiPhase; label: string }[] = [
  { id: "idle", label: "Fila" },
  { id: "draft", label: "Seleção" },
  { id: "loading", label: "Loading" },
  { id: "inGame", label: "Partida" },
  { id: "postGame", label: "Pós" },
];

function boardSignature(snap: LiveClientSnapshot | null): string {
  const d = snap?.draft;
  if (!d) return "";
  return [
    d.myChampionId ?? 0,
    d.myPosition ?? "",
    d.allies.map((a) => a.championId).join(","),
    d.enemies.map((e) => e.championId).join(","),
    d.bans.join(","),
  ].join("|");
}

function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function phaseHeadline(phase: UiPhase): string {
  switch (phase) {
    case "draft":
      return "Seleção";
    case "loading":
      return "Carregando";
    case "inGame":
      return "Em partida";
    case "postGame":
      return "Pós-partida";
    default:
      return "Aguardando";
  }
}

function lanerOverrideStorageKey(
  puuid: string,
  gameId: number | string | null | undefined,
): string {
  return `lol:laner-override:${puuid}:${gameId ?? "nogame"}`;
}

function formatSigned(n: number): string {
  const rounded = Math.round(n);
  return rounded > 0 ? `+${rounded}` : String(rounded);
}

function LobbyScoutPanel({
  lobby,
  ddragonVersion,
  idToKey,
  keyToId,
}: {
  lobby: NonNullable<LiveGamePayload["lobby"]>;
  ddragonVersion: string;
  idToKey: Record<number, string>;
  keyToId: Record<string, number>;
}) {
  return (
    <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="data-label">Lobby · elo inimigo</p>
          <p className="mt-1 text-sm text-[var(--muted-strong)]">
            {lobby.summary}
            {lobby.myLabel ? ` · você ${lobby.myLabel}` : ""}
          </p>
        </div>
        <span
          className={`rounded-[var(--radius)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
            lobby.threatLevel === "danger"
              ? "bg-[var(--danger)]/15 text-[var(--danger)]"
              : lobby.threatLevel === "caution"
                ? "bg-[var(--warn)]/15 text-[var(--warn)]"
                : "bg-[var(--surface-2)] text-[var(--muted)]"
          }`}
        >
          {lobby.threatLevel === "danger"
            ? "Hostil"
            : lobby.threatLevel === "caution"
              ? "Atenção"
              : "OK"}
        </span>
      </div>
      <ul className="mt-3 flex flex-wrap gap-2">
        {lobby.enemies.map((e) => (
          <li
            key={`lobby-${e.puuid}`}
            className="flex items-center gap-2 rounded-[var(--radius)] bg-[var(--surface-2)] px-2 py-1.5"
          >
            <ChampionIcon
              ddragonVersion={ddragonVersion}
              championId={e.championId}
              idToKey={idToKey}
              keyToId={keyToId}
              width={28}
              height={28}
              className="rounded"
            />
            <span className="text-xs font-medium text-[var(--foreground)]">
              {e.label}
              {e.wr != null ? ` · ${Math.round(e.wr * 100)}%` : ""}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ItemRow({
  items,
  ddragonVersion,
  label,
  wr,
  games,
}: {
  items: number[];
  ddragonVersion: string;
  label: string;
  wr?: number;
  games?: number;
}) {
  return (
    <div>
      <p className="data-label mb-2">
        {label}
        {wr != null && games != null ? ` · ${sampleLabel(wr, games)}` : null}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {items.map((id, idx) => (
          <Image
            key={`${label}-${id}-${idx}`}
            src={itemIconUrl(ddragonVersion, id)}
            alt=""
            width={40}
            height={40}
            className="rounded-[var(--radius)] ring-1 ring-white/15"
          />
        ))}
      </div>
    </div>
  );
}

export function MatchCoachScreen({
  platform,
  puuid,
  riotId,
  queue,
  matchCount,
  preferredRole,
  ddragonVersion,
  idToKey,
  keyToId,
  runeCatalog,
  itemCatalog = [],
  championTags = {},
  championPhysical = {},
  draftHref,
  prepHref = "/",
  timingHref,
}: Props) {
  const whenHref = timingHref ?? "/quando";
  const [lcd, setLcd] = useState<LiveClientSnapshot | null>(null);
  const [bridgeOnline, setBridgeOnline] = useState(false);
  const [live, setLive] = useState<LiveGamePayload | null>(null);
  const [recs, setRecs] = useState<DraftRecommendation[]>([]);
  const [recsPending, setRecsPending] = useState(false);
  const [advice, setAdvice] = useState<SessionAdvice | null>(null);
  const [idleAdvice, setIdleAdvice] = useState<SessionAdvice | null>(null);
  const [adapt, setAdapt] = useState<AdaptTips | null>(null);
  const [itemHistory, setItemHistory] = useState<{
    championId: number;
    games: ItemGame[];
    timed: number;
  } | null>(null);
  const [communityBuild, setCommunityBuild] = useState<{
    key: string;
    build: CommunityBuildResponse["build"];
  } | null>(null);
  const [savedBuilds, setSavedBuilds] = useState<SavedChampionBuildView[]>([]);
  const [uiPhase, setUiPhase] = useState<UiPhase>("idle");
  const [postGamePollExhausted, setPostGamePollExhausted] = useState(false);
  const wasInGame = useRef(false);
  /** matchId conhecido ao entrar no pós — para detectar partida nova indexada. */
  const postGameBaselineMatchId = useRef<string | null | undefined>(undefined);
  const adviceForEnd = useRef(false);
  const lastBoard = useRef("");
  const lastAdaptKey = useRef("");
  const lastSavedChamp = useRef(0);
  const timelineBackfillDone = useRef(false);
  /** Override manual do laner — null = auto. Persistido por partida. */
  const [lanerOverrideId, setLanerOverrideId] = useState<number | null>(null);

  const champName = useCallback(
    (id: number) =>
      resolveChampionKey({ championId: id }, { idToKey, keyToId }) ??
      idToKey[id] ??
      "",
    [idToKey, keyToId],
  );

  const champIdFromName = useCallback(
    (name: string) => {
      const key = resolveChampionKey(
        { nameOrKey: name },
        { idToKey, keyToId },
      );
      if (key && keyToId[key] != null) return keyToId[key];
      return keyToId[name] ?? 0;
    },
    [idToKey, keyToId],
  );

  const fetchAdvice = useCallback(async (): Promise<SessionAdvice | null> => {
    try {
      const res = await fetch(
        `/api/live/session-advice?region=${encodeURIComponent(platform)}&puuid=${encodeURIComponent(puuid)}&phase=postGame`,
      );
      const data = (await res.json()) as { advice?: SessionAdvice };
      if (res.ok && data.advice) {
        setAdvice(data.advice);
        return data.advice;
      }
    } catch {
      // best-effort
    }
    return null;
  }, [platform, puuid]);

  const fetchIdleAdvice = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/live/session-advice?region=${encodeURIComponent(platform)}&puuid=${encodeURIComponent(puuid)}&phase=preQueue`,
      );
      const data = (await res.json()) as { advice?: SessionAdvice };
      if (res.ok && data.advice) setIdleAdvice(data.advice);
    } catch {
      // best-effort
    }
  }, [platform, puuid]);

  const refreshLcd = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/live/client?puuid=${encodeURIComponent(puuid)}`,
      );
      const data = (await res.json()) as {
        snapshot?: LiveClientSnapshot | null;
        bridgeOnline?: boolean;
      };
      const snap = data.snapshot ?? null;
      setLcd(snap);
      setBridgeOnline(Boolean(data.bridgeOnline && snap));
    } catch {
      setBridgeOnline(false);
    }
  }, [puuid]);

  const refreshSpectator = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/live/game?region=${encodeURIComponent(platform)}&puuid=${encodeURIComponent(puuid)}`,
      );
      const data = (await res.json()) as { live?: LiveGamePayload };
      if (res.ok) setLive(data.live ?? null);
    } catch {
      // ignore
    }
  }, [platform, puuid]);

  const fetchDraftRecs = useCallback(
    async (snap: LiveClientSnapshot) => {
      const d = snap.draft;
      if (!d) return;
      const role = (d.myPosition || preferredRole) as RoleKey;
      const validRole = (
        ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"] as RoleKey[]
      ).includes(role)
        ? role
        : preferredRole;

      setRecsPending(true);
      try {
        const res = await fetch("/api/draft/recommend", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            region: platform,
            riotId,
            puuid,
            role: validRole,
            enemyChampionIds: d.enemies.map((e) => e.championId),
            allyChampionIds: d.allies
              .filter((a) => !a.isMe)
              .map((a) => a.championId),
            bannedChampionIds: d.bans,
            queue,
            count: matchCount,
          }),
        });
        const data = (await res.json()) as {
          draft?: { recommendations: DraftRecommendation[] };
        };
        if (res.ok && data.draft?.recommendations) {
          setRecs(data.draft.recommendations.slice(0, 5));
        }
      } catch {
        // ignore
      } finally {
        setRecsPending(false);
      }
    },
    [platform, riotId, puuid, preferredRole, queue, matchCount],
  );

  const fetchAdapt = useCallback(
    async (
      myChampionId: number,
      enemyLanerId: number | null,
      enemyChampionIds: number[],
    ) => {
      const key = `${myChampionId}|${enemyLanerId ?? 0}|${enemyChampionIds.join(",")}`;
      if (key === lastAdaptKey.current) return;
      lastAdaptKey.current = key;
      try {
        const res = await fetch("/api/live/adapt", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            puuid,
            myChampionId,
            enemyLanerId,
            enemyChampionIds,
          }),
        });
        const data = (await res.json()) as { adapt?: AdaptTips };
        if (res.ok && data.adapt) setAdapt(data.adapt);
      } catch {
        // ignore
      }
    },
    [puuid],
  );

  useEffect(() => {
    const phase = lcd?.phase ?? "idle";
    const inGame = Boolean(lcd?.inGame && lcd.me);

    if (inGame || phase === "inGame") {
      wasInGame.current = true;
      adviceForEnd.current = false;
      setUiPhase("inGame");
      return;
    }
    if (phase === "draft") {
      setUiPhase("draft");
      return;
    }
    if (phase === "loading") {
      setUiPhase("loading");
      return;
    }
    if (wasInGame.current) {
      if (!adviceForEnd.current) {
        adviceForEnd.current = true;
        void fetchAdvice();
      }
      setUiPhase("postGame");
      return;
    }
    setUiPhase("idle");
  }, [lcd, fetchAdvice]);

  // Lazy timeline: 1× por sessão de pós-jogo (até 10 losses).
  useEffect(() => {
    if (uiPhase !== "postGame") {
      timelineBackfillDone.current = false;
      return;
    }
    if (timelineBackfillDone.current) return;
    timelineBackfillDone.current = true;
    void fetch("/api/live/timeline", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ region: platform, puuid, backfill: true }),
    }).catch(() => undefined);
  }, [uiPhase, platform, puuid]);

  // Pós-jogo: Riot Match-V5 atrasa — poll até matchId mudar ou win preenchido na nova.
  useEffect(() => {
    if (uiPhase !== "postGame") {
      postGameBaselineMatchId.current = undefined;
      setPostGamePollExhausted(false);
      return;
    }
    let cancelled = false;
    let attempts = 0;
    const maxAttempts = 10;
    let done = false;

    const tick = async () => {
      if (cancelled || done || attempts >= maxAttempts) return;
      attempts += 1;
      const a = await fetchAdvice();
      if (cancelled) return;

      if (a?.syncedNewMatch) {
        done = true;
        setPostGamePollExhausted(false);
        return;
      }

      if (postGameBaselineMatchId.current === undefined) {
        postGameBaselineMatchId.current = a?.lastGame?.matchId ?? null;
      }

      const matchChanged =
        a?.lastGame?.matchId != null &&
        a.lastGame.matchId !== postGameBaselineMatchId.current;
      const winOnNew =
        matchChanged && a?.lastGame?.win != null;
      const recentFilled =
        matchChanged &&
        a?.lastGame?.minutesAgo != null &&
        a.lastGame.minutesAgo <= 25;

      if (winOnNew || recentFilled) {
        done = true;
        setPostGamePollExhausted(false);
        return;
      }

      if (attempts >= maxAttempts) {
        setPostGamePollExhausted(true);
      }
    };

    void tick();
    const id = window.setInterval(() => void tick(), 30_000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [uiPhase, fetchAdvice]);

  useEffect(() => {
    void refreshLcd();
    void refreshSpectator();
    void fetchIdleAdvice();
    const lcdId = window.setInterval(() => void refreshLcd(), 1500);
    const specId = window.setInterval(() => void refreshSpectator(), 20_000);
    const adviceId = window.setInterval(() => void fetchIdleAdvice(), 45_000);
    return () => {
      window.clearInterval(lcdId);
      window.clearInterval(specId);
      window.clearInterval(adviceId);
    };
  }, [refreshLcd, refreshSpectator, fetchIdleAdvice]);

  useEffect(() => {
    if (uiPhase !== "draft" || !lcd?.draft) return;
    const sig = boardSignature(lcd);
    if (!sig || sig === lastBoard.current) return;
    lastBoard.current = sig;
    const t = window.setTimeout(() => void fetchDraftRecs(lcd), 800);
    return () => window.clearTimeout(t);
  }, [uiPhase, lcd, fetchDraftRecs]);

  const tips = live?.tips ?? null;
  const me = lcd?.me;
  const myChampKey = me?.championName || "";
  const myChampionId = useMemo(() => {
    if (myChampKey) return champIdFromName(myChampKey);
    return lcd?.draft?.myChampionId ?? live?.me?.championId ?? 0;
  }, [myChampKey, champIdFromName, lcd?.draft?.myChampionId, live?.me?.championId]);

  const ownedIds = useMemo(
    () => new Set((me?.items ?? []).map((it) => it.itemID)),
    [me?.items],
  );

  useEffect(() => {
    if (!myChampionId || myChampionId <= 0) {
      setSavedBuilds([]);
      lastSavedChamp.current = 0;
      return;
    }
    if (lastSavedChamp.current === myChampionId) return;
    lastSavedChamp.current = myChampionId;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(
          `/api/builds?championId=${encodeURIComponent(String(myChampionId))}`,
        );
        const data = (await res.json()) as {
          builds?: SavedChampionBuildView[];
        };
        if (!cancelled && res.ok) {
          setSavedBuilds(data.builds ?? []);
        }
      } catch {
        if (!cancelled) setSavedBuilds([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [myChampionId]);

  const draftRole = (lcd?.draft?.myPosition || preferredRole) as RoleKey;
  const lockedChampId =
    lcd?.draft?.myChampionId && lcd.draft.myChampionId > 0
      ? lcd.draft.myChampionId
      : null;

  const draftTaken = useMemo(() => {
    const d = lcd?.draft;
    if (!d) return new Set<number>();
    return new Set(
      [
        ...d.bans,
        ...d.enemies.map((e) => e.championId),
        ...d.allies.filter((a) => !a.isMe).map((a) => a.championId),
      ].filter((id) => id > 0),
    );
  }, [lcd?.draft]);

  const availableRecs = useMemo(
    () => recs.filter((r) => !draftTaken.has(r.championId)),
    [recs, draftTaken],
  );

  const rawTopId = recs[0]?.championId ?? null;
  const stolenTop =
    !lockedChampId &&
    rawTopId != null &&
    draftTaken.has(rawTopId) &&
    availableRecs[0] != null;

  const lockedRec = lockedChampId
    ? (recs.find((r) => r.championId === lockedChampId) ??
      availableRecs.find((r) => r.championId === lockedChampId) ??
      null)
    : null;

  const topRec = lockedChampId
    ? lockedRec
    : (availableRecs[0] ?? null);
  const draftRune = topRec?.topRune ?? null;
  const heroChampId = lockedChampId ?? topRec?.championId ?? null;
  const mySide = lcd?.players.find((x) => x.isMe)?.team;
  const myTeam = mySide
    ? (lcd?.players ?? []).filter((p) => p.team === mySide)
    : [];
  const lcdPlayers = lcd?.players;
  const enemyTeam = useMemo(
    () =>
      mySide ? (lcdPlayers ?? []).filter((p) => p.team !== mySide) : [],
    [lcdPlayers, mySide],
  );

  const autoDetectedLanerId = useMemo(() => {
    // Draft role → Spectator (histórico/tags no server) → tags locais → fallback.
    const role = (lcd?.draft?.myPosition || preferredRole) as RoleKey;
    const draftEnemy = lcd?.draft?.enemies.find(
      (e) =>
        e.championId > 0 &&
        (e.position || "").toUpperCase() === role.toUpperCase(),
    );
    if (draftEnemy?.championId) return draftEnemy.championId;

    if (live?.enemyLaner?.championId) {
      const inLcd = enemyTeam.find(
        (p) => champIdFromName(p.championName) === live.enemyLaner!.championId,
      );
      if (inLcd || enemyTeam.length === 0) return live.enemyLaner.championId;
    }

    const tagged = enemyTeam
      .map((p) => {
        const championId = champIdFromName(p.championName);
        return {
          championId,
          tags: championTags[championId] ?? [],
        };
      })
      .filter((e) => e.championId > 0);
    const fromTags = guessLanerFromTags({
      preferredRole: role === "UNKNOWN" ? preferredRole : role,
      enemies: tagged,
    });
    if (fromTags) return fromTags;

    if (enemyTeam[0]) return champIdFromName(enemyTeam[0].championName);
    return null;
  }, [
    live?.enemyLaner?.championId,
    lcd?.draft?.enemies,
    lcd?.draft?.myPosition,
    preferredRole,
    enemyTeam,
    champIdFromName,
    championTags,
  ]);

  const gameId = live?.game?.gameId ?? null;

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = sessionStorage.getItem(
        lanerOverrideStorageKey(puuid, gameId),
      );
      if (raw == null || raw === "") {
        setLanerOverrideId(null);
        return;
      }
      const n = Number(raw);
      setLanerOverrideId(Number.isFinite(n) && n > 0 ? n : null);
    } catch {
      setLanerOverrideId(null);
    }
  }, [puuid, gameId]);

  const setLanerOverride = useCallback(
    (id: number | null) => {
      setLanerOverrideId(id);
      try {
        const key = lanerOverrideStorageKey(puuid, gameId);
        if (id == null) sessionStorage.removeItem(key);
        else sessionStorage.setItem(key, String(id));
      } catch {
        // sessionStorage indisponível
      }
      lastAdaptKey.current = "";
    },
    [puuid, gameId],
  );

  const enemyLanerId = lanerOverrideId ?? autoDetectedLanerId;

  const enemyLanerLabel = useMemo(() => {
    if (enemyLanerId) return idToKey[enemyLanerId] ?? "laner";
    return "laner";
  }, [enemyLanerId, idToKey]);

  const enemyLoadouts = useMemo(
    () =>
      enemyTeam.map((p) => ({
        championId: champIdFromName(p.championName),
        itemIds: p.items.map((it) => it.itemID).filter((id) => id > 0),
      })),
    [enemyTeam, champIdFromName],
  );

  const itemById = useMemo(
    () => new Map(itemCatalog.map((it) => [it.id, it])),
    [itemCatalog],
  );

  // Time inimigo inteiro (não só o laner): tipo de dano pelos itens, com o
  // perfil do campeão como prior enquanto ainda não há itens.
  const defenseMix = useMemo(() => {
    if (enemyTeam.length === 0) return null;
    return combineThreats(
      enemyTeam.map((p) => {
        const id = champIdFromName(p.championName);
        return enemyThreat(
          {
            championId: id,
            level: p.level,
            itemIds: p.items.map((it) => it.itemID),
          },
          itemById,
          championPhysical[id] ?? 0.5,
        );
      }),
    );
  }, [enemyTeam, champIdFromName, itemById, championPhysical]);

  const ehpBalance = useMemo(() => {
    if (
      !me ||
      !defenseMix ||
      me.armor == null ||
      me.magicResist == null ||
      me.maxHealth <= 0
    ) {
      return null;
    }
    const evaluation = evaluateDefense({
      maxHealth: me.maxHealth,
      armor: me.armor,
      magicResist: me.magicResist,
      mix: defenseMix,
    });
    if (!evaluation) return null;
    const buys = bestDefensiveBuys({
      catalog: itemCatalog,
      gold: me.currentGold,
      maxHealth: me.maxHealth,
      armor: me.armor,
      magicResist: me.magicResist,
      mix: defenseMix,
      ownedIds,
    });
    return { ...evaluation, buys };
  }, [me, defenseMix, itemCatalog, ownedIds]);

  useEffect(() => {
    if (uiPhase !== "inGame" || !myChampionId) return;
    if (itemHistory?.championId === myChampionId) return;
    let cancelled = false;
    fetch(`/api/live/item-history?championId=${myChampionId}`)
      .then((res) => res.json())
      .then((data: { games?: ItemGame[]; timed?: number }) => {
        if (cancelled || !Array.isArray(data.games)) return;
        setItemHistory({
          championId: myChampionId,
          games: data.games,
          timed: data.timed ?? 0,
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [uiPhase, myChampionId, itemHistory?.championId]);

  const historyReady = itemHistory?.championId === myChampionId;
  const needsCommunity =
    uiPhase === "inGame" &&
    myChampionId > 0 &&
    historyReady &&
    (itemHistory?.games.length ?? 0) < MIN_HISTORY_GAMES &&
    savedBuilds.length === 0;
  const communityKey = needsCommunity
    ? `${myChampionId}|${enemyLanerId ?? 0}|${draftRole}`
    : null;
  useEffect(() => {
    if (!communityKey || communityBuild?.key === communityKey) return;
    const [champ, enemy, role] = communityKey.split("|");
    let cancelled = false;
    fetch(`/api/live/community-build?championId=${champ}&enemyId=${enemy}&role=${role}`)
      .then((res) => res.json())
      .then((data: CommunityBuildResponse) => {
        if (!cancelled) setCommunityBuild({ key: communityKey, build: data.build ?? null });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [communityKey, communityBuild?.key]);

  const dynamicBuild = useMemo(() => {
    const community =
      communityKey && communityBuild?.key === communityKey && communityBuild.build
        ? communityBuild.build
        : null;
    const history =
      itemHistory && itemHistory.championId === myChampionId ? itemHistory : null;
    const historyAll = history ? historyBuild(history.games, ownedIds) : null;
    const historyVs =
      history && enemyLanerId
        ? historyBuild(
            history.games.filter((g) => g.enemyLanerId === enemyLanerId),
            ownedIds,
          )
        : null;
    const pick = resolveDynamicBuild({
      ownedIds,
      enemyLanerId,
      enemyLanerLabel,
      personal: historyAll
        ? {
            items: historyAll.items,
            games: historyAll.games,
            wins: historyAll.wins,
            source: "personal",
            label: "Seu caminho de itens",
          }
        : toBuildCandidate(tips?.topBuild ?? null, "personal", "Ordem pessoal"),
      // Com histórico carregado, "vs laner" só com 3+ partidas contra ele.
      vsLaner: historyVs
        ? {
            items: historyVs.items,
            games: historyVs.games,
            wins: historyVs.wins,
            source: "vs-laner",
            label: `Vs ${enemyLanerLabel}`,
          }
        : history
          ? null
          : toBuildCandidate(
              adapt?.vsLanerBuild ?? tips?.vsLanerBuild ?? null,
              "vs-laner",
              `Vs ${enemyLanerLabel}`,
            ),
      vsComp: toBuildCandidate(
        adapt?.vsCompBuild ?? tips?.vsCompBuild ?? null,
        "vs-comp",
        "Vs esta comp",
      ),
      saved: savedBuilds
        .map((b) =>
          savedBuildToCandidate({
            id: b.id,
            name: b.name,
            items: b.items,
            enemyChampionId: b.enemyChampionId,
            enemyChampionName: b.enemyChampionName,
            isDefault: b.isDefault,
          }),
        )
        .filter((c): c is NonNullable<typeof c> => c != null),
      community: community
        ? {
            items: community.items,
            games: community.games,
            wins: 0,
            source: "community",
            label:
              community.scope === "matchup"
                ? `Comunidade · vs ${enemyLanerLabel}`
                : community.scope === "high"
                  ? "Comunidade · alto elo"
                  : "Comunidade · seu elo",
          }
        : null,
    });
    if (!pick) return null;

    const historyNext =
      pick.source === "personal"
        ? historyAll?.next
        : pick.source === "vs-laner"
          ? historyVs?.next
          : null;
    if (historyNext && history && pick.nextItemId === historyNext.itemId) {
      const name = itemById.get(historyNext.itemId)?.name ?? "este item";
      pick.reason =
        historyNext.basis === "history"
          ? `você fecha ${name} depois destes itens em ${historyNext.support} de ${historyNext.pool} partidas`
          : `ordem típica das suas ${historyNext.pool} partidas (${history.timed} com ordem real de compra)`;
    }

    const preferPromoteTag = ehpBalance?.promoteTag ?? null;
    const canAdapt =
      itemCatalog.length > 0 &&
      (enemyLoadouts.length > 0 || preferPromoteTag != null);
    if (!canAdapt) return pick;

    const adapted = adaptBuildOrder({
      buildItems: pick.items,
      ownedIds,
      enemies: enemyLoadouts,
      catalog: itemCatalog,
      preferPromoteTag,
      championName: (id) => champName(id) || "inimigo",
    });
    if (!adapted.adapted) return pick;

    const owned = new Set([...ownedIds].filter((id) => id > 0));
    const nextIdx = adapted.items.findIndex(
      (id) => id > 0 && !owned.has(id),
    );
    return {
      ...pick,
      items: adapted.items,
      nextItemId: nextIdx >= 0 ? adapted.items[nextIdx] : null,
      nextIndex: nextIdx >= 0 ? nextIdx : adapted.items.length,
      reason: adapted.reason
        ? `${pick.reason} · ${adapted.reason}`
        : pick.reason,
    };
  }, [
    ownedIds,
    enemyLanerId,
    enemyLanerLabel,
    tips?.topBuild,
    tips?.vsLanerBuild,
    tips?.vsCompBuild,
    adapt?.vsLanerBuild,
    adapt?.vsCompBuild,
    savedBuilds,
    itemCatalog,
    enemyLoadouts,
    ehpBalance?.promoteTag,
    champName,
    itemHistory,
    myChampionId,
    itemById,
    communityKey,
    communityBuild,
  ]);

  const nextItem = useMemo(() => {
    if (!dynamicBuild?.nextItemId) return null;
    return { id: dynamicBuild.nextItemId, index: dynamicBuild.nextIndex };
  }, [dynamicBuild]);

  const prevLegendaries = useRef<{ champ: number; ids: Set<number> } | null>(null);
  const lastRecommended = useRef<number | null>(null);
  const gameTime = lcd?.game?.gameTime ?? null;
  useEffect(() => {
    if (uiPhase !== "inGame" || !myChampionId || itemById.size === 0 || gameTime == null) return;
    const legendaries = new Set(
      [...ownedIds].filter((id) => itemById.get(id)?.rank === "legendary"),
    );
    const prev = prevLegendaries.current;
    prevLegendaries.current = { champ: myChampionId, ids: legendaries };
    if (!prev || prev.champ !== myChampionId) return;
    const rec = lastRecommended.current;
    for (const id of legendaries) {
      if (prev.ids.has(id)) continue;
      fetch("/api/live/item-advice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          championId: myChampionId,
          gameTime,
          rec: rec != null && itemById.get(rec)?.rank === "legendary" ? rec : null,
          bought: id,
        }),
      }).catch(() => {});
    }
  }, [uiPhase, myChampionId, ownedIds, itemById, gameTime]);
  // Depois do registro acima: a compra precisa ver a recomendação anterior.
  useEffect(() => {
    lastRecommended.current = nextItem?.id ?? null;
  }, [nextItem]);

  const situational = useMemo(() => {
    if (!dynamicBuild || itemById.size === 0) return [];
    return situationalItems({
      enemies: enemyTeam.map((p) => ({
        championId: champIdFromName(p.championName),
        itemIds: p.items.map((it) => it.itemID).filter((id) => id > 0),
        kills: p.kills,
        deaths: p.deaths,
      })),
      catalog: itemById,
      ownedIds,
      buildItems: dynamicBuild.items,
      style: playStyleFromItems([...dynamicBuild.items, ...ownedIds], itemById),
      championName: (id) => champName(id) || "inimigo",
    });
  }, [dynamicBuild, itemById, enemyTeam, champIdFromName, ownedIds, champName]);

  const buyPlan = useMemo(() => {
    if (!nextItem || !me || itemById.size === 0) return null;
    const plan = planPurchase({
      targetId: nextItem.id,
      catalog: itemById,
      inventory: me.items.map((it) => it.itemID),
      gold: me.currentGold,
    });
    if (!plan) return null;
    // Defesa pura só aparece como alternativa quando rende 1,5× a compra da build.
    const def = ehpBalance?.buys[0];
    let defensive: { itemId: number; gain: number; ratio: number } | null = null;
    if (def && defenseMix && me.armor != null && me.magicResist != null && def.ehpGain >= 0.05) {
      const add = { hp: 0, armor: 0, mr: 0 };
      const ids = plan.closeNow ? [nextItem.id] : plan.buys.map((b) => b.itemId);
      for (const id of ids) {
        const s = itemById.get(id)?.stats;
        if (!s) continue;
        add.hp += s.hp;
        add.armor += s.armor;
        add.mr += s.mr;
      }
      const buildGain = ehpGainFromStats({
        maxHealth: me.maxHealth,
        armor: me.armor,
        magicResist: me.magicResist,
        mix: defenseMix,
        add,
      });
      const ratio = buildGain > 0 ? def.ehpGain / buildGain : Infinity;
      if (ratio >= 1.5 && !ids.includes(def.itemId)) {
        defensive = { itemId: def.itemId, gain: def.ehpGain, ratio };
      }
    }
    return { ...plan, defensive };
  }, [nextItem, me, itemById, ehpBalance, defenseMix]);

  const enemyChampionIds = useMemo(() => {
    if (enemyTeam.length) {
      return enemyTeam
        .map((p) => champIdFromName(p.championName))
        .filter((id) => id > 0);
    }
    return (lcd?.draft?.enemies ?? []).map((e) => e.championId);
  }, [enemyTeam, champIdFromName, lcd?.draft?.enemies]);

  useEffect(() => {
    if (uiPhase !== "inGame" || !myChampionId) return;
    // Com override manual, sempre busca adapt do laner efetivo.
    // Sem override, reusa tips do Spectator se já vierem com build.
    if (
      !lanerOverrideId &&
      tips &&
      (tips.vsLanerBuild || tips.vsCompBuild)
    ) {
      setAdapt({
        myChampionId: tips.championId,
        vsLanerBuild: tips.vsLanerBuild,
        vsCompBuild: tips.vsCompBuild,
        notes: tips.notes ?? [],
      });
      return;
    }
    void fetchAdapt(myChampionId, enemyLanerId, enemyChampionIds);
  }, [
    uiPhase,
    myChampionId,
    enemyLanerId,
    enemyChampionIds,
    fetchAdapt,
    tips,
    lanerOverrideId,
  ]);

  const idleDecision = useMemo(() => {
    if (!idleAdvice) return null;
    const base = toDecisionFromSessionAdvice(idleAdvice);
    const reason = idleAdvice.reasons[0];
    return {
      ...base,
      detail: [idleAdvice.summary || idleAdvice.title, reason]
        .filter(Boolean)
        .join(" — "),
      actions:
        idleAdvice.decision === "stop"
          ? [
              { label: "Voltar ao hub", href: "/", kind: "primary" as const },
              {
                label: "Ver horários",
                href: whenHref,
                kind: "ghost" as const,
              },
            ]
          : [
              {
                label: "Início",
                href: prepHref,
                kind: "primary" as const,
              },
              {
                label: "Recalcular",
                kind: "ghost" as const,
              },
            ],
    };
  }, [idleAdvice, prepHref, whenHref]);

  const dodgeAdvice = useMemo(
    () =>
      uiPhase === "draft" || uiPhase === "loading"
        ? evaluateDodgeAdvice(
            availableRecs,
            live?.lobby
              ? {
                  enemiesTwoTiersAbove: live.lobby.enemiesTwoTiersAbove,
                  threatLevel: live.lobby.threatLevel,
                  summary: live.lobby.summary,
                }
              : null,
          )
        : null,
    [uiPhase, availableRecs, live?.lobby],
  );

  const draftDecision = useMemo(() => {
    if (!dodgeAdvice) return null;
    return {
      id: dodgeAdvice.shouldConsiderDodge ? "draft-dodge" : "draft-board",
      tone: dodgeAdvice.shouldConsiderDodge
        ? ("warn" as const)
        : ("go" as const),
      verb: dodgeAdvice.verb,
      detail: dodgeAdvice.detail,
      actions: [] as {
        label: string;
        href?: string;
        kind?: "primary" | "secondary" | "ghost";
      }[],
    };
  }, [dodgeAdvice]);

  const enemyLanerName = useMemo(() => {
    if (!enemyLanerId) return null;
    return idToKey[enemyLanerId] ?? null;
  }, [enemyLanerId, idToKey]);

  const inGameDecision = useMemo(() => {
    if (uiPhase !== "inGame") return null;
    return buildInGameDecision(lcd, {
      nextItemId: nextItem?.id ?? null,
      enemyLanerName,
      buildComplete: Boolean(dynamicBuild && !nextItem),
    });
  }, [uiPhase, lcd, nextItem, enemyLanerName, dynamicBuild]);

  const goldGlance = useMemo(
    () =>
      uiPhase === "inGame"
        ? buildGoldGlance(lcd, enemyLanerName ?? enemyLanerLabel)
        : null,
    [uiPhase, lcd, enemyLanerName, enemyLanerLabel],
  );

  const draftEmptyHint = !bridgeOnline
    ? "Bridge offline — abra o bat antes da fila."
    : !lcd?.draft?.bans.length && !lcd?.draft?.enemies.length
      ? "Aguardando bans…"
      : "Espelhando o board — sugestões entram com bans e picks.";

  return (
    <div className="coach-screen space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ol className="flex flex-wrap items-center gap-1.5">
          {PHASES.map((p, i) => {
            const active = p.id === uiPhase;
            const past =
              PHASES.findIndex((x) => x.id === uiPhase) > i &&
              uiPhase !== "idle";
            return (
              <li key={p.id} className="flex items-center gap-1.5">
                {i > 0 ? (
                  <span className="text-[var(--muted)]/40" aria-hidden>
                    ·
                  </span>
                ) : null}
                <span
                  className={`rounded-[var(--radius)] px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    active
                      ? "bg-[var(--alttab)] text-white"
                      : past
                        ? "bg-[var(--surface-2)] text-[var(--muted-strong)]"
                        : "text-[var(--muted)]"
                  }`}
                >
                  {p.label}
                </span>
              </li>
            );
          })}
        </ol>
        <div className="flex items-center gap-2 text-xs">
          <span
            className={`inline-flex items-center gap-1.5 rounded-[var(--radius)] px-2.5 py-1 ${
              bridgeOnline
                ? "bg-[var(--success)]/15 text-[var(--success)]"
                : "bg-[var(--surface-2)] text-[var(--muted)]"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                bridgeOnline
                  ? "animate-pulse bg-[var(--success)]"
                  : "bg-[var(--muted)]"
              }`}
            />
            Bridge {bridgeOnline ? "online" : "offline"}
          </span>
          <span className="hidden text-[var(--muted)] sm:inline">{riotId}</span>
        </div>
      </div>

      <header className="coach-fade">
        <p className="data-label">Coach ao vivo</p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight text-[var(--foreground)] sm:text-4xl">
          {phaseHeadline(uiPhase)}
        </h1>
      </header>

      {uiPhase === "idle" ? (
        <section className="coach-fade space-y-3">
          <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="data-label">Sessão</p>
                <p className="mt-0.5 text-sm font-semibold text-[var(--foreground)]">
                  {idleDecision?.verb ?? "Aguardando conselho de sessão…"}
                </p>
                <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--muted)]">
                  {idleAdvice ? (
                    <span className="tabular">
                      PDL{" "}
                      {idleAdvice.lp.delta == null
                        ? "—"
                        : `${idleAdvice.lp.delta >= 0 ? "+" : ""}${idleAdvice.lp.delta}`}
                      /{idleAdvice.lp.goal}
                      <StaleLpHint stale={idleAdvice.lp.snapshotStale} />
                    </span>
                  ) : null}
                  <span
                    className={
                      bridgeOnline
                        ? "text-[var(--success)]"
                        : "text-[var(--warn)]"
                    }
                  >
                    Bridge {bridgeOnline ? "online" : "offline"}
                  </span>
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button href={prepHref} size="sm">
                  Início
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => void fetchIdleAdvice()}
                >
                  Recalcular
                </Button>
              </div>
            </div>
            {idleAdvice?.lp.snapshotStale ? (
              <StaleLpHint
                stale
                variant="banner"
                className="mt-2"
              />
            ) : null}
          </div>
          {!bridgeOnline ? (
            <EmptyState
              className="border-[var(--warn)]/35 bg-amber-50"
              title="Bridge offline"
              description="Em Config baixe Atualizar-e-Iniciar.bat e rode no PC do jogo antes da fila."
              action={
                <Button href="/config" variant="secondary" size="sm">
                  Configurar bridge
                </Button>
              }
            />
          ) : (
            <p className="px-1 text-sm text-[var(--muted-strong)]">
              Bridge online. Entre na fila — a fase muda sozinha. Decisão
              completa no Início.
            </p>
          )}
          <p className="px-1 text-xs text-[var(--muted)]">
            LCU falhou?{" "}
            <Link
              href={draftHref}
              className="text-[var(--alttab)] hover:underline"
            >
              Seleção manual (fallback)
            </Link>
          </p>
        </section>
      ) : null}

      {uiPhase === "loading" ? (
        <div className="coach-fade space-y-5">
          <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-6 py-10 text-center">
            <div className="mx-auto h-1.5 w-40 overflow-hidden rounded-full bg-[var(--surface-2)]">
              <div className="coach-loading-bar h-full w-1/2 rounded-full bg-[var(--alttab)]" />
            </div>
            <p className="mt-5 text-lg text-[var(--foreground)]">
              Partida iniciando…
            </p>
            <p className="mt-1 text-sm text-[var(--muted)]">
              Build e itens aparecem quando o Live Client abrir.
            </p>
            {lcd?.draft?.myChampionId ? (
              <div className="mt-6 flex items-center justify-center gap-3">
                <ChampionIcon
                  ddragonVersion={ddragonVersion}
                  championId={lcd.draft.myChampionId}
                  idToKey={idToKey}
                  keyToId={keyToId}
                  width={56}
                  height={56}
                  className="rounded-[var(--radius)] ring-1 ring-[var(--border-strong)]"
                />
                <p className="text-lg font-semibold text-[var(--foreground)]">
                  {champName(lcd.draft.myChampionId) || "Campeão"}
                </p>
              </div>
            ) : null}
          </section>
          {draftDecision ? <DecisionCard decision={draftDecision} /> : null}
          {live?.lobby?.enemies.length ? (
            <LobbyScoutPanel
              lobby={live.lobby}
              ddragonVersion={ddragonVersion}
              idToKey={idToKey}
              keyToId={keyToId}
            />
          ) : null}
        </div>
      ) : null}

      {uiPhase === "draft" ? (
        <div className="coach-fade space-y-5">
          {!lcd?.draft ? (
            <EmptyState
              title={
                bridgeOnline ? "Aguardando bans…" : "Bridge offline"
              }
              description={
                bridgeOnline
                  ? "O board LCU aparece quando a seleção começar."
                  : "Abra o bat no PC do LoL antes da fila."
              }
              action={
                !bridgeOnline ? (
                  <Button href="/config" variant="secondary" size="sm">
                    Configurar bridge
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
              {draftDecision ? (
                <DecisionCard decision={draftDecision} />
              ) : null}

              {live?.lobby?.enemies.length ? (
                <LobbyScoutPanel
                  lobby={live.lobby}
                  ddragonVersion={ddragonVersion}
                  idToKey={idToKey}
                  keyToId={keyToId}
                />
              ) : null}

              {heroChampId ? (
                <section className="rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--surface)] p-5 shadow-[var(--shadow-sm)] sm:p-7">
                  <p className="data-label">
                    {lockedChampId
                      ? "Seu pick · runas"
                      : stolenTop
                        ? "Próximo pick"
                        : "Pick sugerido"}{" "}
                    · {ROLE_LABELS[draftRole] ?? draftRole}
                  </p>
                  {stolenTop && rawTopId ? (
                    <p className="mt-1 text-xs text-[var(--warn)]">
                      {champName(rawTopId) || `#${rawTopId}`} indisponível —
                      pickado no board. Sugerindo o próximo.
                    </p>
                  ) : null}
                  <div className="mt-3 flex flex-wrap items-center gap-4">
                    <ChampionIcon
                      ddragonVersion={ddragonVersion}
                      championId={heroChampId}
                      idToKey={idToKey}
                      keyToId={keyToId}
                      width={72}
                      height={72}
                      className="rounded-[var(--radius)] ring-2 ring-[var(--alttab)]"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-2xl font-semibold text-[var(--foreground)] sm:text-3xl">
                          {champName(heroChampId)}
                        </h2>
                        {topRec ? (
                          <ConfidenceBadge level={topRec.confidence} />
                        ) : lockedChampId ? (
                          <span className="rounded-[var(--radius)] bg-[var(--surface-2)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                            Lockado
                          </span>
                        ) : null}
                      </div>
                      {topRec ? (
                        <>
                          <p className="mt-1 text-sm text-[var(--muted-strong)]">
                            {pct(topRec.wrInRole)} WR · {topRec.gamesInRole}{" "}
                            jogos na lane
                          </p>
                          <ul className="mt-2 space-y-1 text-sm text-[var(--foreground)]">
                            {topRec.reasons.slice(0, 3).map((r) => (
                              <li key={r}>· {r}</li>
                            ))}
                          </ul>
                        </>
                      ) : (
                        <p className="mt-1 text-sm text-[var(--muted-strong)]">
                          Champ lockado — runas/contexto entram quando houver
                          amostra na lane.
                        </p>
                      )}
                    </div>
                    {recsPending ? (
                      <span className="ml-auto text-xs text-[var(--alttab)]">
                        Atualizando…
                      </span>
                    ) : null}
                  </div>

                  <div className="mt-5 border-t border-[var(--border)] pt-4">
                    <p className="data-label mb-2">Runas recomendadas</p>
                    {draftRune ? (
                      <>
                        <p className="mb-3 text-sm text-[var(--muted-strong)]">
                          Sua página mais estável neste contexto
                          {draftRune.games
                            ? ` · ${pct(draftRune.wr)} WR em ${draftRune.games} jogos`
                            : ""}
                        </p>
                        <RunePageIcons
                          primaryStyle={draftRune.primaryStyle}
                          subStyle={draftRune.subStyle}
                          keystone={draftRune.keystone}
                          primaryPerkIds={draftRune.primaryPerkIds}
                          subPerkIds={draftRune.subPerkIds}
                          perkIds={draftRune.perkIds}
                          runeCatalog={runeCatalog}
                          size="md"
                          showLabels
                        />
                      </>
                    ) : (
                      <p className="text-sm text-[var(--muted)]">
                        Sem página recorrente no histórico — sincronize mais
                        partidas.
                      </p>
                    )}
                  </div>
                </section>
              ) : (
                <EmptyState
                  title={`Seu pick · ${ROLE_LABELS[draftRole] ?? draftRole}`}
                  description={
                    recsPending ? "Calculando recomendações…" : draftEmptyHint
                  }
                />
              )}

              <div className="grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
                <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
                  <p className="data-label mb-3">Board (LCU · só leitura)</p>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <p className="mb-2 text-xs text-[var(--muted)]">Aliados</p>
                      <div className="flex flex-wrap gap-2">
                        {lcd.draft.allies.length ? (
                          lcd.draft.allies.map((a) => (
                            <ChampionIcon
                              key={`ally-${a.championId}-${a.isMe}`}
                              ddragonVersion={ddragonVersion}
                              championId={a.championId}
                              idToKey={idToKey}
                              keyToId={keyToId}
                              width={44}
                              height={44}
                              className={`rounded-[var(--radius)] ${a.isMe ? "ring-2 ring-[var(--alttab)]" : ""}`}
                            />
                          ))
                        ) : (
                          <p className="text-sm text-[var(--muted)]">—</p>
                        )}
                      </div>
                    </div>
                    <div>
                      <p className="mb-2 text-xs text-[var(--muted)]">Inimigos</p>
                      <div className="flex flex-wrap gap-2">
                        {lcd.draft.enemies.length ? (
                          lcd.draft.enemies.map((e) => (
                            <ChampionIcon
                              key={`enemy-${e.championId}`}
                              ddragonVersion={ddragonVersion}
                              championId={e.championId}
                              idToKey={idToKey}
                              keyToId={keyToId}
                              width={44}
                              height={44}
                              className="rounded-[var(--radius)] ring-1 ring-rose-500/40"
                            />
                          ))
                        ) : (
                          <p className="text-sm text-[var(--muted)]">—</p>
                        )}
                      </div>
                    </div>
                  </div>
                  {lcd.draft.bans.length ? (
                    <div className="mt-4">
                      <p className="data-label mb-2">Bans</p>
                      <div className="flex flex-wrap gap-1.5">
                        {lcd.draft.bans.map((id) => (
                          <ChampionIcon
                            key={`ban-${id}`}
                            ddragonVersion={ddragonVersion}
                            championId={id}
                            idToKey={idToKey}
                            keyToId={keyToId}
                            width={28}
                            height={28}
                            className="rounded-md opacity-55 grayscale"
                          />
                        ))}
                      </div>
                    </div>
                  ) : (
                    <p className="mt-4 text-sm text-[var(--muted)]">
                      Aguardando bans…
                    </p>
                  )}
                </section>

                <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
                  <h3 className="text-sm font-semibold text-[var(--foreground)]">
                    Alternativas
                  </h3>
                  <ul className="mt-3 space-y-2">
                    {(lockedChampId
                      ? availableRecs.filter((r) => r.championId !== lockedChampId)
                      : availableRecs.slice(1)
                    )
                      .slice(0, 3)
                      .map((r, i) => (
                      <li
                        key={r.championId}
                        className="flex items-center gap-3 rounded-[var(--radius)] bg-[var(--surface-2)] px-3 py-2"
                      >
                        <span className="w-5 text-sm font-bold text-[var(--alttab)]">
                          {i + 1}
                        </span>
                        <ChampionIcon
                          ddragonVersion={ddragonVersion}
                          championId={r.championId}
                          idToKey={idToKey}
                          keyToId={keyToId}
                          width={36}
                          height={36}
                          className="rounded-[var(--radius)]"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium text-[var(--foreground)]">
                            {champName(r.championId) || `#${r.championId}`}
                          </p>
                          <p className="text-xs text-[var(--muted)]">
                            {pct(r.wrInRole)} WR
                          </p>
                        </div>
                        {r.topRune ? (
                          <RunePageIcons
                            primaryStyle={r.topRune.primaryStyle}
                            subStyle={r.topRune.subStyle}
                            keystone={r.topRune.keystone}
                            primaryPerkIds={r.topRune.primaryPerkIds}
                            subPerkIds={r.topRune.subPerkIds}
                            perkIds={r.topRune.perkIds}
                            runeCatalog={runeCatalog}
                            size="sm"
                            showLabels={false}
                          />
                        ) : null}
                      </li>
                    ))}
                    {!availableRecs.length ? (
                      <li className="text-sm text-[var(--muted)]">
                        Aguardando…
                      </li>
                    ) : null}
                  </ul>
                  <Link
                    href={draftHref}
                    className="mt-4 inline-block text-xs text-[var(--muted)] hover:text-[var(--alttab)]"
                  >
                    Seleção manual (fallback)
                  </Link>
                </section>
              </div>
            </>
          )}
        </div>
      ) : null}

      {uiPhase === "inGame" ? (
        <div className="coach-fade space-y-5">
          {inGameDecision ? (
            <DecisionCard decision={inGameDecision} />
          ) : null}

          {goldGlance ? (
            <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-5 py-4">
              <p className="data-label mb-3">Ouro e CS</p>
              <div className="flex flex-wrap gap-2">
                <Stat
                  label="Você (real)"
                  value={`${Math.round(goldGlance.myGold)}g · ${goldGlance.myCs} CS`}
                />
                <Stat
                  label={
                    goldGlance.lanerName
                      ? `Vs ${goldGlance.lanerName} (est.)`
                      : "Vs laner (est.)"
                  }
                  value={
                    goldGlance.lanerProxyDiff != null
                      ? `${formatSigned(goldGlance.lanerProxyDiff)}g · CS ${formatSigned(goldGlance.lanerCsDiff ?? 0)}`
                      : "—"
                  }
                />
                <Stat
                  label="Time (est.)"
                  value={`${formatSigned(goldGlance.teamProxyDiff)}g`}
                />
              </div>
              <p className="mt-2 text-[11px] text-[var(--muted)]">
                Ouro inimigo/time é proxy (K/A/CS) — LCD não expõe ouro real dos
                outros.
              </p>
            </section>
          ) : null}

          <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--shadow-sm)] sm:p-7">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-center gap-4">
                {myChampKey || myChampionId ? (
                  <ChampionIcon
                    ddragonVersion={ddragonVersion}
                    championId={myChampionId || null}
                    nameOrKey={myChampKey || null}
                    idToKey={idToKey}
                    keyToId={keyToId}
                    width={72}
                    height={72}
                    className="rounded-[var(--radius)] ring-1 ring-[var(--border-strong)]"
                  />
                ) : null}
                <div>
                  <p className="data-label">Você</p>
                  <h2 className="text-3xl font-semibold text-[var(--foreground)]">
                    {champName(myChampionId) || myChampKey || "Em jogo"}
                  </h2>
                  <p className="mt-1 text-sm text-[var(--muted)]">
                    {lcd?.game ? formatTime(lcd.game.gameTime) : "—"}
                    {me ? ` · Nv ${me.level}` : ""}
                  </p>
                </div>
              </div>
              {me ? (
                <div className="flex flex-wrap gap-2">
                  <Stat
                    label="Ouro"
                    value={String(Math.round(me.currentGold))}
                  />
                  <Stat
                    label="KDA"
                    value={`${me.kills}/${me.deaths}/${me.assists}`}
                  />
                  <Stat label="CS" value={String(me.creepScore)} />
                </div>
              ) : null}
            </div>

            {ehpBalance ? (
              <p className="mt-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-sm text-[var(--muted-strong)]">
                {ehpBalance.tip}
                {ehpBalance.buys.length ? (
                  <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px] text-[var(--foreground)]">
                    <span className="text-[var(--muted)]">
                      Com {Math.round(me?.currentGold ?? 0)} de ouro:
                    </span>
                    {ehpBalance.buys.map((b) => (
                      <span key={b.itemId} className="inline-flex items-center gap-1.5">
                        <Image
                          src={itemIconUrl(ddragonVersion, b.itemId)}
                          alt=""
                          width={22}
                          height={22}
                          className="rounded ring-1 ring-[var(--border)]"
                        />
                        {itemById.get(b.itemId)?.name ?? b.itemId}
                        <span className="tabular text-[var(--muted-strong)]">
                          +{Math.round(b.ehpGain * 100)}% vida efetiva
                        </span>
                      </span>
                    ))}
                  </span>
                ) : null}
                <span className="mt-1 block text-[11px] text-[var(--muted)]">
                  Só vida e resistências — não conta passivas, escudos, cura nem
                  dano verdadeiro. A build salva continua mandando no resto.
                </span>
              </p>
            ) : null}

            {nextItem && dynamicBuild ? (
              <div className="mt-6 flex items-center gap-5 rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--alttab)]/8 px-5 py-4">
                <Image
                  src={itemIconUrl(ddragonVersion, nextItem.id)}
                  alt=""
                  width={72}
                  height={72}
                  className="rounded-[var(--radius)] ring-2 ring-[var(--alttab)]"
                />
                <div className="min-w-0">
                  <p className="data-label">
                    Próximo item · vs {enemyLanerLabel}
                  </p>
                  <p className="mt-1 text-2xl font-semibold text-[var(--foreground)]">
                    {itemById.get(nextItem.id)?.name ?? `Item ${nextItem.id}`}
                    <span className="ml-2 text-sm font-medium text-[var(--muted-strong)]">
                      · {dynamicBuild.label}
                    </span>
                  </p>
                  <p className="mt-1 text-sm text-[var(--muted-strong)]">
                    {dynamicBuild.source === "saved" || dynamicBuild.source === "community"
                      ? dynamicBuild.reason
                      : `${sampleLabel(dynamicBuild.wr, dynamicBuild.games)} · ${dynamicBuild.reason}`}
                  </p>
                  {me && buyPlan ? (
                    <div className="mt-1 space-y-1 text-sm tabular text-[var(--muted)]">
                      <p>
                        {buyPlan.remaining.toLocaleString("pt-BR")} ouro para fechar
                        {buyPlan.remaining < (itemById.get(nextItem.id)?.gold ?? 0)
                          ? " (já descontando seus componentes)"
                          : ""}{" "}
                        ·{" "}
                        {buyPlan.closeNow ? (
                          <span className="text-[var(--success)]">dá para fechar agora</span>
                        ) : (
                          `faltam ${Math.max(
                            0,
                            Math.round(buyPlan.remaining - me.currentGold),
                          ).toLocaleString("pt-BR")}`
                        )}
                      </p>
                      {!buyPlan.closeNow && buyPlan.buys.length ? (
                        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[var(--foreground)]">
                          <span className="text-[var(--muted)]">Comprar agora:</span>
                          {buyPlan.buys.map((b, i) => (
                            <span key={`${b.itemId}-${i}`} className="inline-flex items-center gap-1.5">
                              <Image
                                src={itemIconUrl(ddragonVersion, b.itemId)}
                                alt=""
                                width={22}
                                height={22}
                                className="rounded ring-1 ring-[var(--border)]"
                              />
                              {itemById.get(b.itemId)?.name ?? b.itemId}
                              <span className="text-[var(--muted-strong)]">
                                {b.cost.toLocaleString("pt-BR")}
                              </span>
                            </span>
                          ))}
                        </p>
                      ) : null}
                      {buyPlan.defensive ? (
                        <p className="text-[var(--warn)]">
                          Morrendo muito?{" "}
                          {itemById.get(buyPlan.defensive.itemId)?.name ?? buyPlan.defensive.itemId}{" "}
                          dá +{Math.round(buyPlan.defensive.gain * 100)}% de vida efetiva
                          {Number.isFinite(buyPlan.defensive.ratio)
                            ? ` — ${buyPlan.defensive.ratio.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}× o que a compra da build rende`
                            : " — a compra da build não dá defesa"}
                          .
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </div>
            ) : dynamicBuild ? (
              <p className="mt-6 text-sm text-[var(--success)]">
                Build ativa completa neste momento ({dynamicBuild.label}).
              </p>
            ) : (
              <p className="mt-6 text-sm text-[var(--muted)]">
                Sem build contextual ainda — jogue mais partidas neste champ.
              </p>
            )}

            {dynamicBuild ? (
              <div className="mt-5">
                <ItemRow
                  items={dynamicBuild.items}
                  ddragonVersion={ddragonVersion}
                  label={dynamicBuild.label}
                  wr={
                    dynamicBuild.source === "saved" || dynamicBuild.source === "community"
                      ? undefined
                      : dynamicBuild.wr
                  }
                  games={
                    dynamicBuild.source === "saved" || dynamicBuild.source === "community"
                      ? undefined
                      : dynamicBuild.games
                  }
                />
              </div>
            ) : null}

            {situational.length ? (
              <div className="mt-4 rounded-[var(--radius)] border border-[var(--border)] px-3 py-2">
                <p className="data-label mb-1.5">Situacional · fora da build</p>
                <ul className="space-y-1.5">
                  {situational.map((s) => (
                    <li key={s.itemId} className="flex items-center gap-2 text-sm">
                      <Image
                        src={itemIconUrl(ddragonVersion, s.itemId)}
                        alt=""
                        width={24}
                        height={24}
                        className="rounded ring-1 ring-[var(--border)]"
                      />
                      <span className="font-medium text-[var(--foreground)]">
                        {itemById.get(s.itemId)?.name ?? s.itemId}
                      </span>
                      <span className="text-[var(--muted)]">— {s.reason}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {me && me.items.length > 0 ? (
              <div className="mt-4">
                <p className="data-label mb-2">Seu inventário</p>
                <div className="flex flex-wrap gap-1.5">
                  {me.items.map((it) => (
                    <Image
                      key={`inv-${it.itemID}-${it.slot ?? 0}`}
                      src={itemIconUrl(ddragonVersion, it.itemID)}
                      alt={it.displayName ?? ""}
                      width={36}
                      height={36}
                      className="rounded-md ring-1 ring-[var(--border)]"
                    />
                  ))}
                </div>
              </div>
            ) : null}

            {tips?.topRune ? (
              <div className="mt-4">
                <p className="data-label mb-2">Suas runas</p>
                <RunePageIcons
                  primaryStyle={tips.topRune.primaryStyle}
                  subStyle={tips.topRune.subStyle}
                  keystone={tips.topRune.keystone}
                  primaryPerkIds={tips.topRune.primaryPerkIds}
                  subPerkIds={tips.topRune.subPerkIds}
                  perkIds={tips.topRune.perkIds}
                  runeCatalog={runeCatalog}
                  size="sm"
                  showLabels={false}
                />
              </div>
            ) : null}
          </section>

          {enemyTeam.length > 0 ? (
            <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <p className="data-label">Laner inimigo · itens</p>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setLanerOverride(null)}
                    className={`rounded-[var(--radius)] px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      lanerOverrideId == null
                        ? "bg-[var(--alttab)] text-white"
                        : "bg-[var(--surface-2)] text-[var(--muted-strong)] hover:text-[var(--foreground)]"
                    }`}
                  >
                    Auto
                    {autoDetectedLanerId
                      ? ` · ${idToKey[autoDetectedLanerId] ?? "?"}`
                      : ""}
                  </button>
                  {enemyTeam.map((p) => {
                    const id = champIdFromName(p.championName);
                    if (!id) return null;
                    const selected = enemyLanerId === id;
                    return (
                      <button
                        key={`laner-chip-${p.riotId}-${id}`}
                        type="button"
                        onClick={() => setLanerOverride(id)}
                        className={`rounded-[var(--radius)] px-2.5 py-1 text-[11px] font-medium transition-colors ${
                          selected
                            ? "bg-rose-600 text-white"
                            : "bg-[var(--surface-2)] text-[var(--muted-strong)] hover:text-[var(--foreground)]"
                        }`}
                      >
                        {p.championName}
                      </button>
                    );
                  })}
                </div>
              </div>
              {lanerOverrideId != null ? (
                <p className="mb-3 text-[11px] text-[var(--muted)]">
                  Laner marcado manualmente — build e gold vs este inimigo.
                </p>
              ) : null}
              <ul className="space-y-3">
                {enemyTeam.map((p) => {
                  const id = champIdFromName(p.championName);
                  const isLaner =
                    enemyLanerId != null && id === enemyLanerId;
                  return (
                    <li key={`eg-${p.riotId}-${p.championName}`}>
                      <button
                        type="button"
                        onClick={() => id > 0 && setLanerOverride(id)}
                        className={`flex w-full flex-wrap items-center gap-3 rounded-[var(--radius)] px-3 py-2 text-left transition-colors ${
                          isLaner
                            ? "bg-rose-500/10 ring-1 ring-rose-500/30"
                            : "bg-[var(--surface-2)] hover:ring-1 hover:ring-[var(--border-strong)]"
                        }`}
                      >
                        <ChampionIcon
                          ddragonVersion={ddragonVersion}
                          championId={id || null}
                          nameOrKey={p.championName}
                          idToKey={idToKey}
                          keyToId={keyToId}
                          alt={p.championName}
                          width={40}
                          height={40}
                          className="rounded-[var(--radius)] ring-1 ring-rose-500/30"
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[var(--foreground)]">
                            {p.championName}
                            {isLaner ? (
                              <span className="ml-2 text-[10px] uppercase tracking-wide text-[var(--danger)]">
                                Laner
                              </span>
                            ) : null}
                          </p>
                          <p className="text-[10px] text-[var(--muted)]">
                            {p.kills}/{p.deaths}/{p.assists} · CS {p.creepScore}
                          </p>
                        </div>
                        <div className="ml-auto flex flex-wrap gap-1">
                          {p.items.length ? (
                            p.items.map((it) => (
                              <Image
                                key={`ei-${p.riotId}-${it.itemID}-${it.slot ?? 0}`}
                                src={itemIconUrl(ddragonVersion, it.itemID)}
                                alt={it.displayName ?? ""}
                                width={28}
                                height={28}
                                className="rounded-md ring-1 ring-[var(--border)]"
                              />
                            ))
                          ) : (
                            <span className="text-xs text-[var(--muted)]">
                              sem itens
                            </span>
                          )}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
              <h3 className="type-title text-base">Contra o laner</h3>
              {(() => {
                const lanerTip =
                  adapt?.vsLanerBuild ??
                  tips?.vsLanerBuild ??
                  (tips?.topBuild
                    ? {
                        ...tips.topBuild,
                        enemyChampionId: enemyLanerId ?? undefined,
                        sampleNote: "Ordem pessoal · sem histórico vs laner",
                      }
                    : null);
                if (!lanerTip) {
                  return (
                    <p className="mt-3 text-sm text-[var(--muted)]">
                      {adapt?.notes.find((n) =>
                        n.toLowerCase().includes("laner"),
                      ) ?? "Sincronize mais partidas em Config."}
                    </p>
                  );
                }
                return (
                  <div className="mt-3 space-y-2">
                    <p className="text-sm text-[var(--muted-strong)]">
                      {lanerTip.enemyChampionId
                        ? `Vs ${champName(lanerTip.enemyChampionId)}`
                        : "Contexto de lane"}
                      {lanerTip.sampleNote ? ` · ${lanerTip.sampleNote}` : ""}
                    </p>
                    <ItemRow
                      items={lanerTip.items}
                      ddragonVersion={ddragonVersion}
                      label="Build"
                      wr={lanerTip.wr}
                      games={lanerTip.games}
                    />
                    {adapt?.notes
                      .filter((n) => n.toLowerCase().includes("laner") || n.toLowerCase().includes("lane") || n.toLowerCase().includes("role"))
                      .slice(0, 1)
                      .map((n) => (
                        <p key={n} className="text-xs text-[var(--muted)]">
                          {n}
                        </p>
                      ))}
                  </div>
                );
              })()}
            </section>

            <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
              <h3 className="type-title text-base">Contra esta comp</h3>
              {(() => {
                const compTip =
                  adapt?.vsCompBuild ??
                  tips?.vsCompBuild ??
                  (tips?.topBuild
                    ? {
                        ...tips.topBuild,
                        sampleNote: "Ordem pessoal · sem overlap desta comp",
                      }
                    : null);
                if (!compTip) {
                  return (
                    <p className="mt-3 text-sm text-[var(--muted)]">
                      {adapt?.notes.find((n) =>
                        n.toLowerCase().includes("overlap"),
                      ) ?? "Sincronize mais partidas em Config."}
                    </p>
                  );
                }
                return (
                  <div className="mt-3 space-y-2">
                    <p className="text-sm text-[var(--muted-strong)]">
                      {compTip.sampleNote ??
                        (compTip.overlap != null
                          ? `Overlap ${compTip.overlap}`
                          : "Contexto de composição")}
                    </p>
                    <ItemRow
                      items={compTip.items}
                      ddragonVersion={ddragonVersion}
                      label="Build"
                      wr={compTip.wr}
                      games={compTip.games}
                    />
                    {adapt?.notes
                      .filter(
                        (n) =>
                          n.toLowerCase().includes("overlap") ||
                          n.toLowerCase().includes("comp"),
                      )
                      .slice(0, 1)
                      .map((n) => (
                        <p key={n} className="text-xs text-[var(--muted)]">
                          {n}
                        </p>
                      ))}
                  </div>
                );
              })()}
            </section>
          </div>

          {myTeam.length > 1 ? (
            <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
              <p className="data-label mb-2">Aliados</p>
              <div className="flex flex-wrap gap-3">
                {myTeam
                  .filter((p) => !p.isMe)
                  .map((p) => (
                    <div
                      key={`ag-${p.riotId}-${p.championName}`}
                      className="flex items-center gap-2"
                    >
                      <ChampionIcon
                        ddragonVersion={ddragonVersion}
                        championId={champIdFromName(p.championName) || null}
                        nameOrKey={p.championName}
                        idToKey={idToKey}
                        keyToId={keyToId}
                        alt={p.championName}
                        width={32}
                        height={32}
                        className="rounded-[var(--radius)]"
                      />
                      <p className="text-xs text-[var(--muted-strong)]">
                        {p.championName}
                      </p>
                    </div>
                  ))}
              </div>
            </section>
          ) : null}
        </div>
      ) : null}

      {uiPhase === "postGame" ? (
        <div className="coach-fade space-y-4">
          {postGamePollExhausted &&
          (!advice?.syncedNewMatch || advice.lastGame.win == null) ? (
            <div
              className="rounded-[var(--radius)] border border-[var(--warn)]/35 bg-[var(--warn)]/10 px-3 py-2 text-sm"
              role="status"
            >
              <p className="text-[var(--foreground)]">
                Resultado ainda não indexado na Riot. Aguarde ou sincronize o
                histórico.
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setPostGamePollExhausted(false);
                    void fetchAdvice();
                  }}
                >
                  Tentar de novo
                </Button>
                <Button href="/config" size="sm" variant="ghost">
                  Sync em Config
                </Button>
              </div>
            </div>
          ) : null}
          {advice ? (
            <>
              <SessionAdviceAlert
                advice={advice}
                onDismiss={() => {
                  setAdvice(null);
                  wasInGame.current = false;
                  setUiPhase("idle");
                }}
                onRefresh={() => void fetchAdvice()}
              />
              {advice.lastGame.timelineHints?.length ? (
                <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm">
                  <p className="data-label">Timeline da última</p>
                  <ul className="mt-2 space-y-1 text-[var(--muted-strong)]">
                    {advice.lastGame.timelineHints.map((h) => (
                      <li key={h}>· {h}</li>
                    ))}
                  </ul>
                </section>
              ) : null}
              <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm">
                <p className="data-label">Plano da próxima fila</p>
                <p className="mt-1 text-[var(--foreground)]">
                  {advice.nextPlan.verb}
                  {advice.lp.lastMatchDelta != null
                    ? ` · última ~${advice.lp.lastMatchDelta >= 0 ? "+" : ""}${advice.lp.lastMatchDelta} PDL`
                    : ""}
                </p>
                <p className="mt-1 text-[var(--muted)]">
                  Meta +{advice.lp.goal}
                  {advice.lp.delta != null
                    ? ` · agora ${advice.lp.delta >= 0 ? "+" : ""}${advice.lp.delta}`
                    : advice.lp.snapshotStale
                      ? " · PDL?"
                      : ""}
                  {advice.bestWindowLabel
                    ? ` · melhor bloco ${advice.bestWindowLabel}`
                    : ""}
                </p>
                <StaleLpHint
                  stale={advice.lp.snapshotStale}
                  variant="banner"
                  className="mt-2"
                />
                <div className="mt-3 flex flex-wrap gap-2">
                  {advice.decision !== "stop" ? (
                    <Button href="/coach" size="sm">
                      Continuar no Coach
                    </Button>
                  ) : (
                    <Button href="/" size="sm">
                      Encerrar no Hub
                    </Button>
                  )}
                </div>
              </section>
            </>
          ) : (
            <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-6">
              <p className="text-sm text-[var(--alttab)]">
                Avaliando PDL e se vale continuar a sessão…
              </p>
            </section>
          )}
          <ItemAdherence />
          <Button
            variant="secondary"
            onClick={() => {
              setAdvice(null);
              wasInGame.current = false;
              setUiPhase("idle");
            }}
          >
            Voltar a aguardar
          </Button>
        </div>
      ) : null}
    </div>
  );
}
