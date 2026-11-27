"use client";

import { Suspense, lazy, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  AdditiveBlending,
  BackSide,
  BoxGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Euler,
  InstancedBufferAttribute,
  Matrix4,
  PlaneGeometry,
  Quaternion,
  SRGBColorSpace,
  SphereGeometry,
  Vector3,
  type Group,
  type InstancedMesh,
  type Mesh,
  type MeshBasicMaterial,
  type MeshStandardMaterial,
} from "three";
import { ESCAPE, OCCUPY } from "@/config/escape";
import { CHASSIS_SIZE } from "@/config/monitors";
import { NOISE } from "@/config/noise";
import { TOWER } from "@/config/tower";
import { BOT, createCrowd, occupancy, prewarmSpot, setCrowdSize, stepCrowd, type Spawn } from "@/lib/crowd";
import { botVanishAt, escapeDawn, gateFade, restingBox, shatterAt, stepOccupation, vanishScale } from "@/lib/escape";
import { smooth, type Quat, type Vec3 } from "@/lib/quat";
import { STATIC_TILE } from "@/lib/look";
import {
  blockBirth,
  blockDrop,
  fallPose,
  hash01,
  noiseAt,
  smallForwardCrossing,
  stackHeights,
  type BlockDrop,
} from "@/lib/noise";
import { useGridStore } from "@/lib/store";
import { TOWER_TIERS } from "@/lib/tvs";
import { activeWorld } from "./activeWorld";
import { buildBotModel, type BotModel } from "./botModel";
import { CHASSIS } from "./crtGeometry";
import { eraLight, eraShift } from "./eraSignals";
import { Escape } from "./Escape";
import { escapeSignals, fallenColliders } from "./escapeSignals";
import type { GradientAtlas } from "./gradientAtlas";
import { NOISE_LEVEL, noisePhysics, noiseSignals, setInstances } from "./noiseSignals";
import { followView, playerBody } from "./playerBody";
import { FALLS, FALL_OF, REPLICAS, toProgress } from "./noisePlan";
import { CHASSIS_GEOMETRY, SCREEN_GEOMETRY } from "./towerParts";
import { applyBody, useTowerBodies } from "./panelBodies";

// 7b 노이즈의 세 장면과 7c 질문(「다다익선 오마주 시나리오」 2절 7b·7c, 「7b 노이즈의 세 장면」). 값은 config/noise.ts, 계산은 lib/noise.ts·lib/crowd.ts.
// 모든 상태는 진행률의 함수(noiseAt)라 되감으면 그대로 줄어들고, 물리(NoisePhysics, Rapier, 지연 로드)는 앞으로 작게 넘을 때 태어난 것에만 얹습니다.
// - ① 증식: 봇 「방울」 무리(부품마다 InstancedMesh, 스키닝·봇별 Object3D 없음), 탑 밑동의 문 셋과 하늘의 갈라지는 판, 스팸 댓글 블록(문구마다 InstancedMesh)
// - ② 필터 버블: 캐릭터 둘레의 반투명 구(탑 화면의 같은 그림·깜빡임은 TowerNoise)
// - ③ 과잉: 탑 TV가 바깥으로 복제되어 자람(섀시·화면 InstancedMesh 둘), 넘친 TV가 떨어짐. HUD Load는 LoadMonitor가 같은 진행률로 넘침
// - 7c 질문: 노이즈의 시계가 멈추고(봇·블록·낙하가 그 자리에 멈춤) 화면이 모두 꺼지며 꼭대기 빨간 전구만 빛남. 조명·안개·배경도 어두워짐
// 동작 줄이기 설정: 봇은 캐릭터 둘레에 서 있고 걷지 않으며, 블록은 쌓인 채로, 넘친 TV는 바닥에 놓인 채로 나옵니다(깜빡임은 색만 고정).

const NoisePhysics = lazy(() => import("./NoisePhysics"));

const BOT_CAP = NOISE.bots.cap[NOISE_LEVEL];
const BLOCK_CAP = NOISE.spam.cap[NOISE_LEVEL];
const REPLICA_CAP = NOISE.excess.replicas[NOISE_LEVEL];
/** 봇 모델을 받기 시작하는 진행률(5d: 미래 전환 연출 전에 다 받아 셰이더까지 만들어 둠) */
const BOT_PRELOAD = 0.56;
/** 물리 묶음을 붙이는 진행률(미래 세계에 들어선 뒤) */
const PHYSICS_AT = 0.64;
const GRAVITY = 9.81;
const BASE = TOWER_TIERS[0];
const GLOW = "#4cdbff";


// ---------- 노이즈 상태(우선순위 -1: 탑·하늘·필드 TV의 겹보다 먼저) ----------

