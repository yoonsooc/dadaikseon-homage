// 시기(진행률)에 따른 원작 탑과 홀의 모습. 모두 진행률 하나의 함수라(지나온 길과 무관) 스크롤을 되감으면 정확히 거꾸로 돌아갑니다.
// three.js·DOM에 기대지 않는 순수 계산이라 node --test로 검증합니다. 구간은 config/era.ts, 홀 조명·전환은 config/hall.ts.
//
// 구간별 모습(「다다익선 오마주 시나리오」 2절):
// 0  프롤로그: 어두운 홀, 탑은 꺼진 실루엣(검은 본체)
// 1  1988 점등: 맨 아래 줄부터 한 줄씩 켜지고, 끝 무렵 꼭대기 빨간 전구가 켜짐
// 2  노후: 위쪽부터 고장이 늘어남(먼저 지지직, 더 나빠지면 꺼짐)
// 3  2003: 아래에서 위로 물결치듯 본체가 은색으로 바뀌고, 바뀐 TV는 다시 켜짐
// 4  2018: 다시 위쪽부터 고장 → 위에서부터 차례로 모두 꺼짐, 홀 조명이 어두워짐
// 5a~5d 복원: 지금은 2018의 꺼진 모습을 그대로 둡니다(비계·장막·LCD 교체는 Phase 12)
// 6  2022 재점등: 은색 탑이 맨 아래 줄부터 다시 켜지고 전구가 켜짐
// 7a~ 미래: 지금의 12단 세계로 바뀜(홀과 원작 탑은 숨김). 경계 앞뒤로 짧게 암전

import { ERA_SWITCH, HALL_LIGHT } from "../config/hall.ts";
import { eraAt, eraSpans } from "./era.ts";

/** 화면 상태: 켜짐(채널), 지지직, 꺼짐 */
export type ScreenMode = "on" | "static" | "off";

export interface UnitEra {
  screen: ScreenMode;
  /** 본체가 은색(2003 교체 뒤)인지 */
  silver: boolean;
}

/** TV 한 대의 시기 판정에 쓰는 값(lib/originalTower의 TowerUnit에서 옵니다) */
export interface UnitKey {
  /** 아래부터의 줄 번호를 0~1로(맨 아래 0, 맨 위 1) */
  rowFrac: number;
  /** 높이를 0~1로(바닥 0, 탑 꼭대기 1) */
  level: number;
  /** TV마다의 고정 난수 0~1 */
  noise: number;
}

export type WorldMode = "hall" | "future";

