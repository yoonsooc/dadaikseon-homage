"use client";

import { useRef, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import type { Group } from "three";
import { CHARACTER } from "@/config/world";
import { eraScene, rescueBlackout, type WorldMode } from "@/lib/eraTower";
import { HALL } from "@/config/hall";
import { outsideHall, rescuePoint } from "@/lib/hall";
import { useGridStore } from "@/lib/store";
import { ORIGINAL_LAYOUT, activeWorld, enterWorld } from "./activeWorld";
import { eraLight, eraOverlay, eraWarmup } from "./eraSignals";
import { playerBody } from "./playerBody";

/** 구출 암전이 시작된 시각(performance.now(), ms). 없으면 null */
const rescue: { since: number | null } = { since: null };

/**
 * 원작 홀을 다시 세울 때 캐릭터가 갇히지 않는지. 홀 벽 밖, 천장 위, 원작 탑 위(미래 탑의 높은 턱에서 돌아온 경우)면 옮깁니다.
 * 탑 위에 남겨 두면 기단을 막는 보이지 않는 원기둥(1.4m) 위에 떠 서게 됩니다.
 */
function needsRescue(): boolean {
  const { x, y, z } = playerBody;
  if (outsideHall(x, z, CHARACTER.radius)) return true;
  if (y > HALL.ceiling - CHARACTER.height) return true;
  return y > 0.05 && Math.hypot(x, z) < ORIGINAL_LAYOUT.base.radius + CHARACTER.radius;
}

/**
 * 시기(진행률)에 맞춰 세계를 바꿉니다: 원작 홀(0 ~ 6)과 미래 세계(7a ~). 보이는 묶음, 걷는 영역·충돌체·C 대상(activeWorld),
 * 조명 세기(eraLight), 전환의 암전(eraOverlay)을 정합니다. 모두 진행률의 함수라 되감기도 그대로 거꾸로 갑니다.
 * 미래에서 홀로 돌아올 때 캐릭터가 홀 밖에 있으면 0.4초 암전하는 동안 가장 가까운 홀 안 바닥으로 옮깁니다(시나리오 3절).
 * 우선순위 -2: 캐릭터 이동(Player, -1)보다 먼저 돌아 같은 프레임의 이동이 새 세계의 영역을 씁니다.
 * hall과 future는 두 세계의 장면이고, 여기서 묶음(group)으로 감싸 보이고 숨깁니다.
 */
export function EraWorld({ hall: hallScene, future: futureScene }: { hall: ReactNode; future: ReactNode }) {
  const hall = useRef<Group>(null);
  const future = useRef<Group>(null);
  const warming = useRef(false);
  useFrame((state) => {
    const store = useGridStore.getState();
    const progress = store.era.progress;
    const scene = eraScene(progress);
    const mode: WorldMode = scene.world;
    eraLight.factor = mode === "hall" ? scene.hallLight : 1;

    // 미리 만들기: 환경맵·모델·화면 그림이 다 오면 두 세계를 함께 보이게 한 채 compileAsync로 모든 재질의 셰이더(파이프라인)를 만듭니다.
    // 불러오기 화면이 덮고 있는 동안이고, 끝날 때까지 불러오기의 마지막 단계(BootFrames)가 기다립니다.
    const { marks } = store.boot;
    if (!eraWarmup.done && !warming.current && marks.models !== undefined && marks.environment !== undefined && marks.screens !== undefined) {
      warming.current = true;
      if (hall.current) hall.current.visible = true;
      if (future.current) future.current.visible = true;
      const renderer = state.gl as unknown as { compileAsync?: (scene: object, camera: object) => Promise<unknown> };
      Promise.resolve(renderer.compileAsync?.(state.scene, state.camera))
        .catch(() => undefined)
        .finally(() => {
          eraWarmup.done = true;
          warming.current = false;
        });
    }
    if (warming.current) return;
    if (hall.current) hall.current.visible = mode === "hall";
    if (future.current) future.current.visible = mode === "future";

    const now = performance.now();
    if (mode !== activeWorld.mode) {
      enterWorld(mode);
      if (mode === "hall" && needsRescue()) {
        const to = rescuePoint(playerBody.x, playerBody.z, CHARACTER);
        Object.assign(playerBody, { x: to.x, y: 0, z: to.z, vx: 0, vy: 0, vz: 0, grounded: true, jumpsUsed: 0 });
        rescue.since = now;
      }
    }
    const rescueShade = rescue.since === null ? 0 : rescueBlackout((now - rescue.since) / 1000);
    if (rescueShade === 0) rescue.since = null;
    const overlay = eraOverlay.element;
    if (overlay) {
      const opacity = Math.max(scene.blackout, rescueShade);
      const text = opacity > 0.001 ? opacity.toFixed(3) : "0";
      if (overlay.style.opacity !== text) overlay.style.opacity = text;
    }
  }, -2);
  return (
    <>
      <group ref={hall}>{hallScene}</group>
      <group ref={future} visible={false}>
        {futureScene}
      </group>
    </>
  );
}