function useNoiseDirector() {
  const reduced = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)"), []);
  const last = useRef(0);
  const occupyClock = useRef(0);
  const dawnShown = useRef(0);
  useFrame((_, delta) => {
    const store = useGridStore.getState();
    const progress = store.era.progress;
    // 미래 세계에서 전환 연출이 없을 때만(연출 중·홀에서는 노이즈 없음)
    const live = activeWorld.mode === "future" && eraShift.state.phase === "idle";
    // 탈출(Phase 13c): 끝난 뒤에는 7c의 정적(신호가 끊겨 노이즈가 돌아오지 않음), 연출 중에는 시계가 멈추고 깨짐이 다 내려오면 정적
    const escape = store.escape;
    // 노이즈의 모습은 신호를 끊은 순간(fromProgress)에서 멈춤(스크롤해도 스팸·복제가 더 늘지 않음)
    let state = live ? noiseAt(escape === "idle" ? progress : escapeSignals.fromProgress, NOISE_LEVEL) : noiseAt(0, NOISE_LEVEL);
    let fade = 0;
    if (live && escape !== "idle") {
      const [s0, s1] = ESCAPE.shatter;
      fade = escape === "done" ? 1 : smooth((escapeSignals.elapsed - s0) / (s1 - s0));
      state = { ...state, load: 0, sphere: state.sphere * (1 - fade), quiet: escape === "done" || escapeSignals.elapsed >= ESCAPE.cameraBack[0] };
    }
    // 물리를 거는 "앞으로 작게 넘음"은 지난 프레임의 진행률(before) → 지금(progress)으로 봅니다.
    noiseSignals.before = last.current;
    last.current = progress;
    noiseSignals.state = state;
    noiseSignals.reduced = reduced.matches;
    if (state.active && !state.quiet && !reduced.matches && escape === "idle") noiseSignals.time += Math.min(delta, 0.1);
    // 7c: 장면 조명을 어둡게(EraWorld가 이번 프레임에 쓴 값 위에 곱함). 안개는 StudioFog, 배경은 <html data-noise="quiet">. 탈출 중에는 깨짐을 따라 어두워짐
    // 결말(Phase 13d-3): 신호를 끊은 뒤에는 7c의 어둠으로 가지 않고, 깨짐을 따라 어두워졌다가 새벽(eraLight.dawn)으로 걷힘. 새벽의 빛은 SceneRoot가 섞음
    const ending = live && escape !== "idle";
    eraLight.dawn = ending ? escapeDawn(escapeSignals.elapsed) : 0;
    if (ending) eraLight.factor *= 1 + (ESCAPE.dim - 1) * fade;
    else if (state.quiet) eraLight.factor *= NOISE.quiet.light;

    // 봇 점령 잠금(OCCUPY.every초마다): 둘러싸인 채 서 있으면 잠기고, 7b 앞으로 되감거나 미래 전환·탈출이 시작되면 풀림
    occupyClock.current += Math.min(delta, 0.1);
    if (occupyClock.current >= OCCUPY.every) {
      const dt = occupyClock.current;
      occupyClock.current = 0;
      const crowd = noiseSignals.crowd;
      // 필터 버블(② 반투명 구)이 선 뒤부터: 버블 안에서 서 있거나 들여다보는(줌인) 동안 둘러싸이면 잠김
      const active = live && state.active && state.sphere > 0 && escape === "idle" && store.shift === "idle" && store.stage === "ready";
      const ratio = active && crowd ? occupancy(crowd, playerBody.x, playerBody.z, OCCUPY.radius, OCCUPY.area).ratio : 0;
      escapeSignals.occupy = stepOccupation(escapeSignals.occupy, { active, ratio, speed: Math.hypot(playerBody.vx, playerBody.vz), dt });
      noiseSignals.occupancy = ratio;
      const locked = escapeSignals.occupy.locked;
      if (locked !== store.occupied) {
        store.setOccupied(locked);
        // 줌인한 채 둘러싸이면 줌인을 풀어(스크롤이 다시 됨) 잠긴 것을 보여 줌
        if (locked && store.focusedId) store.unfocus();
      }
    }
    const root = document.documentElement;
    if (state.quiet && root.dataset.noise !== "quiet") root.dataset.noise = "quiet";
    else if (!state.quiet && root.dataset.noise) delete root.dataset.noise;
    // 배경의 새벽 층(globals.css의 --dawn). 100분의 1 단위로 바뀔 때만 씀
    const dawn = Math.round(eraLight.dawn * 100) / 100;
    if (dawn !== dawnShown.current) {
      dawnShown.current = dawn;
      if (dawn > 0) root.style.setProperty("--dawn", String(dawn));
      else root.style.removeProperty("--dawn");
    }
  }, -1);
}

// ---------- ① 봇 ----------

const DOORS = NOISE.bots.doors.map((azimuth) => {
  const r = BASE.outerRadius + 0.35;
  return { azimuth, x: Math.sin(azimuth) * r, z: Math.cos(azimuth) * r };
});
const GATE = NOISE.bots.gate;

/** 봇 id가 나오는 곳: 다섯째마다 하늘의 판, 나머지는 문 셋 */
function spawnBot(id: number, burst: boolean, crowdSize: number): Spawn {
  if (burst || noiseSignals.reduced) {
    const spot = prewarmSpot(id, crowdSize, playerBody.x, playerBody.z);
    return { ...spot, y: 0, vx: 0, vy: 0, vz: 0, state: BOT.walking };
  }
  const jitter = (k: number) => hash01(id * 13 + k) - 0.5;
  if (id % NOISE.bots.skyEvery === NOISE.bots.skyEvery - 1) {
    return {
      x: GATE.position[0] + jitter(1) * GATE.size[0] * 0.5,
      y: GATE.position[1] - 0.6,
      z: GATE.position[2] + jitter(2) * 0.6,
      vx: jitter(3) * 2,
      vy: 0.5,
      vz: jitter(4) * 2 + 1,
      heading: jitter(5) * 6,
      state: BOT.falling,
    };
  }
  const door = DOORS[id % DOORS.length];
  const out = [Math.sin(door.azimuth), Math.cos(door.azimuth)];
  const side = jitter(6) * NOISE.bots.doorSize[0];
  return {
    x: door.x + out[1] * side,
    y: 0,
    z: door.z - out[0] * side,
    vx: out[0] * 1.4,
    vy: 0,
    vz: out[1] * 1.4,
    heading: door.azimuth,
    state: BOT.walking,
  };
}

