// 어둠 속 캐릭터의 빛(Phase 17f). 장면의 조명 신호(eraLight.factor·dawn, 시각 팔레트) → 빛의 세기(0~1). 순수 계산이라 node --test로 검증합니다.
import { PLAYER_GLOW } from "../config/world.ts";

export interface LightIntensities {
  hemiIntensity: number;
  keyIntensity: number;
}

/**
 * 장면의 밝기 몫: SceneRoot가 하늘빛·키 라이트에 거는 것과 같은 식((팔레트 세기 × factor)를 새벽(dawn 0~1)이면 새벽 세기로 섞음)의 합 ÷ reference.
 * 낮(7a)이 약 1, 밤이 약 0.6, 7c의 꺼진 조명이 약 0.06~0.1입니다.
 */
export function lightLevel(factor: number, dawn: number, palette: LightIntensities, dawnLight: LightIntensities, reference = PLAYER_GLOW.reference): number {
  const d = Math.min(1, Math.max(0, dawn));
  const lit = (palette.hemiIntensity + palette.keyIntensity) * Math.max(0, factor);
  const morning = dawnLight.hemiIntensity + dawnLight.keyIntensity;
  return (lit + (morning - lit) * d) / reference;
}

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** 밝기 몫 → 빛의 목표(0~1): full 이하면 1, none 이상이면 0, 그 사이는 smoothstep */
export function glowTarget(level: number, config: { full: number; none: number } = PLAYER_GLOW): number {
  return 1 - smoothstep(config.full, config.none, level);
}

/** 지금 세기를 목표로 rate(1/s)만큼 다가가게(긴 프레임도 넘치지 않음). 아주 가까우면 목표에 붙임 */
export function stepGlow(current: number, target: number, dt: number, rate = PLAYER_GLOW.rate): number {
  const next = current + (target - current) * (1 - Math.exp(-rate * Math.max(0, dt)));
  return Math.abs(target - next) < 1e-3 ? target : next;
}
