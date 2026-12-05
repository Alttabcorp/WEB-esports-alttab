export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.COMMUNITY_CRAWLER === "off") return;
  const { startCommunityCrawler } = await import("@/lib/meta/crawler");
  startCommunityCrawler();
}
