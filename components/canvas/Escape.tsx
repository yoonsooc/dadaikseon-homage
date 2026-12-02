"use client";

import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  CylinderGeometry,
  Euler,
  InstancedBufferAttribute,
  MathUtils,
  Matrix4,
  PlaneGeometry,
  Quaternion,
  SRGBColorSpace,
  Vector3,
  type Group,
  type InstancedMesh,
  type Mesh,
  type MeshBasicMaterial,
  type MeshStandardMaterial,
} from "three";
import { ESCAPE } from "@/config/escape";
import { CRT_DIMENSIONS, SCREEN_CENTER } from "@/config/monitors";
import { NOISE } from "@/config/noise";
import { TOWER } from "@/config/tower";
import { FOLLOW_CAMERA } from "@/config/world";
import { BOT, liveIds, removeBot, restoreBots } from "@/lib/crowd";
import {
  antennaFall,
  antennaPoseAt,
  botVanishAt,
  escapeCutAt,
  escapeDawn,
  escapeGroundSpot,
  glassGlows,
  leadPlan,
  leadPose,
  escapeShade,
  plateColliders,
  plateTop,
  restingBox,
  rubbleCollider,
  rubbleGlass,
  rubbleInput,
  rubblePlans,
  rubblePose,
  tierSink,
  towerDownAt,
  type LeadPlan,
} from "@/lib/escape";
import { NOISE_START } from "@/lib/noise";
import type { Quat } from "@/lib/quat";
import { useGridStore } from "@/lib/store";
import { CHASSIS, TOWER_CORES, TOWER_TIERS, TOWER_TVS } from "@/lib/tvs";
import { activeWorld } from "./activeWorld";
import { CHASSIS as CHASSIS_LOOK } from "./crtGeometry";
import { breakSignals, escapeSignals, fallenColliders } from "./escapeSignals";
import { NOISE_LEVEL, noisePhysics, noiseSignals, setInstances } from "./noiseSignals";
import { People } from "./People";
import { followView, playerBody } from "./playerBody";
import { CHASSIS_GEOMETRY, SCREEN_GEOMETRY } from "./towerParts";
import { PANEL_TINTS, applyBody, panelIndices, useTowerBodies, type TowerBodies } from "./panelBodies";
import { AntennaMast } from "./Antenna";
import { CRACK_COLOR, CRACK_PATTERN, pickBrokenTexture } from "./TowerNoise";

// 탈출 결말("신호 끊기"): 안테나에서 X를 길게 누르면 화면이 위에서부터 깨지고(TowerNoise의 금 겹),
// 암전 동안 캐릭터를 땅으로 옮긴 뒤 탑이 무너지고(이 파일의 더미), 갇혀 있던 사람들이 밑동에서 걸어 나오며, 봇이 캐릭터에게 가까운 것부터 하나씩
// 사라집니다. 끝나면 7c의 정적(모든 화면이 꺼지고 빨간 전구만)과 질문의 판입니다. 모든 모습은 연출 시작부터의 시각 E만의 함수(lib/escape)이고,
// Rapier는 캐릭터에게 가까운 몇 대의 떨어지는 TV에만 얹습니다(NoisePhysics). 7b 앞(< 0.70)으로 되감으면 모두 처음으로 돌아갑니다.
// 조작하지 않고 스크롤만 하면 이 연출은 일어나지 않고 지금의 7c로 끝납니다.

const COUNT = TOWER_TVS.length;
/**
 * 무너지는 TV마다의 계획(한 번만 만듦). 조각은 탑에 서 있던 몸 그대로: 얇은 2026 패널(평면·곡면)과 디딤돌의 밟는 상자,
 * 배율은 탑의 TV 행렬과 같은 tv.scale(큰 TV는 이미 칸 수만큼 큼). 바뀌는 순간(towerDownAt)의 행렬이 탑과 같아 모양이 튀지 않습니다.
 */
export const RUBBLE = rubblePlans(
  rubbleInput(
    TOWER_TVS.map((tv) => ({ id: tv.id, position: tv.position, yaw: tv.rotation[1], scale: tv.scale, size: tv.tower?.size ?? 1, pushed: tv.tower?.pushed ?? 0 })),
    CHASSIS,
    { width: CRT_DIMENSIONS.screenWidth, height: CRT_DIMENSIONS.screenHeight, center: [SCREEN_CENTER[0], SCREEN_CENTER[1], SCREEN_CENTER[2] + TOWER.panels.glassZ] },
    TOWER.panels,
  ),
  TOWER_TIERS,
  CHASSIS,
);
/** 몸의 종류별 TV 번호와 슬롯(탑의 PANEL_GROUPS와 같음) */
const BODY_GROUPS = (["flat", "curved", "block"] as const).map((body) => ({ body, indices: panelIndices(body) }));
/** TV마다 몸의 묶음(BODY_GROUPS의 번호)과 그 안의 슬롯 */
const BODY_SLOTS = (() => {
  const slots = new Array<{ group: number; slot: number }>(COUNT);
  BODY_GROUPS.forEach((group, k) => group.indices.forEach((tv, slot) => (slots[tv] = { group: k, slot })));
  return slots;
})();

