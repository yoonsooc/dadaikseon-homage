// 부하 평가. 신호를 모으는 일(rAF, PressureObserver, performance.memory)은 components/ui/LoadMonitor.tsx가 맡고,
// 여기는 "모인 값 → 점수와 초과 여부"만 계산하는 순수 함수라 node --test로 검증합니다.
import { LOAD } from "../config/load.ts";
import { QUIET_START } from "./noise.ts";

export interface LoadConfig {
  enterScore: number;
  exitScore: number;
  exitHoldMs: number;
  streams: { desktop: number; constrained: number; lowMemoryGb: number };
  frame: FrameConfig;
  pressure: { sustainMs: number };
  heap: { limit: number };
}

export interface FrameConfig {
  p95LimitMs: number;
  sustainMs: number;
  windowMs: number;
  referenceIntervalMs: number;
  minSamples: number;
  minSpanMs: number;
  gapMs: number;
  baselineQuantile: number;
  baselineFallMs: number;
  baselineRiseMs: number;
}

/** Compute Pressure API가 알려 주는 CPU 상태. 뒤로 갈수록 무겁습니다. */
export type PressureState = "nominal" | "fair" | "serious" | "critical";

/** 한도 대비 비율: serious가 한도(1)입니다. fair는 해제 기준(0.75)보다 낮아 해제를 막지 않습니다. */
const PRESSURE_RATIO: Record<PressureState, number> = { nominal: 0, fair: 0.5, serious: 1, critical: 1.5 };

/** noise: 7b ③ 과잉의 연출 신호(lib/noise의 noiseLoad, 진행률의 함수). 기기의 실제 부하가 아니라 장면이 일부러 넘치게 하는 값입니다. */
export type LoadSignal = "streams" | "frame" | "pressure" | "heap" | "noise";
/** 초과 사유. "forced"는 `?load=over`처럼 검증용으로 강제한 경우입니다. */
export type LoadReason = LoadSignal | "forced";
export type LoadForce = "over" | "calm";

export interface FrameStats {
  /** 최근 구간의 프레임 간격 95번째 백분위(ms) */
  p95Ms: number;
  /** 이 기기에서 평소 프레임 간격(ms) */
  baselineMs: number;
}

/** 한 번의 평가에 넣는 값. 지원하지 않거나 지금 잴 수 없는 신호는 비워 둡니다(null 또는 생략). */
export interface LoadSample {
  /** 단조 증가 시각(ms). 브라우저에서는 performance.now() */
  now: number;
  streams: number;
  streamLimit: number;
  frame?: FrameStats | null;
  pressure?: PressureState | null;
  /** JS 힙 사용량 / 힙 한도 (0~1) */
  heapRatio?: number | null;
  /** 7b ③ 과잉의 노이즈 비율(1이 한도). 7b 밖은 0 또는 생략 */
  noise?: number | null;
  force?: LoadForce | null;
}

export interface LoadReading {
  /** 신호별 비율의 최댓값. 1이 한도입니다. */
  score: number;
  over: boolean;
  /** 초과 사유. 초과가 아니면 빈 배열입니다. */
  reasons: LoadReason[];
  /** 신호별 비율. 빠진 신호는 키가 없습니다. */
  ratios: Partial<Record<LoadSignal, number>>;
}

/** 평가 사이에 이어지는 값: 초과 여부와 "얼마나 이어졌는지"를 재는 시작 시각들 */
export interface LoadMemory {
  over: boolean;
  reasons: LoadReason[];
  /** 프레임·pressure가 한도를 넘기 시작한 시각. 넘지 않으면 null */
  frameSince: number | null;
  pressureSince: number | null;
  /** 초과 상태에서 점수가 해제 기준 아래로 내려온 시각 */
  calmSince: number | null;
}

export const INITIAL_LOAD_MEMORY: LoadMemory = {
  over: false,
  reasons: [],
  frameSince: null,
  pressureSince: null,
  calmSince: null,
};

/** 한도를 넘었지만 아직 지속 시간을 채우지 못한 신호의 비율. 점수가 한도 바로 아래에서 기다립니다. */
const HOLDING = 0.99;

/** 지속 시간이 붙은 신호: 한도를 넘은 상태가 sustainMs 동안 이어진 뒤에야 넘은 것으로 칩니다. */
function sustained(raw: number, since: number | null, now: number, sustainMs: number, enter: number) {
  if (raw < enter) return { ratio: raw, since: null };
  const start = since ?? now;
  return { ratio: now - start >= sustainMs ? raw : Math.min(raw, enter * HOLDING), since: start };
}

