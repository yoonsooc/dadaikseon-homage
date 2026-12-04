import { useCallback, useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Color, MathUtils, type Group, type Mesh, type MeshBasicMaterial, type MeshStandardMaterial, type PointLight } from "three";
import { CHARACTER, FOLLOW_CAMERA, INTERACTION, PLAYER_GLOW, SHADOW_BLOB, TOUCH_LOOK, TOUCH_PAD } from "@/config/world";
import { glowTarget, stepGlow } from "@/lib/glow";
import { groundBelow, shadowBlob } from "@/lib/shadow";
import { turnView } from "@/lib/camera";
import { MAX_FRAME, advanceCharacter } from "@/lib/character";
import { resolveMovers, type Mover } from "@/lib/bump";
import { BUMP } from "@/config/escape";
import { BOT } from "@/lib/crowd";
import { HOLD_IDLE, atAntenna, escapeGroundSpot, holdSecondsFor, pullPose, pullStand, stepHold } from "@/lib/escape";
import { attachKeyboard, consume, readHold, readLook, readMove, readPadTurn, resetInput } from "@/lib/input";
import { PAD_HOLD_IDLE, padTurnRate, stepPadHold } from "@/lib/touchLook";
import { pickInteractable, splitTarget } from "@/lib/interaction";
import { NPC_ID, sentinelLoad } from "@/lib/npc";
import { isBroken } from "@/lib/screens";
import { canControl, useGridStore } from "@/lib/store";
import { TOWER_FLIGHTS, TOWER_TIERS, TOWER_TVS, findTv, type TvUnit } from "@/lib/tvs";
import { TOWER } from "@/config/tower";
import { antennaPoint, antennaYaw } from "@/lib/panels";
import { type CharacterMotion } from "./Character";
import { PlayerFigure } from "./playerModel";
import { guideTopic, warpMoved } from "@/lib/guide";
import type { GuideTopic } from "@/config/guide";
import { NOISE_START, QUIET_START } from "@/lib/noise";
import { activeWorld, refreshFallen } from "./activeWorld";
import { eraLight } from "./eraSignals";
import { breakScreen, breakSignals, buzz, escapeSignals, moverSignals, startEscape } from "./escapeSignals";
import { noiseSignals } from "./noiseSignals";
import { playerWarp, standPoint } from "./field";
import { followView, playerBody, viewInput } from "./playerBody";
import { viewFov } from "./focus";

/** 안테나 밑동의 차단기(CutPoint)의 월드 자리. 여기 앞에서 X를 길게 누르면 신호가 끊깁니다(lib/escape의 atAntenna). y는 차단기 상자의 높이(빛기둥·화살표) */
export const CUT_TARGET = (() => {
  const [x, y, z] = antennaPoint(TOWER.antenna.cutPoint, antennaYaw(TOWER_FLIGHTS), TOWER_TIERS.at(-1)?.yMax ?? 0, TOWER.antenna.scale);
  return { x, y, z };
})();
export const CUT_POINT = { x: CUT_TARGET.x, z: CUT_TARGET.z };
/** 레버 끝(반쯤 내려간 때)의 월드 자리. 레버를 당기는 모습이 이 앞에 섬 */
const LEVER_GRIP = (() => {
  const [x, , z] = antennaPoint(TOWER.antenna.leverGrip, antennaYaw(TOWER_FLIGHTS), TOWER_TIERS.at(-1)?.yMax ?? 0, TOWER.antenna.scale);
  return { x, z };
})();
/** 레버를 당기다 손을 떼면 Pull 자세를 푸는 시간(s) */
const PULL_LET_GO = 0.15;

/**
 * 지금 GUIDE에게 말을 걸면 들을 대사 묶음(lib/guide의 guideTopic): 시기·부하·깨기·안테나·점령·탈출.
 * C를 누를 때(아래)와 머리 위 "C" 표시(Npc, 새로 할 말이 생겼는지)가 같은 판정을 씁니다.
 */
