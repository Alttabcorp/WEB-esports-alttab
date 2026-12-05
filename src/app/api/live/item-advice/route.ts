import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getAppProfile } from "@/lib/db/persist";
import { readAdviceGames, recordAdviceEvent } from "@/lib/live/itemAdvice";
import { summarizeAdherence } from "@/lib/live/itemAdviceStats";

/** gameCreation vem antes do relógio do jogo zerar (lobby + carregamento). */
const LINK_BEFORE_MS = 8 * 60_000;
const LINK_AFTER_MS = 60_000;

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      championId?: number;
      gameTime?: number;
      rec?: number | null;
      bought?: number;
    };
    const championId = Number(body.championId);
    const bought = Number(body.bought);
    const gameTime = Number(body.gameTime);
    if (!(championId > 0) || !(bought > 0) || !Number.isFinite(gameTime)) {
      return NextResponse.json({ error: "payload inválido" }, { status: 400 });
    }
    const profile = await getAppProfile();
    if (!profile?.puuid) return NextResponse.json({ ok: false });
    await recordAdviceEvent({
      puuid: profile.puuid,
      championId,
      gameTime,
      rec: body.rec && body.rec > 0 ? Number(body.rec) : null,
      bought,
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "Falha ao registrar" }, { status: 500 });
  }
}

export async function GET() {
  try {
    const profile = await getAppProfile();
    if (!profile?.puuid || !profile.playerId) {
      return NextResponse.json({ summary: null });
    }
    const games = await readAdviceGames(profile.puuid);
    if (games.length === 0) return NextResponse.json({ summary: summarizeAdherence([]) });
    const oldest = Math.min(...games.map((g) => g.startedAt)) - LINK_BEFORE_MS;
    const matches = await db.playerMatch.findMany({
      where: {
        playerId: profile.playerId,
        championId: { in: [...new Set(games.map((g) => g.championId))] },
        match: { gameCreation: { gte: BigInt(Math.floor(oldest)) } },
      },
      select: { championId: true, win: true, match: { select: { gameCreation: true } } },
    });
    const rows = games.map((game) => {
      const hit = matches.find((m) => {
        const created = Number(m.match.gameCreation);
        return (
          m.championId === game.championId &&
          created >= game.startedAt - LINK_BEFORE_MS &&
          created <= game.startedAt + LINK_AFTER_MS
        );
      });
      return { game, win: hit ? hit.win : null };
    });
    return NextResponse.json({ summary: summarizeAdherence(rows) });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "Falha ao ler adesão" }, { status: 500 });
  }
}
