"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  CylinderGeometry,
  Euler,
  InstancedBufferAttribute,
  Matrix4,
  PlaneGeometry,
  Quaternion,
  SRGBColorSpace,
  Vector3,
  type Group,
  type InstancedMesh,
  type Mesh,
} from "three";
import { ESCAPE, PEOPLE } from "@/config/escape";
import { NOISE } from "@/config/noise";
import { TOWER } from "@/config/tower";
import { FOLLOW_CAMERA } from "@/config/world";
import { BOT, liveIds, removeBot, restoreBots } from "@/lib/crowd";
import {
  botVanishAt,
  escapeCutAt,
  escapeGroundSpot,
  escapeShade,
  personPose,
  peoplePlans,
  plateColliders,
  plateTop,
  restingBox,
  rubbleCollider,
  rubblePlans,
  rubblePose,
  tierSink,
  towerDownAt,
} from "@/lib/escape";
import { NOISE_START } from "@/lib/noise";
import type { Quat, Vec3 } from "@/lib/quat";
import { useGridStore } from "@/lib/store";
import { CHASSIS, TOWER_CORES, TOWER_TIERS, TOWER_TVS } from "@/lib/tvs";
import { activeWorld } from "./activeWorld";
import { CHASSIS as CHASSIS_LOOK } from "./crtGeometry";
import { breakSignals, escapeSignals, fallenColliders } from "./escapeSignals";
import { NOISE_LEVEL, noisePhysics, noiseSignals, setInstances } from "./noiseSignals";
import { buildPeopleModel, type FigureModel } from "./peopleModel";
import { followView, playerBody } from "./playerBody";
import { CHASSIS_GEOMETRY, SCREEN_GEOMETRY } from "./towerParts";
import { pickBrokenTexture } from "./TowerNoise";

// 탈출 결말("신호 끊기", 「다다익선 오마주 시나리오」 0절의 할 일): 안테나에서 X를 길게 누르면 화면이 위에서부터 깨지고(TowerNoise의 금 겹),
// 암전 동안 캐릭터를 땅으로 옮긴 뒤 탑이 무너지고(이 파일의 더미), 갇혀 있던 사람들이 밑동에서 걸어 나오며, 봇이 캐릭터에게 가까운 것부터 하나씩
// 사라집니다. 끝나면 7c의 정적(모든 화면이 꺼지고 빨간 전구만)과 질문의 판입니다. 모든 모습은 연출 시작부터의 시각 E만의 함수(lib/escape)이고,
// Rapier는 캐릭터에게 가까운 몇 대의 떨어지는 TV에만 얹습니다(NoisePhysics). 7b 앞(< 0.70)으로 되감으면 모두 처음으로 돌아갑니다.
// 조작하지 않고 스크롤만 하면 이 연출은 일어나지 않고 지금의 7c로 끝납니다.

const COUNT = TOWER_TVS.length;
/** 무너지는 TV마다의 계획(한 번만 만듦). 큰 TV는 칸 수만큼 넓은 상자 */
export const RUBBLE = rubblePlans(
  TOWER_TVS.map((tv) => ({ position: tv.position, yaw: tv.rotation[1], scale: tv.scale, size: tv.tower?.size ?? 1 })),
  TOWER_TIERS,
  CHASSIS,
);
/** 마지막 TV가 내려앉는 E */
const RUBBLE_END = Math.max(...RUBBLE.map((plan) => plan.at + plan.duration));
/** Rapier로 떨어뜨릴 수 있는 TV 수(캐릭터에게 가까운 것) */
const POOL = ESCAPE.pool[NOISE_LEVEL];
const PLATE = TOWER.plate;
const PEOPLE_COUNT = PEOPLE.count[NOISE_LEVEL];
const PLANS = peoplePlans(PEOPLE_COUNT);

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---------- 시간을 세는 쪽(우선순위 -3: EraWorld·Noise보다 먼저) ----------

/** 되감기: 연출·깬 화면·무너진 더미·사라진 봇을 모두 처음으로 */
function resetEscape(): void {
  const store = useGridStore.getState();
  if (store.escape !== "idle") store.setEscape("idle");
  escapeSignals.elapsed = 0;
  escapeSignals.towerDown = false;
  escapeSignals.botRank = null;
  escapeSignals.botTotal = 0;
  escapeSignals.shade = 0;
  noisePhysics.rubble.mode.fill(0);
  noisePhysics.rubble.want.fill(0);
  if (noiseSignals.crowd) restoreBots(noiseSignals.crowd);
  if (fallenColliders.rubble.length > 0) {
    fallenColliders.rubble = [];
    fallenColliders.version += 1;
  }
}

