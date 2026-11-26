// 복원 네 단계(5a 비계, 5b 장막, 5c 수리, 5d 해체)의 값. 「다다익선 오마주 시나리오」 2절 5a~5d, 3절(충돌), 4절(LCD 266대), 6절(물리)을 따릅니다.
// 비계의 구조는 자료가 없어 일반 시스템 비계 규격에서 가져온 [추정] 값입니다(레퍼런스 4절: 파이프 48.6mm, 층고 약 1.8~2m, 18.5m에 9~10층).
// 장막(회색 천 가로 띠, 이음이 띠의 경계)과 경사로 난간에 걸친 가로 파이프·노란 클램프는 레퍼런스 2.4절에서 영상으로 본 것입니다.
// 시간 값은 모두 구간 안의 진행(local, 0~1)입니다. 계산은 lib/restoration.ts, 그리기는 components/canvas/Restoration.tsx·OriginalTower.tsx.
// node --test에서도 불러오므로 다른 모듈을 import하지 않습니다.

/**
 * 비계(5a에 올라가고 5d에 위에서부터 내려옴). 층마다 그 높이의 탑 단을 따라 안으로 들어오는 계단꼴 고리 한 겹(안쪽 기둥 줄, 바깥 기둥 줄)입니다.
 * 층 k(높이 k × 층고 ~ (k + 1) × 층고)의 안쪽 줄 반지름은 그 높이에 걸친 탑 부분(기단, 단의 벽, 단 윗면의 누운 TV, 수직봉의 TV·봉·전구)의
 * 바깥 반지름에 작업 여유를 더한 값 중 가장 큰 것이고(lib/restoration의 scaffoldRings, 반지름은 lib/originalTower의 배치에서 읽음),
 * 바깥 줄은 거기서 width만큼 바깥입니다. 위층 고리가 아래층보다 작으면 그 사이 발판이 안쪽으로 늘어나(장선을 내밀고 그 끝에 가로대) 계단을 닫습니다.
 * 늘어난 발판 아래의 비스듬한 브래킷은 두지 않았습니다: 벽과 안쪽 기둥 사이로 떼어 낸 TV가 지나가는 자리라서입니다(단순화).
 * 반지름·칸 수는 [추정]입니다(실제 비계의 도면은 자료에 없음).
 */
export const SCAFFOLD = {
  /** 탑 단의 벽 앞면에서 안쪽 기둥 줄까지의 작업 여유. 떼어 낸 TV(깊이 0.48m까지)를 벽과 기둥 사이에서 빼낼 만큼입니다. */
  clearance: 0.75,
  /** 기단(누운 TV 4겹, 바깥 끝 약 4.3m)에서 맨 아래 층 안쪽 줄까지의 여유(맨 아래 층 안쪽 줄이 약 4.9m) */
  baseClearance: 0.6,
  /** 단 윗면에 누운 TV(그 단의 앞면 반지름 안)에서 기둥까지의 여유 */
  crownGap: 0.1,
  /** 안쪽 줄과 바깥 줄 사이(발판 폭) */
  width: 1.05,
  /** 안쪽 줄의 가장 작은 반지름(수직봉 둘레에서도 한 칸이 사람 폭보다 넓게) */
  minInner: 1.05,
  /** 바깥 줄의 칸 길이 목표(m). 층마다 칸 수 = 둘레 ÷ 이 값을 짝수로 반올림(minBays 이상) */
  bayLength: 1.87,
  minBays: 6,
  /** 발판 한 장의 폭 목표(늘어난 발판은 장 수가 늘어남) */
  plankWidth: 0.5,
  /** 층 수와 층고. 맨 위 발판이 18.5m(탑 꼭대기 높이)이고 그 위 난간까지 19.5m입니다. 천장은 22m입니다. */
  lifts: 10,
  liftHeight: 1.85,
  /** 비계 파이프 지름 48.6mm의 반지름 */
  pipeRadius: 0.0243,
  /** 받침 잭: 바닥판 한 변, 나사 기둥 높이·반지름 */
  jack: { plate: 0.16, height: 0.25, stem: 0.017 },
  /** 맨 아래 가로대(발목 높이) */
  kicker: 0.35,
  /** 바깥 난간: 발판 위 높이 두 줄 */
  rails: [0.5, 1.0] as readonly number[],
  /** 발판: 한 칸에 지름 방향으로 두 장, 두께, 장 사이 틈 */
  plank: { perBay: 2, thickness: 0.04, gap: 0.03 },
  /** 클램프(이음쇠) 한 변 */
  clamp: 0.085,
  /** 대각 버팀대: 바깥 면에 칸 하나 건너 하나씩. 팰릿 방위의 칸(떼어 낸 TV가 지나가는 통로, [추정])에는 두지 않습니다. */
  braceEvery: 2,
  /**
   * 세우는 차례. 쌓인 양 B(0 ~ lifts + aroundDelay)가 층 k의 부품을 차례로 세웁니다. 부품마다 (시작, 길이)를 층 안의 비율로 주고,
   * 둘레를 따라 aroundDelay만큼 늦게 시작해 한 층이 한 바퀴 돌며 섭니다. 해체는 같은 함수를 거꾸로(위층, 난간부터) 씁니다.
   */
  order: {
    jack: [0, 0.15],
    post: [0.1, 0.35],
    ledger: [0.35, 0.3],
    plank: [0.55, 0.25],
    rail: [0.7, 0.3],
  } as Record<"jack" | "post" | "ledger" | "plank" | "rail", readonly [number, number]>,
  aroundDelay: 0.2,
  /** 5a에서 세우는 구간, 5d에서 내리는 구간(5d 앞 절반. 뒤 절반은 시험 가동, TRIAL_RUN) */
  build: { start: 0.05, end: 0.92 },
  dismantle: { start: 0.1, end: 0.48 },
  /** 발판이 놓이기 전 떠 있는 높이(위에서 내려앉음) */
  plankDrop: 0.6,
} as const;

