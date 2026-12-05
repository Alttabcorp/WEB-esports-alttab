import { Suspense } from "react";
import { ObsRotatorOverlay } from "@/components/ObsRotatorOverlay";
import { getDdragonVersion } from "@/lib/ddragon";

export const metadata = {
  title: "Overlay · Painel rotativo",
  robots: { index: false, follow: false },
};

export default async function OverlayRotatorPage() {
  const ddragonVersion = await getDdragonVersion();
  return (
    <Suspense fallback={null}>
      <ObsRotatorOverlay ddragonVersion={ddragonVersion} />
    </Suspense>
  );
}
