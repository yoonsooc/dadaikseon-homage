"use client";

// 깬 화면의 번쩍임(lib/escape의 breakKick, 값 config/escape의 BREAK.kick). 가장 최근에 깬 탑 TV 하나에만 걸리고, 깬 뒤의 시각만의 함수입니다.
// - 화면 면: 금 간 덮개(TowerNoise의 cracks) 위에 흰빛을 가산 혼합으로 얹어 바로 켰다가 flash.seconds에 끔
// - 둘레 번짐: 화면 둘레 번짐 판(screenLight의 GLOW_GEOMETRY·GLOW_TEXTURE)을 화면 가운데를 중심으로 grow배까지 키우며 끔
// 번쩍이는 동안만 보이므로 드로 콜은 그때만 둘 늡니다. 동작 줄이기에서는 퍼지지 않고 번쩍이기만 합니다. 포인터 판정에서 빠집니다.

import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { AdditiveBlending, Matrix4, type Mesh, type MeshBasicMaterial } from "three";
import { SCREEN_CENTER } from "@/config/monitors";
import { breakKick } from "@/lib/escape";
import { FRONT_Z } from "./crtGeometry";
import { breakSignals } from "./escapeSignals";
import { GLOW_GEOMETRY, GLOW_TEXTURE, NO_RAYCAST } from "./screenLight";
import { SCREEN_GEOMETRY, TV_MATRICES } from "./towerParts";

const toCenter = new Matrix4().makeTranslation(SCREEN_CENTER[0], SCREEN_CENTER[1], FRONT_Z);
const fromCenter = new Matrix4().makeTranslation(-SCREEN_CENTER[0], -SCREEN_CENTER[1], -FRONT_Z);
const grown = new Matrix4();

export function BreakFlash() {
  const face = useRef<Mesh>(null);
  const halo = useRef<Mesh>(null);
  const reduced = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)"), []);

  useFrame(() => {
    const last = breakSignals.breaks.at(-1);
    const kick = last ? breakKick(performance.now() / 1000 - last.at, reduced.matches) : null;
    const on = !!last && !!kick && kick.flash > 0 && !!TV_MATRICES[last.index];
    for (const mesh of [face.current, halo.current]) if (mesh) mesh.visible = on;
    if (!on || !face.current || !halo.current) return;
    const tv = TV_MATRICES[last.index];
    face.current.matrix.copy(tv);
    face.current.matrixWorldNeedsUpdate = true;
    (face.current.material as MeshBasicMaterial).opacity = kick.flash;
    grown.makeScale(kick.grow, kick.grow, 1);
    halo.current.matrix.copy(tv).multiply(toCenter).multiply(grown).multiply(fromCenter);
    halo.current.matrixWorldNeedsUpdate = true;
    (halo.current.material as MeshBasicMaterial).opacity = kick.flash;
  });

  return (
    <>
      <mesh ref={face} geometry={SCREEN_GEOMETRY} matrixAutoUpdate={false} visible={false} frustumCulled={false} raycast={NO_RAYCAST} renderOrder={2}>
        <meshBasicMaterial
          color="#fff8ee"
          transparent
          opacity={0}
          blending={AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
          fog={false}
          polygonOffset
          polygonOffsetFactor={-6}
          polygonOffsetUnits={-24}
        />
      </mesh>
      <mesh ref={halo} geometry={GLOW_GEOMETRY} matrixAutoUpdate={false} visible={false} frustumCulled={false} raycast={NO_RAYCAST} renderOrder={2}>
        <meshBasicMaterial
          map={GLOW_TEXTURE}
          color="#fff1dc"
          transparent
          opacity={0}
          blending={AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
          fog={false}
          polygonOffset
          polygonOffsetFactor={-6}
          polygonOffsetUnits={-24}
        />
      </mesh>
    </>
  );
}
