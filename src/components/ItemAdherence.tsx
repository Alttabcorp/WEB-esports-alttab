"use client";

import { useEffect, useState } from "react";
import type { AdherenceSummary } from "@/lib/live/itemAdviceStats";
import { MIN_ADHERENCE_GAMES, MIN_ADHERENCE_GROUP } from "@/lib/live/itemAdviceStats";

const pctOf = (wins: number, games: number) =>
  games > 0 ? `${Math.round((wins / games) * 100)}%` : "—";

export function ItemAdherence() {
  const [summary, setSummary] = useState<AdherenceSummary | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/live/item-advice")
      .then((res) => res.json())
      .then((data: { summary?: AdherenceSummary | null }) => {
        if (!cancelled) setSummary(data.summary ?? null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  if (!summary || summary.games === 0) return null;
  const adherence = summary.events > 0 ? summary.followedEvents / summary.events : 0;

  return (
    <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 text-sm">
      <p className="data-label">Recomendação de itens</p>
      <p className="mt-1 text-[var(--foreground)]">
        Você fechou o item recomendado em {summary.followedEvents} de {summary.events} compras (
        {Math.round(adherence * 100)}%), em {summary.games} partida
        {summary.games === 1 ? "" : "s"}.
      </p>
      {summary.comparable ? (
        <p className="mt-1 text-[var(--muted-strong)]">
          Seguindo: {pctOf(summary.following.wins, summary.following.games)} WR (
          {summary.following.games}j) · Desviando:{" "}
          {pctOf(summary.deviating.wins, summary.deviating.games)} WR ({summary.deviating.games}j).{" "}
          <span className="text-[var(--muted)]">
            Correlação, não causa — quem está perdendo também tende a desviar.
          </span>
        </p>
      ) : (
        <p className="mt-1 text-[var(--muted)]">
          WR seguindo vs desviando aparece com {MIN_ADHERENCE_GAMES}+ partidas ligadas ao
          resultado e {MIN_ADHERENCE_GROUP}+ em cada lado (agora: {summary.following.games}{" "}
          seguindo, {summary.deviating.games} desviando).
        </p>
      )}
    </section>
  );
}
