import { BREAK } from "@/config/escape";
import type { Collider } from "@/lib/character";
import { HOLD_IDLE, OCCUPY_IDLE, type HoldState, type OccupyState } from "@/lib/escape";
import { useGridStore } from "@/lib/store";

// Phase 13c의 매 프레임 값: 깨기 게이지와 깬 화면, 탈출 연출의 시각, 쓰러진 TV의 걷기 충돌체. React 상태가 아니라 모듈 객체라 다시 그리지 않습니다.
// 쓰는 쪽: Player(게이지·깨기), Escape(탈출의 시각), TowerNoise(금이 번진 화면), Noise(넘친 TV의 충돌체, 점령). 읽는 쪽: HUD(게이지), CameraRig, EraWorld.

export interface BreakEvent {
  /** 깬 탑 TV 번호(TOWER_TVS의 인덱스) */
  index: number;
  /** 깬 시각(performance.now()/1000, s) */
  at: number;
  /** 버블의 근원을 깼는지(더 멀리 번짐) */
  source: boolean;
}

export const breakSignals = {
  /** 길게 누르기의 상태(lib/escape의 stepHold). value가 HUD·터치 버튼의 둥근 게이지 */
  hold: HOLD_IDLE as HoldState,
  /** 깬 화면들. 7b 앞으로 되감으면 비움 */
  breaks: [] as BreakEvent[],
  /** 지금 금이 간 탑 TV의 id(TowerNoise가 0.1초마다 다시 구함). C 대상에서 빠지고 안내는 "고장 난 화면" */
  cracked: new Set<string>(),
};

export const escapeSignals = {
  /** 연출 시작부터의 시각 E(s). idle이면 0, done이면 계속 늘어남(사람들이 걷고 서는 모습이 E의 함수) */
  elapsed: 0,
  /** 연출마다 1씩(정하는 값을 다시 구하는 기준) */
  run: 0,
  /** 건너뛰기 요청(ShiftSkip의 버튼·Esc) */
  skip: false,
  /** 땅의 자리 방위(rad). 넓은 카메라가 이쪽에서 봄 */
  azimuth: 0,
  /** 탑(TvTower)을 숨기고 무너진 더미를 그림 */
  towerDown: false,
  /** 봇 점령 잠금의 상태(Noise가 씀) */
  occupy: OCCUPY_IDLE as OccupyState,
  /** 봇 번호 → 사라지는 차례(0이 캐릭터에게 가장 가까움, −1은 차례 없음)와 차례를 받은 수. bots 구간이 시작될 때 한 번 정함 */
  botRank: null as Int32Array | null,
  botTotal: 0,
  /** 화면 전체 암전(EraWorld가 다른 암전과 합쳐 씀) */
  shade: 0,
  /** 신호를 끊은 순간의 진행률. 탈출 중·뒤의 노이즈는 이 진행률의 모습에서 멈춘 채 정적이 됨(스팸·복제가 더 늘지 않음) */
  fromProgress: 0,
};

/**
 * 걷기 충돌체에 더하는 쓰러진 것들: 13b의 넘친 TV(Noise), 탈출의 무너진 TV와 주저앉은 판(Escape). 쪽마다 목록을 두고 version을 올리면
 * activeWorld가 캐릭터 둘레의 것만 골라 미래 세계의 충돌체에 붙입니다.
 */
export const fallenColliders = {
  overflow: [] as Collider[],
  rubble: [] as Collider[],
  version: 0,
};

/** 짧은 진동(깨기·신호 끊기가 터질 때). 진동을 쓸 수 없는 기기·브라우저에서는 아무 일도 하지 않습니다. */
export function buzz(ms: number = BREAK.vibrateMs): void {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") navigator.vibrate(ms);
  } catch {
    // 진동을 막은 환경
  }
}

/** 탑 화면 하나를 깸(금이 이웃으로 번지기 시작) */
export function breakScreen(index: number, source: boolean): void {
  breakSignals.breaks.push({ index, at: performance.now() / 1000, source });
  useGridStore.getState().setBroke(true);
}

/** 안테나에서 "신호 끊기": 탈출 연출을 시작합니다(Escape가 시간을 셈). 점령 잠금도 풉니다. */
export function startEscape(azimuth: number): void {
  escapeSignals.elapsed = 0;
  escapeSignals.run += 1;
  escapeSignals.skip = false;
  escapeSignals.azimuth = azimuth;
  escapeSignals.occupy = OCCUPY_IDLE;
  const store = useGridStore.getState();
  escapeSignals.fromProgress = store.era.progress;
  store.setOccupied(false);
  store.setBreakable(null);
  store.setEscape("running");
}

/**
 * 캐릭터와 부딪히는 움직이는 것(Phase 15a, lib/bump): 그리는 쪽이 매 프레임 그린 자리를 씀. Player가 둘레 BUMP.near 안의 것만 원기둥으로 모아
 * 걸음 뒤에 풂(사람·NPC는 단단함, 봇은 무름. 봇은 noiseSignals.crowd를 바로 읽음).
 */
export const moverSignals = {
  /** 갇혀 있던 사람들의 그린 자리: 사람마다 [x, 발 높이, z, 키 배율], 보이지 않으면 배율 0(People이 씀) */
  people: new Float32Array(0),
  /** NPC의 그린 자리(Npc가 씀). 보이지 않거나 미래 세계가 아니면 active false */
  guide: { x: 0, y: 0, z: 0, active: false },
};
