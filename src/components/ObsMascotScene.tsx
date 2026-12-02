"use client";

import { Suspense, useEffect, useMemo } from "react";
import { Canvas } from "@react-three/fiber";
import {
  Bounds,
  Center,
  ContactShadows,
  useAnimations,
  useGLTF,
} from "@react-three/drei";
import { LoopRepeat } from "three";
import type { MascotAnimId } from "@/lib/live/mascotAnims";
import { DEFAULT_MASCOT_PUBLIC } from "@/lib/live/mascotPublic";

function MascotModel({
  anim,
  modelUrl,
}: {
  anim: MascotAnimId;
  modelUrl: string;
}) {
  const { scene, animations } = useGLTF(modelUrl);
  const { actions, names } = useAnimations(animations, scene);

  const clipName = useMemo(() => {
    if (names.includes(anim)) return anim;
    if (names.includes("DanceLoop")) return "DanceLoop";
    if (names.includes("Idle1_Base")) return "Idle1_Base";
    const idle = names.find((n) => /idle/i.test(n));
    if (idle) return idle;
    const dance = names.find((n) => /dance/i.test(n));
    if (dance) return dance;
    return names[0] ?? null;
  }, [anim, names]);

  useEffect(() => {
    if (!clipName) return;
    const action = actions[clipName];
    if (!action) return;

    for (const a of Object.values(actions)) {
      a?.fadeOut(0.2);
    }
    action.reset().fadeIn(0.35).play();
    if (
      /idle|dance|run|loop|forge/i.test(clipName)
    ) {
      action.setLoop(LoopRepeat, Infinity);
    }

    return () => {
      action.fadeOut(0.2);
    };
  }, [actions, clipName]);

  return (
    <Center>
      <primitive object={scene} />
    </Center>
  );
}

type Props = {
  anim: MascotAnimId;
  /** URL do GLB (default Ornn ou /api/live/mascot/file?v=…). */
  modelUrl?: string;
  className?: string;
  heightClass?: string;
};

/**
 * Viewer 3D transparente — Browser Source / prévia Live.
 */
export function ObsMascotScene({
  anim,
  modelUrl = DEFAULT_MASCOT_PUBLIC,
  className = "",
  heightClass = "h-full min-h-[280px] w-full",
}: Props) {
  return (
    <div className={`${heightClass} ${className}`}>
      <Canvas
        camera={{ position: [0, 1.1, 3.2], fov: 35, near: 0.1, far: 100 }}
        gl={{
          alpha: true,
          antialias: true,
          powerPreference: "high-performance",
        }}
        dpr={[1, 1.75]}
        style={{ background: "transparent" }}
      >
        <ambientLight intensity={0.55} />
        <directionalLight
          position={[3.5, 6, 2]}
          intensity={1.35}
          castShadow={false}
        />
        <directionalLight position={[-2.5, 2, -2]} intensity={0.35} />
        <Suspense fallback={null}>
          <Bounds fit clip observe margin={1.15} key={modelUrl}>
            <MascotModel anim={anim} modelUrl={modelUrl} />
          </Bounds>
          <ContactShadows
            position={[0, -0.01, 0]}
            opacity={0.35}
            scale={8}
            blur={2.4}
            far={3}
          />
        </Suspense>
      </Canvas>
    </div>
  );
}
