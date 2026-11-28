// NPC("GUIDE", 안내자)의 행동을 정하는 상태 기계. 세계의 지금 모습을 받아 다음 상태와 할 일(effects)을 돌려주는
// 순수 함수라 node --test로 검증합니다. 시간은 인자(now)로만 받고, 실제로 화면을 끄거나 사용자를 멈추는 일은
// 부른 쪽(components/canvas/Npc.tsx)이 합니다.
import { LOAD } from "../config/load.ts";
import { NPC } from "../config/npc.ts";

/** C 키 대상 목록과 스토어의 nearbyId에서 NPC를 가리키는 id. TV id(`mon-…`, `tw-…`)와 겹치지 않습니다. */
export const NPC_ID = "npc";

/**
 * - idle: 제자리(타워 뒤)에 숨어 있음
 * - alert: 경고 상태(머리 위 !, 몸 색 변경). 다음에 할 일을 고르거나, 할 일이 없어 해제를 기다림
 * - intercept: 줌인·Full 중인 사용자의 TV 옆으로 워프해 있음. 곧 사용자를 멈춤
 * - switchOff: 스트리밍 중인 TV 옆으로 워프해 있음. 곧 그 화면을 끔
 */
export type NpcPhase = "idle" | "alert" | "intercept" | "switchOff";

export interface NpcState {
  phase: NpcPhase;
  /** 서 있는 곳. null이면 제자리, 아니면 그 TV 옆입니다. */
  at: string | null;
  /** 이 시각이 되어야 다음 행동을 합니다(ms, NpcWorld.now와 같은 시계). */
  readyAt: number;
}

export const INITIAL_NPC_STATE: NpcState = { phase: "idle", at: null, readyAt: 0 };

/** NPC가 판단에 쓰는 세계의 모습. 스토어에서 그대로 옮겨 담습니다. */
export interface NpcWorld {
  /** 지금 시각(ms). 어떤 시계든 단조 증가하면 됩니다. */
  now: number;
  /** 부하 초과 여부(히스테리시스가 적용된 값) */
  over: boolean;
  /** 부하 점수(1이 한도) */
  score: number;
  mode: "walk" | "zoom" | "full";
  /** 사용자가 줌인한 TV */
  focusedId: string | null;
  /** 스트리밍 중인 TV → 시작 시각 */
  streamSince: Readonly<Record<string, number>>;
}

export type NpcEffect =
  /** 사용자의 줌인·Full을 풀고 lockMs 동안 TV 조작을 막습니다. */
  | { kind: "stopUser"; tvId: string; lockMs: number }
  /** 그 TV의 화면을 끕니다. */
  | { kind: "powerOff"; tvId: string };

export interface NpcTiming {
  noticeMs: number;
  actMs: number;
  restMs: number;
  lockMs: number;
  /**
   * 점수가 이 값 아래로 내려가면 더 끄지 않고 해제를 기다립니다. 부하의 해제 기준과 같은 값입니다.
   * 초과 여부(over)로 판단하면 안 됩니다. 해제에는 3초가 걸리므로 그동안 계속 꺼서 전부 꺼 버립니다.
   */
  stopScore: number;
}

export const NPC_TIMING: NpcTiming = {
  noticeMs: NPC.noticeMs,
  actMs: NPC.actMs,
  restMs: NPC.restMs,
  lockMs: NPC.lockMs,
  stopScore: LOAD.exitScore,
};

const NO_EFFECTS: readonly NpcEffect[] = Object.freeze([]);

export interface NpcStep {
  state: NpcState;
  effects: readonly NpcEffect[];
}

/** 스트리밍 중인 TV를 오래된 순으로. 시작 시각이 같으면 먼저 등록된 것이 앞입니다(안정 정렬). */
export function oldestStreams(streamSince: Readonly<Record<string, number>>): string[] {
  return Object.entries(streamSince)
    .sort((a, b) => a[1] - b[1])
    .map(([id]) => id);
}

/**
 * 한 번의 판단. 바뀐 것이 없으면 받은 state를 그대로 돌려줍니다.
 *
 * 흐름: 초과 → 경고(noticeMs) → 사용자가 TV에 붙어 있으면 그 옆으로 워프해 먼저 멈춤(stopUser)
 * → 가장 오래 재생한 화면 옆으로 워프(actMs) → 끔(powerOff) → 쉼(restMs) → 다음 화면 …
 * 점수가 stopScore 아래로 내려가면 그 자리에서 해제를 기다리고, 스트림이 하나도 없으면 제자리에서 경고만 합니다.
 * 초과가 풀리면 어디에 있든 제자리로 돌아갑니다.
 */
