// 2022 → 미래 전환 연출의 상태 기계. DOM·three.js에 기대지 않는 순수 함수라 node --test로 검증합니다. 값은 config/transition.ts의 SHIFT.
//
// 흐름:
// 1. 스크롤 따라가기(components/ui/EraScroll)가 낸 다음 shown을 gateShown에 넣습니다. shown이 경계(7a의 시작)를 넘는 프레임이면
//    연출이 시작되고(앞으로 forward, 뒤로 reverse, 동작 줄이기면 fade-*), shown은 경계 바로 앞(holdBefore)에 붙잡힙니다.
// 2. 연출이 도는 동안 스크롤과 조작이 잠기고, 장면은 stepShift로 시간을 셉니다. 세계의 모습은 shiftAmount(A, 0 홀 ~ 1 미래)만의 함수입니다.
// 3. 끝나면(또는 건너뛰기) idle로 돌아갑니다. 앞으로 끝났으면 스크롤을 7a의 시작(settle)에 옮기고, 뒤로 끝났으면 붙잡았던 자리에서
//    다시 target을 따라갑니다. idle에서 세계의 모습은 진행률만의 함수라(경계 앞 홀, 뒤 미래) 되감기가 정확합니다.
// 큰 점프(맨 위 → 맨 끝)도 shown은 경계를 한 번만 넘으므로 연출은 한 번 돌고, 끝나면 7a의 시작에 섭니다.

import type { EraSegmentId } from "../config/era.ts";
import { SHIFT } from "../config/transition.ts";
import { eraCrossings } from "./era.ts";
import { FUTURE_START } from "./eraTower.ts";

export type ShiftPhase = "idle" | "forward" | "reverse" | "fade-forward" | "fade-reverse";

export interface ShiftState {
  phase: ShiftPhase;
  /** 시작부터 지난 시간(s) */
  elapsed: number;
}

export const SHIFT_IDLE: ShiftState = { phase: "idle", elapsed: 0 };
/** 연출 중 붙잡아 두는 shown(경계 바로 앞, 홀 쪽) */
export const SHIFT_HOLD = FUTURE_START - SHIFT.holdBefore;
/** 앞으로 끝난 뒤 옮겨 놓는 진행률(7a의 시작) */
export const SHIFT_SETTLE = FUTURE_START + SHIFT.settleAfter;

/** 그 단계의 길이(s). idle은 0 */
export function shiftDuration(phase: ShiftPhase): number {
  switch (phase) {
    case "forward":
      return SHIFT.forwardSeconds;
    case "reverse":
      return SHIFT.reverseSeconds;
    case "fade-forward":
    case "fade-reverse":
      return SHIFT.fadeSeconds;
    default:
      return 0;
  }
}

export const isForward = (phase: ShiftPhase) => phase === "forward" || phase === "fade-forward";

/**
 * 따라가기가 낸 다음 shown(next)을 연출 문지기에 통과시킵니다. prev는 지금 shown입니다.
 * - 연출이 도는 동안: shown은 붙잡힌 자리(SHIFT_HOLD) 그대로
 * - prev → next가 경계를 앞으로 넘으면 forward(동작 줄이기면 fade-forward), 뒤로 넘으면 reverse(fade-reverse)를 시작하고 shown을 붙잡음
 * - 아니면 next 그대로
 */
export function gateShown(prev: number, next: number, phase: ShiftPhase, reduced: boolean): { shown: number; start: ShiftPhase | null } {
  if (phase !== "idle") return { shown: SHIFT_HOLD, start: null };
  const crossing = eraCrossings(prev, next).find((c) => Math.abs(c.at - FUTURE_START) < 1e-12);
  if (!crossing) return { shown: next, start: null };
  const forward = crossing.direction === 1;
  const start: ShiftPhase = forward ? (reduced ? "fade-forward" : "forward") : reduced ? "fade-reverse" : "reverse";
  return { shown: SHIFT_HOLD, start };
}

