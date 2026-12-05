/**
 * Recomendação do Coach vs o item que você fechou, por partida. Serve para
 * medir adesão e — só com amostra — comparar WR seguindo vs não seguindo.
 */

/** Abaixo disso a comparação de WR é ruído. */
export const MIN_ADHERENCE_GAMES = 30;
/** Cada lado (seguiu / não seguiu) precisa disso para mostrar WR. */
export const MIN_ADHERENCE_GROUP = 10;

export type AdviceEvent = { rec: number | null; bought: number; t: number };
export type AdviceGame = { championId: number; startedAt: number; events: AdviceEvent[] };

/** Seguiu se fechou o recomendado em pelo menos metade das compras com recomendação. */
export function gameFollowed(game: AdviceGame): boolean | null {
  const eligible = game.events.filter((e) => e.rec != null);
  if (eligible.length === 0) return null;
  const hits = eligible.filter((e) => e.rec === e.bought).length;
  return hits / eligible.length >= 0.5;
}

export type AdherenceSummary = {
  games: number;
  events: number;
  followedEvents: number;
  /** Partidas já ligadas ao resultado (vitória/derrota). */
  linked: number;
  following: { games: number; wins: number };
  deviating: { games: number; wins: number };
  comparable: boolean;
};

export function summarizeAdherence(
  rows: { game: AdviceGame; win: boolean | null }[],
): AdherenceSummary {
  let games = 0;
  let events = 0;
  let followedEvents = 0;
  let linked = 0;
  const following = { games: 0, wins: 0 };
  const deviating = { games: 0, wins: 0 };
  for (const { game, win } of rows) {
    const followed = gameFollowed(game);
    if (followed == null) continue;
    games += 1;
    const eligible = game.events.filter((e) => e.rec != null);
    events += eligible.length;
    followedEvents += eligible.filter((e) => e.rec === e.bought).length;
    if (win == null) continue;
    linked += 1;
    const side = followed ? following : deviating;
    side.games += 1;
    if (win) side.wins += 1;
  }
  return {
    games,
    events,
    followedEvents,
    linked,
    following,
    deviating,
    comparable:
      linked >= MIN_ADHERENCE_GAMES &&
      following.games >= MIN_ADHERENCE_GROUP &&
      deviating.games >= MIN_ADHERENCE_GROUP,
  };
}