/**
 * 장막(5b에 아래부터 한 띠씩 덮고, 5c에 반투명, 5d 처음에 위에서부터 걷힘). 비계 층마다 띠 한 장이 그 층 고리의 바깥 줄 바로 바깥(offset)에
 * 걸려 비계의 계단꼴을 따릅니다. 띠 k는 층 k의 바닥 발판 난간 위(k × 층고 + 맨 위 난간 높이)부터 다음 발판 난간 위까지이고(맨 아래 띠는 바닥부터),
 * 고리가 안으로 들어오는 곳은 띠의 위 끝에 수평 덮개를 둡니다. 띠 사이 틈이 이음선입니다.
 */
export const SHROUD = {
  /** 바깥 기둥 줄과 클램프 바로 바깥 */
  offset: 0.11,
  /** 띠 수(비계 층 수와 같아야 함, 테스트) */
  bands: 10,
  seam: 0.035,
  /** 천의 주름: 둘레에 이 수만큼 물결, 깊이(m) */
  folds: 56,
  foldDepth: 0.035,
  color: "#8e918d",
  /** 5b에서 띠를 덮는 구간 */
  wrap: { start: 0.08, end: 0.88 },
  /** 5c: 반투명해지는 구간과 그 불투명도, 끝 무렵 다시 짙어짐(수리 끝) */
  sheer: { start: 0, end: 0.12, opacity: 0.3 },
  reseal: { start: 0.88, end: 1, opacity: 0.85 },
  /** 5d에서 띠를 걷는 구간(위에서부터) */
  remove: { start: 0, end: 0.2 },
  /** 카메라를 막는 불투명도의 문턱 */
  occludeAt: 0.6,
} as const;

/** 경사로 난간에 걸친 가로 파이프(5b, 노란 클램프). 장막 쪽 끝은 장막 바로 바깥, 다른 끝은 경사로 안쪽 난간 위입니다. */
export const RAMP_TIES = {
  /** 둘레에 놓는 방위 수 */
  azimuths: 8,
  /** 사람 머리 위(이 높이 미만은 두지 않음)와 비계 위 끝 */
  minHeight: 2.6,
  maxHeight: 19,
  /** 난간 손잡이 위에 얹히는 높이 */
  above: 0.06,
  /** 난간 바깥으로 나온 길이 */
  overhang: 0.12,
  yellow: "#e8b417",
} as const;

