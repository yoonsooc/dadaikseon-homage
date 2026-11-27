"use client";

import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Color, type Group, type Mesh, type MeshStandardMaterial } from "three";
import { TOWER } from "@/config/tower";
import { antennaYaw, beaconLevel, leverAngle, signalLevel } from "@/lib/panels";
import { useGridStore } from "@/lib/store";
import { TOWER_FLIGHTS } from "@/lib/tvs";
import { CHASSIS } from "./crtGeometry";
import { breakSignals } from "./escapeSignals";
import { loadAntennaModel, type AntennaModel } from "./models";

// 꼭대기의 안테나(Phase 13d, 첨탑을 바꿈). 원본 10m를 TOWER.antenna.scale(0.8)배로 세운 8m이고, 차단기(CutBox, 모델의 +Z)가 마지막 계단이
// 올라서는 방위를 봅니다. 드로 콜 넷: 합친 몸, 레버, 신호등(초록), 비컨(빨강, 옛 전구를 대신하는 꼭대기 불).
// - 차단기 앞에서 X를 길게 누르는 동안(스토어 breakable === "antenna") 레버가 게이지만큼 내려가고 신호등이 흐려지며, 끊으면(escape가 idle이 아님)
//   레버가 다 내려간 채 신호등이 꺼집니다. 7b 앞으로 되감아 escape가 idle로 돌아오면 다시 올라오고 켜집니다(lib/panels의 leverAngle·signalLevel).
// - 비컨은 0.5Hz로 천천히 오르내립니다(동작 줄이기면 켜진 채, lib/panels의 beaconLevel).
// - 밤에도 붉은·흰 띠가 읽히게 baseColor를 발광 맵으로 조금(nightGlow) 섞습니다. 내장 MeshStandardMaterial만 써서 두 렌더러에서 같습니다.
// 탑 위의 것(TvTower)과 탈출 때 쓰러지는 것(Escape)이 같은 지오메트리·재질을 씁니다(재질의 발광 값은 둘이 같은 상태라 함께 씀).

/** 차단기가 보는 방위(y 회전) */
export const ANTENNA_YAW = antennaYaw(TOWER_FLIGHTS);

let shared: AntennaModel | null = null;

/** 안테나 모델(불러오기의 models 단계에서 OriginalTower가 받기 시작하고, 여기서는 같은 약속을 기다림) */
export function useAntennaModel(): AntennaModel | null {
  const gl = useThree((state) => state.gl);
  const [model, setModel] = useState<AntennaModel | null>(shared);
  useEffect(() => {
    if (model) return;
    let alive = true;
    loadAntennaModel(gl)
      .then((loaded) => {
        if (!shared) {
          shared = loaded;
          const body = loaded.materials.body;
          // 밤의 미래 장면에서 띠가 묻히지 않게: baseColor를 발광으로 조금
          body.emissiveMap = body.map;
          body.emissive = new Color(1, 1, 1);
          body.emissiveIntensity = TOWER.antenna.nightGlow;
          body.needsUpdate = true;
        }
        if (alive) setModel(shared);
      })
      .catch((error: unknown) => console.error("[tower] 안테나 모델을 불러오지 못했습니다", error));
    return () => {
      alive = false;
    };
  }, [gl, model]);
  return model;
}

const { scale, height } = TOWER.antenna;

/** 모델이 오기 전(또는 못 받았을 때)의 자리 표시: 옛 첨탑처럼 검은 원뿔(8m) */
function Fallback() {
  return (
    <mesh position-y={height / 2} raycast={() => null}>
      <cylinderGeometry args={[0.09, TOWER.antenna.radius * 0.6, height, 16]} />
      <meshStandardMaterial {...CHASSIS} />
    </mesh>
  );
}

/**
 * 안테나 한 대. 부모(groupRef 또는 감싸는 group)가 밑판의 자리(맨 위 턱)와 기울기를 정하고, 여기서는 방위·배율·레버·불을 씁니다.
 * forceCut이면 늘 끊긴 모습(탈출 때 쓰러지는 안테나).
 */
export function AntennaMast({ forceCut = false, groupRef }: { forceCut?: boolean; groupRef?: RefObject<Group | null> }) {
  const model = useAntennaModel();
  const lever = useRef<Group>(null);
  const signal = useRef<Mesh>(null);
  const beacon = useRef<Mesh>(null);
  const reduced = useMemo(() => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches, []);

  useFrame((state) => {
    if (!model) return;
    const store = useGridStore.getState();
    const cut = forceCut || store.escape !== "idle";
    const gauge = store.breakable === "antenna" ? breakSignals.hold.value : 0;
    if (lever.current) lever.current.rotation.x = leverAngle(gauge, cut, TOWER.antenna.leverDrop);
    // 재질은 두 대가 함께 쓰므로 탑 위의 것만 씁니다(탈출 중에는 그쪽도 escape가 idle이 아니라 끊긴 값)
    if (forceCut) return;
    const signalMaterial = signal.current?.material as MeshStandardMaterial | undefined;
    if (signalMaterial) signalMaterial.emissiveIntensity = TOWER.antenna.signal * signalLevel(gauge, cut);
    const beaconMaterial = beacon.current?.material as MeshStandardMaterial | undefined;
    if (beaconMaterial) beaconMaterial.emissiveIntensity = beaconLevel(state.clock.elapsedTime, reduced, TOWER.antenna.beacon);
  });

  return (
    <group ref={groupRef}>
      {model ? (
        <group rotation-y={ANTENNA_YAW} scale={scale}>
          <mesh geometry={model.body} material={model.materials.body} raycast={() => null} dispose={null} />
          <group ref={lever} position={model.leverPivot}>
            <mesh geometry={model.lever} material={model.materials.body} raycast={() => null} dispose={null} />
          </group>
          <mesh ref={signal} geometry={model.signal} material={model.materials.signal} raycast={() => null} dispose={null} />
          <mesh ref={beacon} geometry={model.beacon} material={model.materials.beacon} raycast={() => null} dispose={null} />
        </group>
      ) : (
        <Fallback />
      )}
    </group>
  );
}