/** 봇 행렬(이동 · Y 회전 · 배율) × 부품 행렬 p(열 우선)를 out의 at 자리에 씀 */
function writeBotPart(out: Float32Array, at: number, x: number, y: number, z: number, heading: number, s: number, p: Float32Array, po: number) {
  const c = Math.cos(heading) * s;
  const n = Math.sin(heading) * s;
  for (let j = 0; j < 4; j++) {
    const a = p[po + j * 4];
    const b = p[po + j * 4 + 1];
    const e = p[po + j * 4 + 2];
    const d = p[po + j * 4 + 3];
    out[at + j * 4] = c * a + n * e + x * d;
    out[at + j * 4 + 1] = s * b + y * d;
    out[at + j * 4 + 2] = -n * a + c * e + z * d;
    out[at + j * 4 + 3] = d;
  }
}

/** 봇 무리(장면에 하나). 번호가 고정이라 나중 Phase가 noiseSignals.crowd로 하나씩 없애고 점령을 잽니다. */
const CROWD = createCrowd(BOT_CAP);

function Bots() {
  const gl = useThree((state) => state.gl);
  const camera = useThree((state) => state.camera);
  const scene = useThree((state) => state.scene);
  const [model, setModel] = useState<BotModel | null>(null);
  const group = useRef<Group>(null);
  const meshes = useRef<Array<InstancedMesh | null>>([]);
  const memo = useRef({ key: -1, compiled: false });
  /** 그리는 프레임에서 고쳐 쓰는 모델(빛 띠 세기). 화면에 붙이는 것은 model 상태 */
  const live = useRef<BotModel | null>(null);

  // 받기: 5d(0.56) 무렵 또는 그 뒤에 들어오면 바로. 첫 화면에는 받지 않습니다.
  useEffect(() => {
    let alive = true;
    const start = () => {
      buildBotModel(gl, NOISE_LEVEL === "phone" ? 1 : 0)
        .then((built) => {
          if (!alive) return;
          live.current = built;
          setModel(built);
        })
        .catch(() => undefined);
    };
    let started = false;
    const check = (state: ReturnType<typeof useGridStore.getState>) => {
      if (started || state.stage !== "ready" || (state.era.progress < BOT_PRELOAD && state.shift === "idle")) return;
      started = true;
      start();
    };
    check(useGridStore.getState());
    const unsubscribe = useGridStore.subscribe(check);
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [gl]);

  useEffect(() => {
    noiseSignals.crowd = CROWD;
    return () => {
      noiseSignals.crowd = null;
    };
  }, []);

  // 모델이 오면 한 번 셰이더를 미리 만듦(처음 7b에 들어설 때의 멈춤 방지). 그동안 한 마리씩 보이게 둠
  useLayoutEffect(() => {
    if (!model || !group.current || memo.current.compiled) return;
    memo.current.compiled = true;
    const root = group.current;
    const wasVisible = root.visible;
    root.visible = true;
    meshes.current.forEach((mesh) => setInstances(mesh, 1));
    const renderer = gl as unknown as { compileAsync?: (object: object, camera: object, scene: object) => Promise<unknown> };
    Promise.resolve(renderer.compileAsync?.(root, camera, scene))
      .catch(() => undefined)
      .finally(() => {
        root.visible = wasVisible;
      });
  }, [model, gl, camera, scene]);

  // 봇마다의 몸 색(밝은 껍데기 72%, 짙은 회색 28%). 7c에는 빛 띠가 꺼짐
  const tints = useMemo(() => Array.from({ length: BOT_CAP }, (_, i) => (hash01(i * 3 + 1) < 0.28 ? new Color(0.2, 0.21, 0.24) : new Color(1, 1, 1))), []);

  useFrame((_, delta) => {
    const model = live.current;
    const crowd = CROWD;
    if (!model) return;
    const state = noiseSignals.state;
    const list = meshes.current;
    if (!state.active) {
      setCrowdSize(crowd, 0, () => spawnBot(0, true, 1));
      list.forEach((mesh) => setInstances(mesh, 0));
      return;
    }
    setCrowdSize(crowd, state.bots, (id, burst) => spawnBot(id, burst, state.bots));
    if (!state.quiet && !noiseSignals.reduced && useGridStore.getState().escape === "idle") {
      // 카메라 쪽 부채꼴은 비켜 둠(캐릭터와 둘레의 봇이 읽히게)
      const vx = -Math.sin(followView.yaw);
      const vz = -Math.cos(followView.yaw);
      stepCrowd(crowd, { x: playerBody.x, z: playerBody.z, grounded: playerBody.y < 0.3, view: { x: vx, z: vz } }, delta);
    }
    model.glow.emissiveIntensity = state.quiet ? 0.04 : 1.6;
    model.body.color.setScalar(state.quiet ? 0.45 : 1);

    // 부품마다 인스턴스 행렬(나와 있는 봇을 번호 차례로)
    let slot = 0;
    let key = 0;
    const parts = model.parts;
    // 탈출: 차례(가까운 것부터)대로 작아지며 사라짐(없앤 봇은 removed라 아래에서 빠짐)
    const rank = useGridStore.getState().escape !== "idle" ? escapeSignals.botRank : null;
    for (let i = 0; i < crowd.capacity; i++) {
      const s = crowd.state[i];
      if (s !== BOT.walking && s !== BOT.falling) continue;
      const speed = Math.hypot(crowd.vx[i], crowd.vz[i]);
      const frames = s === BOT.falling ? model.tumble : noiseSignals.reduced || speed < NOISE.bots.idleSpeed ? null : model.run;
      const pose = frames ? frames[Math.floor(crowd.phase[i] * frames.length) % frames.length] : model.rest;
      const vanish = rank && rank[i] >= 0 ? vanishScale(escapeSignals.elapsed, botVanishAt(rank[i], escapeSignals.botTotal)) : 1;
      if (vanish <= 0.001) continue;
      const scale = crowd.scale[i] * vanish;
      for (let p = 0; p < parts.length; p++) {
        const mesh = list[p];
        if (mesh) writeBotPart(mesh.instanceMatrix.array as Float32Array, slot * 16, crowd.x[i], crowd.y[i], crowd.z[i], crowd.heading[i], scale, pose, p * 16);
      }
      key = (key * 31 + i + 1) | 0;
      slot++;
    }
    const recolor = key !== memo.current.key;
    memo.current.key = key;
    list.forEach((mesh, p) => {
      if (!mesh) return;
      setInstances(mesh, slot);
      mesh.instanceMatrix.needsUpdate = true;
      if (recolor && !parts[p].glow && mesh.instanceColor) {
        let k = 0;
        for (let i = 0; i < crowd.capacity; i++) {
          const s = crowd.state[i];
          if (s === BOT.walking || s === BOT.falling) mesh.setColorAt(k++, tints[i]);
        }
        mesh.instanceColor.needsUpdate = true;
      }
    });
  });

  if (!model) return null;
  return (
    <group ref={group}>
      {model.parts.map((part, p) => (
        <instancedMesh
          key={p}
          ref={(mesh) => {
            meshes.current[p] = mesh;
            if (mesh && !part.glow && !mesh.instanceColor) mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(BOT_CAP * 3).fill(1), 3);
          }}
          args={[part.geometry, part.material, BOT_CAP]}
          frustumCulled={false}
          raycast={() => null}
          dispose={null}
        />
      ))}
    </group>
  );
}

