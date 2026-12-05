"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { Tabs } from "@/components/ui";

export type BuildsTabId = "arsenal" | "calc";

export function parseBuildsTab(raw: string | null | undefined): BuildsTabId {
  if (raw === "calc" || raw === "calculator" || raw === "calculadora") {
    return "calc";
  }
  return "arsenal";
}

type Props = {
  arsenal: ReactNode;
  calculator: ReactNode;
  buildCount: number;
};

/**
 * Duas seções distintas sob /builds: Arsenal (cadastro Coach) e Calculadora.
 */
export function BuildsTabs({ arsenal, calculator, buildCount }: Props) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const tab = parseBuildsTab(searchParams.get("tab"));

  function setTab(next: BuildsTabId) {
    const params = new URLSearchParams(searchParams.toString());
    if (next === "arsenal") params.delete("tab");
    else params.set("tab", next);
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[var(--border)] pb-3">
        <div className="min-w-0">
          <p className="data-label">Builds</p>
          <h1 className="mt-1 type-display text-3xl text-[var(--foreground)]">
            {tab === "calc" ? "Calculadora" : "Arsenal"}
          </h1>
          <p className="mt-1.5 max-w-xl text-sm text-[var(--muted)]">
            {tab === "calc"
              ? "Estimativa de atributos, AA e skills (seu histórico + comunidade + Meraki). Não alimenta o Coach."
              : (
                <>
                  Builds salvas para o{" "}
                  <Link
                    href="/coach"
                    className="text-[var(--alttab)] hover:underline"
                  >
                    Coach
                  </Link>
                  . Ordem de itens do seu pool, inclusive vs laner.
                </>
              )}
          </p>
        </div>
        <Tabs
          ariaLabel="Seções de builds"
          value={tab}
          onChange={setTab}
          items={[
            {
              id: "arsenal",
              label: "Arsenal",
              hint: "Builds salvas para o Coach",
              badge: buildCount > 0 ? buildCount : undefined,
            },
            {
              id: "calc",
              label: "Calculadora",
              hint: "Simulador de atributos e skills",
            },
          ]}
        />
      </div>

      {tab === "arsenal" ? arsenal : calculator}
    </div>
  );
}
