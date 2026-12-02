"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { useEffect } from "react";

export type AnaliseTabId = "ranking" | "stats";

/** Aceita tab legado `stats` → mesmo workspace (ranking). */
export function parseAnaliseTab(raw: string | null | undefined): AnaliseTabId {
  if (raw === "quando") return "ranking";
  if (raw === "stats" || raw === "ranking") return raw;
  return "ranking";
}

type Props = {
  /** Workspace único (lista + detalhe). */
  workspace: ReactNode;
  /** Faixa opcional (WR / prática) acima da lista. */
  accountStrip?: ReactNode;
};

/**
 * Análise = um master-detail. Tabs Ranking/Estatísticas foram fundidas:
 * `?tab=stats` ainda funciona (redirect visual para o mesmo workspace).
 */
export function AnaliseTabs({ workspace, accountStrip }: Props) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const tab = parseAnaliseTab(searchParams.get("tab"));

  useEffect(() => {
    if (tab !== "stats") return;
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", "ranking");
    router.replace(`/analise?${params.toString()}`, { scroll: false });
  }, [tab, searchParams, router]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2">
        <p className="text-sm text-[var(--muted-strong)]">
          Stats · builds · matchups por lane
        </p>
        <div className="flex items-center gap-2">
          <Link
            href="/quando"
            className="inline-flex min-h-9 items-center px-2 text-sm text-[var(--alttab)] hover:underline"
            prefetch={false}
          >
            Padrões
          </Link>
          <Link
            href="/"
            className="inline-flex min-h-9 items-center px-2 text-sm text-[var(--muted-strong)] hover:text-[var(--alttab)]"
            prefetch={false}
          >
            ← Início
          </Link>
        </div>
      </div>

      {accountStrip}
      {workspace}
    </div>
  );
}
