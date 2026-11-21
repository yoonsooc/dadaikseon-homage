// 하늘: 탑 위의 거대 스크린, 그 뒤의 사이버 무늬, 접속한 브라우저의 현지 시각에 따라 바뀌는 낮·밤 색.
// 세계의 단위는 미터이고, 방위각은 Y축 둘레의 각(0°면 +Z, 시작 지점 쪽. 180°면 탑 뒤)입니다.
// 이 파일은 node --test와 첫 화면 전에 도는 인라인 스크립트(lib/sky.ts의 skyBootScript)가 함께 읽으므로 다른 모듈을 import하지 않습니다.

/** 한 시각의 색 묶음. 네 시점(밤·새벽·낮·저녁) 사이는 lib/sky.ts가 섞습니다. */
export interface SkyPalette {
  /** 배경(CSS, .studio-backdrop)의 방사형 그라데이션 네 색: 가운데 → 가장자리 */
  backdrop: readonly [string, string, string, string];
  /** 장면 안개색. 먼 바닥과 탑 위쪽이 이 색에 묻힙니다. 배경의 가운데~가장자리 사이 색에 맞춥니다. */
  fog: string;
  /** 반구광의 하늘색·땅색·세기 */
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  /** 정면 우상단 키 라이트의 세기 */
  keyIntensity: number;
  /** 환경맵(RoomEnvironment) 반사의 세기 */
  environment: number;
  /** 배경 무늬의 세 가지 선색: 청록, 분홍, 가는 회색 선 */
  lineA: string;
  lineB: string;
  lineC: string;
  /** 배경 무늬의 불투명도(0~1) */
  patternOpacity: number;
  /** 선이 빛나 보이게 번지는 정도(0~1). 2D 캔버스의 shadowBlur로 그림에 구워 넣습니다. */
  glow: number;
  /** 바닥 격자에 곱하는 색(components/canvas/World.tsx). 낮은 흰색(그림 그대로 밝게), 밤은 어둡게 눌러 안개·하늘과 어울리게 합니다. */
  ground: string;
  /** 켜진 화면 둘레 번짐의 세기(0~1). config/tower.ts의 look.glow와 곱합니다. 밤에 보이고 낮에는 거의 안 보이게 둡니다. */
  screenGlow: number;
  /** 타워 밑동 바닥의 빛 웅덩이 세기(0~1) */
  floorPool: number;
}

const NIGHT: SkyPalette = {
  backdrop: ["#5b6070", "#3b3f4a", "#22252d", "#0d0e12"],
  fog: "#2c3038",
  hemiSky: "#c9d2ea",
  hemiGround: "#1c1d22",
  hemiIntensity: 0.45,
  keyIntensity: 1.7,
  environment: 0.25,
  lineA: "#3ff2ff",
  lineB: "#ff5ccf",
  lineC: "#5d6b85",
  patternOpacity: 0.95,
  glow: 1,
  ground: "#747a88",
  screenGlow: 1,
  floorPool: 1,
};

const DAWN: SkyPalette = {
  backdrop: ["#fbeff0", "#ead7e0", "#c7b3c8", "#8d7f9b"],
  fog: "#d9cbd6",
  hemiSky: "#ffe9ee",
  hemiGround: "#5a5060",
  hemiIntensity: 0.7,
  keyIntensity: 2.2,
  environment: 0.3,
  lineA: "#4fc9d6",
  lineB: "#f27ab4",
  lineC: "#b3a6bb",
  patternOpacity: 0.85,
  glow: 0.3,
  ground: "#cfc3cc",
  screenGlow: 0.35,
  floorPool: 0.3,
};

const DAY: SkyPalette = {
  backdrop: ["#fbfcfd", "#eef1f4", "#dde2e8", "#c6cdd6"],
  fog: "#e7eaee",
  hemiSky: "#ffffff",
  hemiGround: "#9aa0a8",
  hemiIntensity: 0.9,
  keyIntensity: 2.6,
  environment: 0.35,
  lineA: "#5fd3cf",
  lineB: "#f08cbf",
  lineC: "#a9b2bd",
  patternOpacity: 0.9,
  glow: 0,
  ground: "#ffffff",
  screenGlow: 0.1,
  floorPool: 0.08,
};

const DUSK: SkyPalette = {
  backdrop: ["#f6dcc6", "#d9a99b", "#7a5a72", "#3a2e40"],
  fog: "#b58f93",
  hemiSky: "#ffd9c2",
  hemiGround: "#4a3a44",
  hemiIntensity: 0.65,
  keyIntensity: 2.1,
  environment: 0.28,
  lineA: "#46d4e0",
  lineB: "#ff70b0",
  lineC: "#c09aa8",
  patternOpacity: 0.9,
  glow: 0.5,
  ground: "#a8969c",
  screenGlow: 0.65,
  floorPool: 0.6,
};

