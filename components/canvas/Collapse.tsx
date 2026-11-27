"use client";

import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  SRGBColorSpace,
  Vector3,
  type Group,
  type InstancedMesh,
  type Mesh,
} from "three";
import { HALL, HALL_LOOK } from "@/config/hall";
import { CINEMA, COLLAPSE, SHIFT } from "@/config/transition";
import { risingAt } from "@/lib/cinematic";
import {
  SHARD_LIFE,
  azimuthGap,
  ballisticBody,
  ballisticPose,
  crackAmount,
  crackGrowth,
  debrisPose,
  dustLook,
  joltGap,
  joltTimes,
  restingQuat,
  rewindPose,
  shaftAmount,
} from "@/lib/collapse";
import { useGridStore } from "@/lib/store";
import { eraShift, eraWarmup } from "./eraSignals";
import { applyPlaster } from "./Hall";
import { hallPlaster } from "./hallSurface";
import { useSurface } from "./surfaces";
import { SURFACE } from "@/config/surface";
import { BREAK_AT, CHUNKS, COLLAPSE_LEVEL, CRACKS, DEBRIS, SHARDS, SHELL_HANDOVER, SKIRT, chunkReleases, shiftPhysics } from "./shiftPlan";

// 무너지는 홀 벽·천장(미리 쪼갠 조각, lib/collapse)과 깨짐을 파는 곁가지. 연출의 A가 SHELL_HANDOVER를 넘으면 매끈한 벽·천장(Hall) 대신 이것이 섭니다.
// - 조각: 벽·천장 InstancedMesh 둘(상자의 깨진 옆면 네 개에 어두운 꼭짓점 색, 인스턴스 색으로 금·떨어진 뒤의 어두움)
// - 금: 조각 경계의 얇은 어두운 판(InstancedMesh 하나), 충돌 전 천창에서 벽 쪽으로 자람
// - 천창 유리 파편(삼각 판, 반투명), 잔파편(평면 음영 20면체, 탄도), 먼지(불투명도 단계별 InstancedMesh 넷, 판은 늘 카메라를 봄), 먼지 치마
// - 충돌의 빛기둥(천창 구멍에서 내려오는 가산 원기둥 하나, 데스크톱만)
// 떨어진 조각의 자세는 물리(CollapsePhysics, Rapier, 지연 로드)가 쓰고, 물리가 아직 없거나 쓸 수 없으면 탄도(lib/collapse)로 셉니다.
// 번쩍임(SHIFT.swapAt)에서 모두 사라집니다. 되감기는 물리 없이 A만의 함수(rewindPose)로 쌓인 자리에서 날아 돌아옵니다.

/** Rapier가 든 물리 묶음은 5c 무렵(SHIFT.preloadAt) 또는 연출이 시작될 때 처음 받습니다. */
const CollapsePhysics = lazy(() => import("./CollapsePhysics"));

const SPEC = COLLAPSE[COLLAPSE_LEVEL];

/** 상자(1×1×1)에 꼭짓점 색: 앞뒤 면(dark에 들지 않는 축)은 흰색, 깨진 옆면은 어두운 색. BoxGeometry의 면 순서는 +x, −x, +y, −y, +z, −z */
function brokenBox(dark: Array<"x" | "y" | "z">): BoxGeometry {
  const box = new BoxGeometry(1, 1, 1);
  const side = new Color(COLLAPSE.brokenSide).multiplyScalar(COLLAPSE.brokenSideShade);
  const axes = ["x", "x", "y", "y", "z", "z"] as const;
  const colors = new Float32Array(24 * 3);
  for (let face = 0; face < 6; face++) {
    const c = dark.includes(axes[face]) ? side : new Color(1, 1, 1);
    for (let v = 0; v < 4; v++) colors.set([c.r, c.g, c.b], (face * 4 + v) * 3);
  }
  box.setAttribute("color", new BufferAttribute(colors, 3));
  return box;
}
/** 벽 조각: 지역 x(둘레)·y(위) 면이 깨진 면. 천장 조각: x(둘레)·z(지름) 면이 깨진 면 */
const WALL_BOX = brokenBox(["x", "y"]);
const CEILING_BOX = brokenBox(["x", "z"]);
const PUFF = new PlaneGeometry(1, 1);
const CRACK = new PlaneGeometry(1, 1);
const DEBRIS_SHAPE = new IcosahedronGeometry(0.5, 0);

