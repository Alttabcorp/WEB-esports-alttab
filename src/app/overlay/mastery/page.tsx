import { Suspense } from "react";
import { ObsMasteryOverlay } from "@/components/ObsMasteryOverlay";
import { getDdragonVersion } from "@/lib/ddragon";

export const metadata = {
  title: "Overlay · Maestria",
  robots: { index: false, follow: false },
};

export default async function OverlayMasteryPage() {
  const ddragonVersion = await getDdragonVersion();

  return (
    <Suspense
      fallback={
        <div className="obs-score p-3 text-lg font-semibold text-white/70">
          …
        </div>
      }
    >
      <ObsMasteryOverlay ddragonVersion={ddragonVersion} />
    </Suspense>
  );
}