/** 더미의 몸 묶음 하나에 탑과 같은 몸·재질·몸 색을 입힘 */
function dressBody(mesh: InstancedMesh | null, group: (typeof BODY_GROUPS)[number], bodies: TowerBodies): void {
  if (!mesh) return;
  applyBody(mesh, bodies[group.body], group.body === "block" ? bodies.blockMaterial : bodies.material);
  if (!mesh.instanceColor) mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(COUNT * 3).fill(1), 3);
  group.indices.forEach((tv, slot) => mesh.setColorAt(slot, PANEL_TINTS[tv]));
  mesh.instanceColor.needsUpdate = true;
}
/** 마지막 TV가 내려앉는 E */
const RUBBLE_END = Math.max(...RUBBLE.map((plan) => plan.at + plan.duration));
/** Rapier로 떨어뜨릴 수 있는 TV 수(캐릭터에게 가까운 것) */
const POOL = ESCAPE.pool[NOISE_LEVEL];
const PLATE = TOWER.plate;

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
/** 쓰러지는 안테나의 비컨 가운데(밑판에서). 쓰러지는 막대의 길이로도 씀 */
const BEACON_TIP = TOWER.antenna.beaconY * TOWER.antenna.scale;
/** 안테나가 쓰러지는 자세 표(lib/escape의 antennaFall, 처음 한 번). 장면 시각 E만의 함수라 되감기·건너뛰기에도 같음 */
const ANTENNA_FALL = antennaFall(TOWER_TIERS, BEACON_TIP);
const PLANE = new PlaneGeometry(1, 1);
/** 깨진 유리의 색조(하늘을 비춤)와 남은 빛의 색 둘(청록·따뜻한 흰색). 밝기 배율은 새벽을 따라 ESCAPE.dawn.glass의 dark → base */
const GLASS_TINT = new Color(0.9, 0.94, 1);
const GLASS_LEFT = [new Color(0.55, 1, 1.05), new Color(1.1, 0.96, 0.82)];
/** 탑의 금 간 화면 색(TowerNoise의 덮개와 같음). 바뀌는 순간 더미의 화면은 이 색에서 시작해 rubbleGlass(E)로 유리 색에 섞임 */
const CRACK = new Color(CRACK_COLOR);
const WHITE = new Color(1, 1, 1);
const GLASS_LEVEL = new Color();