/** 얇은 삼각 판(파편): 앞뒤 두 면 */
function shardGeometry(): BufferGeometry {
  const g = new BufferGeometry();
  const p = [-0.5, 0, -0.5, 0.5, 0, -0.3, -0.1, 0, 0.5];
  g.setAttribute("position", new BufferAttribute(new Float32Array(p), 3));
  g.computeVertexNormals();
  return g;
}
const SHARD = shardGeometry();

/** 가장자리가 흐린 둥근 먼지 그림 */
function puffTexture(): CanvasTexture {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, "rgb(255 255 255 / 1)");
    g.addColorStop(0.5, "rgb(255 255 255 / 0.55)");
    g.addColorStop(1, "rgb(255 255 255 / 0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** 빛기둥: 위(천창)는 밝고 아래로 사라지는 세로 그림(가산이라 검정은 더하지 않음) */
function shaftTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 4;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const g = ctx.createLinearGradient(0, 0, 0, 64);
    g.addColorStop(0, "#fff6e0");
    g.addColorStop(0.6, "#5a5548");
    g.addColorStop(1, "#000000");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 4, 64);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

const WALLS = CHUNKS.flatMap((chunk, i) => (chunk.kind === "wall" ? [i] : []));
const CEILINGS = CHUNKS.flatMap((chunk, i) => (chunk.kind === "ceiling" ? [i] : []));
const KIND_COLOR = { wall: new Color("#ffffff"), ceiling: new Color("#efe8d8") };
const DUST_CHUNKS = CHUNKS.flatMap((_, i) => (i % COLLAPSE.dust.every === 0 ? [i] : []));
const JOLT_CHUNKS = CHUNKS.flatMap((_, i) => (i % 3 === 1 ? [i] : []));
const DUST_LEVELS = COLLAPSE.dust.levels.length;
const DUST_CAP = SPEC.dust;
const sec = (s: number) => s / SHIFT.forwardSeconds;

const position = new Vector3();
const quaternion = new Quaternion();
const scale = new Vector3();
const matrix = new Matrix4();
const tint = new Color();
const basisX = new Vector3();
const basisY = new Vector3();
const basisZ = new Vector3();

