"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  BufferAttribute,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  Vector3,
  type BufferGeometry,
  type Group,
  type InstancedMesh,
  type Texture,
} from "three";
import { CHASSIS_SIZE } from "@/config/monitors";
import { CRT_SIZES, CRT_SPECS, type CrtSize } from "@/config/originalTower";
import { MORPH, SHIFT } from "@/config/transition";
import { ballisticBody, sinkOffset, rewindBody } from "@/lib/collapse";
import { STATIC_TILE } from "@/lib/look";
import { morphPose, screenStage, type MorphPose } from "@/lib/morph";
import { CHASSIS, createTowerChassisGeometry } from "./crtGeometry";
import { eraShift, eraWarmup } from "./eraSignals";
import type { GradientAtlas } from "./gradientAtlas";
import { loadCrtModels, type CrtModels } from "./models";
import { DROP_UNITS, MORPH_PLAN, shiftPhysics } from "./shiftPlan";

// 원작 탑 → 미래 탑으로 바뀌는 동안(연출의 A가 0과 swapAt 사이)에만 그리는 탑. 원작 탑(OriginalTower)과 미래 탑(TvTower)은 그동안 숨습니다.
// TV마다 자세는 lib/morph의 morphPose(A의 함수), 화면은 screenStage(지지직 → 한 대씩 → 2×2 → 3×3 → 한 대씩)입니다.
// 묶음(InstancedMesh): 브라운관 본체 크기 다섯(은색), 미래 TV 섀시 하나, 화면 판(그림 셋 × 칸 14가지: 한 장, 2×2의 넷, 3×3의 아홉), 지지직 하나.
// 2×2·3×3의 "한 그림을 나눠 보임"은 칸마다 UV를 잘라 둔 평면 지오메트리로 합니다(인스턴스마다 UV를 바꾸는 셰이더 없이 내장 재질만).
// 떨어지는 102대는 떨어져 나간 뒤 물리(CollapsePhysics)의 자세를, 물리가 없으면 탄도(lib/collapse)를 따르고, 카메라가 돌아갈 때 땅속으로 가라앉습니다.

const MAX_CELLS = 1 + 4 + 9;
/** 칸 번호: 0 한 장, 1~4 2×2(아래 줄부터, 왼쪽부터), 5~13 3×3 */
const cellIndex = (span: 1 | 2 | 3, cx: number, cy: number) => (span === 1 ? 0 : span === 2 ? 1 + cy * 2 + cx : 5 + cy * 3 + cx);

function cellGeometry(index: number): BufferGeometry {
  const geometry = new PlaneGeometry(1, 1);
  let span = 1;
  let cx = 0;
  let cy = 0;
  if (index >= 5) {
    span = 3;
    cx = (index - 5) % 3;
    cy = Math.floor((index - 5) / 3);
  } else if (index >= 1) {
    span = 2;
    cx = (index - 1) % 2;
    cy = Math.floor((index - 1) / 2);
  }
  const uv = geometry.getAttribute("uv") as BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (cx + uv.getX(i)) / span, (cy + uv.getY(i)) / span);
  uv.needsUpdate = true;
  return geometry;
}

const CHASSIS_GEOMETRY = createTowerChassisGeometry();
const CELL_GEOMETRIES = Array.from({ length: MAX_CELLS }, (_, i) => cellGeometry(i));
const NOISE_GEOMETRY = cellGeometry(0);

/** 묶음마다 들어갈 수 있는 최대 TV 수(계획에서 셈): 크기별 본체, 그림 × 칸 */
const CAPACITY = (() => {
  const crt = new Map<CrtSize, number>(CRT_SIZES.map((size) => [size, 0]));
  const screens = Array.from({ length: MORPH.tiles * MAX_CELLS }, () => 0);
  for (const unit of MORPH_PLAN.units) {
    crt.set(unit.size, (crt.get(unit.size) ?? 0) + 1);
    screens[unit.tile * MAX_CELLS] += 1;
    if (unit.merge2) screens[unit.merge2.tile * MAX_CELLS + cellIndex(2, unit.merge2.cx, unit.merge2.cy)] += 1;
    if (unit.merge3) screens[unit.merge3.tile * MAX_CELLS + cellIndex(3, unit.merge3.cx, unit.merge3.cy)] += 1;
  }
  return { crt, screens, chassis: MORPH_PLAN.units.filter((u) => u.to).length };
})();

/** 떨어지는 TV의 집 자세(원작 자리)와 쌓인 자리(되감기의 출발점) */
const DROP_HOMES = DROP_UNITS.map((i) => {
  const unit = MORPH_PLAN.units[i];
  const drop = unit.drop!;
  const home = { center: unit.from.center, quat: unit.from.quat };
  return { home, rest: ballisticBody(unit.from.center, unit.from.dims, unit.from.quat, drop.velocity, drop.spin, 30) };
});
const DROP_SLOT = new Map(DROP_UNITS.map((unit, k) => [unit, k]));