// ---------- ① 문과 하늘의 갈라지는 판 ----------

const BOX = new BoxGeometry(1, 1, 1);
const PLANE = new PlaneGeometry(1, 1);

function gateTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 160;
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#0a1020";
  g.fillRect(0, 0, 256, 160);
  g.strokeStyle = "rgba(76, 219, 255, 0.55)";
  g.lineWidth = 2;
  for (let x = 8; x < 256; x += 24) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, 160);
    g.stroke();
  }
  for (let y = 8; y < 160; y += 24) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(256, y);
    g.stroke();
  }
  g.strokeStyle = "rgba(255, 43, 214, 0.8)";
  g.lineWidth = 6;
  g.strokeRect(3, 3, 250, 154);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function Gates() {
  const frames = useRef<InstancedMesh>(null);
  const openings = useRef<InstancedMesh>(null);
  const halves = useRef<InstancedMesh>(null);
  const slit = useRef<Mesh>(null);
  const root = useRef<Group>(null);
  const texture = useMemo(() => gateTexture(), []);
  useEffect(() => () => texture.dispose(), [texture]);

  // 문 셋: 기둥 둘 + 상인방(빛나는 틀), 검은 구멍. 탑 밑동 둘레에 붙습니다(자리는 바뀌지 않음).
  useLayoutEffect(() => {
    const m = new Matrix4();
    const q = new Quaternion();
    const [w, h] = NOISE.bots.doorSize;
    DOORS.forEach((door, d) => {
      q.setFromAxisAngle(new Vector3(0, 1, 0), door.azimuth);
      const at = (side: number, y: number) => new Vector3(door.x + Math.cos(door.azimuth) * side, y, door.z - Math.sin(door.azimuth) * side);
      frames.current?.setMatrixAt(d * 3, m.compose(at(-w / 2, h / 2), q, new Vector3(0.08, h, 0.08)));
      frames.current?.setMatrixAt(d * 3 + 1, m.compose(at(w / 2, h / 2), q, new Vector3(0.08, h, 0.08)));
      frames.current?.setMatrixAt(d * 3 + 2, m.compose(at(0, h), q, new Vector3(w + 0.08, 0.08, 0.08)));
      openings.current?.setMatrixAt(d, m.compose(at(0, h / 2), q, new Vector3(w, h, 1)));
    });
    if (frames.current) frames.current.instanceMatrix.needsUpdate = true;
    if (openings.current) openings.current.instanceMatrix.needsUpdate = true;
  }, []);

  useFrame(() => {
    const state = noiseSignals.state;
    const group = root.current;
    if (!group) return;
    // 결말의 새벽(Phase 13d-2): 밝아지는 하늘에 검은 네모로 남지 않게 문·하늘 판이 흐려져 사라짐(새벽만의 함수, 되감으면 다시 보임)
    const fade = gateFade(eraLight.dawn);
    group.visible = (state.active && fade > 0.005) || useGridStore.getState().boot.marks.frame === undefined;
    if (!state.active) return;
    for (const mesh of [frames.current, openings.current, halves.current]) (mesh?.material as MeshBasicMaterial | undefined)?.setValues({ opacity: fade });
    // 7c: 문틀의 빛과 판의 무늬도 꺼짐
    (frames.current?.material as MeshBasicMaterial | undefined)?.color.set(state.quiet ? "#0b1114" : GLOW);
    (halves.current?.material as MeshBasicMaterial | undefined)?.color.setScalar(state.quiet ? 0.08 : 1);
    // 하늘의 판: l 0~0.06에 가운데가 갈라져 벌어짐(7c·되감기에서도 l의 함수)
    const [o0, o1] = GATE.open;
    const open = Math.min(1, Math.max(0, (state.local - o0) / (o1 - o0)));
    const gap = open * GATE.size[0] * 0.18;
    const [gw, gh] = GATE.size;
    const m = new Matrix4();
    const q = new Quaternion().setFromEuler(new Euler(0.25, Math.atan2(-GATE.position[0], -GATE.position[2]) + Math.PI, 0, "YXZ"));
    const right = new Vector3(1, 0, 0).applyQuaternion(q);
    const center = new Vector3(...GATE.position);
    for (let k = 0; k < 2; k++) {
      const sign = k === 0 ? -1 : 1;
      const at = center.clone().addScaledVector(right, sign * (gw / 4 + gap / 2));
      halves.current?.setMatrixAt(k, m.compose(at, q, new Vector3(gw / 2, gh, 0.12)));
    }
    if (halves.current) halves.current.instanceMatrix.needsUpdate = true;
    if (slit.current) {
      slit.current.visible = gap > 0.01 && !state.quiet;
      slit.current.position.copy(center);
      slit.current.quaternion.copy(q);
      slit.current.scale.set(Math.max(0.01, gap), gh * 0.96, 1);
    }
  });

  return (
    <group ref={root} visible={false}>
      <instancedMesh ref={frames} args={[BOX, undefined, DOORS.length * 3]} raycast={() => null} dispose={null}>
        <meshBasicMaterial color={GLOW} toneMapped={false} transparent />
      </instancedMesh>
      <instancedMesh ref={openings} args={[PLANE, undefined, DOORS.length]} raycast={() => null} dispose={null}>
        <meshBasicMaterial color="#020306" side={DoubleSide} transparent />
      </instancedMesh>
      <instancedMesh ref={halves} args={[BOX, undefined, 2]} frustumCulled={false} raycast={() => null} dispose={null}>
        <meshBasicMaterial map={texture} toneMapped={false} fog={false} transparent />
      </instancedMesh>
      <mesh ref={slit} geometry={PLANE} raycast={() => null}>
        <meshBasicMaterial color="#e6fbff" toneMapped={false} fog={false} side={DoubleSide} />
      </mesh>
    </group>
  );
}

