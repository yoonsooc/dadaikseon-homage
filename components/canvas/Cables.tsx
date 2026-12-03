"use client";

// 탑으로 모이는 케이블(내장 MeshStandardMaterial 하나, 지오메트리 하나 = 드로 콜 하나, 포인터 판정에서 빠짐).
// 배치는 lib/cables의 cableLayout(필드 TV마다 하나 + 지평선에서 오는 것들, 받침 가까이에서 다발로), 값은 config/world의 CABLES.
// 관을 바닥에 눌러 눕히고, 발광 맵의 점선이 관을 따라 탑 쪽으로 흐릅니다(맵의 offset만 움직임, 동작 줄이기에서 멈춤).
// 안테나를 끊으면(탈출 E) 깜빡이며 꺼지고 되감으면 다시 켜집니다(cableGlow, E만의 함수). 불투명 재질이라 두 렌더러에서 같게 보입니다.

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { CanvasTexture, CatmullRomCurve3, type MeshStandardMaterial, RepeatWrapping, SRGBColorSpace, TubeGeometry, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { FIELD_CLUSTERS } from "@/config/monitors";
import { CABLES } from "@/config/world";
import { cableGlow, cableLayout } from "@/lib/cables";
import { FIELD_TVS, TOWER_PLINTH } from "@/lib/tvs";
import { escapeSignals } from "./escapeSignals";
import { NO_RAYCAST } from "./screenLight";

const GLOW = CABLES.glow;

/** 모든 케이블을 합친 관. 텍스처 u는 길이(m) / 점선 주기 + 케이블마다의 위상이라 점선 간격이 어디서나 같음 */
const CABLE_GEOMETRY = (() => {
  const plinth = TOWER_PLINTH[0]?.radius ?? 8;
  const cables = cableLayout(
    FIELD_TVS.map((tv) => ({ x: tv.position[0], z: tv.position[2] })),
    FIELD_CLUSTERS.map((cluster) => cluster.azimuth),
    plinth,
  );
  const tubes = cables.map((cable) => {
    const curve = new CatmullRomCurve3(
      cable.points.map(([x, z]) => new Vector3(x, 0, z)),
      false,
      "centripetal",
    );
    const length = curve.getLength();
    const tube = new TubeGeometry(curve, Math.max(8, Math.ceil(length / CABLES.segment)), cable.radius, CABLES.radial, false);
    // 바닥에 눌러 눕힘(아랫면이 바닥에 닿게)
    tube.scale(1, CABLES.flatten, 1);
    tube.translate(0, cable.radius * CABLES.flatten, 0);
    const uv = tube.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setX(k, (uv.getX(k) * length) / GLOW.dash + cable.phase);
    return tube;
  });
  const merged = mergeGeometries(tubes);
  tubes.forEach((tube) => tube.dispose());
  return merged;
})();

/** 점선 한 주기: 앞 duty 몫이 빛(양끝이 부드러움), 나머지는 검정 */
function dashTexture(): CanvasTexture {
  const w = 64;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = 4;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, w, 4);
  const lit = GLOW.duty * w;
  const g = ctx.createLinearGradient(0, 0, lit, 0);
  g.addColorStop(0, "#000000");
  g.addColorStop(0.25, "#ffffff");
  g.addColorStop(0.75, "#ffffff");
  g.addColorStop(1, "#000000");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, lit, 4);
  const texture = new CanvasTexture(canvas);
  texture.wrapS = RepeatWrapping;
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

export function Cables() {
  const dash = useMemo(() => dashTexture(), []);
  useEffect(() => () => dash.dispose(), [dash]);
  const material = useRef<MeshStandardMaterial>(null);
  const reduced = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)"), []);

  useFrame(({ clock }) => {
    const m = material.current;
    if (!m) return;
    m.emissiveIntensity = GLOW.intensity * cableGlow(escapeSignals.elapsed);
    // 점선이 탑 쪽(u가 느는 쪽)으로 흐름
    if (m.emissiveMap) m.emissiveMap.offset.x = reduced.matches ? 0 : -(((clock.elapsedTime * GLOW.speed) / GLOW.dash) % 1);
  });

  return (
    <mesh geometry={CABLE_GEOMETRY} raycast={NO_RAYCAST} dispose={null}>
      <meshStandardMaterial
        ref={material}
        color={CABLES.color}
        roughness={0.6}
        metalness={0.1}
        emissive={GLOW.color}
        emissiveMap={dash}
        emissiveIntensity={GLOW.intensity}
      />
    </mesh>
  );
}
