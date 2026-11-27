"use client";

import { useEffect, useMemo } from "react";
import { BufferAttribute, BufferGeometry, DoubleSide, MeshStandardMaterial } from "three";
import { HALL_LOOK, HALL_REFLECT, RAMP } from "@/config/hall";
import { SURFACE } from "@/config/surface";
import { uvRepeat } from "@/lib/surface";
import { useEnvReflection } from "./envLight";
import { hallSurface } from "./hallSurface";
import { tiled, useSurface } from "./surfaces";
import { RAMP_OUTER, RAMP_SWEEP, rampEndCollider, rampHeightAt } from "@/lib/hall";

// 나선 경사로(판 + 탑 쪽 난간벽 + 나무 손잡이 + 끝의 막이 벽). 홀 벽·천장이 무너지는 동안에도 서 있다가 번쩍임 꼭대기에 잔해와 함께
// 사라지므로(Phase 13a 뒤 사용자 결정, EraWorld) 홀(Hall)과 따로 둡니다. 모양은 lib/hall.ts의 높이 함수(rampHeightAt)를 그대로 따라 걷는 면과 보이는 면이 같습니다.
// 폭 4.5m로 바깥 끝(16m)이 홀 벽에 붙어 바깥 난간벽이 없습니다(Phase 13a).

/** 경사로를 나누는 칸 수(한 바퀴에 96칸). 칸 하나가 약 0.87m(가운데 줄)입니다. */
const SEGMENTS = Math.round(RAMP.turns * 96);

/**
 * 나선을 따라 가는 띠 여러 장을 한 지오메트리로. 띠마다 (sweep, 단면의 점 두 개)를 이어 사각형을 만들고, 띠끼리는 정점을 나누지 않아
 * 모서리가 날카롭게 음영됩니다. section(s)는 그 sweep에서의 단면 점들 [반지름, 높이]의 쌍 목록입니다.
 */
function helixStrips(sections: Array<(h: number) => [[number, number], [number, number]]>, closeEnds: boolean): BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  // UV는 미터(Phase 14b): u = 가운데 반지름에서의 호 길이(반지름마다 다르게 재면 띠를 가로질러 u가 크게 어긋나 그림이 늘어짐),
  // v = 반지름 + 높이(걷는 면은 반지름, 난간벽 옆면은 높이를 따라 늘어남)
  const middle = (RAMP.innerRadius + RAMP_OUTER) / 2;
  const point = (sweep: number, r: number, y: number) => {
    const angle = RAMP.startAngle + RAMP.direction * sweep;
    positions.push(Math.sin(angle) * r, y, Math.cos(angle) * r);
    uvs.push(sweep * middle, r + y);
  };
  for (const section of sections) {
    const start = positions.length / 3;
    for (let i = 0; i <= SEGMENTS; i++) {
      const sweep = (i / SEGMENTS) * RAMP_SWEEP;
      const [[r0, y0], [r1, y1]] = section(rampHeightAt(sweep));
      point(sweep, r0, y0);
      point(sweep, r1, y1);
    }
    for (let i = 0; i < SEGMENTS; i++) {
      const a = start + i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  if (closeEnds) {
    // 끝 단면(경사로 판의 끝, 15m)
    const end = RAMP_SWEEP;
    const h = rampHeightAt(end);
    const start = positions.length / 3;
    point(end, RAMP.innerRadius, h - RAMP.thickness);
    point(end, RAMP_OUTER, h - RAMP.thickness);
    point(end, RAMP.innerRadius, h);
    point(end, RAMP_OUTER, h);
    indices.push(start, start + 1, start + 2, start + 1, start + 3, start + 2);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute("uv", new BufferAttribute(new Float32Array(uvs), 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function rampGeometry(): BufferGeometry {
  const { innerRadius: ri, parapetThickness: pt, parapetHeight: ph, thickness: t } = RAMP;
  const ro = RAMP_OUTER;
  return helixStrips(
    [
      // 윗면(걷는 면), 아랫면
      (h) => [[ri + pt, h], [ro, h]],
      (h) => [[ro, h - t], [ri, h - t]],
      // 안쪽 난간벽: 탑 쪽 면, 경사로 쪽 면, 윗면
      (h) => [[ri, h + ph], [ri, h - t]],
      (h) => [[ri + pt, h], [ri + pt, h + ph]],
      // 바깥 끝면(홀 벽에 붙음. 벽이 무너진 뒤 보이는 판의 옆면)
      (h) => [[ro, h - t], [ro, h]],
    ],
    true,
  );
}

/** 난간벽 위의 나무 손잡이: 난간보다 조금 넓은 납작한 띠(윗면과 양옆) */
function railGeometry(): BufferGeometry {
  const { innerRadius: ri, parapetThickness: pt, parapetHeight: ph } = RAMP;
  const w = 0.03;
  const cap = 0.06;
  const rail = (a: number, b: number) => [
    (h: number): [[number, number], [number, number]] => [[a - w, h + ph + cap], [b + w, h + ph + cap]],
    (h: number): [[number, number], [number, number]] => [[a - w, h + ph], [a - w, h + ph + cap]],
    (h: number): [[number, number], [number, number]] => [[b + w, h + ph + cap], [b + w, h + ph]],
  ];
  return helixStrips(rail(ri, ri + pt), false);
}

export function Ramp() {
  const ramp = useMemo(() => rampGeometry(), []);
  const rail = useMemo(() => railGeometry(), []);
  useEffect(
    () => () => {
      ramp.dispose();
      rail.dispose();
    },
    [ramp, rail],
  );
  const end = rampEndCollider();
  const railMaterial = useEnvReflection(HALL_REFLECT.rail.gain);
  // 경사로 판·난간벽·끝의 막이 벽이 함께 쓰는 밝은 베이지 테라초(Phase 14b, 홀 바닥과 같은 집안). 그림은 캔버스, 굴곡·거칠기는 공용 KTX2
  const material = useMemo(() => {
    const map = hallSurface("ramp");
    map.repeat.setScalar(1 / SURFACE.ramp.period);
    return new MeshStandardMaterial({ map, roughness: 0.9, metalness: 0, side: DoubleSide });
  }, []);
  useEffect(
    () => () => {
      material.map?.dispose();
      material.dispose();
    },
    [material],
  );
  const materialRef = useMemo(() => ({ current: material }), [material]);
  useSurface(materialRef, (t, m) => {
    const r = SURFACE.ramp;
    if (t.terrazzoNormal) {
      m.normalMap = tiled(t.terrazzoNormal, uvRepeat(1, r.normal.period));
      m.normalScale.setScalar(r.normal.scale);
    }
    m.roughnessMap = tiled(t.fieldRough, uvRepeat(1, r.rough.period));
    m.roughness = r.roughness;
  });
  return (
    <group>
      <mesh geometry={ramp} material={material} />
      <mesh geometry={rail}>
        <meshStandardMaterial ref={railMaterial} color={HALL_LOOK.rail} roughness={HALL_REFLECT.rail.roughness} metalness={HALL_REFLECT.rail.metalness} side={DoubleSide} />
      </mesh>
      {/* 경사로 끝의 막이 벽 */}
      {end.kind === "box" && (
        <mesh position={[end.x, (end.yMin + end.yMax) / 2, end.z]} rotation-y={end.yaw}>
          <boxGeometry args={[end.halfX * 2, end.yMax - end.yMin, end.halfZ * 2]} />
          <primitive object={material} attach="material" />
        </mesh>
      )}
    </group>
  );
}