// ---------- ① 스팸 댓글 블록 ----------

const PHRASES = NOISE.spam.phrases;
/**
 * 블록 모양: 상자 하나. 글자는 앞뒤(±Z)에만 오고, 옆면(±X)·윗면·밑면은 그림의 빈 띠(아래 끝)를 써서 글자가 비치거나 뒤집혀 보이지 않게 합니다.
 * (BoxGeometry의 면 차례: +X, −X, +Y, −Y, +Z, −Z, 면마다 꼭짓점 넷)
 */
const BLOCK = (() => {
  const geometry = new BoxGeometry(1, 1, 1);
  const uv = geometry.attributes.uv;
  // Phase 13c: 윗면(2)도 빈 띠로. 물리로 구르거나 방위가 돌아간 블록의 윗면 글자가 거꾸로·거울처럼 보이던 것을 없앰(옆에서 보는 앞뒤 글자만 남김)
  for (const face of [0, 1, 2, 3]) for (let k = 0; k < 4; k++) uv.setXY(face * 4 + k, 0.5, 0.02);
  uv.needsUpdate = true;
  return geometry;
})();
const BLOCK_TINTS = ["#ffffff", "#ffd1ec", "#c9f6ff", "#fff3b0"].map((hex) => new Color(hex));

function phraseTexture(text: string): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 160;
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#f7f7fa";
  g.fillRect(0, 0, 512, 160);
  g.fillStyle = "#ff2b6a";
  g.fillRect(0, 0, 18, 148);
  g.fillStyle = "#111114";
  g.font = "bold 72px system-ui, 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, 266, 84, 470);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function SpamRain() {
  const meshes = useRef<Array<InstancedMesh | null>>([]);
  const textures = useMemo(() => PHRASES.map((text) => phraseTexture(text)), []);
  useEffect(() => () => textures.forEach((texture) => texture.dispose()), [textures]);
  const own = useRef({
    count: 0,
    anchorX: new Float32Array(BLOCK_CAP),
    anchorZ: new Float32Array(BLOCK_CAP),
    birth: new Float32Array(BLOCK_CAP),
    drops: [] as BlockDrop[],
    heights: [] as number[],
  });

  useFrame(() => {
    const list = meshes.current;
    const state = noiseSignals.state;
    const data = own.current;
    const phys = noisePhysics.blocks;
    if (useGridStore.getState().boot.marks.frame === undefined) {
      list.forEach((mesh) => setInstances(mesh, 1));
      return;
    }
    const n = state.active ? state.blocks : 0;
    // 되감기: 늘어난 만큼만 지움(그 블록은 다음에 앞으로 갈 때 다시 태어남)
    if (n < data.count) {
      for (let i = n; i < data.count; i++) {
        phys.mode[i] = 0;
        phys.want[i] = 0;
        noisePhysics.blockLanded[i] = 0;
      }
      data.drops.length = n;
      data.heights = stackHeights(data.drops);
    }
    if (n > data.count) {
      // 이번 프레임에 많이 태어나거나(큰 점프·?era=) 동작 줄이기면 이미 쌓인 채로, 아니면 위에서 떨어짐
      const progress = useGridStore.getState().era.progress;
      const fresh = n - data.count;
      for (let i = data.count; i < n; i++) {
        data.anchorX[i] = playerBody.x;
        data.anchorZ[i] = playerBody.z;
        data.drops[i] = blockDrop(i, playerBody.x, playerBody.z, followView.yaw);
        const at = toProgress(blockBirth(i, BLOCK_CAP));
        const small = fresh <= 4 && !noiseSignals.reduced && smallForwardCrossing(noiseSignals.before, progress + 1e-9, Math.min(at, progress));
        data.birth[i] = small ? noiseSignals.time : -1e6;
        phys.want[i] = small ? 1 : 0;
      }
      data.heights = stackHeights(data.drops);
    }
    data.count = n;

    const m = new Matrix4();
    const q = new Quaternion();
    const v = new Vector3();
    const size = new Vector3(...NOISE.spam.size);
    const up = new Vector3(0, 1, 0);
    const slots = PHRASES.map(() => 0);
    for (let i = 0; i < n; i++) {
      const p = i % PHRASES.length;
      const mesh = list[p];
      if (!mesh) continue;
      const drop = data.drops[i];
      const restY = data.heights[i];
      const rest = noisePhysics.blockRest;
      rest.set([drop.x, restY, drop.z, drop.yaw], i * 4);
      if (phys.mode[i] !== 0) {
        const o = i * 7;
        v.set(phys.pose[o], phys.pose[o + 1], phys.pose[o + 2]);
        q.set(phys.pose[o + 3], phys.pose[o + 4], phys.pose[o + 5], phys.pose[o + 6]);
      } else {
        const t = noiseSignals.time - data.birth[i];
        const y = restY + Math.max(0, NOISE.spam.dropHeight - 0.5 * GRAVITY * t * t);
        noisePhysics.blockLanded[i] = y <= restY + 1e-4 ? 1 : 0;
        v.set(drop.x, y, drop.z);
        q.setFromAxisAngle(up, drop.yaw);
      }
      m.compose(v, q, size);
      mesh.setMatrixAt(slots[p], m);
      mesh.setColorAt(slots[p], BLOCK_TINTS[Math.floor(hash01(i * 11 + 2) * BLOCK_TINTS.length)]);
      slots[p]++;
    }
    list.forEach((mesh, p) => {
      if (!mesh) return;
      // 7c: 꺼진 세계에서 흰 블록이 떠 보이지 않게 어둡게
      (mesh.material as MeshStandardMaterial).color.setScalar(state.quiet ? 0.3 : 1);
      setInstances(mesh, slots[p]);
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    });
  });

  const perPhrase = Math.ceil(BLOCK_CAP / PHRASES.length);
  return (
    <group>
      {textures.map((texture, p) => (
        <instancedMesh
          key={p}
          ref={(mesh) => {
            meshes.current[p] = mesh;
            if (mesh && !mesh.instanceColor) mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(perPhrase * 3).fill(1), 3);
          }}
          args={[BLOCK, undefined, perPhrase]}
          frustumCulled={false}
          raycast={() => null}
          dispose={null}
        >
          <meshStandardMaterial map={texture} roughness={0.55} metalness={0} />
        </instancedMesh>
      ))}
    </group>
  );
}