/**
 * 프레임 간격 p95의 한도(ms). 기준 간격이 60Hz보다 느린 환경에서는 같은 비율로 늘어납니다.
 * 60Hz 이상: 42ms(두 번 걸린 프레임 33.3ms는 통과, 세 번 50ms는 초과). 30Hz: 84ms(66.7ms 통과, 100ms 초과).
 */
export function frameLimitMs(baselineMs: number, config: FrameConfig = LOAD.frame): number {
  return config.p95LimitMs * Math.max(1, baselineMs / config.referenceIntervalMs);
}

/**
 * 프레임 신호의 비율: 기준 간격이면 0, 한도면 1. "평소보다 얼마나 느려졌는지"를 허용 폭에 대해 잽니다.
 * p95 / 한도로 재면 가만히 있어도 0.5(60Hz)가 나와, 주사율에 따라 평소 점수가 달라집니다.
 */
export function frameRatio(stats: FrameStats, config: FrameConfig = LOAD.frame): number {
  const limit = frameLimitMs(stats.baselineMs, config);
  return Math.max(0, (stats.p95Ms - stats.baselineMs) / (limit - stats.baselineMs));
}

/** 이 기기에서 동시에 스트리밍할 수 있는 TV 수 */
export function streamLimit(
  device: { coarsePointer: boolean; deviceMemoryGb?: number },
  config: LoadConfig["streams"] = LOAD.streams,
): number {
  const lowMemory = device.deviceMemoryGb !== undefined && device.deviceMemoryGb <= config.lowMemoryGb;
  return device.coarsePointer || lowMemory ? config.constrained : config.desktop;
}

/** `?load=` 값. 모르는 값은 무시합니다. */
export function parseLoadForce(value: string | null | undefined): LoadForce | null {
  return value === "over" || value === "calm" ? value : null;
}

/** 부하가 보는 장면의 모습(Phase 17h): 시기 진행률, 탈출 단계, 지금 YouTube 화면이 그대로 보이는지(components/canvas/youtubeGate의 selectThumbnailsShown) */
export interface LoadScene {
  progress: number;
  escape: "idle" | "running" | "done";
  /** YouTube 썸네일·플레이어를 그대로 띄우는 중인지. 7b 효과·7c·탈출·미래 장면·캡처 모드(`?youtube=off`)·목록 기한 넘김이면 false */
  youtubeShown: boolean;
}

/**
 * 장면이 꺼진 동안인지(Phase 17h): 7c 질문(모든 화면이 꺼진 그림으로 덮임)과 탈출 결말 중·뒤. 이때는 어떤 신호로도 초과를 알리지 않습니다.
 * 화면이 하나도 켜져 있지 않은데 "Overload"와 GUIDE의 "화면을 끌게요"가 나오지 않게 하려는 것입니다.
 */
export function loadMuted(scene: Pick<LoadScene, "progress" | "escape">, quietStart: number = QUIET_START): boolean {
  return scene.escape !== "idle" || scene.progress >= quietStart;
}

/**
 * 부하·HUD Live에 세는 스트림 수(Phase 17h): 영상이 실제로 보이거나 재생되는 화면만. 스토어의 streamSince는 방문자가 켠 TV를 그대로
 * 들고 있지만(7c는 화면을 덮기만 하고 스토어를 건드리지 않음), 효과·7c·탈출·캡처 모드로 우리 그림으로 바뀌었거나 덮인 화면은 재생하지 않으므로 0입니다.
 */
export function liveStreamCount(streamSince: Readonly<Record<string, number>>, scene: LoadScene, quietStart: number = QUIET_START): number {
  return scene.youtubeShown && !loadMuted(scene, quietStart) ? Object.keys(streamSince).length : 0;
}

/** 부하 평가에 넣을 강제 값: 장면이 꺼진 동안은 늘 "calm"(주소 인자 `?load=over`보다 앞), 아니면 받은 값 그대로 */
export function sceneLoadForce(force: LoadForce | null, scene: Pick<LoadScene, "progress" | "escape">, quietStart: number = QUIET_START): LoadForce | null {
  return loadMuted(scene, quietStart) ? "calm" : force;
}

/**
 * 신호를 점수로 합치고 초과 여부를 정합니다.
 * - 점수 = 신호별 비율(한도에 닿으면 1)의 최댓값. 1 이상인 신호가 하나라도 있으면 초과이고, 그 신호들이 사유입니다.
 * - 프레임과 pressure는 한도를 넘은 상태가 정해진 시간 동안 이어져야 넘은 것으로 칩니다(그 전에는 0.99에서 대기).
 * - 한번 초과하면 점수가 exitScore 미만으로 exitHoldMs 동안 이어져야 풀립니다. 그 사이에는 마지막 사유를 유지합니다.
 */
