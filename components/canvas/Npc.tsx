import { useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Html, RoundedBox } from "@react-three/drei";
import { CanvasLayerGuard } from "./canvasLayer";
import { GUIDE_BUBBLE, GUIDE_FACE_RATE, GUIDE_FRESH } from "@/config/guide";
import { plinthHeightAt } from "@/lib/tower";
import { MathUtils, type Group } from "three";
import { BUMP, GUIDE } from "@/config/escape";
import { sidestep } from "@/lib/bump";
import { NPC } from "@/config/npc";
import { CHARACTER, INTERACTION } from "@/config/world";
import { greetSpot, guideSpot, outsideTower } from "@/lib/escape";
import { besideWarp, freshTalk, moreLines } from "@/lib/guide";
import { towerReachAt } from "@/lib/morph";
import { NOISE_START } from "@/lib/noise";
import { MORPH_PLAN } from "./shiftPlan";
import { FUTURE_START } from "@/lib/eraTower";
import { INITIAL_NPC_STATE, sentinelLoad, stepNpc } from "@/lib/npc";
import { selectMode, useGridStore } from "@/lib/store";
import { flightEntrance } from "@/lib/tower";
import { TOWER_FLIGHTS, TOWER_PLINTH, TOWER_TIERS, findTv } from "@/lib/tvs";
import { type CharacterMotion } from "./Character";
import { activeWorld } from "./activeWorld";
import { escapeLeadSpot } from "./Escape";
import { escapeSignals, moverSignals } from "./escapeSignals";
import { npcSpot, playerWarp, sidePoint, standPoint } from "./field";
import { NpcFigure } from "./npcModel";
import { playerBody } from "./playerBody";
import { selectThumbnailsShown } from "./youtubeGate";
import { CUT_POINT, guideTopicNow } from "./Player";
import type { FigureGesture } from "./skinnedFigure";

interface NpcProps {
  /** 사용자를 멈출 때: 줌인·Full을 풉니다(HUD와 같은 동작을 캔버스 밖에서 받습니다). */
  onStopUser: () => void;
}

/** 제자리에 있을 때 사용자가 이 거리 안으로 오면 그쪽으로 몸을 돌립니다(m). */
const TURN_RANGE = 5;
/** 화면이 덮였거나 우리 그림으로 바뀐 동안 GUIDE가 보는 스트림(끌 화면 없음) */
const NO_STREAMS: Readonly<Record<string, number>> = Object.freeze({});
const MARK_COLOR = "#fde047";
const BUBBLE_COLOR = "#f8fafc";
const INK_COLOR = "#18181b";
/** 안테나로 오르는 길의 어귀(첫 계단 구간의 첫 디딤돌 옆). 7b에서 NPC가 캐릭터와 이 사이에 서서 길을 가리킵니다. */
const STAIRS = TOWER_FLIGHTS[0] ? flightEntrance(TOWER_FLIGHTS[0], TOWER_TIERS, CHARACTER) : { x: 0, z: 9.5 };
/** 받침 위의 땅 높이(m, 축에서의 반지름 r) */
const groundAt = (x: number, z: number) => plinthHeightAt(TOWER_PLINTH, Math.hypot(x, z));
/** 제자리. 받침이 제자리까지 덮으므로 그 단 위에 섬(전에는 y 0이라 받침에 묻혔음) */
const HOME = { ...NPC.home, y: Math.max(NPC.home.y, groundAt(NPC.home.x, NPC.home.z)) };
/** 2026에 캐릭터 곁에 설 때 탑에서 떨어질 거리(축에서, m). 자라난 탑이 캐릭터를 밀어 내는 거리(lib/morph의 pushFromTower)와 같습니다. */
const TOWER_CLEAR = towerReachAt(MORPH_PLAN, 1) + CHARACTER.radius + 0.12;