/** 시작한 상태 */
export function beginShift(phase: ShiftPhase): ShiftState {
  return { phase, elapsed: 0 };
}

/** dt초 뒤. 끝나면 finished가 참이고 상태는 idle입니다. */
export function stepShift(state: ShiftState, dt: number): { state: ShiftState; finished: boolean } {
  if (state.phase === "idle") return { state, finished: false };
  const elapsed = state.elapsed + Math.max(0, dt);
  if (elapsed >= shiftDuration(state.phase)) return { state: SHIFT_IDLE, finished: true };
  return { state: { phase: state.phase, elapsed }, finished: false };
}

/** 건너뛰기: 바로 끝(idle). 끝 상태는 끝까지 돌았을 때와 같습니다. */
export function skipShift(state: ShiftState): { state: ShiftState; finished: boolean } {
  return { state: SHIFT_IDLE, finished: state.phase !== "idle" };
}

/** 끝난 뒤 스크롤을 옮겨 놓을 진행률. 앞으로 끝났으면 7a의 시작, 뒤로 끝났으면 null(붙잡은 자리에서 다시 따라감) */
export function settleAfter(phase: ShiftPhase): number | null {
  return isForward(phase) ? SHIFT_SETTLE : null;
}

/** 단계 안의 진행(0~1) */
export function shiftProgress(state: ShiftState): number {
  const duration = shiftDuration(state.phase);
  return duration > 0 ? Math.min(1, Math.max(0, state.elapsed / duration)) : 0;
}

/**
 * 세계의 모습 A(0 원작 홀 ~ 1 미래). 연출이 없으면 진행률만의 함수(경계 앞 0, 뒤 1)이고,
 * 앞으로 가는 연출은 0 → 1, 되감기는 1 → 0, 동작 줄이기의 전환은 화면이 가장 어두운 가운데에서 한 번에 바뀝니다.
 */
export function shiftAmount(state: ShiftState, progress: number): number {
  const p = shiftProgress(state);
  switch (state.phase) {
    case "forward":
      return p;
    case "reverse":
      return 1 - p;
    case "fade-forward":
      return p < 0.5 ? 0 : 1;
    case "fade-reverse":
      return p < 0.5 ? 1 : 0;
    default:
      return progress >= FUTURE_START ? 1 : 0;
  }
}

/** 동작 줄이기 전환의 암전(0~1): 가운데에서 1인 삼각형. 다른 단계는 0 */
export function shiftShade(state: ShiftState): number {
  if (state.phase !== "fade-forward" && state.phase !== "fade-reverse") return 0;
  return Math.max(0, 1 - Math.abs(shiftProgress(state) - 0.5) / 0.5);
}

/** 흰 번쩍임(0~1): 연출(앞·뒤) 중 A가 flash 구간에 있을 때. 동작 줄이기와 idle은 0 */
export function shiftFlash(state: ShiftState, a: number): number {
  if (state.phase !== "forward" && state.phase !== "reverse") return 0;
  const { start, peak, end } = SHIFT.flash;
  if (a <= start || a >= end) return 0;
  return a < peak ? (a - start) / (peak - start) : (end - a) / (end - peak);
}

/**
 * 연출 중의 자막: undefined면 덮어쓰지 않음(idle, 따라가기의 자막 그대로), null이면 비움, 아니면 그 구간의 자막.
 * 앞으로 갈 때는 처음에 비우고 A가 captionAt을 넘으면 7a 자막을 띄웁니다. 되감기는 비웁니다.
 */
export function shiftCaption(state: ShiftState): EraSegmentId | null | undefined {
  switch (state.phase) {
    case "forward":
      return shiftProgress(state) >= SHIFT.captionAt ? "7a" : null;
    case "fade-forward":
      return shiftProgress(state) >= 0.5 ? "7a" : null;
    case "reverse":
    case "fade-reverse":
      return null;
    default:
      return undefined;
  }
}

/** 이 단계에서 스크롤과 조작을 잠그는지 */
export const shiftLocks = (phase: ShiftPhase) => phase !== "idle";
