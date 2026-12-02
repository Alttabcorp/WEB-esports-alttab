import { Suspense } from "react";
import { ObsDayScoreOverlay } from "@/components/ObsDayScoreOverlay";

export const metadata = {
  title: "Overlay · Placar do dia",
  robots: { index: false, follow: false },
};

export default function OverlayDayPage() {
  return (
    <Suspense
      fallback={
        <div className="obs-score p-3 text-lg font-semibold text-white/70">
          …
        </div>
      }
    >
      <ObsDayScoreOverlay />
    </Suspense>
  );
}
