// 스키닝 캐릭터(사용자 캐릭터, GUIDE)의 걸음 섞기. three.js에 기대지 않는 순수 계산이라 node --test로 검증합니다.
// 컴포넌트(components/canvas/skinnedFigure.tsx)는 여기서 받은 클립별 몫·시각을 AnimationMixer의 action에 쓰기만 합니다.
//
// - 걸음 몫(locomotionWeights): 실제 수평 빠르기로 Idle → Walk → Run → Sprint 중 이웃한 둘만 섞습니다.
// - 위상 맞추기(phaseRate, advancePhase): Walk·Run·Sprint는 왼발 0.0, 오른발 0.5에 딛도록 만들어져 있어, 하나의 정규화 위상 φ(0~1)를
//   함께 쓰면 섞는 동안에도 발이 맞습니다. 클립마다 timeScale = 빠르기 / 클립 빠르기이고, 그 클립의 위상 빠르기는 timeScale / 길이입니다.
//   φ는 섞인 몫으로 가중 평균한 위상 빠르기로 흐르고, 각 클립의 시각은 φ × 길이입니다.
// - 한 번만 하는 클립(stepGait): 쉬다 출발하면 Start, 달리다 서면 Stop, 내려앉으면 Land(높은 데서 움직이며 떨어졌으면 Roll), 공중에서는 Jump(공중 자세)로 짧게 섞습니다.
// - 기울기(leanTarget): 가속에 앞으로, 도는 데(구심 가속) 안쪽으로 몇 도.

import { LOCOMOTION } from "../config/world.ts";

export type LocoClip = "Idle" | "Walk" | "Run" | "Sprint";
export type OneShot = "Start" | "Stop" | "Land" | "Roll";

/** 내려앉을 때의 한 번 클립(그동안 Start·Stop을 하지 않음) */
const landing = (clip: OneShot | null) => clip === "Land" || clip === "Roll";
export type LocoConfig = typeof LOCOMOTION;

/** 걸음 클립(위상을 함께 쓰는 것)과 빠르기 순서 */
export const STRIDE_CLIPS = ["Walk", "Run", "Sprint"] as const;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export type LocoWeights = Record<LocoClip, number>;

/** 빠르기(m/s) → Idle·Walk·Run·Sprint의 몫(합 1). 이웃한 두 클립 사이를 직선으로 섞고 Sprint 빠르기 위는 Sprint만 */
export function locomotionWeights(speed: number, config: LocoConfig = LOCOMOTION): LocoWeights {
  const w: LocoWeights = { Idle: 0, Walk: 0, Run: 0, Sprint: 0 };
  const s = Math.max(0, speed);
  const walk = config.clips.Walk[1];
  const run = config.clips.Run[1];
  const sprint = config.clips.Sprint[1];
  if (s < config.idleTo) {
    const t = clamp01(s / config.idleTo);
    w.Idle = 1 - t;
    w.Walk = t;
  } else if (s < walk) {
    w.Walk = 1;
  } else if (s < run) {
    const t = (s - walk) / (run - walk);
    w.Walk = 1 - t;
    w.Run = t;
  } else if (s < sprint) {
    const t = (s - run) / (sprint - run);
    w.Run = 1 - t;
    w.Sprint = t;
  } else {
    w.Sprint = 1;
  }
  return w;
}

/** 클립 하나의 timeScale(빠르기 / 클립 빠르기). 이 값이면 제자리 클립의 발이 땅에서 미끄러지지 않습니다 */
export function clipTimeScale(clip: (typeof STRIDE_CLIPS)[number], speed: number, config: LocoConfig = LOCOMOTION): number {
  return Math.max(0, speed) / config.clips[clip][1];
}

/** 하나의 정규화 위상이 흐르는 빠르기(1/s): 걸음 클립마다 timeScale / 길이를 그 몫으로 가중 평균. 걸음 클립의 몫이 없으면 0 */
export function phaseRate(weights: LocoWeights, speed: number, config: LocoConfig = LOCOMOTION): number {
  let sum = 0;
  let rate = 0;
  for (const clip of STRIDE_CLIPS) {
    const w = weights[clip];
    if (w <= 0) continue;
    sum += w;
    rate += (w * clipTimeScale(clip, speed, config)) / config.clips[clip][0];
  }
  return sum > 0 ? rate / sum : 0;
}

/** 위상을 dt만큼 흘림(0~1로 접음) */
export function advancePhase(phase: number, rate: number, dt: number): number {
  const next = phase + rate * dt;
  return next - Math.floor(next);
}

/** 위상 → 걸음 클립의 시각(s). 모두 같은 위상이라 왼발·오른발 딛는 순간이 클립마다 같습니다 */
export function strideTime(clip: (typeof STRIDE_CLIPS)[number], phase: number, config: LocoConfig = LOCOMOTION): number {
  return phase * config.clips[clip][0];
}

// ---------- 한 번만 하는 클립과 공중 자세 ----------

export interface GaitState {
  /** 지금 하는 한 번 클립과 그 시각(s) */
  oneShot: OneShot | null;
  oneShotTime: number;
  /** 공중 자세(Jump)의 몫 0~1과 그 클립의 시각 */
  air: number;
  airTime: number;
  /** 공중에 있었던 시간(s), 쉰 시간(s), 마지막으로 빨리 달린 뒤 지난 시간(s) */
  airborneFor: number;
  restFor: number;
  sinceFast: number;
  wasAirborne: boolean;
  /** 땅에서는 발 높이, 공중에서는 이번에 떠 있는 동안 가장 높았던 발 높이(m). 내려앉을 때 떨어진 높이를 잼 */
  airTop: number;
}