export function evaluateLoad(
  memory: LoadMemory,
  sample: LoadSample,
  config: LoadConfig = LOAD,
): { reading: LoadReading; memory: LoadMemory } {
  const { now } = sample;
  const ratios: Partial<Record<LoadSignal, number>> = {};
  let frameSince: number | null = null;
  let pressureSince: number | null = null;

  ratios.streams = sample.streamLimit > 0 ? sample.streams / sample.streamLimit : 0;
  if (sample.frame) {
    const raw = frameRatio(sample.frame, config.frame);
    const held = sustained(raw, memory.frameSince, now, config.frame.sustainMs, config.enterScore);
    ratios.frame = held.ratio;
    frameSince = held.since;
  }
  if (sample.pressure) {
    const raw = PRESSURE_RATIO[sample.pressure];
    const held = sustained(raw, memory.pressureSince, now, config.pressure.sustainMs, config.enterScore);
    ratios.pressure = held.ratio;
    pressureSince = held.since;
  }
  if (sample.heapRatio !== null && sample.heapRatio !== undefined) {
    ratios.heap = sample.heapRatio / config.heap.limit;
  }

  if (sample.noise !== null && sample.noise !== undefined && sample.noise > 0) ratios.noise = sample.noise;

  const entries = Object.entries(ratios) as [LoadSignal, number][];
  const score = Math.max(0, ...entries.map(([, ratio]) => ratio));
  const exceeding = entries.filter(([, ratio]) => ratio >= config.enterScore).map(([signal]) => signal);

  let { over, reasons, calmSince } = memory;
  if (sample.force === "calm") {
    over = false;
    reasons = [];
    calmSince = null;
  } else if (sample.force === "over") {
    over = true;
    reasons = ["forced", ...exceeding];
    calmSince = null;
  } else if (exceeding.length > 0) {
    over = true;
    reasons = exceeding;
    calmSince = null;
  } else if (over && reasons.length > 0 && reasons.every((reason) => reason === "noise")) {
    // 노이즈만으로 넘친 초과는 장면의 연출이라 한도 아래로 내려오는 순간 풉니다(되감기, 7c 질문에서 노이즈가 한순간에 멈춤).
    // 기다림(exitHoldMs)은 실제 부하가 오르내리며 깜빡이지 않게 하려는 것이라 여기에는 필요 없습니다.
    over = false;
    reasons = [];
    calmSince = null;
  } else if (over) {
    if (score < config.exitScore) {
      calmSince ??= now;
      if (now - calmSince >= config.exitHoldMs) {
        over = false;
        reasons = [];
        calmSince = null;
      }
    } else {
      calmSince = null; // 해제 기준 위로 다시 올라오면 처음부터 다시 셉니다
    }
  }

  return {
    reading: { score, over, reasons, ratios },
    memory: { over, reasons, frameSince, pressureSince, calmSince },
  };
}

/** 정렬된 배열의 분위수(가장 가까운 순위) */
function quantile(sorted: readonly number[], q: number): number {
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))];
}

export interface FrameTracker {
  /**
   * 프레임마다 부릅니다. active가 false면 표본을 버리고 기록을 끊습니다
   * (문서가 숨겨졌거나 포커스가 없을 때, 3D 장면을 그리지 않을 때).
   */
  frame(now: number, active: boolean): void;
  /** 최근 구간의 통계. 표본이 모자라면 null입니다. 부를 때마다 이 구간으로 기준 간격을 조금씩 고칩니다. */
  stats(now: number): FrameStats | null;
  /** 표본을 버립니다(전체 화면 전환처럼 한동안 간격이 튀는 때). 기준 간격은 남습니다. */
  reset(): void;
}

/**
 * 프레임 간격을 모아 p95와 "이 기기의 평소 간격"을 냅니다.
 *
 * 한도를 절대값(42ms)으로만 두면 30Hz 화면, 절전 모드, 프레임이 묶인 창은 평소에도 한도 근처에 걸립니다.
 * 그래서 평소 간격(기준 간격)을 재서 한도를 그 비율로 늘립니다(frameLimitMs).
 * - 기준 간격은 구간의 75번째 백분위를 따라갑니다. 가끔 끊기는 프레임(p95를 올리는 쪽)에는 영향을 받지 않고,
 *   브라우저가 프레임을 묶어 간격이 들쭉날쭉한 창에서는 그 창의 느린 쪽 간격이 기준이 됩니다.
 * - 빨라진 쪽으로는 20초쯤(baselineFallMs), 느려진 쪽으로는 더 천천히(baselineRiseMs) 따라갑니다.
 *   주사율이 바뀌거나 창이 묶이기 시작한 경우를 따라가기 위해서이며, 대신 프레임 대부분이 고르게 느려진
 *   상태가 30초 넘게 이어지면 그것을 새 기준으로 받아들입니다.
 */