export type SkyPhase = "night" | "dawn" | "day" | "dusk";

/** 거대 스크린에 띄우는 것: gradient 아틀라스의 몇 번째 판, 또는 Trend 영상 목록의 몇 번째 썸네일 */
export type SkyScreenContent = { kind: "gradient"; index: number } | { kind: "trend"; index: number };

export interface SkyScreenConfig {
  /** 방위각(도). 0°는 시작 지점 쪽(+Z), 180°는 탑 뒤 */
  azimuth: number;
  /** 탑의 축에서 화면 가운데까지의 수평 거리(m) */
  radius: number;
  /** 화면 가운데의 높이(m) */
  height: number;
  /** 화면 폭(m). 높이는 4:3으로 폭의 3/4입니다. */
  width: number;
  /** 아래로 숙인 각(도). 화면은 탑의 축을 향한 뒤 이만큼 아래를 봅니다. 60°를 넘기면 거의 천장처럼 누운 화면입니다. */
  tilt: number;
  /**
   * 축을 향한 방향에서 좌우로 더 돌린 각(도). 양수면 위에서 볼 때 반시계 방향입니다.
   * 0이면 탑의 축을 보고, ±30~80°면 옆으로 비껴 보고, ±90°를 넘기면 바깥을 봅니다(탑 쪽에서는 뒷면이 보임).
   */
  turn: number;
  /** 화면 면 안에서 기울인 각(도) */
  roll: number;
  /** 생김새: 얇은 스크린(flat, 기본) 또는 뒤가 볼록한 브라운관 TV(crt) */
  model?: SkyScreenModel;
  content: SkyScreenContent;
}

/** 거대 스크린의 생김새. crt는 타워 TV의 섀시·화면 지오메트리를 키워 씁니다. */
export type SkyScreenModel = "flat" | "crt";

