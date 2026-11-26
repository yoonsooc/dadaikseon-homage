"use client";

import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  InstancedBufferAttribute,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
  type Group,
  type InstancedMesh,
  type Mesh,
} from "three";
import { RAMP_TIES, REPAIR, RESTORE_PHYSICS, SCAFFOLD, SHROUD } from "@/config/restoration";
import { smooth } from "@/lib/quat";
import { bandSpan, palletFrame, restoreAt, restoreVisible, scaffoldAmount, shroudLids, shroudRadius, tagFrame, tieAmount } from "@/lib/restoration";
import { useGridStore } from "@/lib/store";
import { ORIGINAL_LAYOUT } from "./activeWorld";
import { createTagTexture, tagUv } from "./restoreTextures";
import { RAMP_TIE_LIST, REMOVED_SLOT, SCAFFOLD_PARTS } from "./restorePlan";

// 복원 네 단계의 비계·장막·경사로 난간의 가로 파이프·팰릿·번호표(lib/restoration의 순수 계산을 그대로 그림). 모두 진행률만의 함수라
// 되감기·큰 점프에서도 같은 모습이고, 진행률이 바뀐 프레임에만 행렬을 다시 씁니다.
// 그리기: 파이프(비계 + 가로 파이프, 원기둥 하나를 늘린 InstancedMesh), 발판, 클램프·받침 잭(인스턴스 색으로 회색·노랑), 장막 띠(층마다 반지름이 다른
// 인스턴스), 장막 계단의 덮개(고리판을 합친 고정 지오메트리 하나, 그리는 범위로 보임), 팰릿, 번호표(판을 합친 고정 지오메트리 하나 + 번호 아틀라스 한 장)
// 일곱 묶음이고, 재질은 모두 내장 재질입니다.
// 떼어 낸 TV의 물리(RestorePhysics, Rapier)는 5a 무렵(RESTORE_PHYSICS.preloadAt)부터 지연 로드합니다. 동작 줄이기 설정에서는 받지 않고 계산식 자세만 씁니다.

const RestorePhysics = lazy(() => import("./RestorePhysics"));

const PIPE = new CylinderGeometry(1, 1, 1, 8, 1, true).translate(0, 0.5, 0);
const BOX = new BoxGeometry(1, 1, 1);

/**
 * 장막 띠 하나: 반지름 1의 열린 원통(높이 1, 위 끝이 y 0). 띠마다 인스턴스 행렬로 그 층의 반지름(shroudRadius)·덮인 길이만큼 늘립니다.
 * 둘레에 주름(반지름의 물결)을 구워 넣습니다(깊이는 맨 아래 띠 기준 SHROUD.foldDepth, 위 띠는 반지름에 비례해 얕아짐).
 */