export interface EraScene {
  world: WorldMode;
  /** 홀 조명의 세기(HALL_LIGHT 기준, 1이 밝은 홀) */
  hallLight: number;
  /** 꼭대기 빨간 전구가 켜졌는지 */
  bulb: boolean;
  /** 원작 → 미래 전환의 암전(0~1, 경계에서 1) */
  blackout: number;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** 미래 세계가 시작하는 진행률(구간 7a의 시작) */
export const FUTURE_START = eraSpans().find((span) => span.id === "7a")!.start;

/** 점등·재점등: 구간 안의 진행 l에서 켜진 줄. l 0.1에 맨 아래 줄, 0.85에 맨 위 줄이 켜집니다. */
export function litByRows(l: number, rowFrac: number): boolean {
  return rowFrac <= (l - 0.1) / 0.75;
}

/** 전구: 점등이 끝난 뒤(구간 안의 진행 0.9)에 켜집니다. */
const BULB_AT = 0.9;

/**
 * 노후·고장의 정도 f(0~1)에서 TV 한 대의 화면. 위쪽(level)일수록, 그리고 TV마다의 난수(noise)가 클수록 먼저 고장 납니다.
 * 고장 점수 s = 0.7 × level + 0.3 × noise가 1 − 0.6f를 넘으면 지지직, 거기서 0.15를 더 넘으면 꺼짐.
 * f = 1이면 위쪽 절반 남짓이 고장(대부분 꺼짐)이고 아래쪽 줄은 켜져 있습니다.
 */
export function agedScreen(f: number, key: UnitKey): ScreenMode {
  const score = 0.7 * key.level + 0.3 * key.noise;
  const threshold = 1 - 0.6 * clamp01(f);
  if (score > threshold + 0.15) return "off";
  if (score > threshold) return "static";
  return "on";
}

/** 2003의 은색 물결: 구간 안의 진행 l에서 아래부터 바뀐 줄. l 0.8에 맨 위 줄까지 바뀝니다. */
export function silverByWave(l: number, rowFrac: number): boolean {
  return rowFrac < l / 0.8 || l >= 0.8;
}

/** 진행률 progress에서 TV 한 대의 모습 */
export function unitAt(progress: number, key: UnitKey): UnitEra {
  const { id, local: l } = eraAt(progress);
  switch (id) {
    case "0":
      return { screen: "off", silver: false };
    case "1":
      return { screen: litByRows(l, key.rowFrac) ? "on" : "off", silver: false };
    case "2":
      return { screen: agedScreen(l, key), silver: false };
    case "3": {
      // 바뀐 TV는 새 TV라 켜져 있고, 아직 안 바뀐 TV는 노후가 끝난 모습 그대로입니다.
      const silver = silverByWave(l, key.rowFrac);
      return { screen: silver ? "on" : agedScreen(1, key), silver };
    }
    case "4": {
      // 0 ~ 0.6: 위쪽부터 다시 고장. 0.6 ~ 0.85: 위에서 아래로 차례로 꺼짐. 0.85 ~: 모두 꺼짐.
      if (l >= 0.85) return { screen: "off", silver: true };
      const aged = agedScreen(Math.min(1, l / 0.6) * 0.8, key);
      const sweep = l >= 0.6 && key.rowFrac >= 1 - (l - 0.6) / 0.25;
      return { screen: sweep ? "off" : aged, silver: true };
    }
    case "5a":
    case "5b":
    case "5c":
    case "5d":
      return { screen: "off", silver: true };
    case "6":
      return { screen: litByRows(l, key.rowFrac) ? "on" : "off", silver: true };
    default:
      // 미래(7a~)에서는 원작 탑을 그리지 않지만, 판정은 재점등이 끝난 모습으로 둡니다.
      return { screen: "on", silver: true };
  }
}

/** 원작 → 미래 전환의 암전: 경계(FUTURE_START)에서 1, 앞뒤 blackout만큼 떨어지면 0(삼각형) */
export function switchBlackout(progress: number): number {
  return clamp01(1 - Math.abs(progress - FUTURE_START) / ERA_SWITCH.blackout);
}

/** 진행률에서의 세계(홀/미래), 홀 조명, 전구, 암전 */
export function eraScene(progress: number): EraScene {
  const { id, local: l } = eraAt(progress);
  const blackout = switchBlackout(progress);
  const world: WorldMode = progress >= FUTURE_START ? "future" : "hall";
  const { dark, full, dim } = HALL_LIGHT;
  let hallLight: number;
  let bulb: boolean;
  switch (id) {
    case "0":
      hallLight = dark;
      bulb = false;
      break;
    case "1":
      hallLight = lerp(dark, full, smooth(0, 0.3, l));
      bulb = l >= BULB_AT;
      break;
    case "2":
    case "3":
      hallLight = full;
      bulb = true;
      break;
    case "4":
      hallLight = lerp(full, dim, smooth(0.55, 1, l));
      bulb = l < 0.85;
      break;
    case "5a":
    case "5b":
    case "5c":
    case "5d":
      hallLight = dim;
      bulb = false;
      break;
    case "6":
      hallLight = lerp(dim, full, smooth(0, 0.35, l));
      bulb = l >= BULB_AT;
      break;
    default:
      hallLight = full;
      bulb = true;
  }
  return { world, hallLight, bulb, blackout };
}

/**
 * 홀로 돌아올 때의 구출 암전(0~1): 시작부터 rescueSeconds 동안. 처음 절반은 검게 머물고 나머지 절반에 밝아집니다.
 * 캐릭터는 첫 프레임(화면이 검을 때)에 옮기므로 옮기는 모습은 보이지 않습니다.
 */
export function rescueBlackout(elapsed: number, seconds: number = ERA_SWITCH.rescueSeconds): number {
  if (!(elapsed >= 0) || elapsed >= seconds) return 0;
  const half = seconds / 2;
  return elapsed <= half ? 1 : 1 - (elapsed - half) / half;
}