export function guideTopicNow(store: ReturnType<typeof useGridStore.getState>): GuideTopic | null {
  const progress = store.era.progress;
  const onTop = !escapeSignals.towerDown && atAntenna(playerBody.x, playerBody.y, playerBody.z, TOWER_TIERS, CUT_POINT);
  return guideTopic({
    future: activeWorld.mode === "future",
    noise: activeWorld.mode === "future" && progress >= NOISE_START && progress < QUIET_START,
    quiet: activeWorld.mode === "future" && progress >= QUIET_START,
    escape: store.escape,
    // 파수꾼 줄은 보이거나 재생되는 화면이 한도를 넘었을 때만. 7c·탈출에서는 부하가 늘 calm이라 나오지 않음
    sentinel: store.npc.alert && sentinelLoad(store.load).over,
    occupied: store.occupied,
    broke: store.broke,
    atAntenna: onTop,
  });
}
/** 어둠 속 빛의 색(몸 재질의 emissive에도 같은 색) */
const GLOW_COLOR = new Color(PLAYER_GLOW.color);

/** 나눈 스텝이 하나씩 가져가는 점프 입력(키보드의 Space와 터치의 점프 버튼이 같은 대기열에 넣습니다) */
const takeJump = () => consume("jump");
/** 인트로가 끝나기 전(조작 잠금)의 입력: 움직이지 않고 점프도 없습니다. */
const STILL = { right: 0, forward: 0, run: false };
const noJump = () => false;
/** 탑 TV id → 번호(TOWER_TVS의 인덱스) */
const TOWER_INDEX = new Map(TOWER_TVS.map((tv, index) => [tv.id, index]));

interface PlayerProps {
  /** TV 앞에서 C(터치에서는 상호작용 버튼)를 눌렀을 때 */
  onInteract: (tv: TvUnit) => void;
}

/** 탈출 연출에서 캐릭터를 옮겨 놓을 땅의 자리 방위: 지금 서 있는 방위(안테나 위면 카메라 쪽) */
/** 부딪히는 원기둥의 그릇(매 프레임 다시 채움, 새로 만들지 않음) */
const MOVERS: Mover[] = [];
const moverList: Mover[] = [];

/**
 * 캐릭터 둘레 BUMP.near 안의 움직이는 것: 갇혀 있던 사람들·NPC(단단함)와 7b의 봇(무름). 모두 그린 자리에서 다시 만듭니다.
 * 미래 세계에서만(홀 시기는 지금처럼 부딪히지 않음).
 */
function gatherMovers(x: number, z: number): Mover[] {
  moverList.length = 0;
  if (activeWorld.mode !== "future") return moverList;
  const near = BUMP.near;
  let used = 0;
  const add = (mx: number, my: number, mz: number, radius: number, height: number, soft: boolean) => {
    if (Math.abs(mx - x) > near || Math.abs(mz - z) > near) return;
    const m = (MOVERS[used++] ??= { x: 0, z: 0, radius: 0, yMin: 0, yMax: 0, soft: false });
    Object.assign(m, { x: mx, z: mz, radius, yMin: my, yMax: my + height, soft });
    moverList.push(m);
  };
  const people = moverSignals.people;
  for (let j = 0; j + 3 < people.length; j += 4) {
    const scale = people[j + 3];
    if (scale > 0) add(people[j], people[j + 1], people[j + 2], BUMP.people.radius * scale, BUMP.people.height * scale, false);
  }
  const guide = moverSignals.guide;
  if (guide.active) add(guide.x, guide.y, guide.z, BUMP.people.radius, BUMP.people.height, false);
  const crowd = noiseSignals.crowd;
  if (crowd && noiseSignals.state.active) {
    for (let i = 0; i < crowd.capacity; i++) {
      if (crowd.state[i] !== BOT.walking) continue;
      const s = crowd.scale[i];
      add(crowd.x[i], crowd.y[i], crowd.z[i], BUMP.bots.radius * s, BUMP.bots.height * s, true);
    }
  }
  return moverList;
}