export function Collapse() {
  const group = useRef<Group>(null);
  const walls = useRef<InstancedMesh>(null);
  const ceilings = useRef<InstancedMesh>(null);
  const cracks = useRef<InstancedMesh>(null);
  const shards = useRef<InstancedMesh>(null);
  const debris = useRef<InstancedMesh>(null);
  const dust = useRef<Array<InstancedMesh | null>>(Array.from({ length: DUST_LEVELS }, () => null));
  const shaft = useRef<Mesh>(null);
  const chunkMap = useMemo(() => {
    // 매끈한 벽·천장(Hall)과 같은 미장 그림(Phase 14b). 조각 면 하나(UV 0~1)가 그림의 noiseRepeat만큼을 덮습니다.
    const texture = hallPlaster("chunk");
    texture.repeat.set(COLLAPSE.noiseRepeat[0], COLLAPSE.noiseRepeat[1]);
    return texture;
  }, []);
  const puffMap = useMemo(() => puffTexture(), []);
  const shaftMap = useMemo(() => shaftTexture(), []);
  const chunkMaterial = useMemo(() => new MeshStandardMaterial({ map: chunkMap, roughness: 0.95, metalness: 0, vertexColors: true }), [chunkMap]);
  // 미장 노멀·거칠기·큰 얼룩도 벽과 같게(조각 면이 덮는 길이로 반복을 맞춤)
  const chunkRef = useMemo(() => ({ current: chunkMaterial }), [chunkMaterial]);
  useSurface(chunkRef, (t, m) =>
    applyPlaster(t, m, COLLAPSE.noiseRepeat[0] * SURFACE.plaster.period, COLLAPSE.noiseRepeat[1] * SURFACE.plaster.period),
  );
  const crackMaterial = useMemo(() => new MeshBasicMaterial({ color: COLLAPSE.crack.color, side: DoubleSide, toneMapped: false }), []);
  const shardMaterial = useMemo(
    () =>
      new MeshBasicMaterial({
        color: new Color(HALL_LOOK.skylight).multiplyScalar(1.05),
        transparent: true,
        opacity: COLLAPSE.shardOpacity,
        side: DoubleSide,
        depthWrite: false,
        toneMapped: false,
      }),
    [],
  );
  const debrisMaterial = useMemo(() => new MeshStandardMaterial({ color: "#b9ae97", roughness: 1, metalness: 0, flatShading: true }), []);
  const dustMaterials = useMemo(
    () =>
      COLLAPSE.dust.levels.map(
        (opacity) =>
          new MeshBasicMaterial({ map: puffMap, color: COLLAPSE.dust.color, transparent: true, opacity, depthWrite: false, toneMapped: false }),
      ),
    [puffMap],
  );
  const shaftMaterial = useMemo(
    () =>
      new MeshBasicMaterial({
        map: shaftMap,
        transparent: true,
        opacity: 0,
        blending: AdditiveBlending,
        depthWrite: false,
        side: DoubleSide,
        toneMapped: false,
      }),
    [shaftMap],
  );
  const shaftGeometry = useMemo(() => {
    const g = new CylinderGeometry(HALL.skylight * 0.5, HALL.skylight * 0.75, HALL.ceiling, 24, 1, true);
    g.translate(0, HALL.ceiling / 2, 0);
    return g;
  }, []);
  useEffect(
    () => () => {
      [chunkMap, puffMap, shaftMap].forEach((t) => t.dispose());
      [chunkMaterial, crackMaterial, shardMaterial, debrisMaterial, shaftMaterial, ...dustMaterials].forEach((m) => m.dispose());
      shaftGeometry.dispose();
    },
    [chunkMap, puffMap, shaftMap, chunkMaterial, crackMaterial, shardMaterial, debrisMaterial, shaftMaterial, dustMaterials, shaftGeometry],
  );
  useEffect(() => {
    // 첫 프레임 전에 인스턴스 색을 만들어 처음부터 그 셰이더로 컴파일되게 합니다.
    for (const [mesh, count] of [
      [walls.current, WALLS.length],
      [ceilings.current, CEILINGS.length],
    ] as const) {
      if (mesh) mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(count * 3).fill(1), 3);
    }
  }, []);

  // 물리 묶음: 5c 무렵부터 붙여 둡니다(WASM 준비를 연출 전에 끝냄). 동작 줄이기 설정에서는 연출이 없어 받지 않습니다.
  const [physics, setPhysics] = useState(false);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const check = (state: ReturnType<typeof useGridStore.getState>) => {
      if (state.era.progress >= SHIFT.preloadAt || state.shift === "forward") setPhysics(true);
    };
    check(useGridStore.getState());
    return useGridStore.subscribe(check);
  }, []);

  useFrame(({ camera }) => {
    const { phase } = eraShift.state;
    const a = eraShift.amount;
    const forward = phase === "forward";
    const running = (forward || phase === "reverse") && a >= SHELL_HANDOVER && a < SHIFT.swapAt;
    const root = group.current;
    if (root) root.visible = !eraWarmup.done || running;
    if (!running) return;
    const releases = chunkReleases(eraShift.run, eraShift.azimuth);
    const live = shiftPhysics.ready && shiftPhysics.run === eraShift.run;
    const clear = forward && risingAt(a) ? CINEMA.clearRise : CINEMA.clearNear;

    // 조각
    const writeChunks = (mesh: InstancedMesh | null, list: readonly number[]) => {
      if (!mesh) return;
      let count = 0;
      for (const i of list) {
        const chunk = CHUNKS[i];
        const release = releases[i];
        let shade = 1;
        if (!forward) {
          const back = rewindPose(chunk, release, a);
          if (!back.visible) continue;
          position.set(...back.center);
          quaternion.set(...back.quat);
          if (a < release + 0.12 && a > release) shade = COLLAPSE.fallenShade;
        } else if (a < release) {
          // 덜컹임: 두 번 계단으로 벌어짐(벽은 바깥·아래, 천장은 아래)과 금이 간 만큼 어두워짐
          const gap = joltGap(release, a);
          shade = 1 - 0.3 * crackAmount(release, a);
          if (chunk.kind === "wall") {
            position.set(chunk.center[0] + Math.sin(chunk.yaw) * gap, chunk.center[1] - gap * 0.4, chunk.center[2] + Math.cos(chunk.yaw) * gap);
          } else {
            position.set(chunk.center[0], chunk.center[1] - gap, chunk.center[2]);
          }
          quaternion.set(...restingQuat(chunk));
        } else {
          if (live && shiftPhysics.chunkLive[i]) {
            const p = shiftPhysics.chunk;
            position.set(p[i * 7], p[i * 7 + 1], p[i * 7 + 2]);
            quaternion.set(p[i * 7 + 3], p[i * 7 + 4], p[i * 7 + 5], p[i * 7 + 6]);
          } else {
            const fall = ballisticPose(chunk, (a - release) * SHIFT.forwardSeconds, eraShift.azimuth);
            position.set(...fall.center);
            quaternion.set(...fall.quat);
          }
          shade = COLLAPSE.fallenShade;
        }
        // 카메라 바로 앞(조각의 반 크기 + clear 안)의 조각은 그리지 않습니다. 연출 카메라가 떨어지는 조각 사이를 지날 때 화면 전체가
        // 조각 한 장으로 가려지지 않게 하는 영화의 관례입니다(상승 구간은 더 넓게).
        if (position.distanceTo(camera.position) < Math.max(...chunk.size) * 0.5 + clear) continue;
        scale.set(chunk.size[0], chunk.size[1], chunk.size[2]);
        mesh.setMatrixAt(count, matrix.compose(position, quaternion, scale));
        tint.copy(KIND_COLOR[chunk.kind]).multiplyScalar(shade);
        mesh.setColorAt(count, tint);
        count++;
      }
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    };
    writeChunks(walls.current, WALLS);
    writeChunks(ceilings.current, CEILINGS);

    // 금: 앞으로 갈 때만, 천창에서 출발해 자람. 낀 조각이 떨어지면 사라짐
    const crackMesh = cracks.current;
    if (crackMesh) {
      let n = 0;
      if (forward) {
        for (const crack of CRACKS) {
          const grow = crackGrowth(crack, a, BREAK_AT);
          if (grow <= 0 || a >= releases[crack.chunks[0]] || a >= releases[crack.chunks[1]]) continue;
          const length = crack.length * grow;
          basisX.set(...crack.dir);
          basisZ.set(...crack.normal);
          basisY.crossVectors(basisZ, basisX);
          matrix.makeBasis(basisX, basisY, basisZ);
          quaternion.setFromRotationMatrix(matrix);
          position.set(crack.start[0], crack.start[1], crack.start[2]).addScaledVector(basisX, length / 2);
          scale.set(length, crack.width, 1);
          crackMesh.setMatrixAt(n++, matrix.compose(position, quaternion, scale));
        }
      }
      crackMesh.count = n;
      crackMesh.visible = n > 0;
      crackMesh.instanceMatrix.needsUpdate = true;
    }

    // 천창 유리 파편(충돌에 위·바깥으로 터짐)
    const shardMesh = shards.current;
    if (shardMesh) {
      let n = 0;
      const t = (a - BREAK_AT) * SHIFT.forwardSeconds;
      if (forward && t >= 0 && t < SHARD_LIFE) {
        for (const shard of SHARDS) {
          const pose = ballisticBody(shard.center, shard.size, shard.quat, shard.velocity, shard.spin, t);
          position.set(...pose.center);
          quaternion.set(...pose.quat);
          scale.set(shard.size[0], 1, shard.size[2]);
          shardMesh.setMatrixAt(n++, matrix.compose(position, quaternion, scale));
        }
      }
      shardMesh.count = n;
      shardMesh.visible = n > 0;
      shardMesh.instanceMatrix.needsUpdate = true;
    }

    // 잔파편(조각이 떨어질 때 나와 탄도로 날다 사라짐)
    const debrisMesh = debris.current;
    if (debrisMesh) {
      let n = 0;
      if (forward) {
        for (const piece of DEBRIS) {
          const pose = debrisPose(piece, CHUNKS[piece.chunk], releases[piece.chunk], a);
          if (pose.scale <= 0) continue;
          position.set(...pose.center);
          quaternion.set(...pose.quat);
          scale.set(piece.size[0] * pose.scale, piece.size[1] * pose.scale, piece.size[2] * pose.scale);
          debrisMesh.setMatrixAt(n++, matrix.compose(position, quaternion, scale));
        }
      }
      debrisMesh.count = n;
      debrisMesh.visible = n > 0;
      debrisMesh.instanceMatrix.needsUpdate = true;
    }

    // 먼지: 떨어질 때 조각에서, 덜컹일 때 이음매에서 작은 것, 벽이 땅에 닿을 무렵 벽 발치의 치마. 판은 늘 카메라를 봄.
    // 줄지 않고 커지며, 나이에 따라 옅은 불투명도 단계(묶음)로 옮겨 갑니다. 한 프레임의 먼지 수는 SPEC.dust를 넘지 않음
    const counts = new Array<number>(DUST_LEVELS).fill(0);
    let total = 0;
    const puff = (x: number, y: number, z: number, size: number, age: number) => {
      if (total >= DUST_CAP) return;
      const look = dustLook(age);
      const mesh = dust.current[look.level];
      if (!mesh) return;
      const s = size * look.grow * SPEC.dustScale;
      position.set(x, y, z);
      scale.set(s, s, 1);
      mesh.setMatrixAt(counts[look.level]++, matrix.compose(position, camera.quaternion, scale));
      total++;
    };
    if (forward) {
      const { life, size } = COLLAPSE.dust;
      for (const i of JOLT_CHUNKS) {
        for (const at of joltTimes(releases[i])) {
          const age = (a - at) * SHIFT.forwardSeconds;
          if (age <= 0 || age >= 0.6) continue;
          const chunk = CHUNKS[i];
          puff(chunk.center[0], chunk.center[1] - chunk.size[1] * 0.5, chunk.center[2], 1.6, age / 0.6);
        }
      }
      for (const i of DUST_CHUNKS) {
        const age = (a - releases[i]) * SHIFT.forwardSeconds;
        if (age <= 0 || age >= life) continue;
        const chunk = CHUNKS[i];
        const k = age / life;
        const out = chunk.kind === "wall" ? 3 * k : 1.5 * k;
        const d = size[0] + (size[1] - size[0]) * chunk.seed;
        puff(chunk.center[0] + Math.sin(chunk.yaw) * out, Math.max(d * 0.3, chunk.center[1] - 4 * k), chunk.center[2] + Math.cos(chunk.yaw) * out, d, k);
      }
      // 치마: 그 방위의 벽이 무너지기 시작하고 1초 뒤 피어나 번쩍임까지(옅은 단계로)
      const wallStart = BREAK_AT + COLLAPSE.wallDelay;
      SKIRT.forEach((skirt) => {
        const around = azimuthGap(skirt.azimuth, eraShift.azimuth + COLLAPSE.frontTurn) / Math.PI;
        const from = wallStart + COLLAPSE.wallAzimuthSpread * (1 - around) + sec(1);
        const age = (a - from) * SHIFT.forwardSeconds;
        if (age <= 0) return;
        puff(Math.sin(skirt.azimuth) * skirt.radius, skirt.size * 0.28, Math.cos(skirt.azimuth) * skirt.radius, skirt.size, Math.min(0.55, 0.1 + age / 6));
      });
    }
    dust.current.forEach((mesh, level) => {
      if (!mesh) return;
      mesh.count = counts[level];
      mesh.visible = counts[level] > 0 || !eraWarmup.done;
      mesh.instanceMatrix.needsUpdate = true;
    });

    // 빛기둥
    const beam = shaft.current;
    if (beam) {
      const k = forward && SPEC.shaft ? shaftAmount(a, BREAK_AT) : 0;
      (beam.material as MeshBasicMaterial).opacity = COLLAPSE.light.shaftOpacity * k;
      beam.visible = k > 0.001 || !eraWarmup.done;
    }
  });

  return (
    <>
      <group ref={group} visible={false}>
        <instancedMesh ref={walls} args={[WALL_BOX, chunkMaterial, WALLS.length]} frustumCulled={false} />
        <instancedMesh ref={ceilings} args={[CEILING_BOX, chunkMaterial, CEILINGS.length]} frustumCulled={false} />
        <instancedMesh ref={cracks} args={[CRACK, crackMaterial, CRACKS.length]} frustumCulled={false} />
        <instancedMesh ref={shards} args={[SHARD, shardMaterial, SHARDS.length]} frustumCulled={false} renderOrder={1} />
        <instancedMesh ref={debris} args={[DEBRIS_SHAPE, debrisMaterial, Math.max(1, DEBRIS.length)]} frustumCulled={false} />
        {dustMaterials.map((material, level) => (
          <instancedMesh
            key={level}
            ref={(mesh) => void (dust.current[level] = mesh)}
            args={[PUFF, material, DUST_CAP]}
            frustumCulled={false}
            renderOrder={2 + level}
          />
        ))}
        <mesh ref={shaft} geometry={shaftGeometry} material={shaftMaterial} frustumCulled={false} renderOrder={6} />
      </group>
      {physics && (
        <Suspense fallback={null}>
          <CollapsePhysics />
        </Suspense>
      )}
    </>
  );
}