/** 더미 화면의 인스턴스 색: mix 0은 모두 흰색(재질 색 = 탑의 금 간 화면 색), 1은 깨진 유리의 색조와 남은 빛 */
function paintGlass(mesh: InstancedMesh | null, mix: number): void {
  if (!mesh) return;
  if (!mesh.instanceColor) mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(COUNT * 3).fill(1), 3);
  const { base, glow } = ESCAPE.dawn.glass;
  const lit = new Color();
  for (let i = 0; i < COUNT; i++) {
    const glows = glassGlows(i);
    lit.copy(glows ? GLASS_LEFT[i % 2] : GLASS_TINT);
    if (glows) lit.multiplyScalar(glow / base);
    mesh.setColorAt(i, lit.lerpColors(WHITE, lit, mix));
  }
  mesh.instanceColor.needsUpdate = true;
}
const STRUCTURE = { color: ESCAPE.dawn.structure.dark, roughness: 0.55, metalness: 0.45 } as const;
const STRUCTURE_DARK = new Color(ESCAPE.dawn.structure.dark);
const STRUCTURE_DAWN = new Color(ESCAPE.dawn.structure.dawn);
const PLATE_DARK = new Color(CHASSIS_LOOK.color);
const PLATE_DAWN = new Color(ESCAPE.dawn.plate);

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
  // 모델이 오기 전(또는 못 받았을 때)의 옛 섀시(탑의 TowerChassis와 같은 대체)
  const chassis = useRef<InstancedMesh>(null);
  // 무너진 탑 더미의 TV: 탑과 같은 몸 셋(평면·곡면·밟는 상자)과 같은 재질·몸 색(은색·흑연색). 슬롯은 BODY_GROUPS의 차례
  const memo = useRef({ settled: false, landed: -1, plates: false, run: -1, glass: -1 });
  const bodyMeshes = useRef<(InstancedMesh | null)[]>(BODY_GROUPS.map(() => null));
  const panelBodies = useTowerBodies();
  useLayoutEffect(() => {
    if (!panelBodies) return;
    BODY_GROUPS.forEach((group, k) => dressBody(bodyMeshes.current[k], group, panelBodies));
    memo.current.settled = false;
  }, [panelBodies]);
  const screens = useRef<InstancedMesh>(null);
  const cores = useRef<InstancedMesh>(null);
  const plates = useRef<InstancedMesh>(null);
  const spire = useRef<Group>(null);
  const bulb = useRef<Group>(null);
  const halo = useRef<Mesh>(null);
  const broken = useMemo(() => pickBrokenTexture(CRACK_PATTERN), []);
  useEffect(() => () => void broken?.dispose(), [broken]);
  const haloMap = useMemo(() => haloTexture(), []);
  useEffect(() => () => haloMap.dispose(), [haloMap]);

  useLayoutEffect(() => paintGlass(screens.current, 0), []);

  useFrame(({ camera }) => {
    const group = root.current;
    if (!group) return;
    const booting = useGridStore.getState().boot.marks.frame === undefined;
    const down = escapeSignals.towerDown;
    group.visible = down || booting;
    const own = memo.current;
    if (booting) {
      [chassis.current, ...bodyMeshes.current, screens.current, cores.current, plates.current].forEach((mesh) => setInstances(mesh, 1));
      return;
    }
    if (!down) {
      own.settled = false;
      own.landed = -1;
      own.plates = false;
      return;
    }
    const e = escapeSignals.elapsed;
    // 새벽: 깨진 유리가 하늘을 비추고 주저앉은 기둥이 콘크리트 색으로 읽힘
    const dawn = escapeDawn(e);
    // 화면: 바뀌는 순간은 탑의 금 간 화면(같은 그림·색), rubbleGlass(E)에 걸쳐 깨진 유리의 색과 남은 빛으로(인스턴스 색은 1/24 단계마다만 다시 씀)
    const glass = rubbleGlass(e);
    const glassStep = Math.round(glass * 24);
    if (glassStep !== own.glass) {
      own.glass = glassStep;
      paintGlass(screens.current, glassStep / 24);
    }
    (screens.current?.material as MeshBasicMaterial | undefined)?.color.lerpColors(
      CRACK,
      GLASS_LEVEL.setScalar(MathUtils.lerp(ESCAPE.dawn.glass.dark, ESCAPE.dawn.glass.base, dawn)),
      glassStep / 24,
    );
    (cores.current?.material as MeshStandardMaterial | undefined)?.color.lerpColors(STRUCTURE_DARK, STRUCTURE_DAWN, dawn);
    (plates.current?.material as MeshStandardMaterial | undefined)?.color.lerpColors(PLATE_DARK, PLATE_DAWN, dawn);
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
      const off = new Vector3();
      let landed = 0;
      RUBBLE.forEach((plan, i) => {
        const scale = TOWER_TVS[i].scale;
        s.set(scale, scale, scale);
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
        // 자세의 자리는 몸 상자의 가운데: TV 원점 = 가운데 − R·offset(떨어지기 전에는 탑의 TV 행렬과 같음)
        v.sub(off.set(...plan.offset).applyQuaternion(q));
        m.compose(v, q, s);
        a.setMatrixAt(i, m);
        b.setMatrixAt(i, m);
        if (panelBodies) bodyMeshes.current[BODY_SLOTS[i].group]?.setMatrixAt(BODY_SLOTS[i].slot, m);
      });
      setInstances(a, panelBodies ? 0 : COUNT);
      setInstances(b, COUNT);
      a.instanceMatrix.needsUpdate = true;
      b.instanceMatrix.needsUpdate = true;
      BODY_GROUPS.forEach((group, k) => {
        const mesh = bodyMeshes.current[k];
        setInstances(mesh, panelBodies ? group.indices.length : 0);
        if (mesh) mesh.instanceMatrix.needsUpdate = true;
      });
      own.settled = e >= RUBBLE_END && !anyPhysics;
      // 내려앉은 TV는 걷기 충돌체(밟고 오를 수 있음). 내려앉은 수가 바뀔 때만 다시 만듦
      if (landed !== own.landed) {
        own.landed = landed;
        const list = RUBBLE.flatMap((plan, i) => {
          if (phys.mode[i] === 2) {
            const o = i * 7;
            return [restingBox([phys.pose[o], phys.pose[o + 1], phys.pose[o + 2]], Array.from(phys.pose.subarray(o + 3, o + 7)) as Quat, plan.box)];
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
    if (c && p) {
      const m = new Matrix4();
      const q = new Quaternion();
      TOWER_TIERS.forEach((tier, i) => {
        const k = tierSink(i, TOWER_TIERS.length, e);
        const yMin = tier.yMin + (plateTop(i, TOWER_TIERS) - ESCAPE.plateStack - tier.yMin) * k;
        const yMax = tier.yMax + (plateTop(i, TOWER_TIERS) - tier.yMax) * k;
        const height = Math.max(0.02, yMax - yMin - PLATE);
        const core = TOWER_CORES[tier.index];
        c.setMatrixAt(i, m.compose(new Vector3(0, yMin + height / 2, 0), q, new Vector3(core, height, core)));
        const r = tier.outerRadius + 0.03;
        p.setMatrixAt(i, m.compose(new Vector3(0, yMax - PLATE / 2, 0), q, new Vector3(r, PLATE, r)));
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
    // 안테나(옛 첨탑): 무너짐과 함께 천천히 기울기 시작해, 맨 위 단이 빠지면 중력으로 떨어지고 판 더미에 닿아 넘어져 눕습니다
    // (lib/escape의 antennaFall). 비컨 자리의 빨간 전구는 정적(quiet)에 켜짐
    const { base: antennaBase, tilt } = antennaPoseAt(ANTENNA_FALL, e);
    const fallAzimuth = escapeSignals.azimuth + 0.9;
    const axis = new Vector3(Math.cos(fallAzimuth), 0, -Math.sin(fallAzimuth));
    if (spire.current) {
      spire.current.position.set(0, antennaBase, 0);
      spire.current.quaternion.setFromAxisAngle(axis, tilt);
    }
    if (bulb.current) {
      const tip = new Vector3(0, BEACON_TIP, 0).applyAxisAngle(axis, tilt);
      bulb.current.position.set(tip.x, antennaBase + tip.y, tip.z);
      bulb.current.visible = noiseSignals.state.quiet;
      halo.current?.quaternion.copy(camera.quaternion);
    }
  });

  return (
    <group ref={root} visible={false}>
      <instancedMesh ref={chassis} args={[CHASSIS_GEOMETRY, undefined, COUNT]} frustumCulled={false} raycast={() => null} dispose={null}>
        <meshStandardMaterial {...CHASSIS_LOOK} />
      </instancedMesh>
      {BODY_GROUPS.map((group, k) => (
        <instancedMesh
          key={group.body}
          ref={(mesh) => {
            bodyMeshes.current[k] = mesh;
          }}
          args={[CHASSIS_GEOMETRY, undefined, Math.max(1, group.indices.length)]}
          frustumCulled={false}
          raycast={() => null}
          dispose={null}
        >
          <meshStandardMaterial {...CHASSIS_LOOK} />
        </instancedMesh>
      ))}
      <instancedMesh ref={screens} args={[SCREEN_GEOMETRY, undefined, COUNT]} frustumCulled={false} raycast={() => null} dispose={null}>
        <meshBasicMaterial map={broken} toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={cores} args={[UNIT_CYLINDER, undefined, TOWER_TIERS.length]} frustumCulled={false} raycast={() => null} dispose={null}>
        <meshStandardMaterial {...STRUCTURE} />
      </instancedMesh>
      <instancedMesh ref={plates} args={[UNIT_PLATE, undefined, TOWER_TIERS.length]} frustumCulled={false} raycast={() => null} dispose={null}>
        <meshStandardMaterial {...CHASSIS_LOOK} />
      </instancedMesh>
      <AntennaMast forceCut groupRef={spire} />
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

/** NPC가 이끄는 길(탈출의 방위마다 한 번 만듦, A* 몇 ms) */
let lead: { azimuth: number; plan: LeadPlan } | null = null;

/**
 * NPC가 사람들을 이끄는 자리(탈출 중): 사람들과 같은 길 찾기(lib/escape의 leadPlan)로 땅의 자리 쪽 방위의 더미 틈에서 나와
 * 낮은 곳으로 돌아 나감(옛 곧은 선은 땅 높이로 더미를 지나갔음). 다른 쪽(Npc)이 읽음
 */
export function escapeLeadSpot(e: number): { x: number; y: number; z: number; yaw: number; walking: boolean; visible: boolean; speed: number } {
  const azimuth = escapeSignals.azimuth;
  if (!lead || lead.azimuth !== azimuth) lead = { azimuth, plan: leadPlan(azimuth, RUBBLE, TOWER_TIERS) };
  return { ...leadPose(lead.plan, e), speed: lead.plan.speed };
}

export function Escape() {
  useEscapeDirector();
  return (
    <group>
      <Rubble />
      <People rubble={RUBBLE} />
    </group>
  );
}
