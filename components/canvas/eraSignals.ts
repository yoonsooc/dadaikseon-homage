import { HALL_LIGHT } from "@/config/hall";

// 시기에 따라 매 프레임 바뀌는 작은 값들. EraWorld가 쓰고 조명(SceneRoot)·홀(Hall)·암전 막(SceneLoader)이 읽습니다.
// 처음 내려받는 묶음(SceneLoader)에서도 가져오므로 다른 장면 모듈을 import하지 않습니다.

/** 장면 조명에 곱하는 시기별 세기(홀이 어두워지는 프롤로그·2018 등). 미래 세계에서는 1입니다. */
export const eraLight = { factor: HALL_LIGHT.dark as number };

/**
 * 두 세계의 셰이더·파이프라인을 불러오는 동안 미리 만들었는지(EraWorld). 처음 미래로 넘어갈 때 약 1초 멈추던 것을 불러오기 화면 뒤로
 * 옮깁니다. 불러오기의 마지막 단계(SceneRoot의 BootFrames)가 이것을 기다립니다.
 */
export const eraWarmup = { done: false };

/** 화면 전체를 덮는 암전 막(SceneLoader가 만든 DOM). EraWorld가 불투명도를 씁니다. */
export const eraOverlay: { element: HTMLDivElement | null } = { element: null };