export function stepNpc(state: NpcState, world: NpcWorld, timing: NpcTiming = NPC_TIMING): NpcStep {
  const { now } = world;
  const move = (phase: NpcPhase, at: string | null, wait: number, effects = NO_EFFECTS): NpcStep => ({
    state: { phase, at, readyAt: now + wait },
    effects,
  });
  const stay: NpcStep = { state, effects: NO_EFFECTS };

  if (!world.over) {
    return state.phase === "idle" && state.at === null ? stay : move("idle", null, 0);
  }

  const streams = oldestStreams(world.streamSince);
  // 꺼서 내릴 수 있는 부하가 남아 있는가. 스트림이 없는 초과(프레임·pressure·강제)에서는 할 수 있는 일이 없습니다.
  const needsAction = streams.length > 0 && world.score >= timing.stopScore;

  switch (state.phase) {
    case "idle":
      return move("alert", state.at, timing.noticeMs);

    case "alert":
      if (now < state.readyAt) return stay;
      if (needsAction && world.mode !== "walk" && world.focusedId !== null) {
        return move("intercept", world.focusedId, timing.actMs);
      }
      if (needsAction) return move("switchOff", streams[0], timing.actMs);
      // 끌 화면이 하나도 없으면 제자리로 돌아가 경고만 이어 갑니다. 화면이 남아 있으면 그 자리에서 해제를 기다립니다.
      return streams.length === 0 && state.at !== null ? move("alert", null, 0) : stay;

    case "intercept":
      // 그 사이 사용자가 스스로 나갔거나, 다른 TV로 옮겼거나, 부하가 내려갔으면 다시 판단합니다.
      if (!needsAction || world.mode === "walk" || world.focusedId !== state.at || state.at === null) {
        return move("alert", state.at, 0);
      }
      if (now < state.readyAt) return stay;
      return move("alert", state.at, timing.restMs, [{ kind: "stopUser", tvId: state.at, lockMs: timing.lockMs }]);

    case "switchOff":
      // 끄러 온 화면이 이미 꺼졌거나 더 끌 필요가 없어졌으면 다시 판단합니다.
      if (!needsAction || state.at === null || !(state.at in world.streamSince)) {
        return move("alert", state.at, 0);
      }
      if (now < state.readyAt) return stay;
      return move("alert", state.at, timing.restMs, [{ kind: "powerOff", tvId: state.at }]);
  }
}

/**
 * NPC가 보는 부하(Phase 13c): 7b ③ 과잉의 노이즈(장면의 연출)만으로 넘친 것은 초과로 보지 않고, 점수도 노이즈를 뺀 실제 부하(realScore)입니다.
 * 그래서 노이즈 때문에 사용자의 스트림을 끄거나 줌인을 끊지 않고, 실제 부하(스트림·프레임 등)로 넘치면 전처럼 움직입니다.
 */
export function npcLoad(load: { over: boolean; score: number; reasons: readonly string[]; realScore?: number }): { over: boolean; score: number } {
  const real = load.reasons.some((reason) => reason !== "noise");
  return { over: load.over && real, score: load.realScore ?? load.score };
}

/**
 * GUIDE가 파수꾼으로 나설 부하(Phase 17h): 화면을 끄러 가는 일과 "화면을 너무 많이 켰어요" 줄은 **보이거나 재생되는 화면**이 한도를 넘었을 때만입니다.
 * 부하의 streams는 이미 그런 화면만 셉니다(lib/load의 liveStreamCount, 7c·탈출·캡처 모드·효과 구간은 0). 사유에 streams가 없는 초과
 * (프레임·pressure·힙·강제)에서는 끌 화면이 없으므로 나서지 않고, 사유는 히스테리시스 동안 남으므로 한 대 끈 뒤에도 해제 기준까지 이어 끕니다.
 */
export function sentinelLoad(load: { over: boolean; score: number; reasons: readonly string[]; realScore?: number }): { over: boolean; score: number } {
  const seen = npcLoad(load);
  return { over: seen.over && load.reasons.includes("streams"), score: seen.score };
}