/**
 * 숨어 있는 NPC(안내자). 모습은 npcModel의 NpcFigure(군중 모형의 후드 차림, 사용자 캐릭터와 다른 모형)가 맡습니다.
 *
 * 안내 역할: 2026(7a)에는 캐릭터 왼쪽 앞 곁에 서고, 7b 노이즈부터는 캐릭터 가까이(안테나로 오르는 길 쪽)에 서서 그 길을 바라보고, 말을 걸면(C) "화면을 깨" /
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
  /** 새로 할 말이 생겼을 때 머리 위의 "C"(lib/guide의 freshTalk) */
  const fresh = useRef<Group>(null);
  const motion = useRef<CharacterMotion>({ speed: 0, airborne: false });
  /** 서 있는 자리. 워프할 때만 바뀝니다. */
  const pose = useRef<{ x: number; y: number; z: number; yaw: number }>({ ...HOME });
  /** 이끄는 동안 캐릭터를 비켜 가는 옆걸음(그리기만) */
  const aside = useRef({ x: 0, z: 0 });
  const stopUser = useRef(onStopUser);
  /**
   * TV 워프를 따라와 선 자리(NPC.follow): GUIDE가 설 TV 옆자리와 캐릭터의 줌인 자리. 캐릭터가 그 자리에서 멀어지면 비움.
   * seq는 마지막으로 본 playerWarp.seq
   */
  const warped = useRef<{ seq: number; side: { x: number; y: number; z: number; yaw: number } | null; stand: { x: number; y: number; z: number } | null }>({
    seq: playerWarp.seq,
    side: null,
    stand: null,
  });
  /** 지난 프레임에 안내 중이었는지(끝나면 제자리로 돌려 놓음) */
  const guided = useRef(false);
  /** 손짓(skinnedFigure가 읽음): 스토어의 마지막 말에서 */
  const gesture = useRef<FigureGesture | null>(null);
  const say = useGridStore((state) => state.guideSay);
  const more = say ? moreLines(say.topic, say.index) : false;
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
      // 보이거나 재생되는 화면이 한도를 넘었을 때만 나섬(lib/npc의 sentinelLoad). 끌 화면도 그런 화면만
      const seen = sentinelLoad(state.load);
      const shown = selectThumbnailsShown(state);
      const step = stepNpc(brain, {
        now: performance.now(),
        over: seen.over,
        score: seen.score,
        mode: selectMode(state),
        focusedId: state.focusedId,
        streamSince: shown ? state.streamSince : NO_STREAMS,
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
    // 안내: 워프해 있지 않으면 7a부터 캐릭터 옆(오르는 길 쪽)으로 걸어가고, 탈출 중에는 사람들을 이끔
    const store = useGridStore.getState();
    // 2026(7a)부터 캐릭터 곁에 섬. 전에는 7b 노이즈부터라 7a 동안 탑 뒤 제자리에 가려 눈에 띄지 않았음(사용자 결정).
    // 미래 전환 연출 중에는 제자리에 두고, 연출이 끝나면 캐릭터 곁에 바로 나타남(8m 넘게 떨어지면 걷지 않고 옮김).
    const guiding = at === null && activeWorld.mode === "future" && store.era.progress >= FUTURE_START && store.shift === "idle";
    let walking = 0;
    let face: number | null = null;
    let hidden = false;
    /** 차단기를 가리키는 줄을 말하는 중: 캐릭터 대신 차단기를 봄 */
    const pointing = guiding && store.escape === "idle" && store.npcTalking && store.guideSay?.point === true;
    // TV 워프 따라오기: 안내 중(탈출 전)에 캐릭터가 TV 클릭으로 멀리 옮겨 가면 GUIDE도 그 TV 옆자리로 워프(작아졌다 커지며 나타남)
    const follow = warped.current;
    if (follow.seq !== playerWarp.seq) {
      follow.seq = playerWarp.seq;
      const tv = guiding && store.escape === "idle" ? findTv(playerWarp.tvId) : undefined;
      follow.side = tv ? sidePoint(tv, NPC.sideStep) : null;
      follow.stand = tv ? standPoint(tv) : null;
      if (follow.side) {
        Object.assign(pose.current, follow.side);
        figure.current?.scale.setScalar(0.001);
      }
    }
    if (follow.stand && (!guiding || store.escape !== "idle" || !besideWarp(playerBody, follow.stand))) {
      follow.side = null;
      follow.stand = null;
    }
    if (guiding) {
      const current = pose.current;
      let goal: { x: number; z: number; yaw: number };
      let lift = 0;
      if (store.escape === "idle" && follow.side) {
        // 워프해 온 TV 옆자리에 머묾(캐릭터가 그 자리에서 멀어질 때까지). 가리키는 줄이면 그 자리에서 차단기 쪽으로
        aside.current.x = aside.current.z = 0;
        const side = follow.side;
        goal = pointing ? { x: side.x, z: side.z, yaw: Math.atan2(CUT_POINT.x - side.x, CUT_POINT.z - side.z) } : side;
        lift = side.y;
      } else if (store.escape === "idle") {
        aside.current.x = aside.current.z = 0;
        // 차단기 가리키기: 가리키는 줄을 말하는 동안은 걷지 않고 제자리에서 차단기(CutBox) 쪽으로 돌아 Point.
        // 앞장서 걷기(예전 leadRoute)는 느리고 따라가기 어려워 뺐고, 길은 차단기 위의 빛기둥과 화면 끝 화살표(GuideMarker)가 알림
        // 탑에 올랐는지는 받침 윗면에서 잰 높이로 봅니다. 땅에서 재면 받침(약 0.75m) 위에 선 것만으로 오른 것으로 보여, 2026에 들어서자마자
        // 계단 어귀(휴대폰 화면 밖)에서 기다렸습니다.
        // 2026(노이즈 전)에는 캐릭터 왼쪽 앞 곁(탑 밖, lib/escape의 greetSpot), 노이즈부터는 오르는 길 쪽(guideSpot)
        goal = pointing
          ? { x: current.x, z: current.z, yaw: Math.atan2(CUT_POINT.x - current.x, CUT_POINT.z - current.z) }
          : store.era.progress < NOISE_START
            ? outsideTower(greetSpot(playerBody), TOWER_CLEAR)
            : guideSpot({ x: playerBody.x, y: playerBody.y - groundAt(playerBody.x, playerBody.z), z: playerBody.z }, STAIRS);
        lift = groundAt(current.x, current.z);
      } else {
        // 탈출: 사람들과 같은 길 찾기(lib/escape의 leadPlan)로 더미의 틈에서 솟아 나와 낮은 곳으로 돌아 땅의 자리 앞까지.
        // 자리는 E만의 함수라 그대로 씀(걸어 따라가지 않음). 나오기 전에는 숨김
        const lead = escapeLeadSpot(escapeSignals.elapsed);
        hidden = store.escape === "running" && !lead.visible;
        // 옆걸음: 이끄는 길이 캐릭터 곁을 지나면 그리는 자리만 옆으로 비킴(길·시각은 E의 함수 그대로)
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
        // 멀리 건너뛰면 워프처럼 작아졌다 커지며 나타남(동작 줄이기에서는 바로)
        if (d > 8 && !reduced) figure.current?.scale.setScalar(0.001);
      } else if (d > 0.05) {
        const stepLength = Math.min(d, GUIDE.speed * delta * Math.min(1, d / 0.6));
        current.x += (dx / d) * stepLength;
        current.z += (dz / d) * stepLength;
        walking = stepLength / Math.max(delta, 1e-3);
        face = Math.atan2(dx, dz);
      }
      current.y = store.escape !== "idle" || follow.side ? lift : groundAt(current.x, current.z);
      if (walking < 0.2) face = goal.yaw;
      npcSpot.x = current.x;
      npcSpot.z = current.z;
      npcSpot.y = current.y + INTERACTION.eyeHeight;
    } else if (guided.current) {
      // 안내가 끝나면(7a 앞으로, 미래 전환 연출, 또는 워프) 제자리나 그 TV 옆으로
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
    // 캐릭터와 부딪히는 원기둥: 미래 세계에서 보일 때만(홀 시기는 지금처럼 부딪히지 않음)
    Object.assign(moverSignals.guide, { x, y, z, active: activeWorld.mode === "future" && !hidden });
    const body = figure.current;
    if (body) {
      body.position.set(x, y, z);
      body.visible = !hidden;
      // 제자리에서는 가까이 온 사용자 쪽으로 몸을 돌립니다. TV 옆에서는 그 TV를 봅니다. 안내 중에는 가는 쪽이나 오르는 길을 봅니다.
      const dx = playerBody.x - x;
      const dz = playerBody.z - z;
      // 말하는 동안은 걷지 않으면 캐릭터를 마주 봄. 차단기를 가리키는 줄이면 차단기 쪽(face = goal.yaw)
      const talkingNow = store.npcTalking && walking < 0.2 && !pointing;
      const facing = talkingNow ? Math.atan2(dx, dz) : (face ?? (at === null && Math.hypot(dx, dz) < TURN_RANGE ? Math.atan2(dx, dz) : yaw));
      const turn = Math.atan2(Math.sin(facing - body.rotation.y), Math.cos(facing - body.rotation.y));
      body.rotation.y += turn * (1 - Math.exp(-(talkingNow || pointing ? GUIDE_FACE_RATE : 6) * delta));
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
    // 새로 할 말: 지금 상황의 대사 묶음을 아직 듣지 않았으면 C. 경고(!)·말하는 중·줌인 중에는 숨김
    const cMark = fresh.current;
    if (cMark) {
      const store = useGridStore.getState();
      const show = !store.npc.alert && !store.npcTalking && store.focusedId === null && freshTalk(store.guideProgress, guideTopicNow(store));
      cMark.visible = show;
      if (show) {
        const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        cMark.position.y = GUIDE_FRESH.lift + (still ? 0 : Math.sin(performance.now() / 1000 * Math.PI * 2 * GUIDE_FRESH.hz) * GUIDE_FRESH.bob);
      }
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
        {/* 새로 할 말: 말풍선의 C 키캡처럼 흰 정육면체에 검은 C(고리의 3/4, 틈이 오른쪽). 표식 묶음이 카메라를 마주 보므로 C는 늘 앞면에 보임 */}
        <group ref={fresh} visible={false} position={[0, GUIDE_FRESH.lift, 0]}>
          <RoundedBox args={[GUIDE_FRESH.size, GUIDE_FRESH.size, GUIDE_FRESH.size]} radius={GUIDE_FRESH.round} smoothness={3}>
            <meshBasicMaterial color={GUIDE_FRESH.color} toneMapped={false} />
          </RoundedBox>
          <mesh position-z={GUIDE_FRESH.size / 2 + 0.002} rotation-z={Math.PI / 4}>
            <torusGeometry args={[GUIDE_FRESH.radius, GUIDE_FRESH.tube, 6, 24, Math.PI * 1.5]} />
            <meshBasicMaterial color={GUIDE_FRESH.ink} toneMapped={false} />
          </mesh>
        </group>
        {/* 대답: 말풍선(흰 판과 꼬리) 안에 점 세 개 */}
        {/* 말풍선: 캔버스 위 DOM. 줌인·Full·YouTube 플레이어가 떠 있을 때는 내리고(globals.css·PLAYER_GUARD), z-index는 캔버스(8,388,635) 위·암전 막(16,777,272) 아래 */}
        {talking && say && !focused && (
          <group position={[0, GUIDE_BUBBLE.height - CHARACTER.height, 0]}>
            <Html zIndexRange={[16777270, 16777260]} pointerEvents="none" wrapperClass="guide-bubble-anchor">
              <p className="guide-bubble" role="presentation" aria-hidden="true" lang="ko" data-more={more || undefined}>
                {say.text}
                {/* 계속 표시: 그 묶음에 할 말이 남았으면 구석에 "C ▼"(터치는 ▼만). 마지막 줄이면 없음(lib/guide의 moreLines) */}
                {more && (
                  <span className="guide-bubble-more">
                    <kbd className="hud-fine-only">C</kbd>▼
                  </span>
                )}
              </p>
            </Html>
            {/* <Html>이 붙으며 비운 캔버스의 z-index를 되돌림. 없으면 화면 DOM이 탑 앞으로 올라옴(canvasLayer) */}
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