function useEscapeDirector() {
  const lastCut = useRef(-1);
  useFrame((_, delta) => {
    const store = useGridStore.getState();
    const progress = store.era.progress;
    // 7b 앞(또는 홀)으로 되감으면 깬 화면과 탈출을 모두 지움
    if (progress < NOISE_START || activeWorld.mode !== "future") {
      if (breakSignals.breaks.length > 0 || breakSignals.cracked.size > 0) {
        breakSignals.breaks = [];
        breakSignals.cracked.clear();
      }
      if (store.broke) store.setBroke(false);
      if (store.escape !== "idle" || escapeSignals.towerDown) resetEscape();
      return;
    }
    if (store.escape === "idle") {
      escapeSignals.shade = 0;
      escapeSignals.towerDown = false;
      return;
    }
    const before = escapeSignals.elapsed;
    if (store.escape === "running") {
      const skip = escapeSignals.skip || reducedMotion();
      escapeSignals.skip = false;
      escapeSignals.elapsed = skip ? ESCAPE.seconds : before + Math.min(delta, 0.1);
    } else if (!reducedMotion()) {
      // 끝난 뒤에도 사람들이 걷고 서는 시간은 흐릅니다(동작 줄이기에서는 끝 자세)
      escapeSignals.elapsed = Math.min(600, before + Math.min(delta, 0.1));
    } else {
      escapeSignals.elapsed = Math.max(before, 600);
    }
    const e = escapeSignals.elapsed;
    // 암전 한가운데: 캐릭터를 땅의 자리로 옮기고 탑 쪽을 보게 함(건너뛰기로 넘어도 한 번)
    const cut = escapeCutAt();
    if (before < cut && e >= cut && lastCut.current !== escapeSignals.run) {
      lastCut.current = escapeSignals.run;
      const a = escapeSignals.azimuth;
      const spot = escapeGroundSpot(Math.sin(a), Math.cos(a));
      Object.assign(playerBody, { x: spot.x, y: 0, z: spot.z, vx: 0, vy: 0, vz: 0, yaw: spot.yaw, grounded: true, jumpsUsed: 0 });
      followView.yaw = spot.yaw;
      followView.pitch = FOLLOW_CAMERA.pitch;
      // Rapier로 떨어뜨릴 TV: 땅의 자리에서 가까이 내려앉는 POOL대(나머지는 계산식). 건너뛰면 물리가 받지 않음(NoisePhysics가 running만 봄)
      const want = noisePhysics.rubble.want;
      want.fill(0);
      RUBBLE.map((plan, i) => [Math.hypot(plan.rest.position[0] - spot.x, plan.rest.position[2] - spot.z), i] as const)
        .sort((x, y) => x[0] - y[0])
        .slice(0, POOL)
        .forEach(([, i]) => (want[i] = 1));
    }
    escapeSignals.towerDown = e >= towerDownAt();
    escapeSignals.shade = store.escape === "running" ? escapeShade(e) : 0;

    // 봇: bots 구간이 시작되면 캐릭터에게 가까운 차례를 한 번 정하고, 차례대로 작아지며 사라짐. 끝나면 남은 봇(아직 나오지 않은 번호 포함)도 모두 없앰
    const crowd = noiseSignals.crowd;
    if (crowd) {
      if (!escapeSignals.botRank && e >= ESCAPE.bots[0] - 0.05) {
        const ids = liveIds(crowd, playerBody.x, playerBody.z).reverse();
        const rank = new Int32Array(crowd.capacity).fill(-1);
        ids.forEach((id, r) => (rank[id] = r));
        escapeSignals.botRank = rank;
        escapeSignals.botTotal = ids.length;
      }
      const rank = escapeSignals.botRank;
      if (rank) {
        for (let id = 0; id < crowd.capacity; id++) {
          if (crowd.state[id] === BOT.removed) continue;
          const r = rank[id];
          if (store.escape === "done" || (r >= 0 && e >= botVanishAt(r, escapeSignals.botTotal) + 0.25)) removeBot(crowd, id);
        }
      }
    }
    if (store.escape === "running" && e >= ESCAPE.seconds) store.setEscape("done");
  }, -3);
}


// ---------- 무너진 탑 ----------

