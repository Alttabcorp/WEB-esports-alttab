import { Suspense } from "react";
import Link from "next/link";
import { BuildCalculatorPanel } from "@/components/BuildCalculatorPanel";
import { BuildsTabs } from "@/components/BuildsTabs";
import { SavedBuildsManager } from "@/components/SavedBuildsManager";
import { PrepGate } from "@/components/PrepGate";
import {
  getChampionStatsCatalog,
  getDdragonVersion,
  getItemCatalog,
} from "@/lib/ddragon";
import { getAppProfile, listSavedBuilds } from "@/lib/db/persist";
import { db } from "@/lib/db";

export default async function BuildsPage() {
  const profile = await getAppProfile();
  if (!profile) {
    return (
      <PrepGate
        title="Salve seu perfil"
        detail="Configure o invocador em Config para cadastrar builds."
        configOnly
      />
    );
  }

  const ddragonVersion = await getDdragonVersion();
  const [champions, items, builds, mostPlayed] = await Promise.all([
    getChampionStatsCatalog(ddragonVersion),
    getItemCatalog(ddragonVersion),
    listSavedBuilds(),
    db.playerMatch.groupBy({
      by: ["championId"],
      where: { playerId: profile.playerId },
      _count: { championId: true },
      orderBy: { _count: { championId: "desc" } },
      take: 12,
    }),
  ]);

  const idToKey: Record<number, string> = {};
  for (const c of champions) idToKey[c.id] = c.key;
  const catalogLite = champions.map(({ id, key, name }) => ({
    id,
    key,
    name,
  }));

  return (
    <div className="mx-auto flex max-w-[96rem] flex-col gap-4 py-4 sm:py-8">
      <Link
        href="/"
        className="w-fit text-sm text-[var(--alttab-soft)] hover:underline"
      >
        ← Início
      </Link>

      <Suspense
        fallback={
          <p className="text-sm text-[var(--muted)]">Carregando…</p>
        }
      >
        <BuildsTabs
          buildCount={builds.length}
          arsenal={
            <>
              {builds.length === 0 ? (
                <p className="rounded-[var(--radius)] border border-dashed border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--muted-strong)]">
                  Nenhuma build salva ainda. Cadastre a ordem de itens do seu
                  pool — o Coach usa no in-game, inclusive contra o laner quando
                  você marcar o inimigo.
                </p>
              ) : null}
              <SavedBuildsManager
                initialBuilds={builds}
                champions={catalogLite}
                items={items}
                ddragonVersion={ddragonVersion}
                idToKey={idToKey}
              />
            </>
          }
          calculator={
            <BuildCalculatorPanel
              champions={champions}
              items={items}
              ddragonVersion={ddragonVersion}
              idToKey={idToKey}
              defaultChampionId={mostPlayed[0]?.championId ?? null}
              pinnedChampionIds={mostPlayed.map((m) => m.championId)}
            />
          }
        />
      </Suspense>
    </div>
  );
}
