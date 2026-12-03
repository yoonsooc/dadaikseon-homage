import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import gsap from "gsap";
import { MathUtils, Matrix4, Quaternion, Vector3, type PerspectiveCamera } from "three";
import { CINEMA, SHIFT } from "@/config/transition";
import { HALL } from "@/config/hall";
import { FOLLOW_CAMERA, FOLLOW_SMOOTH, INTRO, MOUSE_LOOK, TOUCH_LOOK } from "@/config/world";
import { FOLLOW_MIN_CLEAR, followRig, followTravelYaw, slideInside, stepClear, type ClearState, type Point3 } from "@/lib/camera";
import { clearFraction } from "@/lib/character";
import { cameraShake, cinematicShot, rewindShot } from "@/lib/cinematic";
import { breakKick, escapeShot } from "@/lib/escape";
import { canControl, useGridStore } from "@/lib/store";
import { introPose, introStart, type CameraAim } from "@/lib/intro";
import { TOWER } from "@/config/tower";
import { antennaPoint, antennaYaw } from "@/lib/panels";
import { TOWER_FLIGHTS, TOWER_TIERS, findTv } from "@/lib/tvs";
import { hallClearFraction, onRamp } from "@/lib/hall";
import { readMove } from "@/lib/input";
import { restoreClearFraction } from "@/lib/restoration";
import { IDLE_DRAG, dragJumped, endDrag, lookPerPixel, missedRelease, moveDrag, startDrag } from "@/lib/touchLook";
import { activeWorld } from "./activeWorld";
import { eraShift } from "./eraSignals";
import { breakSignals, escapeSignals } from "./escapeSignals";
import { BREAK_AT } from "./shiftPlan";
import { focusPose, focusView, followPullback, fullPose, viewFov, type CameraPose } from "./focus";
import { cameraFlight, followView, playerBody, viewInput } from "./playerBody";

/** 안테나 밑동 차단기의 월드 자리(끊은 직후 카메라가 잠깐 비추는 곳, lib/escape의 escapeShot) */
const BREAKER = antennaPoint(TOWER.antenna.cutPoint, antennaYaw(TOWER_FLIGHTS), TOWER_TIERS.at(-1)?.yMax ?? 0, TOWER.antenna.scale);

interface Flight {
  from: CameraPose;
  /** 도착 자세. null이면 추적 자세로 돌아가는 비행이고, 캐릭터가 움직일 수 있어 매 프레임 다시 구합니다. */
  to: CameraPose | null;
  progress: { t: number };
  /** 미래 전환이 끝난 뒤의 비행: 출발 화각(영웅 자세)에서 추적 화각으로 함께 보간 */
  fromFov?: number;
}

/** 시작 연출: 시작 구도(from)에서 매 프레임의 추적 자세까지. GSAP은 진행률만 움직입니다. */
interface IntroRun {
  from: CameraAim;
  progress: { t: number };
  tween: gsap.core.Tween | null;
}

const WORLD_UP = new Vector3(0, 1, 0);

const introTarget = new Vector3();
const lookTarget = new Vector3();
const aimTarget = new Vector3();
const desired = new Vector3();
const lookMatrix = new Matrix4();
const viewAxis = new Vector3();
const rollQuat = new Quaternion();
/** 지난 프레임에 카메라에 더한 깨기 반응(줌인 중에는 카메라를 다시 쓰지 않으므로 다음 프레임에 되돌림) */
const kickApplied = { on: false, offset: new Vector3(), roll: 0 };

/** 원작 홀 벽 안쪽에서 카메라가 설 수 있는 가장 바깥 반지름(벽 가림 판정의 여유보다 안) */
const SLIDE_RADIUS = HALL.wallRadius - FOLLOW_SMOOTH.wall.inset;
/** 벽 밖으로 나갈 카메라 자리를 벽을 따라 안쪽으로 비껴 세움(lib/camera의 slideInside). 원작 홀(벽이 있는 세계)에서만 씁니다. */
const wallSlide = (pivot: Point3, desired: Point3) =>
  slideInside(pivot, desired, SLIDE_RADIUS, FOLLOW_SMOOTH.wall.maxSwing, FOLLOW_SMOOTH.wall.blend);

