// 터치 기기의 HUD 판정(Phase 16b): 어떤 HUD를 어디에 둘지, 조작 버튼이 흐려지는 때, 한 줄 안내가 숨는 때, 장면을 톡 친 것인지.
// 값은 config/world.ts의 TOUCH_HUD, 켜고 끄는 기능은 config/features.ts입니다.

export interface HudPlacementInput {
  /** 손가락 기기(pointer: coarse) */
  touch: boolean;
  /** Feed URL(주소 붙여 넣기)을 켰는지(FEATURES.pasteUrl) */
  pasteUrl: boolean;
}

/** HUD 항목이 놓이는 곳: 화면 띠(bar), 메뉴 안(menu), 없음(hidden) */
export type HudSlot = "bar" | "menu" | "hidden";

export interface HudPlacement {
  /** 사이트 이름: 데스크톱은 글자 전체, 터치는 작은 표식 */
  wordmark: "full" | "mark";
  /** 사이트 이름 아래의 한 줄 소개 */
  tagline: boolean;
  /** 상태 정보 켜고 끄기(I) */
  status: HudSlot;
  /** 키 안내 켜고 끄기(K). 터치 기기에는 키 안내가 없습니다. */
  keys: HudSlot;
  /** 개인정보처리방침·YouTube 약관 링크 */
  legal: HudSlot;
  /** Feed URL 버튼 */
  feedUrl: HudSlot;
  /** 시기 진행 막대: 데스크톱은 눈금 다섯에 글자 다섯, 터치는 가는 선에 지금 시기 글자만 */
  rail: "full" | "thin";
  /**
   * YouTube 로고(출처 표시). 썸네일이 보이는 동안 늘 화면 띠에 있어야 하므로(YouTube API 정책, Phase 14e) 어느 기기에서도 메뉴로 넣지 않습니다.
   */
  youtubeMark: "bar";
}

/** 기기에 따라 HUD 항목을 어디에 둘지. 터치 기기는 부차적인 것을 메뉴 하나에 모아 장면을 넓게 남깁니다. */
export function hudPlacement({ touch, pasteUrl }: HudPlacementInput): HudPlacement {
  const feedUrl: HudSlot = !pasteUrl ? "hidden" : touch ? "menu" : "bar";
  if (!touch) return { wordmark: "full", tagline: true, status: "bar", keys: "bar", legal: "bar", feedUrl, rail: "full", youtubeMark: "bar" };
  return { wordmark: "mark", tagline: false, status: "menu", keys: "hidden", legal: "menu", feedUrl, rail: "thin", youtubeMark: "bar" };
}

export interface IdleTuning {
  idleMs: number;
  restOpacity: number;
  idleOpacity: number;
}

/** 터치 조작(조이스틱·버튼)의 불투명도. 마지막으로 만진 지 idleMs가 지나면 흐려지고, 누르고 있는 동안에는 흐려지지 않습니다. */
export function touchControlsOpacity(sinceTouchMs: number, holding: boolean, tuning: IdleTuning): number {
  if (holding || sinceTouchMs < tuning.idleMs) return tuning.restOpacity;
  return tuning.idleOpacity;
}

/** 한 줄 안내를 아직 보일지. 같은 안내가 hintMs 넘게 떠 있으면 숨깁니다. 터치 기기만 숨기고, 데스크톱은 늘 보입니다. */
export function hintVisible(shownForMs: number, touch: boolean, hintMs: number): boolean {
  return !touch || shownForMs < hintMs;
}

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * 화면(width × height)에서 사각형들의 합집합이 덮는 몫(0~1). 겹친 곳은 한 번만 셉니다. HUD가 장면을 얼마나 가리는지 재는 데 씁니다(검증 스크립트와 같은 식).
 * 사각형의 x 경계로 띠를 나누고, 띠마다 y 구간을 합쳐 더합니다.
 */
export function coverage(rects: readonly Rect[], width: number, height: number): number {
  if (width <= 0 || height <= 0) return 0;
  const clipped = rects
    .map((r) => ({ left: Math.max(0, r.left), right: Math.min(width, r.right), top: Math.max(0, r.top), bottom: Math.min(height, r.bottom) }))
    .filter((r) => r.right > r.left && r.bottom > r.top);
  const xs = [...new Set(clipped.flatMap((r) => [r.left, r.right]))].sort((a, b) => a - b);
  let area = 0;
  for (let i = 0; i + 1 < xs.length; i++) {
    const x0 = xs[i];
    const x1 = xs[i + 1];
    const spans = clipped
      .filter((r) => r.left <= x0 && r.right >= x1)
      .map((r) => [r.top, r.bottom] as const)
      .sort((a, b) => a[0] - b[0]);
    let covered = 0;
    let start = 0;
    let end = 0;
    for (const [top, bottom] of spans) {
      if (top > end) {
        covered += end - start;
        start = top;
        end = bottom;
      } else end = Math.max(end, bottom);
    }
    covered += end - start;
    area += covered * (x1 - x0);
  }
  return area / (width * height);
}
