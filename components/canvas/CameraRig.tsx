import { useEffect, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import gsap from "gsap";
import { INITIAL_MONITORS } from "@/config/monitors";
import { useGridStore } from "@/lib/store";
import {
  focusPose,
  focusView,
  overviewPose,
  overviewPullback,
  OVERVIEW_TARGET,
  type CameraPose,
} from "./focus";

// 개요 모드의 궤도 한계. 군집의 앞쪽 반구 안에서만 돌게 해서 뒤편의 빈 공간으로 넘어가지 않습니다.
// 방위각을 더 넓히면 앞쪽 모니터의 옆면이 화면 한가운데를 검게 가리는 시점이 나옵니다.
const ORBIT_LIMITS = {
  minAzimuthAngle: -0.6,
  maxAzimuthAngle: 0.85,
  minPolarAngle: 1.05,
  maxPolarAngle: 2.0,
  minDistance: 2.6,
} as const;
const ORBIT_MAX_DISTANCE = 6;

interface Flight {
  from: CameraPose;
  to: CameraPose;
  progress: { t: number };
}

/**
 * 개요 모드에서는 감쇠가 걸린 OrbitControls가 카메라를 맡고,
 * 초점이 바뀌면 GSAP으로 현재 자세에서 목표 자세까지 보간합니다.
 */
export function CameraRig() {
  const camera = useThree((state) => state.camera);
  const size = useThree((state) => state.size);
  const focusedId = useGridStore((state) => state.focusedId);
  const postOpen = useGridStore((state) => state.postOpen);
  const flight = useRef<Flight | null>(null);
  const [orbiting, setOrbiting] = useState(focusedId === null);
  /** 마지막으로 향한 목적지. 같은 목적지면 다시 비행하지 않습니다. */
  const destination = useRef<string | null>(null);
  const tween = useRef<gsap.core.Tween | null>(null);

  const pullback = overviewPullback(size);

  useEffect(() => {
    const monitor = INITIAL_MONITORS.find((item) => item.id === focusedId);
    const view = focusView(size, postOpen);
    // 개요의 목적지는 화면 비율에 따른 거리뿐이라, 창 크기만 바뀌어서는 방문자가 돌려 둔 시점을 건드리지 않습니다.
    const key = monitor
      ? `${monitor.id}:${view.width}x${view.height}:${view.panelWidth}`
      : `overview:${pullback}`;
    if (key === destination.current) return;
    const firstMount = destination.current === null;
    destination.current = key;

    const progress = { t: 0 };
    flight.current = {
      from: { position: camera.position.clone(), quaternion: camera.quaternion.clone() },
      to: monitor ? focusPose(monitor, view) : overviewPose(size),
      progress,
    };
    // 첫 화면의 개요 자세는 날아가지 않고 바로 잡습니다. 동작 줄이기 설정에서도 비행을 생략합니다.
    const instant =
      (firstMount && !monitor) || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    tween.current?.kill();
    tween.current = gsap.to(progress, {
      t: 1,
      duration: instant ? 0 : 1.15,
      ease: "power3.inOut",
      onStart: () => setOrbiting(false),
      onComplete: () => {
        // 개요 프리셋에 도착하면 그 자세가 곧 OrbitControls의 시작 자세이므로 튀지 않고 이어집니다.
        setOrbiting(monitor === undefined);
        // 플레이어(iframe)는 카메라가 도착한 뒤에 켭니다. 비행 중에 불러오면 그 부하로 카메라가 끊깁니다.
        if (monitor) useGridStore.getState().activate(monitor.id);
      },
    });
  }, [camera, focusedId, postOpen, pullback, size]);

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
  useFrame((state) => {
    const current = flight.current;
    if (!current) return;
    state.camera.position.lerpVectors(current.from.position, current.to.position, current.progress.t);
    state.camera.quaternion.slerpQuaternions(current.from.quaternion, current.to.quaternion, current.progress.t);
    // 커서는 가만히 있어도 카메라가 움직이면 그 아래 물체가 바뀌므로 호버 판정을 다시 돌립니다.
    state.events.update?.();
    if (current.progress.t >= 1) flight.current = null;
  });

  return (
    <OrbitControls
      enabled={orbiting}
      target={OVERVIEW_TARGET}
      enablePan={false}
      enableDamping
      dampingFactor={0.07}
      rotateSpeed={0.55}
      zoomSpeed={0.6}
      {...ORBIT_LIMITS}
      maxDistance={ORBIT_MAX_DISTANCE * pullback}
    />
  );
}
