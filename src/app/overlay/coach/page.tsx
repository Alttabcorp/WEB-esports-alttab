import { Suspense } from "react";
import { ObsCoachOverlay } from "@/components/ObsCoachOverlay";
import { getAppProfile } from "@/lib/db/persist";

export const metadata = {
  title: "Overlay · Coach",
  robots: { index: false, follow: false },
};

export default async function OverlayCoachPage() {
  const profile = await getAppProfile();

  if (!profile) {
    return (
      <div className="obs-coach p-4 text-base font-semibold text-white/70">
        Configure o perfil no League Persua.
      </div>
    );
  }

  return (
    <Suspense
      fallback={
        <div className="obs-coach p-4 text-base font-semibold text-white/70">
          …
        </div>
      }
    >
      <ObsCoachOverlay platform={profile.platform} puuid={profile.puuid} />
    </Suspense>
  );
}
