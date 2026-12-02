// 오른쪽 시기 진행 표시(레일)의 지금 자리와 스크롤 안내. DOM·React에 기대지 않는 순수 함수라 node --test로 검증합니다.
// 레일을 그리고 안내를 켜고 끄는 쪽은 components/ui/EraScroll.tsx입니다.

import type { EraSegmentId } from "../config/era.ts";
import { activeMarker, trackPosition, type eraMarkers } from "./era.ts";

type Markers = ReturnType<typeof eraMarkers>;

/** 레일 위의 지금 자리 */
export interface RailState {
  /** 지금 자리 표식의 자리(0 = 위, 1 = 아래). 눈금에서만이 아니라 진행률을 따라 이어서 움직입니다(lib/era의 trackPosition). */
  position: number;
  /** 켜 둘 눈금(지금 시기). 첫 눈금보다 앞이면 null */
  active: EraSegmentId | null;
  /** 지나온 눈금(지금 눈금 포함). 레일에서 지나온 쪽 색으로 칠합니다. */
  passed: EraSegmentId[];
}

export function railState(progress: number, markers: Markers): RailState {
  const position = trackPosition(progress, markers);
  const active = activeMarker(Number.isFinite(progress) ? progress : 0, markers);
  const index = active === null ? -1 : markers.findIndex((marker) => marker.id === active);
  return { position, active, passed: markers.slice(0, index + 1).map((marker) => marker.id) };
}

/** 스크롤 안내의 값. 숫자는 직접 보고 고른 추정값입니다. */
export const SCROLL_HINT = {
  /**
   * "조금 스크롤했다"로 보는 진행률 차이. 스크롤 길이가 화면 16개분(ERA_SCROLL_SCREENS)이라 0.015는 화면 약 4분의 1입니다.
   * 휠 한 칸(약 100px)은 900px 화면에서 약 0.007이라 두세 칸이면 넘습니다.
   */
  moveThreshold: 0.015,
  /** 스크롤 없이 이만큼(초) 지나면 안내를 다시 보입니다. */
  idleSeconds: 20,
} as const;

export type ScrollHintTuning = { readonly [K in keyof typeof SCROLL_HINT]: number };

export interface ScrollHintState {
  /** 마지막으로 스크롤했다고 본 진행률. 여기서 moveThreshold 넘게 움직이면 스크롤한 것입니다. */
  anchor: number;
  /** 스크롤 없이 지난 시간(s). 막혀 있는 동안은 세지 않습니다. */
  quiet: number;
  /** 이 방문자가 스크롤해서 시기를 바꿔 본 적이 있는지(localStorage에 기억) */
  learned: boolean;
  /** 지금 안내를 보이는지 */
  shown: boolean;
}

export interface ScrollHintInput {
  /** 스크롤 위치의 진행률(era.target) */
  progress: number;
  /** 지난 단계부터의 시간(s) */
  dt: number;
  /** 안내를 띄우면 안 되는 때: 불러오기·인트로, 줌인·Full, 미래 전환·탈출 연출, 마지막 구간(더 내려갈 곳이 없음) */
  blocked: boolean;
}

export function initialScrollHint(progress: number, learned: boolean): ScrollHintState {
  return { anchor: progress, quiet: 0, learned, shown: false };
}

/**
 * 안내 상태를 한 걸음 옮깁니다.
 * - 처음 온 방문자(learned가 false)에게는 막히지 않으면 바로 보입니다.
 * - anchor에서 moveThreshold 넘게 스크롤하면 숨기고 learned를 켭니다(바깥에서 localStorage에 적음).
 * - 스크롤 없이 idleSeconds가 지나면 다시 보입니다(learned와 상관없이). 다시 조금 스크롤하면 숨습니다.
 * - 막혀 있는 동안은 숨기고 시간을 0으로 두며, anchor를 지금 자리로 옮깁니다(잠긴 동안의 자리 옮김(연출 뒤 정착 등)은 스크롤로 치지 않음).
 */
export function stepScrollHint(
  state: ScrollHintState,
  input: ScrollHintInput,
  tuning: ScrollHintTuning = SCROLL_HINT,
): ScrollHintState {
  const progress = Number.isFinite(input.progress) ? input.progress : state.anchor;
  if (input.blocked) return { anchor: progress, quiet: 0, learned: state.learned, shown: false };
  if (Math.abs(progress - state.anchor) >= tuning.moveThreshold) return { anchor: progress, quiet: 0, learned: true, shown: false };
  const quiet = state.quiet + Math.max(0, Number.isFinite(input.dt) ? input.dt : 0);
  return { anchor: state.anchor, quiet, learned: state.learned, shown: !state.learned || quiet >= tuning.idleSeconds };
}

type StorageLike = Pick<Storage, "getItem" | "setItem">;

export const SCROLL_HINT_STORAGE_KEY = "grid-system:scroll-hint";

/** 이 방문자가 스크롤해 본 적이 있는지. 저장소가 막혀 있으면 false(처음 온 것으로 봄)입니다. */
export function readScrollLearned(storage: () => StorageLike | null | undefined): boolean {
  try {
    return storage()?.getItem(SCROLL_HINT_STORAGE_KEY) === "learned";
  } catch {
    return false;
  }
}

export function writeScrollLearned(storage: () => StorageLike | null | undefined): boolean {
  try {
    const target = storage();
    if (!target) return false;
    target.setItem(SCROLL_HINT_STORAGE_KEY, "learned");
    return true;
  } catch {
    return false;
  }
}

export type EraHoldTuning = { readonly startSpeed: number; readonly maxSpeed: number; readonly rampSeconds: number };

/**
 * ▲▼ 단추를 held초 누르고 있을 때의 스크롤 빠르기(화면 높이/초). startSpeed에서 시작해 rampSeconds 동안 고르게 늘어 maxSpeed에 머뭅니다.
 * 값은 config/era의 ERA_HOLD이고, 화면 높이를 곱해 px/s로 쓰는 쪽은 components/ui/EraScroll.tsx입니다.
 */
export function holdScrollSpeed(held: number, tuning: EraHoldTuning): number {
  const t = Number.isFinite(held) ? Math.max(0, held) : 0;
  const k = tuning.rampSeconds > 0 ? Math.min(1, t / tuning.rampSeconds) : 1;
  return tuning.startSpeed + (tuning.maxSpeed - tuning.startSpeed) * k;
}