function bandGeometry(): BufferGeometry {
  const segments = SHROUD.folds * 4;
  const depth = SHROUD.foldDepth / shroudRadius(0);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const angle = (i / segments) * Math.PI * 2;
    const r = 1 + depth * Math.sin(angle * SHROUD.folds);
    for (const y of [0, -1]) {
      positions.push(Math.sin(angle) * r, y, Math.cos(angle) * r);
      uvs.push(i / segments, y + 1);
    }
  }
  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    indices.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute("uv", new BufferAttribute(new Float32Array(uvs), 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** 장막이 계단꼴로 안으로 들어가는 곳의 수평 덮개(띠 위 끝의 고리판). 아래 띠부터 차례로 합친 고정 지오메트리 하나이고, 그리는 범위로 보입니다. */
const LIDS = shroudLids();
const LID_SEGMENTS = 96;
const LID_INDICES = LID_SEGMENTS * 6;
function lidGeometry(): BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  LIDS.forEach((lid, n) => {
    const base = n * (LID_SEGMENTS + 1) * 2;
    for (let i = 0; i <= LID_SEGMENTS; i++) {
      const angle = (i / LID_SEGMENTS) * Math.PI * 2;
      for (const r of [lid.inner, lid.outer]) positions.push(Math.sin(angle) * r, lid.y, Math.cos(angle) * r);
    }
    for (let i = 0; i < LID_SEGMENTS; i++) {
      const a = base + i * 2;
      indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** 번호표: 원작 탑의 TV마다 판 하나(떼어 낼 TV는 빼고, 다시 단 뒤에도 없음 — 단순화) */
function tagGeometry(): BufferGeometry {
  const units = ORIGINAL_LAYOUT.units.filter((u) => !REMOVED_SLOT.has(u.index));
  const positions = new Float32Array(units.length * 12);
  const uvs = new Float32Array(units.length * 8);
  const index = new Uint16Array(units.length * 6);
  units.forEach((unit, i) => {
    const { center, right, up } = tagFrame(unit);
    const corners = [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ];
    corners.forEach(([sx, sy], v) => {
      for (let k = 0; k < 3; k++) positions[i * 12 + v * 3 + k] = center[k] + right[k] * sx + up[k] * sy;
    });
    const [u0, v0, u1, v1] = tagUv(unit.index);
    uvs.set([u0, v0, u1, v0, u0, v1, u1, v1], i * 8);
    const base = i * 4;
    index.set([base, base + 1, base + 2, base + 2, base + 1, base + 3], i * 6);
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new BufferAttribute(uvs, 2));
  geometry.setIndex(new BufferAttribute(index, 1));
  geometry.computeBoundingSphere();
  return geometry;
}

const PIPE_COUNT = SCAFFOLD_PARTS.filter((p) => p.kind === "pipe").length + RAMP_TIE_LIST.length;
const PLANK_COUNT = SCAFFOLD_PARTS.filter((p) => p.kind === "plank").length;
const CLAMP_COUNT = SCAFFOLD_PARTS.filter((p) => p.kind === "clamp" || p.kind === "jack").length + RAMP_TIE_LIST.length * 2;
const PALLET_BOXES = REPAIR.pallets.length * 4;

const matrix = new Matrix4();
const position = new Vector3();
const quaternion = new Quaternion();
const scale = new Vector3();
const direction = new Vector3();
const Y = new Vector3(0, 1, 0);
const STEEL = new Color("#8c9096");
const YELLOW = new Color(RAMP_TIES.yellow);

function pipeMatrix(a: readonly number[], b: readonly number[], radius: number, amount: number): Matrix4 {
  direction.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const length = direction.length();
  quaternion.setFromUnitVectors(Y, direction.divideScalar(length || 1));
  return matrix.compose(position.set(a[0], a[1], a[2]), quaternion, scale.set(radius, length * amount, radius));
}

function boxMatrix(center: readonly number[], size: readonly number[], yaw: number, k = 1, lift = 0): Matrix4 {
  quaternion.setFromAxisAngle(Y, yaw);
  return matrix.compose(position.set(center[0], center[1] + lift, center[2]), quaternion, scale.set(size[0] * k, size[1] * k, size[2] * k));
}

export function Restoration() {
  const group = useRef<Group>(null);
  const pipes = useRef<InstancedMesh>(null);
  const planks = useRef<InstancedMesh>(null);
  const clamps = useRef<InstancedMesh>(null);
  const bands = useRef<InstancedMesh>(null);
  const pallets = useRef<InstancedMesh>(null);
  const tags = useRef<Mesh>(null);
  const lids = useRef<Mesh>(null);
  const applied = useRef<number | null>(null);

  const band = useMemo(() => bandGeometry(), []);
  const lid = useMemo(() => lidGeometry(), []);
  const tagShape = useMemo(() => tagGeometry(), []);
  const tagMap = useMemo(() => createTagTexture(ORIGINAL_LAYOUT.units.length), []);
  const materials = useMemo(
    () => ({
      pipe: new MeshStandardMaterial({ color: "#9aa0a6", roughness: 0.42, metalness: 0.75 }),
      plank: new MeshStandardMaterial({ color: "#a3804f", roughness: 0.85, metalness: 0 }),
      clamp: new MeshStandardMaterial({ color: "#ffffff", roughness: 0.5, metalness: 0.6 }),
      // 장막: 늘 transparent로 두고 불투명도만 바꿈(재질 종류를 바꾸면 셰이더를 다시 만듦). 짙을 때는 깊이를 씀.
      shroud: new MeshStandardMaterial({ color: SHROUD.color, roughness: 0.95, metalness: 0, side: DoubleSide, transparent: true, opacity: 1 }),
      pallet: new MeshStandardMaterial({ color: "#b8925e", roughness: 0.9, metalness: 0 }),
      tag: new MeshBasicMaterial({ map: tagMap, toneMapped: false }),
    }),
    [tagMap],
  );
  useEffect(
    () => () => {
      Object.values(materials).forEach((m) => m.dispose());
      band.dispose();
      lid.dispose();
      tagShape.dispose();
      tagMap?.dispose();
    },
    [materials, band, lid, tagShape, tagMap],
  );

  // 클램프의 인스턴스 색(첫 프레임 전에 만들어 처음부터 그 셰이더로 컴파일되게 함)과 팰릿(고정)
  useEffect(() => {
    const clamp = clamps.current;
    if (clamp) clamp.instanceColor = new InstancedBufferAttribute(new Float32Array(CLAMP_COUNT * 3).fill(1), 3);
    const pallet = pallets.current;
    if (pallet) {
      let n = 0;
      const [w, h, d] = REPAIR.palletSize;
      REPAIR.pallets.forEach((_, p) => {
        const frame = palletFrame(p);
        const top = frame.center;
        // 윗판 한 장과 받침목 셋(지름 방향)
        pallet.setMatrixAt(n++, boxMatrix([top[0], top[1] - 0.015, top[2]], [w, 0.03, d], frame.azimuth));
        for (const s of [-1, 0, 1]) {
          const c = [top[0] + frame.tangent[0] * s * (w / 2 - 0.06), (h - 0.03) / 2, top[2] + frame.tangent[2] * s * (w / 2 - 0.06)];
          pallet.setMatrixAt(n++, boxMatrix(c, [0.1, h - 0.03, d], frame.azimuth));
        }
      });
      pallet.instanceMatrix.needsUpdate = true;
    }
  }, []);

  // 물리 묶음: 5a 무렵부터 붙여 둠(WASM 준비를 5c 전에 끝냄). 동작 줄이기 설정에서는 받지 않습니다.
  const [physics, setPhysics] = useState(false);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const check = (state: ReturnType<typeof useGridStore.getState>) => {
      if (state.era.progress >= RESTORE_PHYSICS.preloadAt) setPhysics(true);
    };
    check(useGridStore.getState());
    return useGridStore.subscribe(check);
  }, []);

  useFrame(() => {
    const store = useGridStore.getState();
    const progress = store.era.progress;
    const root = group.current;
    if (!root) return;
    // 불러오는 동안(첫 프레임 단계 전)은 보이게 두어 셰이더를 불러오기 화면 뒤에서 만듦
    if (store.boot.marks.frame === undefined) {
      root.visible = true;
      for (const mesh of [pipes.current, planks.current, clamps.current, bands.current, pallets.current]) if (mesh) mesh.count = 1;
      if (tags.current) tags.current.visible = true;
      lids.current?.geometry.setDrawRange(0, LID_INDICES);
      applied.current = null;
      return;
    }
    const state = restoreAt(progress);
    root.visible = restoreVisible(state);
    if (!root.visible || applied.current === progress) return;
    applied.current = progress;

    // 비계
    let pipeCount = 0;
    let plankCount = 0;
    let clampCount = 0;
    const pipeMesh = pipes.current;
    const plankMesh = planks.current;
    const clampMesh = clamps.current;
    for (const part of SCAFFOLD_PARTS) {
      const amount = scaffoldAmount(part, state.build);
      if (amount <= 0) continue;
      if (part.kind === "pipe") {
        pipeMesh?.setMatrixAt(pipeCount++, pipeMatrix(part.a, part.b, part.radius, amount));
      } else if (part.kind === "plank") {
        // 발판은 위에서 내려앉음(해체 때는 들어 올려짐)
        plankMesh?.setMatrixAt(plankCount++, boxMatrix(part.center, part.size, part.yaw, 1, SCAFFOLD.plankDrop * (1 - smooth(amount))));
      } else {
        clampMesh?.setMatrixAt(clampCount, boxMatrix(part.center, part.size, part.yaw, amount));
        clampMesh?.setColorAt(clampCount++, STEEL);
      }
    }
    // 경사로 난간의 가로 파이프와 노란 클램프
    for (const tie of RAMP_TIE_LIST) {
      const amount = tieAmount(tie, state.bands);
      if (amount <= 0) continue;
      pipeMesh?.setMatrixAt(pipeCount++, pipeMatrix(tie.a, tie.b, SCAFFOLD.pipeRadius, amount));
      if (amount >= 1) {
        const size = [SCAFFOLD.clamp, SCAFFOLD.clamp, SCAFFOLD.clamp];
        clampMesh?.setMatrixAt(clampCount, boxMatrix(tie.clamp, size, tie.azimuth));
        clampMesh?.setColorAt(clampCount++, YELLOW);
        clampMesh?.setMatrixAt(clampCount, boxMatrix(tie.a, size, tie.azimuth));
        clampMesh?.setColorAt(clampCount++, YELLOW);
      }
    }
    // 장막
    let bandCount = 0;
    const bandMesh = bands.current;
    state.bands.forEach((amount, j) => {
      if (amount <= 0 || !bandMesh) return;
      const { top, length } = bandSpan(j);
      const r = shroudRadius(j);
      bandMesh.setMatrixAt(bandCount++, matrix.compose(position.set(0, top, 0), quaternion.identity(), scale.set(r, length * amount, r)));
    });
    // 계단의 덮개: 그 띠가 걸려 있으면 보임. 덮인 띠는 늘 아래부터 이어지므로(5b는 아래부터 걸고 5d는 위부터 걷음) 앞에서부터 그립니다.
    let lidCount = 0;
    while (lidCount < LIDS.length && state.bands[LIDS[lidCount].band] > 0) lidCount++;
    lids.current?.geometry.setDrawRange(0, lidCount * LID_INDICES);
    // 재질은 메시에서 꺼내 바꿈(훅에 넘긴 값을 직접 바꾸지 않음)
    const shroud = bandMesh?.material as MeshStandardMaterial | undefined;
    if (shroud) {
      shroud.opacity = state.opacity;
      shroud.depthWrite = state.opacity > 0.99;
    }

    const finish = (mesh: InstancedMesh | null, count: number) => {
      if (!mesh) return;
      mesh.count = count;
      mesh.visible = count > 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    };
    finish(pipeMesh, pipeCount);
    finish(plankMesh, plankCount);
    finish(clampMesh, clampCount);
    finish(bandMesh, bandCount);
    if (pallets.current) {
      pallets.current.count = PALLET_BOXES;
      pallets.current.visible = state.inRepair;
    }
    if (tags.current) tags.current.visible = state.inRepair && state.repair >= REPAIR.tags.start && state.repair < REPAIR.tags.end;
  });

  return (
    <group ref={group} visible={false}>
      <instancedMesh ref={pipes} args={[PIPE, materials.pipe, PIPE_COUNT]} frustumCulled={false} />
      <instancedMesh ref={planks} args={[BOX, materials.plank, PLANK_COUNT]} frustumCulled={false} />
      <instancedMesh ref={clamps} args={[BOX, materials.clamp, CLAMP_COUNT]} frustumCulled={false} />
      <instancedMesh ref={bands} args={[band, materials.shroud, SHROUD.bands]} frustumCulled={false} renderOrder={1} />
      <mesh ref={lids} geometry={lid} material={materials.shroud} frustumCulled={false} renderOrder={1} />
      <instancedMesh ref={pallets} args={[BOX, materials.pallet, PALLET_BOXES]} frustumCulled={false} />
      <mesh ref={tags} geometry={tagShape} material={materials.tag} />
      {physics && (
        <Suspense fallback={null}>
          <RestorePhysics />
        </Suspense>
      )}
    </group>
  );
}
