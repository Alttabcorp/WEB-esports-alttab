const BAND_LABEL: Record<string, string> = {
  IRON: "Ferro",
  BRONZE: "Bronze",
  SILVER: "Prata",
  GOLD: "Ouro",
  PLATINUM: "Platina",
  EMERALD: "Esmeralda",
  DIAMOND: "Diamante",
  HIGH: "Alto elo",
};

export function bandLabel(band: string): string {
  return BAND_LABEL[band] ?? band;
}