/** 5c 수리: 모니터를 떼어 팰릿에 내려놓음(물리), 번호표, 점검 화면, 위쪽 266대 LCD 교체 */
export const REPAIR = {
  /**
   * 떼어 낼 TV: 팰릿마다 (단, 크기). 팰릿 방위 가까운 벽 TV를 고릅니다. 데스크톱은 팰릿마다 2단 × 4대, 휴대폰은 1단 × 4대.
   * LCD로 바뀌는 위쪽(5층·옥개·4층 윗면)은 고르지 않습니다.
   */
  pallets: [
    { azimuth: 0.8, tier: 0 },
    { azimuth: -0.8, tier: 1 },
    { azimuth: Math.PI - 0.8, tier: 2 },
    { azimuth: Math.PI + 0.8, tier: 3 },
  ] as ReadonlyArray<{ azimuth: number; tier: number }>,
  palletRadius: 7.7,
  /** 팰릿 치수(둘레 방향 폭, 높이, 지름 방향 깊이) */
  palletSize: [1.3, 0.14, 1.1] as readonly [number, number, number],
  layers: { desktop: 2, phone: 1 },
  perLayer: 4,
  /**
   * 나르는 길(lib/restoration의 carryRoute): 벽에서 정면으로 빼(벽 앞 standoff) → 그 높이 층의 통로 칸 가운데 방위로 돌며 층 바닥 발판 위
   * gateLevel 높이로(난간 위, 위 발판 아래) → 통로 칸으로 곧게 비계 밖 exitRadius까지 → 거기서 내려 팰릿 위 hover만큼 → 쌓을 자리 위로 → 내려놓는 높이.
   * 비계 밖에서 내려오는 동안 팰릿을 보는 쪽(탑 쪽)으로 돕니다.
   */
  standoff: 0.06,
  gateLevel: 1.1,
  exitRadius: 6.6,
  hover: 0.15,
  /** 길의 구간마다 시간을 길이에 비례해 나누되 이만큼(m)을 더해 짧은 구간도 멈칫하게 보이게 합니다. */
  pause: 0.25,
  /** 나르는 길이(local), 떼기 시작하는 구간, 내려놓는 높이(쌓인 자리 위), 떨어지는 길이(local, 물리가 없을 때) */
  carry: 0.12,
  pull: { start: 0.08, end: 0.32 },
  dropHeight: 0.3,
  fall: 0.03,
  /** 다시 다는 구간(위 단부터), 들어 올리는 길이 */
  reinstall: { start: 0.58, end: 0.76 },
  lift: 0.02,
  /** 번호표가 보이는 구간 */
  tags: { start: 0.03, end: 0.97 },
  /** 점검 화면: 남은 브라운관은 이 구간 안에서 TV마다 window 동안 켜짐 */
  tests: { start: 0.08, end: 0.74, window: 0.16 },
  /** LCD 교체: 위에서 아래로, TV마다 window 동안 브라운관이 빠지고 LCD가 들어옴(앞으로 slide만큼). LCD는 testEnd까지 점검 화면 */
  lcd: { start: 0.4, end: 0.8, window: 0.04, slide: 0.25, testEnd: 0.92 },
} as const;

/** 물리(Rapier). 묶음은 5a 무렵(5c 시작 0.39보다 앞)부터 받습니다(13a의 CollapsePhysics와 같은 @react-three/rapier 묶음을 나눠 씀). */
export const RESTORE_PHYSICS = {
  preloadAt: 0.3,
  /** 물리 몸이 잠들지 않아도 이 시간(s)이 지나면 그 자리를 쉬는 자세로 적고 몸을 지웁니다. */
  maxSeconds: 4,
  /** 물리에서 계산식 자세로 넘길 때 섞는 시간(s). 시나리오 6절의 "현재 자세에서 원래 자세로 보간"입니다. */
  blendSeconds: 0.35,
  /** 내려놓을 때 기울기(rad)와 옆 흔들림(m)의 최대 */
  tilt: 0.1,
  jitter: 0.03,
} as const;

/** 홀 조명: 복원 중 작업등(2018 소등의 어두움보다 밝게). 5a 처음에 켜지고 5d 가운데(해체가 끝나고 시험 가동이 시작될 무렵) 다시 어두워집니다. */
export const WORK_LIGHT = {
  level: 0.55,
  on: { start: 0, end: 0.3 },
  off: { start: 0.4, end: 0.6 },
} as const;

/**
 * 5d 뒤 절반의 시험 가동. 「다다익선 레퍼런스」 2.5절의 [확인] 사실(에스콰이어): 2022년 1월 17일부터 여섯 달 동안 시험 가동했고, 그동안 정해진 시각에 맨 아래 줄부터
 * 한 줄씩 켜졌습니다. 그 모습을 rows 구간 안에서 맨 아래 줄부터 한 줄씩 켜는 것으로 그립니다. 화면 밝기 level(재점등 뒤 1)은 [추정]입니다
 * (시험 가동이 정식 재점등보다 어둡게 보이게 고른 값).
 */
export const TRIAL_RUN = {
  rows: { start: 0.55, end: 0.95 },
  level: 0.35,
} as const;

/** 6 재점등: 시험 가동의 모습(모두 켜짐, 어두움)에서 시작해 화면이 끝까지 밝아지고(level 구간), 그 뒤 꼭대기 전구가 켜짐 */
export const RELIGHT = {
  level: { start: 0.05, end: 0.5 },
  bulbAt: 0.6,
} as const;
