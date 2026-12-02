import { Suspense } from "react";
import { ObsMascotOverlay } from "@/components/ObsMascotOverlay";

export const metadata = {
  title: "Overlay · Mascote Ornn",
  robots: { index: false, follow: false },
};

export default function OverlayMascotPage() {
  return (
    <Suspense
      fallback={
        <div className="obs-score flex h-dvh items-center justify-center p-3 text-lg font-semibold text-white/70">
          Carregando Ornn…
        </div>
      }
    >
      <ObsMascotOverlay />
    </Suspense>
  );
}