const UNIT_CYLINDER = new CylinderGeometry(1, 1, 1, 48, 1, true);
const UNIT_PLATE = new CylinderGeometry(1, 1, 1, 64);
const SPIRE = new CylinderGeometry(TOWER.spire.radius * 0.3, TOWER.spire.radius, TOWER.spire.height, 16).translate(0, TOWER.spire.height / 2, 0);
const PLANE = new PlaneGeometry(1, 1);
const SCREEN_TINT = new Color(0.32, 0.33, 0.36);
const STRUCTURE = { color: "#0c0c0e", roughness: 0.55, metalness: 0.45 } as const;

function haloTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const g = canvas.getContext("2d")!;
  const gradient = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, "rgba(255, 90, 80, 0.95)");
  gradient.addColorStop(0.2, "rgba(255, 40, 40, 0.5)");
  gradient.addColorStop(0.55, "rgba(200, 20, 30, 0.12)");
  gradient.addColorStop(1, "rgba(120, 0, 10, 0)");
  g.fillStyle = gradient;
  g.fillRect(0, 0, 128, 128);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function Rubble() {
  const root = useRef<Group>(null);
  const chassis = useRef<InstancedMesh>(null);
  const screens = useRef<InstancedMesh>(null);
  const cores = useRef<InstancedMesh>(null);
  const plates = useRef<InstancedMesh>(null);
  const spire = useRef<Mesh>(null);
  const bulb = useRef<Group>(null);
  const halo = useRef<Mesh>(null);
  const broken = useMemo(() => pickBrokenTexture(1), []);
  useEffect(() => () => void broken?.dispose(), [broken]);
  const haloMap = useMemo(() => haloTexture(), []);
  useEffect(() => () => haloMap.dispose(), [haloMap]);
  const memo = useRef({ settled: false, landed: -1, plates: false, run: -1 });

  useLayoutEffect(() => {
    const mesh = screens.current;
    if (!mesh) return;
    if (!mesh.instanceColor) mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(COUNT * 3).fill(1), 3);
    for (let i = 0; i < COUNT; i++) mesh.setColorAt(i, SCREEN_TINT);
    mesh.instanceColor.needsUpdate = true;
  }, []);

  useFrame(({ camera }) => {
    const group = root.current;
    if (!group) return;
    const booting = useGridStore.getState().boot.marks.frame === undefined;
    const down = escapeSignals.towerDown;
    group.visible = down || booting;
    const own = memo.current;
    if (booting) {
      [chassis.current, screens.current, cores.current, plates.current].forEach((mesh) => setInstances(mesh, 1));
      return;
    }
    if (!down) {
      own.settled = false;
      own.landed = -1;
      own.plates = false;
      return;
    }
    const e = escapeSignals.elapsed;
    const phys = noisePhysics.rubble;
    // TV: 떨어지는 동안(또는 물리 몸이 있는 동안)만 매 프레임 행렬을 씀
    const a = chassis.current;
    const b = screens.current;
    const anyPhysics = phys.mode.some((mode) => mode === 1);
    if (a && b && (!own.settled || anyPhysics)) {
      const m = new Matrix4();
      const q = new Quaternion();
      const euler = new Euler(0, 0, 0, "YXZ");
      const v = new Vector3();
      const s = new Vector3();
      let landed = 0;
      RUBBLE.forEach((plan, i) => {
        const size = TOWER_TVS[i].tower?.size ?? 1;
        const scale = TOWER_TVS[i].scale;
        s.set(scale * size, scale * size, scale);
        if (phys.mode[i] !== 0) {
          const o = i * 7;
          v.set(phys.pose[o], phys.pose[o + 1], phys.pose[o + 2]);
          q.set(phys.pose[o + 3], phys.pose[o + 4], phys.pose[o + 5], phys.pose[o + 6]);
          if (phys.mode[i] === 2) landed++;
        } else {
          const pose = rubblePose(plan, e);
          v.set(...pose.position);
          q.setFromEuler(euler.set(pose.pitch, pose.yaw, pose.roll));
          if (pose.progress >= 1) landed++;
        }
        m.compose(v, q, s);
        a.setMatrixAt(i, m);
        b.setMatrixAt(i, m);
      });
      setInstances(a, COUNT);
      setInstances(b, COUNT);
      a.instanceMatrix.needsUpdate = true;
      b.instanceMatrix.needsUpdate = true;
      own.settled = e >= RUBBLE_END && !anyPhysics;
      // 내려앉은 TV는 걷기 충돌체(밟고 오를 수 있음). 내려앉은 수가 바뀔 때만 다시 만듦
      if (landed !== own.landed) {
        own.landed = landed;
        const list = RUBBLE.flatMap((plan, i) => {
          if (phys.mode[i] === 2) {
            const o = i * 7;
            const size = TOWER_TVS[i].tower?.size ?? 1;
            const scale = TOWER_TVS[i].scale;
            const half: Vec3 = [(CHASSIS.width * size * scale) / 2, (CHASSIS.height * size * scale) / 2, (CHASSIS.depth * scale) / 2];
            return [restingBox([phys.pose[o], phys.pose[o + 1], phys.pose[o + 2]], Array.from(phys.pose.subarray(o + 3, o + 7)) as Quat, half)];
          }
          return phys.mode[i] === 0 && e >= plan.at + plan.duration ? [rubbleCollider(plan)] : [];
        });
        fallenColliders.rubble = own.plates ? [...plateColliders(TOWER_TIERS), ...list] : list;
        fallenColliders.version += 1;
      }
    }
    // 단의 속 기둥과 턱 판: 위의 단부터 주저앉아 판 두께만큼 겹쳐 쌓임
    const c = cores.current;
    const p = plates.current;
    let topY = 0;
    if (c && p) {
      const m = new Matrix4();
      const q = new Quaternion();
      TOWER_TIERS.forEach((tier, i) => {
        const k = tierSink(i, TOWER_TIERS.length, e);
        const yMin = tier.yMin + (i * ESCAPE.plateStack - tier.yMin) * k;
        const yMax = tier.yMax + (plateTop(i) - tier.yMax) * k;
        const height = Math.max(0.02, yMax - yMin - PLATE);
        const core = TOWER_CORES[tier.index];
        c.setMatrixAt(i, m.compose(new Vector3(0, yMin + height / 2, 0), q, new Vector3(core, height, core)));
        const r = tier.outerRadius + 0.03;
        p.setMatrixAt(i, m.compose(new Vector3(0, yMax - PLATE / 2, 0), q, new Vector3(r, PLATE, r)));
        topY = yMax;
      });
      setInstances(c, TOWER_TIERS.length);
      setInstances(p, TOWER_TIERS.length);
      c.instanceMatrix.needsUpdate = true;
      p.instanceMatrix.needsUpdate = true;
      if (!own.plates && e >= ESCAPE.sink[1]) {
        own.plates = true;
        own.landed = -1; // 다음 프레임에 판을 넣어 다시 만듦
        own.settled = false;
      }
    }
    // 첨탑: 맨 위 단이 주저앉으며 옆으로 쓰러짐. 끝의 빨간 전구는 정적(quiet)에 켜짐
    const tilt = (Math.PI / 2 - 0.12) * tierSink(TOWER_TIERS.length - 1, TOWER_TIERS.length, e);
    const fallAzimuth = escapeSignals.azimuth + 0.9;
    const axis = new Vector3(Math.cos(fallAzimuth), 0, -Math.sin(fallAzimuth));
    if (spire.current) {
      spire.current.position.set(0, topY, 0);
      spire.current.quaternion.setFromAxisAngle(axis, tilt);
    }
    if (bulb.current) {
      const tip = new Vector3(0, TOWER.spire.height + 0.04, 0).applyAxisAngle(axis, tilt);
      bulb.current.position.set(tip.x, topY + tip.y, tip.z);
      bulb.current.visible = noiseSignals.state.quiet;
      halo.current?.quaternion.copy(camera.quaternion);
    }
  });

  return (
    <group ref={root} visible={false}>
      <instancedMesh ref={chassis} args={[CHASSIS_GEOMETRY, undefined, COUNT]} frustumCulled={false} raycast={() => null} dispose={null}>
        <meshStandardMaterial {...CHASSIS_LOOK} />
      </instancedMesh>
      <instancedMesh ref={screens} args={[SCREEN_GEOMETRY, undefined, COUNT]} frustumCulled={false} raycast={() => null} dispose={null}>
        <meshBasicMaterial map={broken} toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={cores} args={[UNIT_CYLINDER, undefined, TOWER_TIERS.length]} frustumCulled={false} raycast={() => null} dispose={null}>
        <meshStandardMaterial {...STRUCTURE} />
      </instancedMesh>
      <instancedMesh ref={plates} args={[UNIT_PLATE, undefined, TOWER_TIERS.length]} frustumCulled={false} raycast={() => null} dispose={null}>
        <meshStandardMaterial {...CHASSIS_LOOK} />
      </instancedMesh>
      <mesh ref={spire} geometry={SPIRE} raycast={() => null}>
        <meshStandardMaterial {...CHASSIS_LOOK} />
      </mesh>
      <group ref={bulb} visible={false}>
        <mesh raycast={() => null}>
          <sphereGeometry args={[NOISE.quiet.bulbRadius, 20, 14]} />
          <meshBasicMaterial color="#ff2a22" toneMapped={false} fog={false} />
        </mesh>
        <mesh ref={halo} geometry={PLANE} scale={NOISE.quiet.haloSize} raycast={() => null} renderOrder={6}>
          <meshBasicMaterial map={haloMap} transparent depthWrite={false} blending={AdditiveBlending} toneMapped={false} fog={false} />
        </mesh>
      </group>
    </group>
  );
}