// ---------- ② 필터 버블의 반투명 구 ----------

function bubbleTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#1a1030";
  g.fillRect(0, 0, 512, 256);
  g.strokeStyle = "rgba(255, 140, 230, 0.45)";
  g.lineWidth = 1.5;
  // 육각 벌집 무늬(구 안에서 보는 막)
  const r = 18;
  const h = Math.sqrt(3) * r;
  for (let row = -1; row * h < 256 + h; row++) {
    for (let col = -1; col * r * 3 < 512 + r * 3; col++) {
      const cx = col * r * 3 + (row % 2 ? r * 1.5 : 0);
      const cy = row * (h / 2);
      g.beginPath();
      for (let k = 0; k <= 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        const x = cx + Math.cos(a) * r;
        const y = cy + Math.sin(a) * r;
        if (k === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
    }
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

const SPHERE = new SphereGeometry(1, 48, 24);

function BubbleSphere() {
  const mesh = useRef<Mesh>(null);
  const material = useRef<MeshBasicMaterial>(null);
  const texture = useMemo(() => bubbleTexture(), []);
  useEffect(() => () => texture.dispose(), [texture]);
  useFrame(() => {
    const target = mesh.current;
    if (!target || !material.current) return;
    const booting = useGridStore.getState().boot.marks.frame === undefined;
    const k = booting ? 0.01 : noiseSignals.state.sphere;
    target.visible = k > 0.002;
    material.current.opacity = k * NOISE.bubble.sphereOpacity;
    target.position.set(playerBody.x, playerBody.y + 0.6, playerBody.z);
    target.scale.setScalar(NOISE.bubble.sphereRadius * (0.85 + 0.15 * k));
  });
  // 안에서 보는 면(카메라가 구 안). 바깥의 색을 흐리게 덮고 캐릭터 둘레는 그대로
  return (
    <mesh ref={mesh} geometry={SPHERE} visible={false} raycast={() => null} renderOrder={5}>
      <meshBasicMaterial ref={material} map={texture} transparent opacity={0} side={BackSide} depthWrite={false} toneMapped={false} fog={false} />
    </mesh>
  );
}

// ---------- ③ 복제와 넘친 TV ----------

const REPLICA_TINTS = Array.from({ length: REPLICA_CAP }, (_, r) => {
  const k = 0.55 + hash01(r * 7 + 1) * 0.45;
  return new Color(k, k * (0.8 + hash01(r * 9) * 0.2), k);
});

function Replicas({ atlas }: { atlas: GradientAtlas }) {
  const chassis = useRef<InstancedMesh>(null);
  // 7b 복제·넘친 TV: 2026 화면 모델이 오면 밟는 상자(충돌 상자와 같은 크기) 위의 평면 패널, 흑연색으로(Phase 13d)
  const panelBodies = useTowerBodies();
  useEffect(() => {
    if (panelBodies) applyBody(chassis.current, panelBodies.block, panelBodies.graphite);
  }, [panelBodies]);
  const screens = useRef<InstancedMesh>(null);
  const screenMaterial = useRef<MeshBasicMaterial>(null);
  const fallback = useMemo(() => atlas.texture(atlas.tileIds.find((id) => id !== STATIC_TILE) ?? STATIC_TILE) ?? null, [atlas]);
  const fallStart = useRef(new Float32Array(FALLS.length).fill(-1));
  /** 내려앉은 넘친 TV의 걷기 충돌체를 마지막으로 만든 때의 열쇠(바뀔 때만 다시 만듦) */
  const restKey = useRef("");

  useLayoutEffect(() => {
    const mesh = screens.current;
    if (!mesh) return;
    if (!mesh.instanceColor) mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(REPLICA_CAP * 3).fill(1), 3);
    REPLICA_TINTS.forEach((tint, r) => mesh.setColorAt(r, tint));
    mesh.instanceColor.needsUpdate = true;
  }, []);

  useFrame(() => {
    const a = chassis.current;
    const b = screens.current;
    if (!a || !b) return;
    if (useGridStore.getState().boot.marks.frame === undefined) {
      setInstances(a, 1);
      setInstances(b, 1);
      return;
    }
    const state = noiseSignals.state;
    const n = state.active ? state.replicas : 0;
    setInstances(a, n);
    setInstances(b, n);
    const phys = noisePhysics.falls;
    const progress = useGridStore.getState().era.progress;
    // 넘친 TV: 떨어질 때를 앞으로 작게 넘으면 물리를 부르고(want), 물리가 못 받으면 탄도. 큰 점프·되감기는 바로 쉬는 자세/제자리
    FALLS.forEach((plan, k) => {
      const at = toProgress(plan.at);
      if (!state.active || state.local < plan.at) {
        fallStart.current[k] = -1;
        phys.want[k] = 0;
        phys.mode[k] = 0;
        return;
      }
      if (fallStart.current[k] < 0 && phys.mode[k] === 0) {
        const small = !noiseSignals.reduced && smallForwardCrossing(noiseSignals.before, progress + 1e-9, Math.min(at, progress));
        fallStart.current[k] = small ? noiseSignals.time : -1e6;
        phys.want[k] = small ? 1 : 0;
      }
    });
    const material = screenMaterial.current;
    const picture = noiseSignals.picture ?? fallback;
    if (material) {
      if (picture && material.map !== picture) {
        material.map = picture;
        material.needsUpdate = true;
      }
      // 탈출: 깨짐이 위에서 내려오는 동안 복제의 화면도 꺼짐
      const [s0, s1] = ESCAPE.shatter;
      const off = useGridStore.getState().escape !== "idle" ? Math.min(1, Math.max(0, (escapeSignals.elapsed - s0) / (s1 - s0))) : 0;
      material.color.setScalar(state.quiet ? 0 : 1 - off);
    }
    if (n === 0) {
      if (fallenColliders.overflow.length > 0) {
        fallenColliders.overflow = [];
        fallenColliders.version += 1;
        restKey.current = "";
      }
      return;
    }
    const m = new Matrix4();
    const q = new Quaternion();
    const e = new Euler(0, 0, 0, "YXZ");
    const v = new Vector3();
    const s = new Vector3();
    // 탈출: 탑에 붙은 복제는 그 높이의 화면이 깨질 때 먼저 부서져 사라짐(바닥에 내려앉은 넘친 TV는 남음). 그래야 깨짐이 내려가는 탑 몸통이 보임
    const escaping = useGridStore.getState().escape !== "idle";
    const top = TOWER_TIERS.at(-1)?.yMax ?? 1;
    /** 내려앉은 넘친 TV(걷기 충돌체로 씀): 번호와 자세 */
    const rested: Array<{ k: number; center: Vec3; q: Quat; scale: number }> = [];
    for (let r = 0; r < n; r++) {
      const replica = REPLICAS[r];
      const k = FALL_OF.get(r);
      s.setScalar(replica.scale);
      let grounded = false;
      if (k !== undefined && state.local >= FALLS[k].at) {
        const plan = FALLS[k];
        if (phys.mode[k] !== 0) {
          const o = k * 7;
          v.set(phys.pose[o], phys.pose[o + 1], phys.pose[o + 2]);
          q.set(phys.pose[o + 3], phys.pose[o + 4], phys.pose[o + 5], phys.pose[o + 6]);
          grounded = phys.mode[k] === 2;
        } else {
          const pose = fallPose(plan, replica.position, noiseSignals.time - fallStart.current[k]);
          v.set(...pose.position);
          const spin = pose.settled ? 1 : Math.min(1, (noiseSignals.time - fallStart.current[k]) / plan.duration);
          q.setFromEuler(e.set(replica.pitch * (1 - spin), replica.yaw + (plan.rest.yaw - replica.yaw) * spin, plan.rest.roll * spin));
          grounded = pose.settled;
        }
        if (grounded) rested.push({ k, center: [v.x, v.y, v.z], q: [q.x, q.y, q.z, q.w], scale: replica.scale });
      } else {
        v.set(...replica.position);
        q.setFromEuler(e.set(replica.pitch, replica.yaw, 0));
      }
      if (escaping && !grounded) {
        const at = shatterAt(replica.position[1], top) + 0.15;
        s.multiplyScalar(Math.max(0, 1 - (escapeSignals.elapsed - at) / 0.35));
      }
      m.compose(v, q, s);
      a.setMatrixAt(r, m);
      b.setMatrixAt(r, m);
    }
    a.instanceMatrix.needsUpdate = true;
    b.instanceMatrix.needsUpdate = true;
    // 내려앉은 넘친 TV는 걷기 충돌체(캐릭터가 부딪히고 더블점프로 올라섬). 기울어진 것은 요 상자로 어림(lib/escape의 restingBox)
    const key = rested.map((item) => `${item.k}:${phys.mode[item.k]}`).join(",");
    if (key !== restKey.current) {
      restKey.current = key;
      const [w, h, d] = CHASSIS_SIZE;
      fallenColliders.overflow = rested.map((item) => restingBox(item.center, item.q, [(w * item.scale) / 2, (h * item.scale) / 2, (d * item.scale) / 2]));
      fallenColliders.version += 1;
    }
  });

  return (
    <group>
      <instancedMesh ref={chassis} args={[CHASSIS_GEOMETRY, undefined, REPLICA_CAP]} frustumCulled={false} raycast={() => null} dispose={null}>
        <meshStandardMaterial {...CHASSIS} />
      </instancedMesh>
      <instancedMesh ref={screens} args={[SCREEN_GEOMETRY, undefined, REPLICA_CAP]} frustumCulled={false} raycast={() => null} dispose={null}>
        <meshBasicMaterial ref={screenMaterial} map={fallback} toneMapped={false} />
      </instancedMesh>
    </group>
  );
}

// ---------- 7c 꼭대기 빨간 전구 ----------

function haloTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const g = canvas.getContext("2d")!;
  const gradient = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  gradient.addColorStop(0, "rgba(255, 90, 80, 0.95)");
  gradient.addColorStop(0.18, "rgba(255, 40, 40, 0.55)");
  gradient.addColorStop(0.5, "rgba(200, 20, 30, 0.14)");
  gradient.addColorStop(1, "rgba(120, 0, 10, 0)");
  g.fillStyle = gradient;
  g.fillRect(0, 0, 256, 256);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** 7c의 빨간 전구: 안테나 비컨의 가운데(Phase 13d, 옛 첨탑 끝 + 0.04) */
const BULB_Y = (TOWER_TIERS.at(-1)?.yMax ?? 0) + TOWER.antenna.beaconY * TOWER.antenna.scale;

function Bulb() {
  const group = useRef<Group>(null);
  const halo = useRef<Mesh>(null);
  const texture = useMemo(() => haloTexture(), []);
  useEffect(() => () => texture.dispose(), [texture]);
  useFrame(({ camera }) => {
    if (!group.current) return;
    const booting = useGridStore.getState().boot.marks.frame === undefined;
    // 탈출로 탑이 무너지면 전구는 무너진 첨탑 끝(Escape)에서 빛남
    group.current.visible = booting || (noiseSignals.state.quiet && !escapeSignals.towerDown);
    // 빛무리는 늘 카메라를 봄
    halo.current?.quaternion.copy(camera.quaternion);
  });
  return (
    <group ref={group} position={[0, BULB_Y, 0]} visible={false}>
      <mesh raycast={() => null}>
        <sphereGeometry args={[NOISE.quiet.bulbRadius, 24, 16]} />
        <meshBasicMaterial color="#ff2a22" toneMapped={false} fog={false} />
      </mesh>
      <mesh ref={halo} geometry={PLANE} scale={NOISE.quiet.haloSize} raycast={() => null} renderOrder={6}>
        <meshBasicMaterial map={texture} transparent depthWrite={false} blending={AdditiveBlending} toneMapped={false} fog={false} />
      </mesh>
    </group>
  );
}

// ---------- 묶음 ----------

/** 7b 노이즈와 7c 질문. 미래 세계의 하늘 스크린·필드 TV와 같은 묶음(extras)에 붙어 번쩍임 뒤에 보입니다. */
export function Noise({ atlas }: { atlas: GradientAtlas }) {
  useNoiseDirector();
  // 물리 묶음: 미래 세계에 들어선 뒤(0.64) 붙임. 동작 줄이기에서는 받지 않습니다.
  const [physics, setPhysics] = useState(false);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const check = (state: ReturnType<typeof useGridStore.getState>) => {
      if (state.era.progress >= PHYSICS_AT && state.shift === "idle") setPhysics(true);
    };
    check(useGridStore.getState());
    return useGridStore.subscribe(check);
  }, []);
  return (
    <group>
      <Bots />
      <Gates />
      <SpamRain />
      <BubbleSphere />
      <Replicas atlas={atlas} />
      <Bulb />
      {/* Phase 13c: 탈출 결말(무너지는 탑, 갇혀 있던 사람들, 시간표) */}
      <Escape />
      {physics && (
        <Suspense fallback={null}>
          <NoisePhysics />
        </Suspense>
      )}
    </group>
  );
}

/** 검증용(`?debug`의 __grid.noise): 진행률 → 상태, 복제·낙하 계획의 수 */
export const NOISE_PLAN = { replicas: REPLICAS.length, falls: FALLS.length };