export const SKY = {
  // ---------- 낮·밤 ----------
  /**
   * 하루의 네 시점과 그 색. 시각(0~24, 소수 가능)이 두 시점 사이에 있으면 두 색 묶음을 선형으로 섞고,
   * 마지막 시점에서 다음 날 첫 시점으로 넘어가며 섞입니다. 같은 색 묶음을 두 번 두면 그 사이는 그대로입니다.
   */
  anchors: [
    { hour: 4.5, phase: "night", palette: NIGHT },
    { hour: 6, phase: "dawn", palette: DAWN },
    { hour: 8, phase: "day", palette: DAY },
    { hour: 17, phase: "day", palette: DAY },
    { hour: 19, phase: "dusk", palette: DUSK },
    { hour: 20.5, phase: "night", palette: NIGHT },
  ] as ReadonlyArray<{ hour: number; phase: SkyPhase; palette: SkyPalette }>,
  /** `?time=` 인자에 숫자 대신 쓸 수 있는 이름과 그 시각 */
  keywords: { night: 0, dawn: 6, day: 13, dusk: 19 } as Readonly<Record<SkyPhase, number>>,
  /** 시각을 다시 읽는 간격(ms). 네 시점 사이가 1.5~9시간이라 1분 동안의 색 변화는 눈에 띄지 않습니다. */
  refreshMs: 60_000,
  /**
   * HUD 글자색을 고르는 문턱: 배경의 바깥쪽(셋째·넷째 색의 평균) 상대 휘도가 이보다 밝으면 어두운 글자를 씁니다.
   * 0.18은 검은 글자(#0b0b0d)와 흰 글자(#f4f5f7)의 대비가 같아지는 휘도입니다.
   */
  lightToneLuminance: 0.18,

  // ---------- 거대 스크린 ----------
  // 예전 "그리드 시스템"의 모니터 군집처럼 제각각 떠서 탑 위의 허공을 채웁니다. 장식이라 포인터·C의 대상이 아닙니다.
  // 전부 탑을 바라보면 닫힌 느낌이라, 일부는 옆으로 비껴 보고(turn ±30~80°), 일부는 바깥을 보고(|turn| > 90°),
  // 일부는 크게 눕거나(tilt 55° 이상) 구릅니다(|roll| 15° 이상). 시작 화면에 보이는 몇 장은 화면이 보이게 ±45° 안에서만 돌립니다.
  // 탑(밑반지름 8.6m, 첨탑 끝 37.6m)과 걸어 다니는 영역(반지름 44m)의 위쪽 바깥에 둡니다. 겹침과 충돌, 방향의 다양함은 lib/sky.test.ts가 확인합니다.
  screens: [
    // 시작 화면에서 탑 양옆으로 보이는 줄. 탑이 가운데 ±14°쯤을 가리므로 그 바깥, 수평에서 20° 안쪽에 둡니다.
    { azimuth: 144.5, radius: 98, height: 29, width: 22, tilt: 12, turn: -30, roll: 6, content: { kind: "trend", index: 0 } },
    { azimuth: 215.5, radius: 100, height: 31, width: 16, tilt: 14, turn: 28, roll: -9, model: "crt", content: { kind: "gradient", index: 0 } },
    { azimuth: 154, radius: 70, height: 34, width: 16, tilt: 18, turn: 42, roll: -14, content: { kind: "gradient", index: 1 } },
    { azimuth: 204, radius: 66, height: 38, width: 12, tilt: 22, turn: -36, roll: 12, model: "crt", content: { kind: "trend", index: 1 } },
    // 탑 바로 뒤: 조금 올려다보거나 옆으로 비켜서면 보입니다
    { azimuth: 180, radius: 72, height: 54, width: 26, tilt: 30, turn: 18, roll: -10, content: { kind: "gradient", index: 2 } },
    { azimuth: 180, radius: 122, height: 22, width: 24, tilt: 8, turn: 155, roll: 20, content: { kind: "gradient", index: 0 } },
    // 탑 위의 높은 줄: 끝까지 올려다보면(시선 약 60° 위) 보입니다. 크게 눕히고 굴립니다.
    { azimuth: 126, radius: 62, height: 62, width: 18, tilt: 58, turn: -50, roll: 25, content: { kind: "gradient", index: 1 } },
    { azimuth: 238, radius: 62, height: 66, width: 14, tilt: 40, turn: 60, roll: -18, model: "crt", content: { kind: "gradient", index: 2 } },
    { azimuth: 145, radius: 48, height: 88, width: 16, tilt: 72, turn: 30, roll: 35, content: { kind: "gradient", index: 0 } },
    { azimuth: 215, radius: 48, height: 84, width: 14, tilt: 62, turn: -75, roll: -28, content: { kind: "gradient", index: 1 } },
    { azimuth: 180, radius: 40, height: 94, width: 18, tilt: 78, turn: 0, roll: 40, content: { kind: "trend", index: 2 } },
    // 옆과 뒤: 탑을 돌거나 뒤를 돌아보면 보입니다. 여기는 바깥이나 옆을 보는 화면이 많습니다.
    { azimuth: 96, radius: 76, height: 45, width: 22, tilt: 24, turn: 120, roll: 15, content: { kind: "trend", index: 3 } },
    { azimuth: 268, radius: 82, height: 46, width: 15, tilt: 25, turn: -110, roll: -12, model: "crt", content: { kind: "gradient", index: 2 } },
    { azimuth: 58, radius: 92, height: 38, width: 18, tilt: 18, turn: -165, roll: 10, content: { kind: "gradient", index: 1 } },
    { azimuth: 304, radius: 98, height: 34, width: 16, tilt: 18, turn: 70, roll: 22, model: "crt", content: { kind: "gradient", index: 0 } },
    { azimuth: 18, radius: 70, height: 58, width: 16, tilt: 45, turn: 140, roll: -30, content: { kind: "gradient", index: 2 } },
  ] as readonly SkyScreenConfig[],
  /** 얇은 스크린 둘레 섀시의 두께(m)와 앞뒤 깊이(m) */
  screenBezel: 0.6,
  screenDepth: 0.8,
  /**
   * 브라운관 TV의 앞뒤 길이 배율. 타워 TV 섀시를 화면 폭에 맞춰 그대로 키우면(폭 16m에 뒤통수 14m) 너무 길어
   * 앞뒤만 이만큼 줄입니다. 1이면 타워 TV와 같은 비례입니다.
   */
  crtDepthScale: 0.6,

  // ---------- 사이버 무늬 ----------
  patterns: {
    /** 하늘에 띄우는 판의 수. 네 가지 무늬(동심원, 톱니 바퀴, 구슬 고리, 굵은 호)를 번갈아 씁니다. */
    count: 26,
    /** 탑의 축에서 판까지의 거리(m) 범위. 거대 스크린(최대 약 125m)보다 멀리 둡니다. */
    distance: [165, 250] as const,
    /** 판의 지름(m) 범위 */
    size: [36, 120] as const,
    /** 수평선에서 올려다본 각(도) 범위 */
    elevation: [2, 78] as const,
    /** 판이 제자리에서 도는 빠르기(rad/s) 범위. 방향은 판마다 다릅니다. 동작 줄이기 설정에서는 돌리지 않습니다. */
    spin: [0.01, 0.05] as const,
    /**
     * 판이 탑 가운데(높이 20m)를 바로 보는 방향에서 비껴 난 각(도) 범위. 판마다 이 범위에서 각을, 0~360°에서 비끼는 쪽을 고릅니다.
     * 클수록 타원으로 납작하게 보입니다. 위 끝을 70° 안쪽에 두어 판이 선 한 줄처럼 보이지 않게 합니다(lib/sky.test.ts가 걷는 영역에서 확인).
     */
    skew: [4, 60] as const,
    seed: 1121,
  },
} as const;
