import { HALL_LIGHT } from "@/config/hall";
import { SHIFT_IDLE, type ShiftState } from "@/lib/transition";

// 시기에 따라 매 프레임 바뀌는 작은 값들. EraWorld가 쓰고 조명(SceneRoot)·홀(Hall)·암전 막(SceneLoader)이 읽습니다.
// 처음 내려받는 묶음(SceneLoader)에서도 가져오므로 다른 장면 모듈을 import하지 않습니다.

/**
 * 장면 조명에 곱하는 시기별 세기(홀이 어두워지는 프롤로그·2018 등). 미래 세계에서는 1입니다.
 * dawn(0~1)은 탈출 결말의 새벽(Phase 13d-3, Noise가 매 프레임 씀): SceneRoot가 그 시각의 조명·안개를 config/escape의 ESCAPE.dawn 값으로 섞습니다.
 * level은 장면의 밝기 몫(Phase 17f, lib/glow의 lightLevel: 낮 약 1, 7c 약 0.06~0.1)이고 SceneRoot의 조명이 매 프레임 씁니다. 캐릭터의 어둠 속 빛(Player)이 읽습니다.
 */
export const eraLight = { factor: HALL_LIGHT.dark as number, dawn: 0, level: 1 };

/**
 * 두 세계의 셰이더·파이프라인을 불러오는 동안 미리 만들었는지(EraWorld). 처음 미래로 넘어갈 때 약 1초 멈추던 것을 불러오기 화면 뒤로
 * 옮깁니다. 불러오기의 마지막 단계(SceneRoot의 BootFrames)가 이것을 기다립니다.
 */
export const eraWarmup = { done: false };

/** 화면 전체를 덮는 암전 막(SceneLoader가 만든 DOM). EraWorld가 불투명도를 씁니다. */
export const eraOverlay: { element: HTMLDivElement | null } = { element: null };

/**
 * 2022 → 미래 전환 연출(lib/transition). EraScroll이 시작하고(state, run), 장면(EraWorld)이 매 프레임 시간을 세며 amount(A, 0 홀 ~ 1 미래)를 씁니다.
 * 탑 변형(MorphTower), 벽·천장 조각(Collapse), 카메라(CameraRig)가 읽습니다. 건너뛰기 버튼·Esc(ShiftSkip)는 skip을 켭니다.
 */
export const eraShift = {
  state: SHIFT_IDLE as ShiftState,
  /** 세계의 모습 A(0~1) */
  amount: 0,
  /** 연출이 시작될 때마다 1씩 늘어남. 연출마다 한 번 정하는 값(카메라 방위, 조각이 떨어지는 때)을 다시 구하는 기준 */
  run: 0,
  /** 연출을 시작할 때 카메라가 있던 방위(atan2(x, z)). 벽은 이쪽부터 무너지고 카메라가 이쪽으로 빠져나갑니다. */
  azimuth: 0,
  /** 건너뛰기 요청 */
  skip: false,
};

/** 화면 전체의 흰 번쩍임 막(SceneLoader가 만든 DOM). EraWorld가 불투명도를 씁니다. */
export const eraFlash: { element: HTMLDivElement | null } = { element: null };
