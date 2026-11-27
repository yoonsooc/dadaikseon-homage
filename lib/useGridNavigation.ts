"use client";

import { useCallback } from "react";
import { breakSignals, escapeSignals } from "@/components/canvas/escapeSignals";
import { FUTURE_START } from "@/lib/eraTower";
import { isBroken } from "@/lib/screens";
import { isTvLocked, useGridStore } from "@/lib/store";
import type { TvUnit } from "@/lib/tvs";

/**
 * 3D의 TV 클릭·C 키와 2D 메뉴가 같은 동작을 하도록 줌인과 되돌아가기를 한곳에 모읍니다.
 * 사이트는 한 장짜리라 주소를 바꾸지 않고 스토어만 고칩니다.
 */
export function useGridNavigation() {
  /** TV를 골라 줌인합니다. */
  const activateTv = useCallback((tv: TvUnit) => {
    const state = useGridStore.getState();
    // 불러오는 동안과 인트로 중에는 클릭·C·빠른 메뉴 어느 길로도 줌인하지 않습니다.
    if (state.stage !== "ready") return;
    // 미래 전환 연출 중에는 받지 않습니다.
    if (state.shift !== "idle" || state.escape === "running") return;
    // 원작 홀 시기에는 미래 세계의 TV(필드 TV, 12단 탑)가 숨겨져 있으므로 어느 길로도 줌인하지 않습니다.
    if (state.era.progress < FUTURE_START) return;
    // NPC가 사용자를 멈춘 뒤 잠긴 동안에는 C·클릭·빠른 메뉴 어느 길로도 줌인하지 않습니다.
    if (isTvLocked(state)) return;
    // 고장 난 TV(깨진 화면)는 클릭·탭·C·빠른 메뉴 어느 길로도 줌인하지 않습니다.
    if (isBroken(state.screens[tv.id])) return;
    // 깨기(X)로 금이 간 탑 화면, 탈출로 무너진 탑의 TV도 마찬가지입니다(Phase 13c).
    if (breakSignals.cracked.has(tv.id) || (escapeSignals.towerDown && tv.kind === "tower")) return;
    state.focus(tv.id);
  }, []);

  /** 한 단계 뒤로: Full(카메라 대체 방식) → 줌인 순으로 풉니다. */
  const stepBack = useCallback(() => {
    const { full, setFull, unfocus } = useGridStore.getState();
    if (full === "pose") setFull("off");
    else unfocus();
  }, []);

  /** 초점을 풀고 걷는 상태로 돌아갑니다. */
  const backToGrid = useCallback(() => {
    useGridStore.getState().unfocus();
  }, []);

  return { activateTv, stepBack, backToGrid };
}
