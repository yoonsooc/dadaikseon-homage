// 불러오기 화면의 단계와 준비 판정. DOM·three.js에 기대지 않는 순수 계산이라 node --test로 검증합니다.

/**
 * 장면이 "그려질 준비가 됨"까지의 단계. 차례대로 끝나는 것이 보통이지만 판정은 순서와 무관합니다.
 * - script: 3D 장면의 코드(three.js 청크 포함)를 받아 장면 컴포넌트가 붙음
 * - renderer: 렌더러 초기화(WebGPU는 어댑터·장치를 비동기로 얻음)
 * - environment: 환경맵(RoomEnvironment를 PMREM으로 구움)
 * - models: 원작 탑의 CRT 모델(public/models, KTX2 + meshopt)을 받아 풂(실패해도 끝난 것으로 적고 탑 없이 시작)
 * - screens: gradient 아틀라스가 모든 화면을 처음 한 번 그림
 * - frame: 위가 끝난 뒤 프레임이 실제로 몇 장 그려짐
 * Trend 썸네일(외부 이미지)은 기다리지 않습니다. 늦게 와도 그 화면만 나중에 바뀝니다.
 */
export const BOOT_STEPS = ["script", "renderer", "environment", "models", "screens", "frame"] as const;
export type BootStep = (typeof BOOT_STEPS)[number];

/** 불러오기 화면에 적는 단계 이름 */
export const BOOT_LABELS: Record<BootStep, string> = {
  script: "Scene modules",
  renderer: "Renderer init",
  environment: "Environment map",
  models: "Tower models",
  screens: "Screen atlas",
  frame: "First frame",
};

/** 단계별로 끝난 시각(performance.now(), ms). 끝나지 않은 단계는 없습니다. */
export type BootMarks = Partial<Record<BootStep, number>>;

export interface BootProgress {
  done: number;
  total: number;
  /** 0~1 */
  ratio: number;
  /** 아직 끝나지 않은 첫 단계. 모두 끝났으면 null */
  current: BootStep | null;
}

export function bootProgress(marks: BootMarks): BootProgress {
  const done = BOOT_STEPS.filter((step) => marks[step] !== undefined).length;
  return {
    done,
    total: BOOT_STEPS.length,
    ratio: done / BOOT_STEPS.length,
    current: BOOT_STEPS.find((step) => marks[step] === undefined) ?? null,
  };
}

/**
 * 불러오기의 판정.
 * - failed: 장면이 오류로 멈춤(렌더러를 만들 수 없음 등), 또는 시간 상한까지 렌더러조차 뜨지 않음 → 3D 없는 안내
 * - ready: 모든 단계가 끝남
 * - timeout: 시간 상한이 지났지만 렌더러는 떴음 → 덜 된 단계가 있어도 시작
 * - loading: 기다리는 중
 */
export type BootVerdict = "loading" | "ready" | "timeout" | "failed";

export function bootVerdict(marks: BootMarks, failed: boolean, elapsedMs: number, timeoutMs: number): BootVerdict {
  if (failed) return "failed";
  if (BOOT_STEPS.every((step) => marks[step] !== undefined)) return "ready";
  if (elapsedMs < timeoutMs) return "loading";
  return marks.renderer !== undefined ? "timeout" : "failed";
}
