import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import gsap from "gsap";
import { MathUtils, Matrix4, Quaternion, Vector3 } from "three";
import { FOLLOW_CAMERA } from "@/config/world";
import { aimRise, dragView, followOffset } from "@/lib/camera";
import { clearFraction } from "@/lib/character";
import { useGridStore } from "@/lib/store";
import { findTv } from "@/lib/tvs";
import { WORLD_COLLIDERS } from "./field";
import { focusPose, focusView, followPullback, fullPose, type CameraPose } from "./focus";
import { cameraFlight, followView, playerBody } from "./playerBody";

interface Flight {
  from: CameraPose;
  /** 도착 자세. null이면 추적 자세로 돌아가는 비행이고, 캐릭터가 움직일 수 있어 매 프레임 다시 구합니다. */
  to: CameraPose | null;
  progress: { t: number };
}

const WORLD_UP = new Vector3(0, 1, 0);
/** 시야가 막혀도 카메라가 시선 목표에 이보다 가까이 붙지는 않습니다(설정 거리 대비 비율). */
const MIN_CLEAR = 0.3;

const lookTarget = new Vector3();
const aimTarget = new Vector3();
const desired = new Vector3();
const lookMatrix = new Matrix4();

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
  const postOpen = useGridStore((state) => state.postOpen);
  // Fullscreen API를 쓸 수 없는 환경의 Full 모드는 카메라가 화면에 바짝 다가가는 것으로 대신합니다.
  const closeUp = useGridStore((state) => state.full === "pose");
  const flight = useRef<Flight | null>(null);
  /** 마지막으로 향한 목적지. 같은 목적지면 다시 비행하지 않습니다. */
  const destination = useRef<string | null>(null);
  const tween = useRef<gsap.core.Tween | null>(null);
  /** 캐릭터를 감쇠로 따라가는 기준점. 카메라는 이 점을 중심으로 돕니다. */
  const anchor = useRef(new Vector3(playerBody.x, playerBody.y, playerBody.z));
  const clear = useRef(1);
  const follow = useRef<CameraPose>({ position: new Vector3(), quaternion: new Quaternion() });

  const pullback = followPullback(size);

  // 드래그로 시점을 돌립니다. 줌인한 동안에는 화면 조작과 겹치지 않게 받지 않습니다.
  useEffect(() => {
    if (!surface) return;
    let pointer: number | null = null;
    let lastX = 0;
    let lastY = 0;

    function onDown(event: PointerEvent) {
      if (event.button !== 0 || useGridStore.getState().focusedId !== null) return;
      // 시점을 잡은 손가락이 있으면 그 손가락만 따라갑니다(둘째 손가락이 장면에 닿아도 시점이 튀지 않습니다).
      // 터치 조작의 조이스틱과 버튼은 다른 요소라 여기로 오지 않고, 포인터 id도 달라서
      // 한 손가락으로 조이스틱을 미는 동안 다른 손가락으로 시점을 돌릴 수 있습니다.
      if (pointer !== null && pointer !== event.pointerId) return;
      pointer = event.pointerId;
      lastX = event.clientX;
      lastY = event.clientY;
    }
    function onMove(event: PointerEvent) {
      if (event.pointerId !== pointer) return;
      Object.assign(followView, dragView(followView, event.clientX - lastX, event.clientY - lastY));
      lastX = event.clientX;
      lastY = event.clientY;
    }
    function onUp(event: PointerEvent) {
      if (event.pointerId === pointer) pointer = null;
    }

    surface.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      surface.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [surface]);

  useEffect(() => {
    const tv = findTv(focusedId);
    const view = focusView(size, postOpen);
    // 추적 자세는 매 프레임 구하므로, 창 크기만 바뀌어서는 추적 중에 다시 비행하지 않습니다.
    const key = tv
      ? `${tv.id}:${closeUp ? "full" : "zoom"}:${view.width}x${view.height}:${view.panelWidth}`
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
  }, [camera, closeUp, focusedId, postOpen, size]);

  // 진행 중인 비행은 목적지가 바뀔 때만 교체하고(위), 컴포넌트가 사라질 때 정리합니다.
  // 창 크기만 바뀐 재실행에서 비행을 끊지 않기 위해 위 effect의 정리 함수로 두지 않았습니다.
  useEffect(
    () => () => {
      tween.current?.kill();
      destination.current = null;
    },
    [],
  );

  // GSAP은 진행률(t)만 움직이고, 실제 카메라 갱신은 렌더 루프에서 합니다.
  useFrame((state, delta) => {
    // 추적 자세: 기준점(캐릭터 머리 위)을 중심으로 시점 방향의 반대쪽으로 물러납니다. 시점의 높낮이(pitch)에 따라
    // 기준점보다 위에서 내려다보거나 아래에서 올려다보고, 바닥 아래로는 내려가지 않습니다(lib/camera의 followOffset).
    // 카메라가 가장 낮은 자리에 닿은 뒤로는 자리는 그대로 두고 겨누는 방향만 더 올립니다(aimRise). 높은 타워를 올려다보는 구간입니다.
    const center = anchor.current;
    center.x = MathUtils.damp(center.x, playerBody.x, FOLLOW_CAMERA.positionResponse, delta);
    center.z = MathUtils.damp(center.z, playerBody.z, FOLLOW_CAMERA.positionResponse, delta);
    center.y = MathUtils.damp(center.y, playerBody.y, FOLLOW_CAMERA.heightResponse, delta);
    lookTarget.set(center.x, center.y + FOLLOW_CAMERA.lookHeight, center.z);
    const offset = followOffset(followView.pitch, FOLLOW_CAMERA.distance * pullback, lookTarget.y);
    desired.set(
      lookTarget.x - Math.sin(followView.yaw) * offset.back,
      lookTarget.y + offset.up,
      lookTarget.z - Math.cos(followView.yaw) * offset.back,
    );
    // 캐릭터와 카메라 사이에 TV나 타워가 끼면 그 앞까지만 물러납니다. 막히면 바로 당기고, 풀리면 천천히 돌아갑니다.
    const open = Math.max(MIN_CLEAR, clearFraction(lookTarget, desired, WORLD_COLLIDERS));
    clear.current = open < clear.current ? open : MathUtils.damp(clear.current, open, 4, delta);
    const pose = follow.current;
    pose.position.lerpVectors(lookTarget, desired, clear.current);
    // 겨누는 곳은 기준점보다 위입니다. 캐릭터가 화면 아래쪽에 놓이고 그 위로 먼 곳(타워)이 보입니다.
    // 시야가 막혀 카메라가 당겨질수록 기준점 쪽으로 내려, 가까이에서도 캐릭터가 화면에 남게 합니다.
    const openness = (clear.current - MIN_CLEAR) / (1 - MIN_CLEAR);
    const aimHeight = MathUtils.lerp(FOLLOW_CAMERA.lookHeight, FOLLOW_CAMERA.aimHeight, openness);
    aimTarget.set(center.x, center.y + aimHeight, center.z);
    const reach = Math.hypot(aimTarget.x - pose.position.x, aimTarget.z - pose.position.z);
    aimTarget.y = pose.position.y + aimRise(followView.pitch, aimTarget.y - pose.position.y, reach);
    pose.quaternion.setFromRotationMatrix(lookMatrix.lookAt(pose.position, aimTarget, WORLD_UP));

    const current = flight.current;
    if (current) {
      const to = current.to ?? pose;
      state.camera.position.lerpVectors(current.from.position, to.position, current.progress.t);
      state.camera.quaternion.slerpQuaternions(current.from.quaternion, to.quaternion, current.progress.t);
      // 커서는 가만히 있어도 카메라가 움직이면 그 아래 물체가 바뀌므로 호버 판정을 다시 돌립니다.
      state.events.update?.();
      if (current.progress.t >= 1) {
        flight.current = null;
        cameraFlight.active = false;
      }
    } else if (focusedId === null) {
      state.camera.position.copy(pose.position);
      state.camera.quaternion.copy(pose.quaternion);
    }
    // 우선순위 -0.5: Player(-1)가 캐릭터를 옮긴 뒤, 화면 DOM(drei <Html>, 우선순위 0)이 자리를 계산하기 전에 실행합니다.
    // 같은 우선순위에서는 먼저 마운트된 쪽이 먼저 실행되므로, 0으로 두면 필드 TV의 DOM 화면이 한 프레임 전의 카메라로 놓여
    // 움직이는 동안 섀시보다 늦게 따라옵니다. 음수 우선순위는 자동 렌더를 끄지 않습니다.
  }, -0.5);

  return null;
}
