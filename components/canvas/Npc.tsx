import { useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import { CanvasLayerGuard } from "./canvasLayer";
import { GUIDE_BUBBLE, GUIDE_FACE_RATE } from "@/config/guide";
import { leadRoute, leadStep, routeAt, routeLengths, routeProject, type RoutePoint } from "@/lib/guide";
import { plinthHeightAt } from "@/lib/tower";
import { MathUtils, type Group } from "three";
import { BUMP, GUIDE } from "@/config/escape";
import { GUIDE_LEAD } from "@/config/guide";
import { TOWER } from "@/config/tower";
import { sidestep } from "@/lib/bump";
import { NPC } from "@/config/npc";
import { CHARACTER, INTERACTION } from "@/config/world";
import { guideSpot } from "@/lib/escape";
import { NOISE_START } from "@/lib/noise";
import { INITIAL_NPC_STATE, npcLoad, stepNpc } from "@/lib/npc";
import { selectMode, useGridStore } from "@/lib/store";
import { flightEntrance } from "@/lib/tower";
import { TOWER_FLIGHTS, TOWER_PLINTH, TOWER_TIERS, findTv } from "@/lib/tvs";
import { type CharacterMotion } from "./Character";
import { activeWorld } from "./activeWorld";
import { escapeLeadSpot } from "./Escape";
import { escapeSignals, moverSignals } from "./escapeSignals";
import { npcSpot, sidePoint } from "./field";
import { NpcFigure } from "./npcModel";
import { playerBody } from "./playerBody";
import { CUT_POINT } from "./Player";
import type { FigureGesture } from "./skinnedFigure";

interface NpcProps {
  /** 사용자를 멈출 때: 줌인·Full을 풉니다(HUD와 같은 동작을 캔버스 밖에서 받습니다). */
  onStopUser: () => void;
}

/** 제자리에 있을 때 사용자가 이 거리 안으로 오면 그쪽으로 몸을 돌립니다(m). */
const TURN_RANGE = 5;
const MARK_COLOR = "#fde047";
const BUBBLE_COLOR = "#f8fafc";
const INK_COLOR = "#18181b";
/** 안테나로 오르는 길의 어귀(첫 계단 구간의 첫 디딤돌 옆). 7b에서 NPC가 캐릭터와 이 사이에 서서 길을 가리킵니다. */
/** 앞장서는 길이 비켜 가는 몸: GUIDE는 캐릭터와 같은 몸통 반지름, 꼭대기는 안테나 충돌 원기둥(lib/guide의 leadRoute) */
const LEAD_BODY = { radius: CHARACTER.radius, spire: TOWER.antenna.radius };
const STAIRS = TOWER_FLIGHTS[0] ? flightEntrance(TOWER_FLIGHTS[0], TOWER_TIERS, CHARACTER) : { x: 0, z: 9.5 };
/** 받침 위의 땅 높이(m, 축에서의 반지름 r) */
const groundAt = (x: number, z: number) => plinthHeightAt(TOWER_PLINTH, Math.hypot(x, z));
/** 제자리. Phase 16a의 받침이 제자리까지 덮으므로 그 단 위에 섬(전에는 y 0이라 받침에 묻혔음, Phase 15b에서 고침) */
const HOME = { ...NPC.home, y: Math.max(NPC.home.y, groundAt(NPC.home.x, NPC.home.z)) };

/**
 * 숨어 있는 NPC(안내자). 모습은 npcModel의 NpcFigure(Phase 14a: 군중 모형의 후드 차림, 캐릭터는 「숨은 나」)가 맡습니다.
 *
 * Phase 13c의 안내 역할: 7b 노이즈가 시작되면 캐릭터 가까이(안테나로 오르는 길 쪽)로 걸어와 그 길을 바라보고, 말을 걸면(C) "화면을 깨" /
 * "안테나로" 같은 짧은 말을 HUD에 띄웁니다(lib/escape의 guideLine). 탈출 중에는 갇혀 있던 사람들 앞에서 밑동에서 걸어 나옵니다.
 * 부하로 사용자를 멈추거나 화면을 끄는 행동(워프)은 실제 부하에서만이고(노이즈만의 초과는 보지 않음, lib/npc의 npcLoad), 그동안은 안내보다 먼저입니다.
 *
 * 무엇을 할지는 lib/npc.ts의 상태 기계가 정하고, 여기서는 (1) 그 판단을 주기적으로 돌려 결과를 실행하고
 * (2) 스토어에 적힌 모습(경고 여부, 서 있는 곳)을 그립니다. 충돌체는 없습니다. 워프로 옮겨 다니므로
 * 충돌체가 있으면 사용자가 서 있는 자리에 겹쳐 나타났을 때 사용자를 밀어내거나 가두게 됩니다.
 */
export function Npc({ onStopUser }: NpcProps) {
  const figure = useRef<Group>(null);
  const marks = useRef<Group>(null);
  const motion = useRef<CharacterMotion>({ speed: 0, airborne: false });
  /** 서 있는 자리. 워프할 때만 바뀝니다. */
  const pose = useRef<{ x: number; y: number; z: number; yaw: number }>({ ...HOME });
  /** 이끄는 동안 캐릭터를 비켜 가는 옆걸음(그리기만, Phase 15a) */
  const aside = useRef({ x: 0, z: 0 });
  const stopUser = useRef(onStopUser);
  /** 지난 프레임에 안내 중이었는지(끝나면 제자리로 돌려 놓음) */
  const guided = useRef(false);
  /** 앞장서기(Phase 15b): "따라오세요" 때 정한 길(시작은 그때 GUIDE가 선 자리)과 길 위의 자리 */
  const lead = useRef<{ route: RoutePoint[]; lengths: number[]; s: number; walking: boolean } | null>(null);
  /** 손짓(skinnedFigure가 읽음): 스토어의 마지막 말에서 */
  const gesture = useRef<FigureGesture | null>(null);
  const say = useGridStore((state) => state.guideSay);
  const focused = useGridStore((state) => state.focusedId !== null);
  const alert = useGridStore((state) => state.npc.alert);
  const at = useGridStore((state) => state.npc.at);
  const talking = useGridStore((state) => state.npcTalking);

  useEffect(() => {
    stopUser.current = onStopUser;
  }, [onStopUser]);

  // 행동: 상태 기계를 타이머로 돌립니다. Full 모드에서는 렌더 루프(useFrame)가 멈추는데,
  // 그때에도 사용자를 멈출 수 있어야 하므로 프레임에 묶지 않습니다.
  useEffect(() => {
    let brain = INITIAL_NPC_STATE;
    const timer = window.setInterval(() => {
      const state = useGridStore.getState();
      const seen = npcLoad(state.load);
      const step = stepNpc(brain, {
        now: performance.now(),
        over: seen.over,
        score: seen.score,
        mode: selectMode(state),
        focusedId: state.focusedId,
        streamSince: state.streamSince,
      });
      if (step.state === brain) return;
      brain = step.state;
      for (const effect of step.effects) {
        if (effect.kind === "powerOff") {
          state.powerOff(effect.tvId);
        } else {
          state.lockTv(effect.lockMs);
          stopUser.current();
        }
      }
      state.setNpc({ alert: brain.phase !== "idle", at: brain.at });
    }, NPC.tickMs);
    return () => window.clearInterval(timer);
  }, []);

  // 워프: 자리를 바로 옮기고, 작아졌다가 커지며 나타나게 해 "옮겨 왔다"는 것이 보이게 합니다.
  useEffect(() => {
    const tv = findTv(at);
    const next = tv ? sidePoint(tv, NPC.sideStep) : HOME;
    Object.assign(pose.current, next);
    Object.assign(npcSpot, { x: next.x, y: next.y + INTERACTION.eyeHeight, z: next.z });
    const body = figure.current;
    if (body) {
      body.rotation.y = next.yaw;
      body.scale.setScalar(0.001);
    }
  }, [at]);

  useFrame(({ camera }, delta) => {
    // 안내(Phase 13c): 워프해 있지 않으면 7b에서는 캐릭터 옆(오르는 길 쪽)으로 걸어가고, 탈출 중에는 사람들을 이끔
    const store = useGridStore.getState();
    const guiding = at === null && activeWorld.mode === "future" && store.era.progress >= NOISE_START;
    let walking = 0;
    let face: number | null = null;
    let hidden = false;
    if (guiding) {
      const current = pose.current;
      let goal: { x: number; z: number; yaw: number };
      let lift = 0;
      const leading = store.escape === "idle" && store.guideLead && store.broke && !store.occupied;
      if (store.escape !== "idle" || !store.broke) {
        // 탈출이 시작되거나 깬 화면이 없어지면(7b 앞으로 되감기) 앞장서기를 끔
        if (store.guideLead) store.setGuideLead(false);
        lead.current = null;
      }
      if (leading) {
        // 앞장서기(Phase 15b, lib/guide): 계단 → 꼭대기 차단기 옆까지의 길 위에서 캐릭터보다 GUIDE_LEAD.ahead 앞까지 걷고, 서거나 뒤처지면 기다림
        if (!lead.current) {
          const route = leadRoute(current, TOWER_FLIGHTS, TOWER_TIERS, CUT_POINT, STAIRS, (r) => plinthHeightAt(TOWER_PLINTH, r), GUIDE_LEAD, LEAD_BODY);
          lead.current = { route, lengths: routeLengths(route), s: 0, walking: false };
        }
        const plan = lead.current;
        const playerS = routeProject(plan.route, plan.lengths, playerBody);
        const spot = routeAt(plan.route, plan.lengths, plan.s);
        const step = leadStep(plan, {
          playerS,
          distance: Math.hypot(playerBody.x - spot.x, playerBody.y - spot.y, playerBody.z - spot.z),
          total: plan.lengths.at(-1) ?? 0,
          dt: Math.min(delta, 0.1),
        });
        plan.s = step.s;
        plan.walking = step.walking;
        const here = routeAt(plan.route, plan.lengths, plan.s);
        // 옆걸음(Phase 15a): 길이 캐릭터 곁을 지나면 그리는 자리만 비킴. 탑의 디딤돌·턱 위(땅보다 높음)에서는 비키면 벽 속이나 턱 밖이라 비키지 않음(Phase 17a)
        const onGround = here.y <= groundAt(here.x, here.z) + 1e-3;
        const aim = step.walking && onGround ? sidestep(here, playerBody, { x: Math.sin(here.yaw), z: Math.cos(here.yaw) }) : { dx: 0, dz: 0 };
        const reducedStep = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        const follow = reducedStep ? 1 : 1 - Math.exp(-BUMP.sidestep.rate * Math.min(delta, 0.1));
        const offset = aside.current;
        offset.x += (aim.dx - offset.x) * follow;
        offset.z += (aim.dz - offset.z) * follow;
        goal = { x: here.x + offset.x, z: here.z + offset.z, yaw: here.yaw };
        Object.assign(current, { x: goal.x, z: goal.z });
        // 길의 높이가 받침의 단·디딤돌·턱 높이를 그대로 따름(Phase 17a: 단이 바뀌는 곳에서 디딤 턱처럼 오르내림)
        lift = here.y;
        if (step.walking) {
          walking = GUIDE_LEAD.speed;
          face = here.yaw;
        } else {
          // 기다리는 동안·도착해서는 캐릭터를 봄
          goal.yaw = Math.atan2(playerBody.x - current.x, playerBody.z - current.z);
        }
      } else if (store.escape === "idle") {
        aside.current.x = aside.current.z = 0;
        goal = guideSpot(playerBody, STAIRS);
        lift = groundAt(current.x, current.z);
      } else {
        // 탈출(Phase 14a): 사람들과 같은 길 찾기(lib/escape의 leadPlan)로 더미의 틈에서 솟아 나와 낮은 곳으로 돌아 땅의 자리 앞까지.
        // 자리는 E만의 함수라 그대로 씀(걸어 따라가지 않음). 나오기 전에는 숨김
        const lead = escapeLeadSpot(escapeSignals.elapsed);
        hidden = store.escape === "running" && !lead.visible;
        // 옆걸음(Phase 15a): 이끄는 길이 캐릭터 곁을 지나면 그리는 자리만 옆으로 비킴(길·시각은 E의 함수 그대로)
        const aim = lead.walking ? sidestep(lead, playerBody, { x: Math.sin(lead.yaw), z: Math.cos(lead.yaw) }) : { dx: 0, dz: 0 };
        const reducedStep = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        const follow = reducedStep ? 1 : 1 - Math.exp(-BUMP.sidestep.rate * Math.min(delta, 0.1));
        const offset = aside.current;
        offset.x += (aim.dx - offset.x) * follow;
        offset.z += (aim.dz - offset.z) * follow;
        goal = { x: lead.x + offset.x, z: lead.z + offset.z, yaw: lead.yaw };
        Object.assign(current, { x: goal.x, z: goal.z });
        lift = Math.max(0, lead.y);
        if (lead.walking) {
          walking = lead.speed;
          face = lead.yaw;
        }
      }
      const dx = goal.x - current.x;
      const dz = goal.z - current.z;
      const d = Math.hypot(dx, dz);
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (d > 8 || reduced) {
        Object.assign(current, { x: goal.x, z: goal.z });
      } else if (d > 0.05) {
        const stepLength = Math.min(d, GUIDE.speed * delta * Math.min(1, d / 0.6));
        current.x += (dx / d) * stepLength;
        current.z += (dz / d) * stepLength;
        walking = stepLength / Math.max(delta, 1e-3);
        face = Math.atan2(dx, dz);
      }
      current.y = leading || store.escape !== "idle" ? lift : groundAt(current.x, current.z);
      if (walking < 0.2) face = goal.yaw;
      npcSpot.x = current.x;
      npcSpot.z = current.z;
      npcSpot.y = current.y + INTERACTION.eyeHeight;
    } else if (guided.current) {
      // 안내가 끝나면(7b 앞으로, 또는 워프) 제자리나 그 TV 옆으로
      const tv = findTv(at);
      const next = tv ? sidePoint(tv, NPC.sideStep) : HOME;
      Object.assign(pose.current, next);
      Object.assign(npcSpot, { x: next.x, y: next.y + INTERACTION.eyeHeight, z: next.z });
    }
    guided.current = guiding;
    motion.current.speed = walking;
    motion.current.yaw = figure.current?.rotation.y;
    const said = store.guideSay;
    gesture.current = said ? { name: said.gesture, at: said.at, talking: store.npcTalking } : null;
    const { x, y, z, yaw } = pose.current;
    // 캐릭터와 부딪히는 원기둥(Phase 15a): 미래 세계에서 보일 때만(홀 시기는 지금처럼 부딪히지 않음)
    Object.assign(moverSignals.guide, { x, y, z, active: activeWorld.mode === "future" && !hidden });
    const body = figure.current;
    if (body) {
      body.position.set(x, y, z);
      body.visible = !hidden;
      // 제자리에서는 가까이 온 사용자 쪽으로 몸을 돌립니다. TV 옆에서는 그 TV를 봅니다. 안내 중에는 가는 쪽이나 오르는 길을 봅니다.
      const dx = playerBody.x - x;
      const dz = playerBody.z - z;
      // 말하는 동안(Phase 15b)은 걷지 않으면 캐릭터를 마주 봄
      const talkingNow = store.npcTalking && walking < 0.2;
      const facing = talkingNow ? Math.atan2(dx, dz) : (face ?? (at === null && Math.hypot(dx, dz) < TURN_RANGE ? Math.atan2(dx, dz) : yaw));
      const turn = Math.atan2(Math.sin(facing - body.rotation.y), Math.cos(facing - body.rotation.y));
      body.rotation.y += turn * (1 - Math.exp(-(talkingNow ? GUIDE_FACE_RATE : 6) * delta));
      if (body.scale.x !== 1) {
        // 동작 줄이기 설정에서는 커지는 과정 없이 바로 나타납니다.
        const instant = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        const next = instant ? 1 : MathUtils.damp(body.scale.x, 1, 10, delta);
        body.scale.setScalar(next > 0.995 ? 1 : next);
      }
    }
    // 머리 위 표식은 어느 쪽에서 봐도 읽히게 카메라를 마주 보게 돌립니다.
    const signs = marks.current;
    if (signs) {
      signs.position.set(x, y + CHARACTER.height, z);
      signs.quaternion.copy(camera.quaternion);
    }
  });

  return (
    <>
      <group ref={figure}>
        <NpcFigure alert={alert} motion={motion} gesture={gesture} />
        <mesh rotation-x={-Math.PI / 2} position-y={0.012}>
          <circleGeometry args={[CHARACTER.radius * 1.25, 24]} />
          <meshBasicMaterial color="#000000" transparent opacity={0.32} depthWrite={false} />
        </mesh>
      </group>
      {/* 머리 위 표식. 기본 도형과 내장 재질(meshBasicMaterial)만 써서 WebGPU와 WebGL2에서 똑같이 그려집니다. */}
      <group ref={marks}>
        {/* 경고: 느낌표(막대와 점) */}
        <group visible={alert} position={[0, 0.38, 0]}>
          <mesh position={[0, 0.08, 0]}>
            <boxGeometry args={[0.09, 0.26, 0.09]} />
            <meshBasicMaterial color={MARK_COLOR} toneMapped={false} />
          </mesh>
          <mesh position={[0, -0.14, 0]}>
            <boxGeometry args={[0.09, 0.09, 0.09]} />
            <meshBasicMaterial color={MARK_COLOR} toneMapped={false} />
          </mesh>
        </group>
        {/* 대답: 말풍선(흰 판과 꼬리) 안에 점 세 개 */}
        {/* 말풍선(Phase 15b): 캔버스 위 DOM. 줌인·Full·YouTube 플레이어가 떠 있을 때는 내리고(globals.css·PLAYER_GUARD), z-index는 캔버스(8,388,635) 위·암전 막(16,777,272) 아래 */}
        {talking && say && !focused && (
          <group position={[0, GUIDE_BUBBLE.height - CHARACTER.height, 0]}>
            <Html zIndexRange={[16777270, 16777260]} pointerEvents="none" wrapperClass="guide-bubble-anchor">
              <p className="guide-bubble" role="presentation" aria-hidden="true" lang="ko">
                {say.text}
              </p>
            </Html>
            {/* <Html>이 붙으며 비운 캔버스의 z-index를 되돌림. 없으면 화면 DOM이 탑 앞으로 올라옴(Phase 17a, canvasLayer) */}
            <CanvasLayerGuard />
          </group>
        )}
        <group visible={talking && !say} position={[0.38, 0.36, 0]}>
          <mesh>
            <planeGeometry args={[0.5, 0.26]} />
            <meshBasicMaterial color={BUBBLE_COLOR} toneMapped={false} />
          </mesh>
          <mesh position={[-0.15, -0.14, 0]} rotation-z={-Math.PI / 2}>
            <circleGeometry args={[0.07, 3]} />
            <meshBasicMaterial color={BUBBLE_COLOR} toneMapped={false} />
          </mesh>
          {[-0.12, 0, 0.12].map((offset) => (
            <mesh key={offset} position={[offset, 0, 0.004]}>
              <circleGeometry args={[0.03, 16]} />
              <meshBasicMaterial color={INK_COLOR} toneMapped={false} />
            </mesh>
          ))}
        </group>
      </group>
    </>
  );
}