function escapeGroundAzimuth(): number {
  const spot = escapeGroundSpot(playerBody.x - Math.sin(followView.yaw), playerBody.z - Math.cos(followView.yaw));
  return Math.atan2(spot.x, spot.z);
}

/** 사용자가 조작하는 캐릭터. 입력을 읽어 충돌 계산을 돌리고 그 결과를 모형에 옮깁니다. */
export function Player({ onInteract }: PlayerProps) {
  const figure = useRef<Group>(null);
  const shadow = useRef<Mesh>(null);
  const shadowMaterial = useRef<MeshBasicMaterial>(null);
  const motion = useRef<CharacterMotion>({ speed: 0, airborne: false });
  /** 터치 방향 패드의 좌우를 같은 방향으로 누르고 있는 시간(lib/touchLook의 stepPadHold) */
  const padHold = useRef(PAD_HOLD_IDLE);
  /** 어둠 속 빛: 늘 붙어 있는 PointLight와 지금 세기(0~1). 몸 재질의 emissive도 이 값을 따름 */
  const glowLight = useRef<PointLight>(null);
  const glow = useRef(0);
  const glowBody = useCallback((materials: MeshStandardMaterial[]) => {
    const value = glow.current * PLAYER_GLOW.emissive;
    for (const material of materials) {
      if (material.emissiveIntensity === value && material.emissive.equals(GLOW_COLOR)) continue;
      material.emissive.copy(GLOW_COLOR);
      material.emissiveIntensity = value;
    }
  }, []);
  const focusedId = useGridStore((state) => state.focusedId);
  const setNearby = useGridStore((state) => state.setNearby);
  const setBlocked = useGridStore((state) => state.setBlocked);
  const controllable = useGridStore(canControl);

  // 키는 걷는 동안, 그리고 인트로가 끝난 뒤(ready)에만 받습니다. 불러오는 동안과 인트로 중의 키는 기록하지 않으므로
  // 끝나는 순간 쌓인 입력이 한꺼번에 들어가지 않습니다.
  useEffect(
    () =>
      attachKeyboard(() => {
        const state = useGridStore.getState();
        return state.focusedId === null && canControl(state);
      }),
    [],
  );
  // 조작이 풀리는 순간(인트로 끝, 미래 전환 연출 끝) 남은 입력(조이스틱 등)을 한 번 더 비웁니다.
  useEffect(() => {
    if (controllable) resetInput();
  }, [controllable]);

  // 줌인 대상이 정해지면 캐릭터를 그 화면 앞에 세워 둡니다. C로 고른 경우뿐 아니라 메뉴·주소·클릭으로
  // 멀리서 고른 경우에도, 줌인을 풀었을 때 캐릭터가 그 TV 앞에 서서 화면을 보고 있게 됩니다.
  // 타워 위쪽 단의 TV라면 서는 자리는 그 아래 단의 턱 위입니다.
  // 시점의 높낮이도 시작 값(수평에 가까운 시선)으로 되돌려, 줌인을 풀면 접속했을 때와 같은 시선으로 섭니다.
  useEffect(() => {
    resetInput();
    const tv = findTv(focusedId);
    if (!tv) return;
    const stand = standPoint(tv);
    // 멀리 옮겨 가면(TV 클릭 워프) GUIDE가 따라 워프하도록 알림(Npc)
    if (warpMoved(playerBody, stand)) {
      playerWarp.seq += 1;
      playerWarp.tvId = tv.id;
    }
    Object.assign(playerBody, { ...stand, vx: 0, vy: 0, vz: 0, grounded: true, jumpsUsed: 0 });
    followView.yaw = stand.yaw;
    followView.pitch = FOLLOW_CAMERA.pitch;
    setNearby(null);
    setBlocked(null);
  }, [focusedId, setNearby, setBlocked]);

  // 카메라(우선순위 0)가 같은 프레임의 위치를 읽도록 먼저 실행합니다. 음수 우선순위는 자동 렌더를 끄지 않습니다.
  useFrame((frame, delta) => {
    const walking = focusedId === null;

    if (walking) {
      // 인트로가 끝나기 전과 미래 전환·탈출 연출 중에는 몸의 물리(중력·충돌)만 돌리고 입력은 읽지 않습니다.
      // 봇에게 점령되면(occupied) 시점과 C는 그대로이고 이동·점프·깨기만 막습니다(7b 앞으로 스크롤하면 풀림).
      const before = useGridStore.getState();
      const locked = !canControl(before);
      const pinned = locked || before.occupied;
      // Q/E/R/F는 시점만 돌립니다. 이동 방향이 시점 기준이라 이동보다 먼저 적용하고,
      // 멈췄다 돌아온 긴 프레임에 시점이 한꺼번에 돌지 않게 시간을 자릅니다.
      if (!locked) {
        const look = readLook();
        const step = Math.min(delta, MAX_FRAME);
        // 터치 방향 패드의 좌우: 천천히 미는 가로 끌기와 같은 빠르기로 시작해 오래 누르면 빨라집니다(lib/touchLook의 padTurnRate).
        const padTurn = readPadTurn();
        padHold.current = stepPadHold(padHold.current, padTurn, step);
        // 키로(또는 패드로) 시점을 돌리면 경사로의 시점 따라 돌기를 잠시 멈춥니다(CameraRig, viewInput).
        if (look.turn !== 0 || look.tilt !== 0 || padTurn !== 0) viewInput.lastTurn = performance.now() / 1000;
        Object.assign(followView, turnView(followView, look, step));
        if (padTurn !== 0) {
          const { width, height } = frame.size;
          const rate = padTurnRate(width, height, viewFov(frame.size), padHold.current.seconds, TOUCH_PAD, TOUCH_LOOK);
          Object.assign(followView, turnView(followView, { turn: padTurn, tilt: 0 }, step, { ...FOLLOW_CAMERA, turnRate: rate }));
        }
      } else {
        padHold.current = PAD_HOLD_IDLE;
      }

      // 카메라가 보는 방향 기준의 입력을 월드 좌표로 옮깁니다. 정면 (sin, cos), 오른쪽 (-cos, sin).
      // A/D는 시점을 돌리지 않는 순수한 좌우 이동입니다.
      const move = pinned ? STILL : readMove();
      const sin = Math.sin(followView.yaw);
      const cos = Math.cos(followView.yaw);
      const intent = {
        moveX: sin * move.forward - cos * move.right,
        moveZ: cos * move.forward + sin * move.right,
        run: move.run,
      };
      // 긴 프레임은 1/60초 스텝으로 나눠 돌리고, 그 사이 눌린 점프는 스텝마다 하나씩 차례로 적용합니다.
      // 충돌체와 걷는 영역은 지금 시기의 세계(원작 홀의 벽·경사로·탑, 또는 미래 세계)의 것입니다(activeWorld, EraWorld가 바꿈).
      // 쓰러진 TV(넘친 TV, 무너진 탑의 더미)도 캐릭터 둘레의 것은 충돌체입니다(밟고 오를 수 있음).
      refreshFallen(playerBody.x, playerBody.z);
      if (pinned) consume("jump"); // 잠긴 동안 누른 점프가 풀리는 순간 한꺼번에 들어가지 않게
      const from = { x: playerBody.x, z: playerBody.z };
      Object.assign(
        playerBody,
        advanceCharacter(playerBody, intent, pinned ? noJump : takeJump, activeWorld.colliders, CHARACTER, activeWorld.area, delta),
      );
      // 사람·NPC·봇과 부딪힘(lib/bump): 걸음 뒤 둘레의 움직이는 원기둥을 풂. 사람·NPC는 막고 겹치면 부드럽게 밀어내며, 봇은 무르게 밂
      const movers = gatherMovers(playerBody.x, playerBody.z);
      if (movers.length > 0) Object.assign(playerBody, resolveMovers(from, playerBody, movers, CHARACTER, Math.min(delta, MAX_FRAME)));

      // 앞에 선 TV가 고장 난 화면이면 C의 대상은 없습니다. 그 TV는 안내(HUD)에 고장이라고 알리는 데만 씁니다.
      const store = useGridStore.getState();
      // 깨기로 금이 간 탑 화면도 고장 난 화면처럼 C의 대상이 아닙니다.
      const { nearby, blocked } = splitTarget(pickInteractable(playerBody, activeWorld.targets, INTERACTION), (id) =>
        isBroken(store.screens[id]) || breakSignals.cracked.has(id),
      );
      if (nearby !== store.nearbyId) setNearby(nearby);
      if (blocked !== store.blockedId) setBlocked(blocked);
      // 깨기(X 길게): 7b·7c의 미래 세계에서 앞의 탑 화면이나, 맨 위 턱의 안테나에서
      const noiseOn = activeWorld.mode === "future" && noiseSignals.state.active && store.escape === "idle" && !escapeSignals.towerDown;
      const antenna = noiseOn && atAntenna(playerBody.x, playerBody.y, playerBody.z, TOWER_TIERS, CUT_POINT);
      const screenIndex = noiseOn && !antenna && nearby?.startsWith("tw-") ? TOWER_INDEX.get(nearby) : undefined;
      const breakable = pinned ? null : antenna ? "antenna" : screenIndex !== undefined ? "screen" : null;
      if (breakable !== store.breakable) store.setBreakable(breakable);
      // 느린 프레임(초당 몇 장)에서도 누른 시간이 벽시계와 맞게 0.25초까지 셈. 누르는 시간은 대상마다(깨기 0.9초, 끊기 1.5초)
      const hold = stepHold(breakSignals.hold, readHold(), breakable !== null, Math.min(delta, 0.25), holdSecondsFor(breakable));
      breakSignals.hold = hold.state;
      if (hold.fired) {
        buzz();
        if (breakable === "antenna") startEscape(escapeGroundAzimuth());
        // 버블이 번지는 동안(② 시작 뒤) 그 근원 화면을 깨면 더 멀리 번짐
        else if (screenIndex !== undefined) breakScreen(screenIndex, screenIndex === noiseSignals.sourceIndex && noiseSignals.state.spread > 0);
      }
      if (!locked && consume("interact") && nearby) {
        // NPC에게는 말을 걸고(TV 조작이 잠긴 동안에도 됩니다), TV는 줌인합니다.
        if (nearby === NPC_ID) {
          // GUIDE의 대사 묶음(lib/guide): 시기·부하·깨기·안테나·점령·탈출로 고르고 C마다 한 줄씩
          store.talkToNpc(guideTopicNow(store));
        } else {
          const tv = findTv(nearby);
          if (tv) onInteract(tv);
        }
      }
    }

    if (!walking) breakSignals.hold = HOLD_IDLE;
    motion.current.speed = walking ? Math.hypot(playerBody.vx, playerBody.vz) : 0;
    motion.current.airborne = !playerBody.grounded;
    motion.current.yaw = playerBody.yaw;
    motion.current.y = playerBody.y;
    // 레버 당기기(lib/escape의 pullPose): 차단기 앞에서 누르는 동안 버팀, 끊은 뒤(E) 잡아 내림. 손을 떼면 0.15초에 풂(갑자기 튀지 않게)
    const state = useGridStore.getState();
    const gauge = walking && state.breakable === "antenna" ? breakSignals.hold.value : 0;
    // 끊은 뒤의 잡아 내림은 차단기 앞에 서 있을 때만(검증용으로 다른 곳에서 연출을 시작하면 하지 않음)
    const cutHere = walking && state.escape !== "idle" && atAntenna(playerBody.x, playerBody.y, playerBody.z, TOWER_TIERS, CUT_POINT);
    const pulling = pullPose(gauge, cutHere ? escapeSignals.elapsed : null);
    const pull = (motion.current.pull ??= { time: 0, weight: 0 });
    if (pulling.weight >= pull.weight) Object.assign(pull, pulling);
    else pull.weight = Math.max(pulling.weight, pull.weight - Math.min(delta, MAX_FRAME) / PULL_LET_GO);
    if (pulling.weight > 0) pull.time = pulling.time;
    // 그동안 모습만 레버 끝 앞에 서서 탑 축 쪽을 봄(몸의 자리·충돌은 그대로)
    const stand = pullStand(playerBody, LEVER_GRIP, CUT_POINT, pull.weight);

    const body = figure.current;
    if (body) {
      body.position.set(stand.x, playerBody.y, stand.z);
      body.rotation.y = stand.yaw;
      // 줌인하면 화면 앞에 선 캐릭터가 시야를 가리므로 바로 숨기고, 돌아올 때는 커지며 나타납니다.
      body.scale.setScalar(walking ? MathUtils.damp(body.scale.x, 1, 8, delta) : 0.001);
      body.visible = body.scale.x > 0.02;
    }
    // 발밑 그림자(lib/shadow): 매 프레임 바로 아래의 가장 높은 설 면(캐릭터와 같은 충돌체·걷는 영역, 받침·턱·쓰러진 것 포함)에 붙고,
    // 떠 있는 높이만큼 작고 옅어짐. 전에는 마지막으로 디딘 높이에 두어 떨어지는 동안 떠나온 턱 높이에 떠 있다가 내려앉을 때 따라왔음
    const blob = shadow.current;
    if (blob) {
      const ground = groundBelow(activeWorld.colliders, activeWorld.area, playerBody.x, playerBody.z, playerBody.y, CHARACTER.radius);
      const look = shadowBlob(playerBody.y - ground);
      blob.position.set(playerBody.x, ground + SHADOW_BLOB.lift, playerBody.z);
      blob.scale.setScalar(look.scale);
      if (shadowMaterial.current) shadowMaterial.current.opacity = look.opacity;
      blob.visible = walking && look.opacity > 0.005;
    }
    // 어둠 속 빛(lib/glow): 미래 세계에서 장면이 아주 어두우면(7c의 꺼진 조명) 몸이 빛나 둘레를 밝힘. 새벽이 밝아 오면 사라짐.
    // PointLight는 늘 붙어 있고 세기만 바꿈(늦게 붙이면 재질이 모두 다시 컴파일됨)
    const target = walking && activeWorld.mode === "future" ? glowTarget(eraLight.level) : 0;
    glow.current = stepGlow(glow.current, target, Math.min(delta, 0.25));
    const light = glowLight.current;
    if (light) {
      light.intensity = glow.current * PLAYER_GLOW.intensity;
      light.position.set(
        playerBody.x + Math.sin(playerBody.yaw) * PLAYER_GLOW.forward,
        playerBody.y + PLAYER_GLOW.height,
        playerBody.z + Math.cos(playerBody.yaw) * PLAYER_GLOW.forward,
      );
    }
  }, -1);

  return (
    <>
      <group ref={figure}>
        <PlayerFigure motion={motion} onMaterials={glowBody} />
      </group>
      {/* 어둠 속 빛: 처음부터 붙여 두고 세기 0. 그림자 없음 */}
      <pointLight
        ref={glowLight}
        intensity={0}
        distance={PLAYER_GLOW.distance}
        decay={PLAYER_GLOW.decay}
        color={PLAYER_GLOW.color}
        castShadow={false}
      />
      {/* 발밑 그림자. 그림자 맵 없이도 점프 높이와 착지 지점이 읽힙니다. */}
      <mesh ref={shadow} rotation-x={-Math.PI / 2}>
        <circleGeometry args={[CHARACTER.radius * 1.25, 24]} />
        <meshBasicMaterial ref={shadowMaterial} color="#000000" transparent opacity={SHADOW_BLOB.opacity} depthWrite={false} />
      </mesh>
    </>
  );
}
