// Phase 13c: 깨기(X), 봇 점령 잠금, 안테나의 "신호 끊기"와 탈출 결말, 갇혀 있던 사람들, NPC 안내, 쓰러진 TV를 밟고 오르기의 값.
// 계산은 lib/escape.ts(순수 함수와 테스트), 그리기는 components/canvas/Escape.tsx·People.tsx·TowerNoise.tsx, 물리는 NoisePhysics.tsx입니다.
// 모든 값은 직접 보고 고른 [추정]입니다. node --test에서도 불러오므로 다른 모듈을 import하지 않습니다.

/** 깨기: X를 길게(터치는 "깨기" 버튼). 7b·7c의 미래 세계에서 C와 같은 대상(앞에 선 탑 화면)이나 첨탑 끝 안테나에서 */
export const BREAK = {
  /** 누르고 있어야 하는 시간(s). 둥근 게이지가 이 동안 찹니다 */
  holdSeconds: 0.5,
  /** 다 찼을 때 진동(ms, navigator.vibrate가 있는 기기만) */
  vibrateMs: 28,
  /** 금이 이웃 화면으로 번지는 빠르기(m/s, 화면 가운데 사이 거리)와 번지는 끝(m). 필터 버블이 번지는 것의 반대 */
  spreadSpeed: 1.6,
  radius: 3.2,
  /** 버블의 근원(마지막으로 본 화면)을 깨면 더 멀리 번짐(m) */
  sourceRadius: 9,
} as const;

/** 봇 점령 잠금: 봇이 캐릭터를 둘러싸면 이동·점프·깨기가 잠기고, 7b 앞(< 0.70)으로 스크롤해야 풀립니다 */
export const OCCUPY = {
  /** 점령을 재는 반지름(m)과 봇 한 마리가 차지하는 넓이(m², 떨어지기 간격을 넣은 값) */
  radius: 1.7,
  area: 0.25,
  /** 필터 버블(② 구)이 선 뒤, 이 비율 이상이 dwell초 동안 이어지고 그동안 캐릭터가 stillSpeed보다 느리면 잠김 */
  lockAt: 0.5,
  dwell: 3.5,
  stillSpeed: 0.7,
  /** 재는 간격(s) */
  every: 0.2,
} as const;

/** 탈출 결말("신호 끊기"). 시각은 연출 시작부터의 초(E). 미래 전환(7a)처럼 스크롤·조작을 잠그고 레터박스와 건너뛰기를 둡니다 */
export const ESCAPE = {
  /** 안테나에 닿았다고 보는 자리: 맨 위 단의 턱 위(발 높이가 턱 − minDrop 이상)이고 축에서 reach(m) 안 */
  antenna: { reach: 2.2, minDrop: 0.15 },
  /** 전체 길이(s) */
  seconds: 13,
  /** 화면이 위에서부터 깨지는 구간(E, 꼭대기 → 밑동) */
  shatter: [0.2, 3.4] as const,
  /** 암전(E): 이 사이에 캐릭터를 땅의 자리로 옮기고 카메라를 넓은 자리로 컷합니다 */
  blackout: [2.1, 3.1] as const,
  /** 탑이 무너지는 구간(E): TV는 위에서부터 이 구간 안에 떨어지기 시작합니다 */
  collapse: [3.3, 7.6] as const,
  /** 떨어지는 TV가 바깥으로 튀는 빠르기(m/s)의 범위 */
  kick: [0.25, 1.5] as const,
  /** 쌓기 격자(m)와 한 칸에 쌓이는 높이의 상한(m, 무너진 판 위에서부터). 이미 그만큼 쌓인 칸에 떨어진 TV는 바깥 칸으로 굴러감 */
  cell: 0.75,
  pileMax: 1.2,
  /** 단의 속 기둥·턱 판이 주저앉는 구간(E)과 끝 높이(단마다 판 두께만큼 겹쳐 쌓임) */
  sink: [3.8, 7.8] as const,
  plateStack: 0.32,
  /** 갇혀 있던 사람들이 밑동에서 나와 걷는 구간(E) */
  people: [6.6, 11.6] as const,
  /** 봇이 하나씩 사라지는 구간(E). 캐릭터에게 가까운 봇부터(둘러싼 고리가 열림) */
  bots: [7.2, 11.2] as const,
  /** 카메라가 넓은 자리에서 추적 자세로 돌아오는 구간(E) */
  cameraBack: [11.0, 13.0] as const,
  /** 옮겨 놓는 땅의 자리: 탑 축에서 거리(m). 방위는 캐릭터가 오른 계단 쪽(정면 +Z 기준으로 같은 방위) */
  groundDistance: 22,
  /** 컷 전 카메라: 축에서 거리, 꼭대기 위로 높이, 겨누는 곳이 꼭대기에서 내려간 거리(m) */
  high: { distance: 30, lift: 12, drop: 12 },
  /** 넓은 자리의 카메라: 축에서 거리, 높이, 겨누는 높이(m), 연출 동안 도는 각(rad). 무너진 뒤(collapse 끝)에는 near로 다가감 */
  wide: { distance: 36, height: 13, aim: 10, orbit: 0.35, fov: 46, near: { distance: 24, height: 6.5, aim: 2 } },
  /** 연출 중 조명: 깨짐이 다 내려오면 이 배율, 정적(cameraBack 시작)부터 7c와 같은 어두움 */
  dim: 0.5,
  /** 끝나면 스크롤을 옮겨 놓는 진행률(7c 질문의 판이 보이는 자리). 연출 중 7c의 정적(화면 꺼짐·빨간 전구)은 cameraBack 시작부터 */
  settle: 0.935,
  /** Rapier 몸으로 떨어지는 TV 수(캐릭터에게 가까운 것), 기기 등급별 */
  pool: { desktop: 24, phone: 8 },
} as const;

/** 갇혀 있던 사람들(자리표시 모형. Fable의 사람 모형이 오면 components/canvas/peopleModel.ts에서 바꿈) */
export const PEOPLE = {
  count: { desktop: 40, phone: 16 },
  /** 걷는 빠르기(m/s), 무너진 더미에서 나오는 반지름과 멈춰 서는 고리(m, 축에서) */
  walkSpeed: 1.5,
  emerge: 3,
  /** 무너진 더미(축에서 약 11.5m까지) 바깥, 땅의 자리(22m) 안 */
  ring: [13, 18] as const,
  /** 키 배율 범위(모형은 약 1m) */
  scale: [0.88, 1.06] as const,
} as const;

/** NPC "숨은 나"의 안내(7b·탈출) */
export const GUIDE = {
  /** 캐릭터 옆에 서는 거리(m)와 안테나 쪽(계단 어귀)으로 비키는 몫 */
  distance: 2.2,
  /** 길에서 옆으로 비키는 거리(m) */
  side: 1.4,
  /** 걸음 빠르기(m/s) */
  speed: 2.6,
  /** 말(짧게). 말을 걸면(C) HUD에 뜹니다. 깨기 전·깬 뒤·안테나 근처 */
  lines: {
    breakFirst: "화면을 깨. 길게 눌러.",
    toAntenna: "안테나로. 꼭대기에서 길게.",
    atAntenna: "지금. 신호를 끊어.",
    escape: "나가자. 이쪽이야.",
    done: "…고마워.",
  },
} as const;
