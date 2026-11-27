"use client";

import { useRef, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import type { Group, Material, Mesh, Texture } from "three";
import { HALL, RAMP } from "@/config/hall";
import { CINEMA, MORPH, SHIFT } from "@/config/transition";
import { CHARACTER } from "@/config/world";
import { hallLight } from "@/lib/collapse";
import { eraScene, rescueBlackout, type WorldMode } from "@/lib/eraTower";
import { outsideHall, rescuePoint } from "@/lib/hall";
import { pushFromTower, towerReachAt } from "@/lib/morph";
import { plinthGround } from "@/lib/tower";
import { TOWER_PLINTH } from "@/lib/tvs";
import { useGridStore } from "@/lib/store";
import { isForward, shiftAmount, shiftFlash, shiftShade, skipShift, stepShift } from "@/lib/transition";
import { ORIGINAL_LAYOUT, activeWorld, enterWorld } from "./activeWorld";
import { eraFlash, eraLight, eraOverlay, eraShift, eraWarmup } from "./eraSignals";
import { escapeSignals } from "./escapeSignals";
import { followView, playerBody } from "./playerBody";
import { BREAK_AT, MORPH_PLAN } from "./shiftPlan";

/** 구출 암전이 시작된 시각(performance.now(), ms). 없으면 null */
const rescue: { since: number | null } = { since: null };

/**
 * 원작 홀을 다시 세울 때 캐릭터가 갇히지 않는지. 홀 벽 밖, 천장 위, 원작 탑 위(미래 탑의 높은 턱에서 돌아온 경우)면 옮깁니다.
 * 탑 위에 남겨 두면 기단을 막는 보이지 않는 원기둥(1.4m) 위에 떠 서게 됩니다.
 */
function needsRescue(): boolean {
  const { x, y, z } = playerBody;
  if (outsideHall(x, z, CHARACTER.radius)) return true;
  // 미래 세계에는 경사로가 없어 그 아래 바닥(11.5~16m)에 설 수 있습니다. 홀로 돌아오면 그 자리는 경사로 판 속이라 옮깁니다.
  if (Math.hypot(x, z) > RAMP.innerRadius - CHARACTER.radius) return true;
  if (y > HALL.ceiling - CHARACTER.height) return true;
  return y > 0.05 && Math.hypot(x, z) < ORIGINAL_LAYOUT.base.radius + CHARACTER.radius;
}

/**
 * 미래 세계의 텍스처를 미리 GPU에 올림. 셰이더는 불러오는 동안 미리 만들지만(compileAsync), Trend 썸네일·하늘 스크린처럼 나중에 도착하는
 * 텍스처는 처음 그려지는 프레임에 올라가 그 프레임이 1초쯤 멈췄습니다(WebGL2, 연출 중 하늘이 처음 보일 때와 미래 탑으로 바뀔 때, 측정).
 * 홀 시기(연출이 없을 때)에 1초마다 미래 묶음을 훑어 아직 올리지 않은 텍스처를 모으고, 한 프레임에 하나씩 renderer.initTexture로 올립니다.
 */
const warmTextures = { seen: new WeakSet<Texture>(), queue: [] as Texture[], scannedAt: 0 };

function collectTextures(groups: Array<Group | null>): void {
  for (const group of groups) {
    group?.traverse((object) => {
      const material = (object as Mesh).material as (Material & { map?: Texture | null }) | Material[] | undefined;
      for (const m of Array.isArray(material) ? material : material ? [material] : []) {
        // 색 맵과 표면의 노멀·거칠기·AO 맵(Phase 14b)
        const slots = m as Material & { map?: Texture | null; normalMap?: Texture | null; roughnessMap?: Texture | null; aoMap?: Texture | null };
        for (const map of [slots.map, slots.normalMap, slots.roughnessMap, slots.aoMap]) {
          if (map && map.image && !warmTextures.seen.has(map)) {
            warmTextures.seen.add(map);
            warmTextures.queue.push(map);
          }
        }
      }
    });
  }
}

function setOpacity(element: HTMLDivElement | null, value: number) {
  if (!element) return;
  const text = value > 0.001 ? value.toFixed(3) : "0";
  if (element.style.opacity !== text) element.style.opacity = text;
}

interface EraWorldProps {
  /** 원작 홀(벽·천장·바닥). 미래로 바뀌는 동안 무너지는 조각은 Collapse가 그립니다. */
  hall: ReactNode;
  /** 나선 경사로. 홀이 무너지는 동안 서 있다가 번쩍임 꼭대기(swapAt)에 잔해와 함께 사라집니다. */
  ramp: ReactNode;
  /** 원작 탑(1,003대). 바뀌는 동안은 MorphTower가 대신 그립니다. */
  original: ReactNode;
  /** 미래 세계의 바닥·하늘. 바뀌는 동안 무너지는 벽 너머로 드러납니다. */
  future: ReactNode;
  /** 미래 세계의 하늘 스크린·필드 TV. 바뀌는 연출의 번쩍임(swapAt)에서 미래 탑과 함께 나옵니다(그 전에는 무너지는 홀 옆에 뒷면이 보임). */
  extras: ReactNode;
  /** 미래 탑(901대). 바뀌는 연출의 번쩍임(swapAt)에서 MorphTower와 바뀝니다. */
  tower: ReactNode;
  /** NPC. 미래 세계가 다 선 뒤에 나옵니다. */
  npc: ReactNode;
}

/**
 * 시기에 맞춰 세계를 바꿉니다: 원작 홀(0 ~ 6)과 미래 세계(7a ~). 보이는 묶음, 걷는 영역·충돌체·C 대상(activeWorld), 조명 세기(eraLight)를 정합니다.
 * 경계를 넘을 때의 연출(lib/transition)은 여기서 시간을 셉니다: EraScroll이 시작하면 매 프레임 stepShift로 A(eraShift.amount)를 내고,
 * 끝나거나 건너뛰면 idle로 돌립니다. A가 정하는 것: 묶음 보이기, 홀이 어두워짐, 자라는 탑이 캐릭터를 밀어냄, 흰 번쩍임·동작 줄이기의 암전.
 * 연출이 없으면 A는 진행률만의 함수(경계 앞 0, 뒤 1)라 되감기도 그대로 거꾸로 갑니다.
 * 미래에서 홀로 돌아올 때(되감기를 시작할 때) 캐릭터가 홀 밖이나 경사로 아래에 있으면 0.4초 암전하는 동안 가장 가까운 홀 안 바닥으로 옮깁니다(시나리오 3절).
 * 우선순위 -2: 캐릭터 이동(Player, -1)보다 먼저 돌아 같은 프레임의 이동이 새 세계의 영역을 씁니다.
 */
export function EraWorld({ hall: hallScene, ramp: rampScene, original, future: futureScene, extras, tower, npc }: EraWorldProps) {
  const hall = useRef<Group>(null);
  const rampGroup = useRef<Group>(null);
  const originalGroup = useRef<Group>(null);
  const future = useRef<Group>(null);
  const extrasGroup = useRef<Group>(null);
  /** <html data-shift-act>에 마지막으로 쓴 값(바뀔 때만 씀) */
  const act = useRef("");
  const towerGroup = useRef<Group>(null);
  const npcGroup = useRef<Group>(null);
  const warming = useRef(false);
  const lastRun = useRef(-1);
  useFrame((state, delta) => {
    const store = useGridStore.getState();

    // 미리 만들기: 환경맵·모델·화면 그림이 다 오면 모든 묶음을 함께 보이게 한 채 compileAsync로 모든 재질의 셰이더(파이프라인)를 만듭니다.
    // 불러오기 화면이 덮고 있는 동안이고, 끝날 때까지 불러오기의 마지막 단계(BootFrames)가 기다립니다. 연출용 묶음(MorphTower, Collapse)도
    // eraWarmup.done 전에는 스스로 보이게 둡니다.
    const { marks } = store.boot;
    if (!eraWarmup.done && !warming.current && marks.models !== undefined && marks.environment !== undefined && marks.screens !== undefined) {
      warming.current = true;
      for (const group of [hall, rampGroup, originalGroup, future, extrasGroup, towerGroup, npcGroup]) if (group.current) group.current.visible = true;
      const renderer = state.gl as unknown as { compileAsync?: (scene: object, camera: object) => Promise<unknown> };
      Promise.resolve(renderer.compileAsync?.(state.scene, state.camera))
        .catch(() => undefined)
        .finally(() => {
          eraWarmup.done = true;
          warming.current = false;
        });
    }
    if (warming.current) return;

    // 연출의 시간(건너뛰기면 바로 끝)
    const before = eraShift.state;
    if (before.phase !== "idle") {
      if (eraShift.run !== lastRun.current) {
        // 연출마다 한 번: 카메라가 있는 방위(벽이 이쪽부터 무너지고 카메라가 이쪽으로 빠져나감)
        lastRun.current = eraShift.run;
        eraShift.azimuth = Math.atan2(state.camera.position.x, state.camera.position.z);
      }
      const step = eraShift.skip ? skipShift(before) : stepShift(before, Math.min(delta, 0.1));
      eraShift.skip = false;
      eraShift.state = step.state;
      if (step.finished) store.setShift("idle");
    } else {
      eraShift.skip = false;
    }
    const shift = eraShift.state;
    const progressNow = useGridStore.getState().era.progress;
    const a = shiftAmount(shift, progressNow);
    eraShift.amount = a;

    const scene = eraScene(progressNow);
    const shifting = shift.phase === "forward" || shift.phase === "reverse";
    const swapped = shifting ? a >= SHIFT.swapAt : a >= 1;
    // 걷는 세계: 앞으로 가는 연출 동안은 번쩍임 꼭대기(경사로가 사라짐)까지 홀, 그 뒤 미래. 되감기는 시작부터 홀
    const mode: WorldMode =
      shift.phase === "forward" ? (swapped ? "future" : "hall") : isForward(shift.phase) ? "hall" : scene.world;
    eraLight.factor = mode === "hall" && !shifting ? scene.hallLight : shifting ? hallLight(a, BREAK_AT) : 1;

    // 보이는 묶음: 홀은 A < 1, 원작 탑은 지지직이 다 번질 때까지(handover, 그 뒤는 MorphTower), 미래 바닥·하늘은 A > 0,
    // 미래 탑·하늘 스크린·필드 TV는 번쩍임 꼭대기 뒤, NPC는 A = 1
    if (hall.current) hall.current.visible = a < 1;
    if (rampGroup.current) rampGroup.current.visible = !swapped;
    if (originalGroup.current) originalGroup.current.visible = shifting ? a < MORPH.handover : a <= 0;
    if (future.current) future.current.visible = a > 0;
    if (extrasGroup.current) extrasGroup.current.visible = swapped;
    // 탈출 결말(Phase 13c)로 탑이 무너지면 무너진 더미(Escape)가 대신 그립니다
    if (towerGroup.current) towerGroup.current.visible = swapped && !escapeSignals.towerDown;
    if (npcGroup.current) npcGroup.current.visible = a >= 1;

    const now = performance.now();
    if (mode !== activeWorld.mode) {
      enterWorld(mode);
      // 미래로 들어설 때(연출이 끝남, 건너뜀, 동작 줄이기의 전환, `?era=`) 다 자란 탑의 밑동 밖으로 옮겨 둡니다. 연출을 끝까지 본 경우와
      // 같은 자리라 끝 상태가 어느 길로 와도 같습니다.
      if (mode === "future") {
        const pushed = pushFromTower(playerBody.x, playerBody.z, playerBody.y, towerReachAt(MORPH_PLAN, 1), CHARACTER.radius, RAMP.innerRadius);
        if (pushed) Object.assign(playerBody, pushed);
        // 경사로 위에 있었다면 경사로가 사라지므로 같은 자리의 바닥으로 내림(연출 중이면 흰 번쩍임에 가려짐)
        if (playerBody.y > 0.05) Object.assign(playerBody, { y: 0, vy: 0, grounded: true, jumpsUsed: 0 });
        // 탑 밑의 받침(Phase 16a) 위면 그 단의 디딤면 안, 그 단의 높이에 세움(받침 안에 박히지 않게, 흰 번쩍임·암전에 가려짐)
        const r = Math.hypot(playerBody.x, playerBody.z);
        const ground = plinthGround(TOWER_PLINTH, r, CHARACTER.radius);
        if (ground.y > 0 && r > 1e-6) {
          const k = ground.radius / r;
          Object.assign(playerBody, { x: playerBody.x * k, z: playerBody.z * k, y: ground.y, vy: 0, grounded: true, jumpsUsed: 0 });
        }
      }
      if (mode === "hall" && needsRescue()) {
        // 같은 방위의 탑과 경사로 사이(10.6m)로 옮기고, 암전 동안 추적 시선을 탑 쪽으로 돌려 둡니다(되감기 카메라가 마지막에 여기로 돌아옴)
        const to = rescuePoint(playerBody.x, playerBody.z);
        Object.assign(playerBody, { x: to.x, y: 0, z: to.z, vx: 0, vy: 0, vz: 0, grounded: true, jumpsUsed: 0 });
        followView.yaw = Math.atan2(to.x, to.z) + Math.PI;
        followView.pitch = CINEMA.rescuePitch;
        rescue.since = now;
      }
    }

    // 자라는 탑이 캐릭터를 바깥으로 밀어냄(탑 표면의 속도로, 경사로 안쪽 끝보다 더 밀지 않음, 시나리오 3절)
    if (shift.phase === "forward") {
      const pushed = pushFromTower(playerBody.x, playerBody.z, playerBody.y, towerReachAt(MORPH_PLAN, a), CHARACTER.radius, RAMP.innerRadius);
      if (pushed) Object.assign(playerBody, pushed);
    }

    // 홀 시기에 미래 세계의 텍스처를 하나씩 미리 올림(연출 중의 멈춤 방지)
    if (!shifting && mode === "hall") {
      if (now - warmTextures.scannedAt > 1000) {
        warmTextures.scannedAt = now;
        collectTextures([future.current, extrasGroup.current, towerGroup.current, npcGroup.current]);
      }
      const texture = warmTextures.queue.shift();
      const renderer = state.gl as unknown as { initTexture?: (texture: Texture) => void };
      if (texture) {
        try {
          renderer.initTexture?.(texture);
        } catch {
          // 아직 올릴 수 없는 텍스처(그림이 덜 옴 등)는 처음 그릴 때 올라갑니다.
        }
      }
    }

    const rescueShade = rescue.since === null ? 0 : rescueBlackout((now - rescue.since) / 1000);
    if (rescueShade === 0) rescue.since = null;
    setOpacity(eraOverlay.element, Math.max(shiftShade(shift), rescueShade, escapeSignals.shade));
    setOpacity(eraFlash.element, shiftFlash(shift, a, BREAK_AT));
    // 장면의 막(globals.css): pre 충돌 전("2022 ▶▶"), crash 충돌 뒤("▶▶ FUTURE"), open 번쩍임 뒤(위아래 띠가 걷힘)
    const nextAct = shift.phase !== "forward" ? "" : a < BREAK_AT ? "pre" : a < SHIFT.barsOff ? "crash" : "open";
    if (nextAct !== act.current) {
      act.current = nextAct;
      if (nextAct) document.documentElement.dataset.shiftAct = nextAct;
      else delete document.documentElement.dataset.shiftAct;
    }
  }, -2);
  return (
    <>
      <group ref={hall}>{hallScene}</group>
      <group ref={rampGroup}>{rampScene}</group>
      <group ref={originalGroup}>{original}</group>
      <group ref={future} visible={false}>
        {futureScene}
      </group>
      <group ref={extrasGroup} visible={false}>
        {extras}
      </group>
      <group ref={towerGroup} visible={false}>
        {tower}
      </group>
      <group ref={npcGroup} visible={false}>
        {npc}
      </group>
    </>
  );
}