const position = new Vector3();
const quaternion = new Quaternion();
const scale = new Vector3();
const up = new Vector3();
const matrix = new Matrix4();

function writeBody(mesh: InstancedMesh, slot: number, pose: Pick<MorphPose, "center" | "quat" | "dims">, size: CrtSize | "future", shrink = 1) {
  quaternion.set(pose.quat[0], pose.quat[1], pose.quat[2], pose.quat[3]);
  if (size === "future") {
    scale.set(pose.dims[0] / CHASSIS_SIZE[0], pose.dims[1] / CHASSIS_SIZE[1], pose.dims[2] / CHASSIS_SIZE[2]).multiplyScalar(shrink);
    position.set(pose.center[0], pose.center[1], pose.center[2]);
  } else {
    const spec = CRT_SPECS[size].size;
    scale.set(pose.dims[0] / spec[0], pose.dims[1] / spec[1], pose.dims[2] / spec[2]).multiplyScalar(shrink);
    // 브라운관 모델의 원점은 바닥 가운데라 본체 가운데에서 위 방향으로 반 높이만큼 내려 놓습니다.
    up.set(0, 1, 0).applyQuaternion(quaternion);
    position.set(pose.center[0], pose.center[1], pose.center[2]).addScaledVector(up, (-pose.dims[1] * shrink) / 2);
  }
  mesh.setMatrixAt(slot, matrix.compose(position, quaternion, scale));
}