export function createFrameTracker(config: FrameConfig = LOAD.frame): FrameTracker {
  const times: number[] = []; // 각 간격이 끝난 시각
  const intervals: number[] = [];
  let last: number | null = null;
  let baseline: number | null = null;
  let calibratedAt = 0;

  function clear() {
    times.length = 0;
    intervals.length = 0;
  }

  return {
    frame(now, active) {
      if (!active) {
        last = null;
        clear();
        return;
      }
      if (last !== null) {
        const interval = now - last;
        if (interval > config.gapMs) clear();
        else if (interval > 0) {
          times.push(now);
          intervals.push(interval);
        }
      }
      last = now;
    },

    stats(now) {
      let expired = 0;
      while (expired < times.length && now - times[expired] > config.windowMs) expired++;
      if (expired > 0) {
        times.splice(0, expired);
        intervals.splice(0, expired);
      }
      if (intervals.length < config.minSamples) return null;
      const span = times[times.length - 1] - times[0] + intervals[0];
      if (span < config.minSpanMs) return null;

      const sorted = [...intervals].sort((a, b) => a - b);
      const typical = quantile(sorted, config.baselineQuantile);
      if (baseline === null) {
        baseline = typical;
      } else {
        // 오래 쉬었다 돌아온 직후의 한 구간이 기준을 통째로 바꾸지 않게, 한 번에 반영하는 시간은 1초까지입니다.
        const elapsed = Math.min(now - calibratedAt, 1000);
        const timeConstant = typical < baseline ? config.baselineFallMs : config.baselineRiseMs;
        baseline += (typical - baseline) * Math.min(1, elapsed / timeConstant);
      }
      calibratedAt = now;
      return { p95Ms: quantile(sorted, 0.95), baselineMs: baseline };
    },

    reset() {
      last = null;
      clear();
    },
  };
}

/** 스토어에 두는 부하 상태. HUD, 배경, NPC가 읽습니다. */
export interface LoadState {
  /** 신호별 비율의 최댓값. 1이 한도이고 HUD에는 백분율로 나옵니다. */
  score: number;
  /** 노이즈(장면의 연출)를 뺀 실제 부하의 점수. NPC가 이것만 봅니다(Phase 13c, lib/npc의 npcLoad). 없으면 score */
  realScore?: number;
  /** 초과 상태인지. 히스테리시스가 적용된 값이라 점수가 1 아래로 내려와도 한동안 true입니다. */
  over: boolean;
  /** 초과 사유. 초과가 아니면 빈 배열입니다. */
  reasons: LoadReason[];
  /** 초과가 시작된 시각(Date.now(), ms). 초과가 아니면 null */
  overSince: number | null;
  /** 이 기기의 동시 스트리밍 한도 */
  streamLimit: number;
  /** 신호별 측정값. 지원하지 않거나 지금 잴 수 없는 신호는 null입니다. */
  signals: {
    streams: number;
    frameP95Ms: number | null;
    frameLimitMs: number | null;
    pressure: PressureState | null;
    heapRatio: number | null;
    /** 7b ③ 과잉의 노이즈 비율 */
    noise: number;
  };
}

export const INITIAL_LOAD_STATE: LoadState = {
  score: 0,
  over: false,
  reasons: [],
  overSince: null,
  streamLimit: LOAD.streams.desktop,
  signals: { streams: 0, frameP95Ms: null, frameLimitMs: null, pressure: null, heapRatio: null, noise: 0 },
};

/** 신호별 비율에서 노이즈(7b ③의 연출)를 뺀 최댓값: 기기의 실제 부하 */
export function realLoadScore(ratios: Partial<Record<LoadSignal, number>>): number {
  let score = 0;
  for (const [signal, ratio] of Object.entries(ratios) as [LoadSignal, number][]) if (signal !== "noise") score = Math.max(score, ratio);
  return score;
}

/** HUD에 적는 초과 사유. 예: "Streams 6/6 · Frame 52ms" */
export function describeReasons(load: Pick<LoadState, "reasons" | "streamLimit" | "signals">): string {
  const { signals } = load;
  return load.reasons
    .map((reason) => {
      switch (reason) {
        case "streams":
          return `Streams ${signals.streams}/${load.streamLimit}`;
        case "frame":
          return signals.frameP95Ms === null ? "Frame" : `Frame ${Math.round(signals.frameP95Ms)}ms`;
        case "pressure":
          return `CPU ${signals.pressure ?? "pressure"}`;
        case "heap":
          return signals.heapRatio === null ? "Heap" : `Heap ${Math.round(signals.heapRatio * 100)}%`;
        case "noise":
          return `Noise ${Math.round(signals.noise * 100)}%`;
        case "forced":
          return "Forced";
      }
    })
    .join(" · ");
}
