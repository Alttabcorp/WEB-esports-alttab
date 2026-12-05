import { Suspense } from "react";
import { ObsRecapOverlay } from "@/components/ObsRecapOverlay";
import { getDdragonVersion } from "@/lib/ddragon";

export const metadata = {
  title: "Overlay · Resumo da partida",
  robots: { index: false, follow: false },
};

export default async function OverlayRecapPage() {
  const ddragonVersion = await getDdragonVersion();
  return (
    <Suspense fallback={null}>
      <ObsRecapOverlay ddragonVersion={ddragonVersion} />
    </Suspense>
  );
}