export const GAIT_IDLE: GaitState = {
  oneShot: null,
  oneShotTime: 0,
  air: 0,
  airTime: 0,
  airborneFor: 0,
  restFor: 10,
  sinceFast: 10,
  wasAirborne: false,
  airTop: 0,
};

export interface GaitInput {
  speed: number;
  airborne: boolean;
  /** 동작 줄이기: Start·Stop·Land·Roll을 하지 않고 공중 자세는 바로 바뀜 */
  reduced?: boolean;
  /** 발 높이(m). 주면 높은 데서 떨어져 내려앉을 때 Roll을 고를 수 있음 */
  y?: number;
  /** 모형에 Roll 클립이 있는지(없으면 늘 Land) */
  canRoll?: boolean;
}

/** 한 번 클립의 몫: 앞 fade초에 오르고 끝 fade초에 내림(짧은 교차 섞기) */
export function oneShotWeight(clip: OneShot, time: number, config: LocoConfig = LOCOMOTION): number {
  const length = config.clips[clip][0];
  const fade = Math.min(config.fade, length / 2);
  return clamp01(Math.min(time / fade, (length - time) / fade));
}

/** 한 프레임: 언제 Start·Stop·Land를 시작할지, 공중 자세의 몫 */
export function stepGait(state: GaitState, input: GaitInput, dt: number, config: LocoConfig = LOCOMOTION): GaitState {
  const next = { ...state };
  const speed = input.airborne ? 0 : Math.max(0, input.speed);
  // 한 번 클립의 시각을 흘리고 끝나면 놓음
  if (next.oneShot) {
    next.oneShotTime += dt;
    if (next.oneShotTime >= config.clips[next.oneShot][0]) {
      next.oneShot = null;
      next.oneShotTime = 0;
    }
  }
  const start = (clip: OneShot) => {
    if (input.reduced) return;
    next.oneShot = clip;
    next.oneShotTime = 0;
  };
  const y = input.y ?? 0;
  if (input.airborne) {
    next.airborneFor += dt;
    next.airTop = Math.max(state.airTop, y);
    if (!landing(next.oneShot)) next.oneShot = null;
  } else {
    // 내려앉음: 높은 데서(minDrop) 움직이며(minSpeed) 떨어졌으면 앞구르기, 아니면 Land
    if (state.wasAirborne && state.airborneFor >= config.land.minAir) {
      const high = input.y !== undefined && state.airTop - y >= config.roll.minDrop && speed >= config.roll.minSpeed;
      start(high && input.canRoll ? "Roll" : "Land");
    }
    next.airborneFor = 0;
    next.airTop = y;
    if (!landing(next.oneShot)) {
      // 쉬다가 출발
      if (speed >= config.start.from && state.restFor >= config.start.restFor && next.oneShot !== "Start") start("Start");
      // 달리다 섬
      else if (speed < config.stop.below && state.sinceFast <= config.stop.recent && next.oneShot !== "Stop") start("Stop");
    }
  }
  next.restFor = speed < config.start.rest && !input.airborne ? state.restFor + dt : 0;
  next.sinceFast = speed >= config.stop.from ? 0 : state.sinceFast + dt;
  if (next.oneShot === "Stop") next.sinceFast = 10;
  // 공중 자세: fade초에 걸쳐 오르내림(동작 줄이기는 바로)
  const target = input.airborne ? 1 : 0;
  next.air = input.reduced ? target : state.air + Math.sign(target - state.air) * Math.min(Math.abs(target - state.air), dt / config.fade);
  next.airTime = input.airborne ? (state.airTime + dt) % config.clips.Jump[0] : 0;
  next.wasAirborne = input.airborne;
  return next;
}

export type GaitWeights = LocoWeights & Record<OneShot | "Jump", number>;

/** 걸음 몫 × (1 − 한 번 클립의 몫) × (1 − 공중 몫)에 한 번 클립·공중 자세의 몫을 더한 최종 몫(합 1) */
export function gaitWeights(state: GaitState, speed: number, config: LocoConfig = LOCOMOTION): GaitWeights {
  const loco = locomotionWeights(speed, config);
  const shot = state.oneShot ? oneShotWeight(state.oneShot, state.oneShotTime, config) : 0;
  const ground = 1 - state.air;
  const keep = ground * (1 - shot);
  const out: GaitWeights = {
    Idle: loco.Idle * keep,
    Walk: loco.Walk * keep,
    Run: loco.Run * keep,
    Sprint: loco.Sprint * keep,
    Start: 0,
    Stop: 0,
    Land: 0,
    Roll: 0,
    Jump: state.air,
  };
  if (state.oneShot) out[state.oneShot] = ground * shot;
  return out;
}

// ---------- 기울기 ----------

/**
 * 가속(m/s², 앞으로 +)과 도는 빠르기(라디안/s, 요가 느는 쪽 +)로 몸의 기울기(라디안): pitch는 앞으로 +, roll은 요가 느는 쪽(+X)으로 기울면 −
 * (three의 Z축 회전 부호). 동작 줄이기에서는 0
 */
export function leanTarget(
  input: { accel: number; speed: number; turnRate: number; reduced?: boolean },
  config: LocoConfig["lean"] = LOCOMOTION.lean,
): { pitch: number; roll: number } {
  if (input.reduced) return { pitch: 0, roll: 0 };
  const clamp = (v: number) => Math.max(-config.max, Math.min(config.max, v));
  const centripetal = Math.max(0, input.speed) * input.turnRate;
  return { pitch: clamp(input.accel * config.pitch), roll: clamp(-centripetal * config.roll) };
}

/** 각도 차이를 −π~π로 */
export function angleDelta(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}