export function MorphTower({ atlas }: { atlas: GradientAtlas }) {
  const gl = useThree((state) => state.gl);
  const [models, setModels] = useState<CrtModels | null>(null);
  const group = useRef<Group>(null);
  const crt = useRef(new Map<CrtSize, InstancedMesh | null>());
  const chassis = useRef<InstancedMesh>(null);
  const screens = useRef<Array<InstancedMesh | null>>(Array.from({ length: MORPH.tiles * MAX_CELLS }, () => null));
  const noise = useRef<InstancedMesh>(null);
  const [lod] = useState<0 | 1>(() => {
    const query = new URLSearchParams(window.location.search).get("lod");
    if (query === "0" || query === "1") return Number(query) as 0 | 1;
    return window.matchMedia("(pointer: coarse)").matches ? 1 : 0;
  });

  useEffect(() => {
    let alive = true;
    // 원작 탑과 같은 모델(불러오기는 한 번만, 같은 약속을 나눠 씀)
    loadCrtModels(gl)
      .then((loaded) => alive && setModels(loaded))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [gl]);

  // 미래 화면의 그림: 아틀라스의 gradient 판에서 고르게 셋
  const tileMaterials = useMemo(() => {
    const ids = atlas.tileIds.filter((id) => id !== STATIC_TILE);
    return Array.from({ length: MORPH.tiles }, (_, k) => {
      const id = ids[Math.floor((k * ids.length) / MORPH.tiles)];
      const map: Texture | null = (id && atlas.texture(id)) || null;
      return new MeshBasicMaterial({ map, toneMapped: false });
    });
  }, [atlas]);
  const noiseMaterial = useMemo(() => new MeshBasicMaterial({ map: atlas.texture(STATIC_TILE) ?? null, toneMapped: false }), [atlas]);
  const chassisMaterial = useMemo(() => new MeshStandardMaterial({ ...CHASSIS }), []);
  useEffect(
    () => () => {
      tileMaterials.forEach((m) => m.dispose());
      noiseMaterial.dispose();
      chassisMaterial.dispose();
    },
    [tileMaterials, noiseMaterial, chassisMaterial],
  );

  useFrame(() => {
    const { phase } = eraShift.state;
    const a = eraShift.amount;
    const running = (phase === "forward" || phase === "reverse") && a > 0 && a < SHIFT.swapAt;
    const root = group.current;
    // 불러오는 동안에는 셰이더를 미리 만들도록 보이게 둡니다(EraWorld의 compileAsync).
    if (root) root.visible = !eraWarmup.done || running;
    if (!running || !models) return;

    const forward = phase === "forward";
    const physics = shiftPhysics.ready && shiftPhysics.run === eraShift.run;
    const counts = new Map<CrtSize, number>(CRT_SIZES.map((size) => [size, 0]));
    let chassisCount = 0;
    const screenCounts = screens.current.map(() => 0);
    let noiseCount = 0;
    const meshes = crt.current;

    MORPH_PLAN.units.forEach((unit, i) => {
      const drop = unit.drop;
      if (drop && a >= drop.at) {
        // 떨어진 TV: 앞으로는 물리(없으면 탄도) 뒤 가라앉음, 되감기는 쌓인 자리에서 날아 돌아옴. 화면은 꺼짐(본체 유리만)
        const k = DROP_SLOT.get(i)!;
        let center = unit.from.center;
        let quat = unit.from.quat;
        let shrink = 1;
        if (forward) {
          if (physics && shiftPhysics.dropLive[k]) {
            const p = shiftPhysics.drop;
            center = [p[k * 7], p[k * 7 + 1], p[k * 7 + 2]];
            quat = [p[k * 7 + 3], p[k * 7 + 4], p[k * 7 + 5], p[k * 7 + 6]];
          } else {
            const fall = ballisticBody(unit.from.center, unit.from.dims, unit.from.quat, drop.velocity, drop.spin, (a - drop.at) * SHIFT.forwardSeconds);
            center = fall.center;
            quat = fall.quat;
          }
          const sink = sinkOffset(unit.from.dims, a);
          center = [center[0], center[1] + sink.drop, center[2]];
          shrink = sink.scale;
          if (shrink <= 0.001) return;
        } else {
          const back = rewindBody(DROP_HOMES[k].home, DROP_HOMES[k].rest, unit.from.dims, drop.at, a);
          if (!back.visible) return;
          center = back.center;
          quat = back.quat;
        }
        const mesh = meshes.get(unit.size);
        if (mesh) writeBody(mesh, counts.get(unit.size)!, { center, quat, dims: unit.from.dims }, unit.size, shrink);
        counts.set(unit.size, counts.get(unit.size)! + 1);
        return;
      }
      const pose = morphPose(unit, a);
      if (pose.body === "crt") {
        const mesh = meshes.get(unit.size);
        if (mesh) writeBody(mesh, counts.get(unit.size)!, pose, unit.size);
        counts.set(unit.size, counts.get(unit.size)! + 1);
      } else if (chassis.current) {
        writeBody(chassis.current, chassisCount++, pose, "future");
      }
      const stage = screenStage(unit, a);
      if (stage.kind === "off") return;
      quaternion.set(pose.quat[0], pose.quat[1], pose.quat[2], pose.quat[3]);
      position.set(pose.screenCenter[0], pose.screenCenter[1], pose.screenCenter[2]);
      scale.set(pose.screenSize[0], pose.screenSize[1], 1);
      matrix.compose(position, quaternion, scale);
      if (stage.kind === "static") {
        noise.current?.setMatrixAt(noiseCount++, matrix);
        return;
      }
      const slot =
        stage.kind === "tile"
          ? stage.tile * MAX_CELLS
          : stage.cell.tile * MAX_CELLS + cellIndex(stage.span, stage.cell.cx, stage.cell.cy);
      const target = screens.current[slot];
      if (target && screenCounts[slot] < target.instanceMatrix.count) target.setMatrixAt(screenCounts[slot]++, matrix);
    });

    const finish = (mesh: InstancedMesh | null | undefined, count: number) => {
      if (!mesh) return;
      mesh.count = count;
      mesh.visible = count > 0;
      mesh.instanceMatrix.needsUpdate = true;
    };
    for (const size of CRT_SIZES) finish(meshes.get(size), counts.get(size)!);
    finish(chassis.current, chassisCount);
    screens.current.forEach((mesh, slot) => finish(mesh, screenCounts[slot]));
    finish(noise.current, noiseCount);
  });

  return (
    <group ref={group} visible={false}>
      {models &&
        CRT_SIZES.map((size) => (
          <instancedMesh
            key={size}
            ref={(mesh) => void crt.current.set(size, mesh)}
            args={[models[size].body[lod], models[size].silver, CAPACITY.crt.get(size) ?? 1]}
            frustumCulled={false}
          />
        ))}
      <instancedMesh ref={chassis} args={[CHASSIS_GEOMETRY, chassisMaterial, CAPACITY.chassis]} frustumCulled={false} />
      {tileMaterials.map((material, tile) =>
        CELL_GEOMETRIES.map((geometry, cell) => {
          const slot = tile * MAX_CELLS + cell;
          const capacity = CAPACITY.screens[slot];
          if (capacity === 0) return null;
          return (
            <instancedMesh
              key={slot}
              ref={(mesh) => void (screens.current[slot] = mesh)}
              args={[geometry, material, capacity]}
              frustumCulled={false}
            />
          );
        }),
      )}
      <instancedMesh ref={noise} args={[NOISE_GEOMETRY, noiseMaterial, MORPH_PLAN.units.length]} frustumCulled={false} />
    </group>
  );
}