let reducedQuery: MediaQueryList | null = null;
/** 동작 줄이기 설정(매 프레임 읽으므로 MediaQueryList를 한 번만 만듦) */
function reducedMotion(): boolean {
  reducedQuery ??= window.matchMedia("(prefers-reduced-motion: reduce)");
  return reducedQuery.matches;
}

/** 세로 화각을 바꿈(같으면 그대로). 연출이 끝나면 추적 카메라의 화각으로 돌아옵니다. */
function setFov(camera: PerspectiveCamera, fov: number) {
  if (!camera.isPerspectiveCamera || Math.abs(camera.fov - fov) < 1e-3) return;
  camera.fov = fov;
  camera.updateProjectionMatrix();
}

/**
 * 걷는 동안에는 캐릭터 뒤를 따라가고(시점은 드래그와 Q/E/R/F 키로 돌립니다), TV를 고르면 GSAP으로
 * 현재 자세에서 화면 정면 자세까지 보간합니다. 줌인을 풀면 다시 추적 자세로 돌아옵니다.
 */
export function CameraRig() {
  const camera = useThree((state) => state.camera);
  const size = useThree((state) => state.size);
  // R3F가 포인터 이벤트를 받는 요소(캔버스를 감싼 div). occlude="blending"을 쓰면 drei가 캔버스 자체의
  // pointer-events를 끄기 때문에, 드래그는 캔버스가 아니라 이 요소에서 받아야 합니다.
  const surface = useThree((state) => state.events.connected) as HTMLElement | undefined;
  const focusedId = useGridStore((state) => state.focusedId);
  // Fullscreen API를 쓸 수 없는 환경의 Full 모드는 카메라가 화면에 바짝 다가가는 것으로 대신합니다.
  const closeUp = useGridStore((state) => state.full === "pose");
  const stage = useGridStore((state) => state.stage);
  const introPlanned = useGridStore((state) => state.introPlanned);
  const get = useThree((state) => state.get);
  const flight = useRef<Flight | null>(null);
  const intro = useRef<IntroRun | null>(null);
  /** 마지막으로 향한 목적지. 같은 목적지면 다시 비행하지 않습니다. */
  const destination = useRef<string | null>(null);
  const tween = useRef<gsap.core.Tween | null>(null);
  /** 캐릭터를 감쇠로 따라가는 기준점. 카메라는 이 점을 중심으로 돕니다. */
  const anchor = useRef(new Vector3(playerBody.x, playerBody.y, playerBody.z));
  /** 막힘 비율의 상태(lib/camera의 stepClear): 빠르게 당기고, 잠깐 붙잡았다가 천천히 물러남 */
  const clear = useRef<ClearState>({ value: 1, held: 1, hold: 0 });
  /** 지난 프레임의 캐릭터 자리(실제로 가는 방향을 재는 데 씀) */
  const lastBody = useRef({ x: playerBody.x, z: playerBody.z });
  const follow = useRef<CameraPose>({ position: new Vector3(), quaternion: new Quaternion() });
  /** 끝난 뒤 추적 시선(CINEMA.endYaw·endPitch)을 정한 연출 번호 */
  const endViewRun = useRef(-1);
  /** 지난 프레임의 연출 단계(앞으로 가는 연출이 끝나는 프레임을 알아 추적 자세로 보간을 시작) */
  const lastPhase = useRef(eraShift.state.phase);

  const pullback = followPullback(size);
  // 세로 화면은 시야각을 조금 넓힙니다(lib/camera의 followFov). 걷기·줌인·연출의 기준 시야각이 모두 이 값입니다.
  const fovNow = viewFov(size);

  // 드래그로 시점을 돌립니다. 줌인한 동안에는 화면 조작과 겹치지 않게 받지 않습니다.
  useEffect(() => {
    if (!surface) return;
    // 잡은 손가락(포인터)과 그 기준점·빠르기(lib/touchLook). 누를 때마다 기준점을 새로 두고, 다른 포인터의 움직임은 받지 않습니다.
    let track = IDLE_DRAG;
    // 마우스로 장면을 끄는 동안에는 글자 선택을 막습니다(끌면서 자막이 선택되어 하이라이트되던 문제, globals.css의 data-look-drag).
    const root = document.documentElement;
    const lockSelect = (on: boolean) => {
      if (on) root.dataset.lookDrag = "on";
      else delete root.dataset.lookDrag;
    };

    function onDown(event: PointerEvent) {
      if (event.pointerType === "mouse" && event.button === 0) {
        lockSelect(true);
        window.getSelection()?.removeAllRanges();
      }
      const state = useGridStore.getState();
      // 인트로가 끝나기 전에는 시점을 돌리지 않습니다(누름은 인트로 건너뛰기로 쓰임, components/ui/BootScreen). 미래 전환 연출 중에도 받지 않습니다.
      if (event.button !== 0 || state.focusedId !== null || !canControl(state)) return;
      // 시점을 잡은 손가락이 있으면 그 손가락만 따라갑니다(둘째 손가락이 장면에 닿아도 시점이 튀지 않습니다).
      // 터치 조작의 조이스틱과 버튼은 다른 요소라 여기로 오지 않고, 포인터 id도 달라서
      // 한 손가락으로 조이스틱을 미는 동안 다른 손가락으로 시점을 돌릴 수 있습니다.
      if (track.id !== null && track.id !== event.pointerId) return;
      track = startDrag(track, event.pointerId, event.clientX, event.clientY, event.timeStamp);
      viewInput.dragging = true;
      viewInput.lastTurn = performance.now() / 1000;
    }
    function onMove(event: PointerEvent) {
      // 창 밖에서 단추를 떼어 pointerup을 놓친 마우스는 끌기를 끝냅니다(단추 없이 움직여도 시점이 돌던 문제).
      if (event.pointerId === track.id && missedRelease(event.pointerType, event.buttons)) {
        track = endDrag(track, event.pointerId);
        viewInput.dragging = false;
        lockSelect(false);
        return;
      }
      const tuning = event.pointerType === "touch" ? TOUCH_LOOK : MOUSE_LOOK;
      const moved = moveDrag(track, event.pointerId, event.clientX, event.clientY, event.timeStamp, tuning);
      if (!moved) return;
      const { size } = get();
      // 한 이벤트에 화면의 큰 몫을 건너뛴 움직임은 시점을 돌리지 않고 기준점만 옮깁니다(갑자기 튀던 문제).
      if (dragJumped(moved.dx, moved.dy, size.width, size.height, tuning)) {
        track = { ...moved.track, speed: track.speed };
        return;
      }
      track = moved.track;
      const per = lookPerPixel(size.width, size.height, viewFov(size), track.speed, tuning);
      // 손가락의 세로 밀기는 페이지 스크롤(시기 바꾸기)이라 시점은 가로(좌우 회전)만 받습니다. 캔버스 자리가
      // touch-action: pan-y라서 세로로 밀면 브라우저가 스크롤을 맡고 이 포인터를 pointercancel로 끝냅니다.
      // 위아래 시점은 터치 조작의 버튼(TouchControls)이 맡습니다. 마우스와 펜은 전처럼 두 축 다 받습니다.
      if (event.pointerType === "touch") {
        // 터치는 1px당 회전량을 화면의 가로 시야각에서 구합니다(lib/touchLook). 마우스의 고정값을 그대로 쓰면 세로 휴대폰에서
        // 장면이 손가락보다 약 4.6배 빨리 움직여 탑 쪽으로 밀 때 탑을 지나쳤습니다. 천천히 밀면 손가락을 거의 따라옵니다.
        followView.yaw -= moved.dx * per.yaw;
      } else {
        // 마우스·펜도 같은 까닭으로 화면 시야각에 맞춘 회전량을 씁니다(데스크톱에서 고정값은 커서보다 약 3.8배 빨랐음).
        followView.yaw -= moved.dx * per.yaw;
        followView.pitch = Math.min(
          FOLLOW_CAMERA.maxPitch,
          Math.max(FOLLOW_CAMERA.minPitch, followView.pitch + moved.dy * per.pitch),
        );
      }
      viewInput.lastTurn = performance.now() / 1000;
    }
    function onUp(event: PointerEvent) {
      if (event.pointerType === "mouse") lockSelect(false);
      if (event.pointerId !== track.id) return;
      track = endDrag(track, event.pointerId);
      viewInput.dragging = false;
      viewInput.lastTurn = performance.now() / 1000;
    }

    surface.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      lockSelect(false);
      surface.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [surface, get]);

  useEffect(() => {
    const tv = findTv(focusedId);
    const view = focusView(size);
    // 추적 자세는 매 프레임 구하므로, 창 크기만 바뀌어서는 추적 중에 다시 비행하지 않습니다.
    const key = tv
      ? `${tv.id}:${closeUp ? "full" : "zoom"}:${view.width}x${view.height}`
      : "follow";
    if (key === destination.current) return;
    const firstMount = destination.current === null;
    // 같은 TV에서 줌인 ↔ Full만 오갈 때는 거리가 짧아 빠르게 움직입니다.
    const sameTv = tv !== undefined && destination.current?.startsWith(`${tv.id}:`) === true;
    destination.current = key;

    const progress = { t: 0 };
    cameraFlight.active = true;
    flight.current = {
      from: { position: camera.position.clone(), quaternion: camera.quaternion.clone() },
      to: tv ? (closeUp ? fullPose(tv, view) : focusPose(tv, view)) : null,
      progress,
    };
    // 첫 화면의 추적 자세는 날아가지 않고 바로 잡습니다. 동작 줄이기 설정에서도 비행을 생략합니다.
    const instant = (firstMount && !tv) || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    tween.current?.kill();
    tween.current = gsap.to(progress, {
      t: 1,
      duration: instant ? 0 : sameTv ? 0.5 : 1.15,
      ease: "power3.inOut",
      onComplete: () => {
        // 플레이어(iframe)는 카메라가 도착한 뒤에 켭니다. 비행 중에 불러오면 그 부하로 카메라가 끊깁니다.
        if (tv) useGridStore.getState().activate(tv.id);
      },
    });
  }, [camera, closeUp, focusedId, size]);

  // 시작 연출. 인트로를 재생할 접속이면 불러오는 동안(boot)에도 카메라를 시작 구도에 세워 두어, 불러오기 화면이 걷히면
  // 바로 그 구도가 보이고 첫 프레임들도 그 구도로 그려집니다. intro 단계가 되면 GSAP으로 진행률을 0→1로 옮기고, 끝나면 ready로 넘깁니다.
  // 건너뛰기(BootScreen)로 ready가 되면 비행을 멈추고 다음 프레임부터 추적 자세(끝 자세)로 바로 섭니다.
  useEffect(() => {
    if (stage === "ready" || !introPlanned) {
      if (intro.current) {
        intro.current.tween?.kill();
        intro.current = null;
        cameraFlight.active = flight.current !== null;
        cameraFlight.intro = -1;
      }
      return;
    }
    if (!intro.current) {
      const distance = FOLLOW_CAMERA.distance * followPullback(get().size);
      intro.current = { from: introStart(distance), progress: { t: 0 }, tween: null };
      cameraFlight.active = true;
      cameraFlight.intro = 0;
    }
    const run = intro.current;
    if (stage === "intro" && !run.tween) {
      run.tween = gsap.to(run.progress, {
        t: 1,
        duration: INTRO.duration,
        delay: INTRO.hold,
        ease: INTRO.ease,
        onComplete: () => useGridStore.getState().setStage("ready"),
      });
    }
  }, [get, introPlanned, stage]);

  // 진행 중인 비행은 목적지가 바뀔 때만 교체하고(위), 컴포넌트가 사라질 때 정리합니다.
  // 창 크기만 바뀐 재실행에서 비행을 끊지 않기 위해 위 effect의 정리 함수로 두지 않았습니다.
  useEffect(
    () => () => {
      tween.current?.kill();
      intro.current?.tween?.kill();
      destination.current = null;
    },
    [],
  );

  /** 끝난 뒤 추적 시선(연출마다 한 번): 캐릭터 방위에서 탑 쪽(+π) + endYaw, pitch는 endPitch */
  const setEndView = (run: number) => {
    if (endViewRun.current === run) return;
    endViewRun.current = run;
    followView.yaw = Math.atan2(playerBody.x, playerBody.z) + Math.PI + CINEMA.endYaw;
    followView.pitch = CINEMA.endPitch;
  };

  // GSAP은 진행률(t)만 움직이고, 실제 카메라 갱신은 렌더 루프에서 합니다.
  useFrame((state, delta) => {
    // 추적 자세: 기준점(캐릭터 머리 위)을 중심으로 시점 방향의 반대쪽으로 물러납니다. 시점의 높낮이(pitch)에 따라
    // 기준점보다 위에서 내려다보거나 아래에서 올려다보고, 바닥 아래로는 내려가지 않습니다(lib/camera의 followOffset).
    // 카메라가 가장 낮은 자리에 닿은 뒤로는 자리는 그대로 두고 겨누는 방향만 더 올립니다(aimRise). 높은 타워를 올려다보는 구간입니다.
    // 경사로에서 앞으로만 걸을 때는 시점을 캐릭터가 실제로 가는 방향으로 천천히 돌립니다(lib/camera의 followTravelYaw).
    // 경사로가 휘는데 시점이 고정되면 캐릭터가 벽에 미끄러지며 카메라가 벽·윗바퀴 쪽으로 돌아가 자꾸 당겨졌습니다. 드래그·Q/E 중과 그 직후에는 돌리지 않습니다.
    const travelDt = Math.min(delta, 0.1);
    if (
      travelDt > 0 &&
      activeWorld.withRamp &&
      // 동작 줄이기에서는 시점이 저절로 돌지 않습니다.
      !reducedMotion() &&
      focusedId === null &&
      !intro.current &&
      !flight.current &&
      eraShift.state.phase === "idle" &&
      canControl(useGridStore.getState()) &&
      onRamp(playerBody.x, playerBody.z, playerBody.y)
    ) {
      const sinceTurn = viewInput.dragging ? 0 : performance.now() / 1000 - viewInput.lastTurn;
      followView.yaw = followTravelYaw(
        followView.yaw,
        (playerBody.x - lastBody.current.x) / travelDt,
        (playerBody.z - lastBody.current.z) / travelDt,
        readMove(),
        sinceTurn,
        travelDt,
        FOLLOW_SMOOTH.travel,
      );
    }
    lastBody.current.x = playerBody.x;
    lastBody.current.z = playerBody.z;
    const center = anchor.current;
    center.x = MathUtils.damp(center.x, playerBody.x, FOLLOW_CAMERA.positionResponse, delta);
    center.z = MathUtils.damp(center.z, playerBody.z, FOLLOW_CAMERA.positionResponse, delta);
    center.y = MathUtils.damp(center.y, playerBody.y, FOLLOW_CAMERA.heightResponse, delta);
    const distance = FOLLOW_CAMERA.distance * pullback;
    // 캐릭터와 카메라 사이에 TV나 타워가 끼면 그 앞까지만 물러납니다. 막히면 빠르게 당기고, 잠깐 붙잡았다가 풀리면 천천히 돌아갑니다.
    // 원작 홀에서는 벽 밖으로 나갈 자리를 먼저 벽을 따라 안쪽으로 비껴 세웁니다(당기기 전에).
    const slide = activeWorld.withWall ? wallSlide : undefined;
    const reachable = followRig(center, followView, distance, 1, FOLLOW_CAMERA, slide);
    lookTarget.set(reachable.pivot.x, reachable.pivot.y, reachable.pivot.z);
    desired.set(reachable.desired.x, reachable.desired.y, reachable.desired.z);
    // 원작 홀에서는 홀 벽·천장·나선 경사로도 시야를 막고(lib/hall의 hallClearFraction), 복원 중에는 비계 발판과 짙은 장막도 막습니다
    // (lib/restoration의 restoreClearFraction, 그 시기가 아니면 바로 1).
    const blocked = Math.min(
      clearFraction(lookTarget, desired, activeWorld.colliders),
      hallClearFraction(lookTarget, desired, activeWorld.withWall, activeWorld.withRamp),
      activeWorld.mode === "hall" ? restoreClearFraction(lookTarget, desired, useGridStore.getState().era.progress) : 1,
    );
    const open = Math.max(FOLLOW_MIN_CLEAR, blocked);
    clear.current = stepClear(clear.current, open, delta, FOLLOW_SMOOTH.clear);
    // 겨누는 곳은 기준점보다 위입니다. 캐릭터가 화면 아래쪽에 놓이고 그 위로 먼 곳(타워)이 보입니다.
    // 시야가 막혀 카메라가 당겨질수록 기준점 쪽으로 내려, 가까이에서도 캐릭터가 화면에 남게 합니다(lib/camera의 followRig).
    const rig = followRig(center, followView, distance, clear.current.value, FOLLOW_CAMERA, slide);
    const pose = follow.current;
    pose.position.set(rig.position.x, rig.position.y, rig.position.z);
    aimTarget.set(rig.target.x, rig.target.y, rig.target.z);
    pose.quaternion.setFromRotationMatrix(lookMatrix.lookAt(pose.position, aimTarget, WORLD_UP));

    const run = intro.current;
    const current = flight.current;
    if (run) {
      // 인트로: 시작 구도에서 지금의 추적 자세까지 곡선으로 옮깁니다(lib/intro의 introPose). 끝 자세를 매 프레임의 추적 자세에서
      // 읽으므로 인트로가 끝나고 추적으로 넘어갈 때 끊기지 않습니다.
      const aim = introPose(run.progress.t, run.from, rig);
      state.camera.position.set(aim.position.x, aim.position.y, aim.position.z);
      introTarget.set(aim.target.x, aim.target.y, aim.target.z);
      state.camera.quaternion.setFromRotationMatrix(lookMatrix.lookAt(state.camera.position, introTarget, WORLD_UP));
      cameraFlight.intro = run.progress.t;
    } else if (current) {
      const to = current.to ?? pose;
      state.camera.position.lerpVectors(current.from.position, to.position, current.progress.t);
      state.camera.quaternion.slerpQuaternions(current.from.quaternion, to.quaternion, current.progress.t);
      // 커서는 가만히 있어도 카메라가 움직이면 그 아래 물체가 바뀌므로 호버 판정을 다시 돌립니다.
      state.events.update?.();
      if (current.progress.t >= 1) {
        flight.current = null;
        cameraFlight.active = false;
      }
    } else if (focusedId === null && eraShift.state.phase === "forward") {
      // 번쩍임 꼭대기(탑이 바뀜)에서 끝난 뒤의 추적 시선을 정해 둠: 탑 쪽에서 endYaw만큼 돌려 탑이 화면 한쪽으로 비껴 서고 경사로와 하늘이 열림
      if (eraShift.amount >= SHIFT.swapAt) setEndView(eraShift.run);
      // 미래 전환 연출: 추적 자세 → 홀 안 낮은 자리 → 지붕을 지나 먼 자리 → 영웅 자세(lib/cinematic). A 0은 추적 자세 그대로입니다.
      const shot = cinematicShot(
        eraShift.amount,
        eraShift.azimuth,
        { position: [pose.position.x, pose.position.y, pose.position.z], target: [aimTarget.x, aimTarget.y, aimTarget.z], fov: fovNow },
        playerBody,
        size.width < size.height,
      );
      // 충돌의 흔들림(A의 함수)
      const shake = cameraShake(eraShift.amount, BREAK_AT);
      state.camera.position.set(shot.position[0] + shake.offset[0], shot.position[1] + shake.offset[1], shot.position[2] + shake.offset[2]);
      introTarget.set(...shot.target);
      state.camera.quaternion.setFromRotationMatrix(lookMatrix.lookAt(state.camera.position, introTarget, WORLD_UP));
      if (shake.roll !== 0) {
        viewAxis.set(0, 0, 1).applyQuaternion(state.camera.quaternion);
        state.camera.quaternion.premultiply(rollQuat.setFromAxisAngle(viewAxis, shake.roll));
      }
      setFov(state.camera as PerspectiveCamera, shot.fov + shake.fov);
    } else if (focusedId === null && eraShift.state.phase === "reverse") {
      // 되감기: 암전 동안 홀 안 넓은 자리로 컷하고 마지막에 추적 자세로(lib/cinematic의 rewindShot)
      const shot = rewindShot(
        eraShift.state.elapsed,
        { position: [pose.position.x, pose.position.y, pose.position.z], target: [aimTarget.x, aimTarget.y, aimTarget.z], fov: fovNow },
        playerBody,
      );
      state.camera.position.set(...shot.position);
      introTarget.set(...shot.target);
      state.camera.quaternion.setFromRotationMatrix(lookMatrix.lookAt(state.camera.position, introTarget, WORLD_UP));
      setFov(state.camera as PerspectiveCamera, shot.fov);
    } else if (focusedId === null && useGridStore.getState().escape === "running") {
      // 탈출 결말: 캐릭터 바깥 위에서 깨져 내려가는 화면을 보다가, 암전에 넓은 자리로 컷해 무너지는 탑을 보고, 끝에 추적 자세로(lib/escape의 escapeShot)
      const { shot } = escapeShot(
        escapeSignals.elapsed,
        { position: [pose.position.x, pose.position.y, pose.position.z], target: [aimTarget.x, aimTarget.y, aimTarget.z], fov: fovNow },
        escapeSignals.azimuth,
        [playerBody.x, playerBody.y, playerBody.z],
        TOWER_TIERS.at(-1)?.yMax ?? 0,
        BREAKER,
      );
      state.camera.position.set(...shot.position);
      introTarget.set(...shot.target);
      state.camera.quaternion.setFromRotationMatrix(lookMatrix.lookAt(state.camera.position, introTarget, WORLD_UP));
      setFov(state.camera as PerspectiveCamera, shot.fov);
    } else if (focusedId === null) {
      state.camera.position.copy(pose.position);
      state.camera.quaternion.copy(pose.quaternion);
    }
    // 깬 순간의 반응(lib/escape의 breakKick, 깬 뒤의 시각만의 함수): 걷기·줌인 중에만 카메라를 짧게 흔들고 기울이며 시야각을 당깁니다.
    // 줌인해 서 있는 동안(비행 없음)은 위에서 카메라를 다시 쓰지 않으므로 지난 프레임에 더한 만큼을 먼저 되돌립니다.
    const rewritten = !!run || !!current || focusedId === null;
    if (kickApplied.on && !rewritten) {
      state.camera.position.sub(kickApplied.offset);
      if (kickApplied.roll !== 0) {
        viewAxis.set(0, 0, 1).applyQuaternion(state.camera.quaternion);
        state.camera.quaternion.premultiply(rollQuat.setFromAxisAngle(viewAxis, -kickApplied.roll));
      }
    }
    kickApplied.on = false;
    const lastBreak = breakSignals.breaks.at(-1);
    const calm = !run && eraShift.state.phase === "idle" && useGridStore.getState().escape !== "running";
    const kick = lastBreak && calm ? breakKick(performance.now() / 1000 - lastBreak.at, reducedMotion()) : null;
    if (kick && (kick.offset.some((v) => v !== 0) || kick.roll !== 0)) {
      kickApplied.offset.set(...kick.offset);
      kickApplied.roll = kick.roll;
      kickApplied.on = true;
      state.camera.position.add(kickApplied.offset);
      if (kick.roll !== 0) {
        viewAxis.set(0, 0, 1).applyQuaternion(state.camera.quaternion);
        state.camera.quaternion.premultiply(rollQuat.setFromAxisAngle(viewAxis, kick.roll));
      }
    }
    const kickFov = kick?.fov ?? 0;
    const phase = eraShift.state.phase;
    // 앞으로 가는 연출이 끝난 프레임(끝까지 봤거나 건너뜀): 끝 시선을 정하고, 지금 카메라(영웅 자세)에서 추적 자세로 settle.camera초 보간
    if (lastPhase.current === "forward" && phase === "idle" && focusedId === null && !run) {
      setEndView(eraShift.run);
      const progress = { t: 0 };
      cameraFlight.active = true;
      flight.current = {
        from: { position: state.camera.position.clone(), quaternion: state.camera.quaternion.clone() },
        to: null,
        progress,
        fromFov: (state.camera as PerspectiveCamera).fov,
      };
      tween.current?.kill();
      tween.current = gsap.to(progress, { t: 1, duration: SHIFT.settle.camera, ease: "power2.inOut" });
    }
    lastPhase.current = phase;
    const settling = flight.current?.fromFov;
    if (settling !== undefined && flight.current) {
      setFov(state.camera as PerspectiveCamera, MathUtils.lerp(settling, fovNow, flight.current.progress.t) + kickFov);
    } else if (phase !== "forward" && phase !== "reverse" && useGridStore.getState().escape !== "running") {
      setFov(state.camera as PerspectiveCamera, fovNow + kickFov);
    }
    // 우선순위 -0.5: Player(-1)가 캐릭터를 옮긴 뒤, 화면 DOM(drei <Html>, 우선순위 0)이 자리를 계산하기 전에 실행합니다.
    // 같은 우선순위에서는 먼저 마운트된 쪽이 먼저 실행되므로, 0으로 두면 필드 TV의 DOM 화면이 한 프레임 전의 카메라로 놓여
    // 움직이는 동안 섀시보다 늦게 따라옵니다. 음수 우선순위는 자동 렌더를 끄지 않습니다.
  }, -0.5);

  return null;
}
