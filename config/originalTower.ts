// 원작 탑(1988~2022, TV 1,003대)의 배치. 「다다익선 오마주 시나리오」 4절의 단별 표를 그대로 씁니다.
// 실제 치수이고(캐릭터 키 1m), 모니터 단을 다 쌓으면 약 10.4m라서 단 사이 철골 틀과 수직봉으로 전체 높이 18.5m를 맞춥니다 [추정].
// 배치 계산은 lib/originalTower.ts, 시기별 모습은 lib/eraTower.ts, 그리기는 components/canvas/OriginalTower.tsx입니다.
// node --test에서도 불러오므로 다른 모듈을 import하지 않습니다.

/** 브라운관 크기(인치). 모델은 public/models/crt<크기>.glb입니다. */
export type CrtSize = 25 | 20 | 14 | 10 | 6;

export interface CrtSpec {
  /** 본체 폭 × 높이 × 깊이(m). 원점은 바닥 가운데, 정면 +Z */
  size: readonly [number, number, number];
  /** 보이는 화면의 가운데(본체 원점 기준, m). 6인치만 x가 0이 아닙니다(오른쪽에 조작부). */
  screenCenter: readonly [number, number, number];
}

/** 모델의 치수와 화면 자리. assets-src/model-specs.json(모델 빌드가 manifest에서 뽑은 값)과 같아야 합니다(테스트). */
export const CRT_SPECS: Record<CrtSize, CrtSpec> = {
  25: { size: [0.6119, 0.526, 0.4844], screenCenter: [0, 0.2895, 0.215] },
  20: { size: [0.4999, 0.4323, 0.458], screenCenter: [0, 0.238, 0.2056] },
  14: { size: [0.358, 0.3131, 0.372], screenCenter: [0, 0.172, 0.1677] },
  10: { size: [0.268, 0.2339, 0.292], screenCenter: [0, 0.1275, 0.1311] },
  6: { size: [0.198, 0.1447, 0.214], screenCenter: [-0.019, 0.076, 0.09] },
};

export const CRT_SIZES: readonly CrtSize[] = [25, 20, 14, 10, 6];

/** 복원(2019~2022) 때 위쪽 266대를 바꾼 LCD(public/models/lcd<크기>.glb). 브라운관과 같은 상자(원점·폭·높이·깊이)를 차지합니다. */
export type LcdSize = 10 | 6;

export interface LcdSpec {
  size: readonly [number, number, number];
  /** 화면(표시 영역)의 가운데와 폭·높이. 브라운관보다 앞(얇은 패널의 앞면)이고 넓습니다. */
  screenCenter: readonly [number, number, number];
  screenSize: readonly [number, number];
}

/** LCD 치수. assets-src/model-specs.json(lcd10, lcd6)과 같아야 합니다(테스트). */
export const LCD_SPECS: Record<LcdSize, LcdSpec> = {
  10: { size: [0.268, 0.2339, 0.292], screenCenter: [0, 0.1275, 0.1447], screenSize: [0.2458, 0.1843] },
  6: { size: [0.198, 0.1447, 0.214], screenCenter: [0, 0.076, 0.1057], screenSize: [0.1326, 0.0994] },
};

export const LCD_SIZES: readonly LcdSize[] = [10, 6];

/** 한 단의 바깥 벽: 같은 크기(들)의 TV를 고리로 세워 rows줄 쌓습니다. 섞인 크기는 고리 위에 고르게 흩어 둡니다. */
export interface TierSpec {
  name: string;
  rows: number;
  /** 한 줄의 구성. 1층만 25인치 30대 + 20인치 2대입니다. */
  ring: ReadonlyArray<{ size: CrtSize; count: number }>;
  /** 단의 윗면(턱)에 위를 보고 누운 TV. 고리 여러 겹이면 안쪽부터 */
  top?: { size: CrtSize; rings: readonly number[] };
  /** 이 단의 아래에 두는 철골 틀의 높이(아래 단 윗면에서 이 단의 첫 줄까지) */
  frame: number;
}

export const ORIGINAL_TOWER = {
  /** 고리 안에서 TV 사이의 틈과 줄 사이의 틈(m) */
  gap: 0.014,
  rowGap: 0.01,
  /**
   * 기단: 10인치 346대가 위를 향해 누운 4겹 동심원(바깥부터 87, 87, 86, 86). 바깥 고리가 가장 낮고 안쪽으로 갈수록 한 단씩 높아집니다.
   * 누운 TV는 폭(0.268m)이 지름 방향, 높이(0.234m)가 둘레 방향이라 고리 하나가 반지름 0.28m를 차지합니다.
   * 바깥 끝 반지름 약 4.3m(시나리오 "약 4.2m", 레퍼런스 "폭 8.5m"), 안쪽 끝 약 3.2m로 1층 벽(약 3.2m) 바로 바깥입니다.
   */
  base: {
    size: 10 as CrtSize,
    rings: [87, 87, 86, 86] as readonly number[],
    /** 바깥 고리의 가운데 반지름과 고리 사이 간격 */
    outerRadius: 4.17,
    ringStep: 0.28,
    /** 바깥 고리가 놓이는 높이와 안쪽 고리마다 더 높아지는 양 */
    floor: 0.12,
    rise: 0.1,
  },
  tiers: [
    { name: "1층", rows: 3, ring: [{ size: 25, count: 30 }, { size: 20, count: 2 }], top: { size: 25, rings: [31] }, frame: 0.55 },
    { name: "2층", rows: 3, ring: [{ size: 25, count: 24 }], top: { size: 20, rings: [30] }, frame: 0.75 },
    { name: "3층", rows: 3, ring: [{ size: 20, count: 23 }], top: { size: 14, rings: [30] }, frame: 0.75 },
    { name: "4층", rows: 3, ring: [{ size: 14, count: 21 }], top: { size: 10, rings: [22, 28] }, frame: 0.75 },
    { name: "5층", rows: 9, ring: [{ size: 10, count: 16 }], top: { size: 10, rings: [12] }, frame: 0.75 },
    { name: "옥개", rows: 13, ring: [{ size: 6, count: 4 }], frame: 0.7 },
  ] as readonly TierSpec[],
  /**
   * 수직봉: 옥개 위로 솟은 봉에 6인치 8대(4대씩 두 줄, 사방을 봄)와 꼭대기의 빨간 전구. 전구 꼭대기가 탑 전체 높이(18.5m)입니다.
   * monitorsAt은 옥개 윗면에서 봉의 TV 첫 줄까지의 높이입니다.
   */
  pole: { size: 6 as CrtSize, rows: 2, perRow: 4, monitorsAt: 0.9, radius: 0.05, bulbRadius: 0.13 },
  height: 18.5,
  /** 대각선 채널 줄의 폭(칸 수). 같은 줄의 TV는 같은 채널을 틉니다. */
  stripe: 2,
  /** 배치가 정확한지 테스트가 확인하는 대수(시나리오 4절의 검산) */
  total: 1003,
} as const;

/** 화면 채널 세 가지(시나리오 7절: 직접 만든 시험 신호, 빠른 컷의 추상 도형, 지금의 gradient). 백남준의 원본 영상은 쓰지 않습니다. */
export const TOWER_CHANNELS = ["signal", "shapes", "gradient"] as const;
export type TowerChannel = (typeof TOWER_CHANNELS)[number];