// ---------- 갇혀 있던 사람들 ----------

/** 옷 색(흐린 색 여섯) */
const CLOTHES = ["#d8d2c4", "#8fa3b8", "#b88f7a", "#9fb08a", "#c9b26b", "#7f8796"].map((hex) => new Color(hex));

/** 사람 행렬(이동 · Y 회전 · 배율) × 부품 행렬(열 우선)을 out의 at 자리에 씀 */
function writePart(out: Float32Array, at: number, x: number, z: number, heading: number, s: number, p: Float32Array, po: number) {
  const c = Math.cos(heading) * s;
  const n = Math.sin(heading) * s;
  for (let j = 0; j < 4; j++) {
    const a = p[po + j * 4];
    const b = p[po + j * 4 + 1];
    const e = p[po + j * 4 + 2];
    const d = p[po + j * 4 + 3];
    out[at + j * 4] = c * a + n * e + x * d;
    out[at + j * 4 + 1] = s * b;
    out[at + j * 4 + 2] = -n * a + c * e + z * d;
    out[at + j * 4 + 3] = d;
  }
}

function People() {
  const gl = useThree((state) => state.gl);
  const [model, setModel] = useState<FigureModel | null>(null);
  const meshes = useRef<Array<InstancedMesh | null>>([]);
  useEffect(() => {
    let alive = true;
    buildPeopleModel(gl, NOISE_LEVEL === "phone" ? 1 : 0)
      .then((built) => alive && setModel(built))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [gl]);

  useFrame(() => {
    if (!model) return;
    const list = meshes.current;
    const store = useGridStore.getState();
    if (store.escape === "idle") {
      list.forEach((mesh) => setInstances(mesh, store.boot.marks.frame === undefined ? 1 : 0));
      return;
    }
    const e = escapeSignals.elapsed;
    let slot = 0;
    for (const plan of PLANS) {
      const pose = personPose(plan, e);
      if (!pose.visible) continue;
      const walked = Math.max(0, (e - plan.at) * PEOPLE.walkSpeed);
      const frames = model.walk;
      const frame = pose.walking ? frames[Math.floor((walked / 1.05) * frames.length) % frames.length] : model.rest;
      model.parts.forEach((_, p) => {
        const mesh = list[p];
        if (mesh) writePart(mesh.instanceMatrix.array as Float32Array, slot * 16, pose.x, pose.z, pose.heading, plan.scale, frame, p * 16);
      });
      slot++;
    }
    list.forEach((mesh) => {
      if (!mesh) return;
      setInstances(mesh, slot);
      mesh.instanceMatrix.needsUpdate = true;
    });
  });

  if (!model) return null;
  return (
    <group>
      {model.parts.map((part, p) => (
        <instancedMesh
          key={p}
          ref={(mesh) => {
            meshes.current[p] = mesh;
            if (mesh && !part.glow && !mesh.instanceColor) {
              mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(PEOPLE_COUNT * 3).fill(1), 3);
              PLANS.forEach((_, j) => mesh.setColorAt(j, CLOTHES[j % CLOTHES.length]));
              mesh.instanceColor.needsUpdate = true;
            }
          }}
          args={[part.geometry, part.material, PEOPLE_COUNT]}
          frustumCulled={false}
          raycast={() => null}
          dispose={null}
        />
      ))}
    </group>
  );
}

/** NPC가 사람들을 이끄는 자리(탈출 중): 땅의 자리 쪽 방위로 밑동에서 걸어 나옴. 다른 쪽(Npc)이 읽음 */
export function escapeLeadSpot(e: number): { x: number; z: number; yaw: number; walking: boolean } {
  const a = escapeSignals.azimuth;
  const [p0] = ESCAPE.people;
  const r = Math.min(ESCAPE.groundDistance - 3, PEOPLE.emerge + PEOPLE.walkSpeed * 1.4 * Math.max(0, e - p0 + 0.6));
  return { x: Math.sin(a) * r, z: Math.cos(a) * r, yaw: a, walking: r < ESCAPE.groundDistance - 3 && e >= p0 - 0.6 };
}

export function Escape() {
  useEscapeDirector();
  return (
    <group>
      <Rubble />
      <People />
    </group>
  );
}
