// 7b 노이즈의 세 장면(① 증식, ② 필터 버블, ③ 과잉)과 7c 질문의 값. 계산은 lib/noise.ts·lib/crowd.ts(순수 함수와 테스트),
// 그리기는 components/canvas/Noise.tsx·TowerNoise.tsx·Sky.tsx, 물리는 NoisePhysics.tsx(Rapier, 지연 로드)입니다.
// 시각(l)은 7b 구간 안의 진행(0~1, 진행률 0.70~0.92)입니다. 앞 장면은 사라지지 않고 쌓입니다.
// 모든 값은 직접 보고 고른 [추정]입니다. node --test에서도 불러오므로 다른 모듈을 import하지 않습니다.

/** 기기 등급. 휴대폰(굵은 포인터)은 무리·블록·복제 수를 줄입니다(복원의 phone 등급과 같은 판정). */
export type NoiseLevel = "desktop" | "phone";

export const NOISE = {
  /** ① 증식: 봇 「방울」 */
  bots: {
    /** 첫 봇이 나오는 l */
    firstAt: 0.02,
    /** 처음 나오는 수 */
    initial: 5,
    /** 이만큼(l) 지날 때마다 수가 두 배. 계단처럼 한 번에 두 배가 되지 않고 l을 따라 한 마리씩 늘어납니다(lib/noise의 botCount) */
    doubleEvery: 0.06,
    /** 기기별 상한(그리는 수)과 Rapier 몸을 주는 가까운 봇 수 */
    cap: { desktop: 640, phone: 160 },
    pool: { desktop: 24, phone: 8 },
    /** 봇 키(m)에 곱하는 배율의 범위. 모델은 0.62m */
    scale: [0.9, 1.12] as const,
    /** 걷는 빠르기 상한(m/s). 캐릭터가 걷는 3.2m/s보다 느려 언제든 뚫고 걸어 나갈 수 있습니다. 모델의 달리기는 1.9m/s */
    maxSpeed: 1.7,
    /** 빠르기를 바꾸는 가속(m/s²) */
    accel: 5,
    /** 서로 떨어지려는 거리(m, 몸 폭 0.26m)와 세기. 0.36 → 0.5로 늘림(한 마리씩 읽히게) */
    separation: 0.5,
    separationStrength: 14,
    /** 캐릭터 둘레를 비워 두는 반지름(m). 이 안에 들어온 봇은 바로 밀려납니다(캐릭터가 밀어냄) */
    clearance: 0.72,
    /** 캐릭터에 이만큼 가까우면 다가오기를 멈춤(m). 번호가 뒤인 봇은 앞 봇들이 차지한 원판(prewarm.area)의 가장자리에서 멈춤(lib/crowd) */
    arrive: 1.0,
    /** 공간 해시 칸(m) */
    cell: 0.5,
    /** 봇이 나오는 곳: 다섯째마다 하늘의 오류 화면, 나머지는 탑의 오류 화면(lib/screenBots의 botSource) */
    skyEvery: 5,
    /** setCrowdSize의 기본 한도: 한 번에 이보다 많이 태어나면 burst(테스트·다른 호출용). 장면(Noise.tsx)은 아래 jump로 고릅니다 */
    burst: 12,
    /**
     * 한 프레임에 진행률이 이보다 많이 앞으로 가거나(큰 점프·?era=) 뒤로 갔다 오면, 새 봇은 화면에서 나오지 않고 캐릭터 둘레에 바로 섭니다.
     * 그보다 작은 스크롤이면 한꺼번에 태어난 봇도 화면에서 하나씩(emerge.rate) 나옵니다. [추정]
     */
    jump: 0.02,
    /** 바로 설 때의 원판: 안쪽 반지름과 한 마리당 넓이(m²) */
    prewarm: { inner: 1.0, area: 0.28 },
    /** 몸이 이보다 느리면 서 있는 자세(m/s) */
    idleSpeed: 0.22,
    /**
     * 카메라 쪽 부채꼴: 캐릭터에서 카메라 쪽으로 reach(m) 안, 사이각 cos 이상이면 옆으로 비킴(세기 strength × 최고 빠르기).
     * 0.82 무렵 640마리가 화면 아래를 자갈 더미처럼 메우던 것을 풀어 캐릭터와 둘레의 봇이 한 마리씩 읽히게 합니다. [추정]
     */
    viewCone: { reach: 7.5, cos: 0.8, strength: 8 },
  },
  /**
   * ① 오류 화면과 화면에서 나오는 봇(7b 문과 하늘 판을 대신함). 계산은 lib/screenBots.ts, 그림은 components/canvas/errorScreens.ts.
   * 7b가 시작하면(l 0, 썸네일은 이미 꺼져 gradient) 화면이 하나씩 우리 오류 그림으로 바뀝니다. 화면 i가 바뀌는 l은 고정 난수의 차례(rank)로
   * start + span × (rank / (n − 1))^(1 / curve)이고(앞쪽은 드문드문, 뒤로 갈수록 촘촘), 봇이 나올 수 있는 화면(낮은 단)은 key에 bias를 곱해 먼저 바뀝니다.
   */
  errors: {
    tower: { start: 0, span: 0.62, curve: 1.6, bias: 0.45 },
    sky: { start: 0, span: 0.5, curve: 1.2, bias: 0.4 },
    /** 오류 그림의 가짓수(errorScreens.ts의 ERROR_DESIGNS와 같아야 함) */
    variants: 4,
  },
  emerge: {
    /**
     * 화면에서 나오는 빠르기(마리/s, 기기별). 빠르게 스크롤해 한꺼번에 많이 태어나도 줄을 서서 이 빠르기로 하나씩 나옵니다
     * (lib/screenBots의 queueEmerge). 와르르 한꺼번에 떨어져 놓치던 것을 풂. [추정]
     */
    rate: { desktop: 24, phone: 9 },
    /** 줄의 차례에 더하는 흔들림의 상한(s). 봇마다 고정 난수 × 이 값이라 일정한 박자로 나오지 않습니다 */
    jitter: 0.35,
    /**
     * 봇이 나오는 탑 화면: 모든 단의 보통 TV(계단으로 밀려 나오지 않은 것) 가운데 이미 오류로 바뀐 화면에서, 태어날 때
     * 캐릭터에게 가장 가까운 near대 중 하나(lib/screenBots의 botSourceNear). 탑 높이 올라가 있어도 곁의 화면에서 나와 뛰어내립니다.
     */
    near: 6,
    /** 화면 면에서 밀고 나오는 시각(s)과 화면 안쪽·바깥쪽 거리(m) */
    push: { seconds: 0.7, from: -0.3, to: 0.42 },
    /**
     * 탑 화면에서 뛰어내리기: 위로 뛰는 빠르기와 바깥으로 나가는 빠르기(m/s, [최소, 최대]를 봇마다 고정 난수로), 방위 흔들림(rad).
     * 바깥 빠르기가 작아 바로 아래 단의 턱(폭 약 0.65m, 봇은 화면 앞 push.to에 있음)에 먼저 떨어집니다(lib/screenBots의 towerPath). [추정]
     */
    hop: { up: [0.8, 1.6] as const, out: [0.08, 0.22] as const, turn: 0.12 },
    /**
     * 아래 단 턱에 부딪힘: 세로 빠르기가 튀는 몫, 튀는 빠르기의 하한(m/s), 수평 빠르기가 남는 몫, 턱 끝 여유(m, 봇 발의 반지름쯤:
     * 이만큼 턱 밖이어도 닿음), 튀어 넘어갈 때 턱 끝에서 더 나가는 거리(m), 부딪힘 횟수 상한(안전장치).
     * 턱에 부딪혀 튀고 굴러떨어지며, 튀어 넘어간 빠르기가 남아 아래 턱 하나를 건너뛰기도 합니다(꼭대기 단에서 받침까지 평균 약 8.5초). 받침이나 땅에 닿으면 걷기 시작. [추정]
     */
    bounce: { restitution: 0.28, minUp: 1.2, keep: 0.85, edge: 0.12, clear: 0.05, max: 20 },
    /**
     * 탑에서 떨어지는 봇의 돌기: 공중제비 빠르기(바퀴/s, Tumble 클립 한 번이 한 바퀴. 바퀴 수는 떨어지는 시간 × rate를 내림한 정수라
     * 3단쯤(약 2.9초)보다 짧은 낙하는 돌지 않고 높을수록 많이 돔)와 몸이 수평으로 천천히 도는 빠르기(rad/s, 방향은 봇마다). 부딪힐 때 몸이 꺾이지 않습니다. [추정]
     */
    tumble: { rate: 0.35, yaw: 0.35 },
    /** 땅에 닿은 뒤 바깥으로 걸어 나오는 빠르기(m/s) */
    walkOut: 1.2,
    gravity: 9.81,
    /** 하늘 화면: 고르는 조건(탑 축에서 수평 거리 상한 m, 화면이 탑 쪽을 보는 정도 cos의 하한), 면 위 흩어짐(폭·높이의 몫), 떠 내려오며 도는 공중제비(바퀴/s)·수평 돌기(rad/s) */
    sky: { maxRadius: 80, facing: 0.2, spread: 0.3, push: { seconds: 0.9, from: -0.4, to: 1.4 }, tumble: 1, yaw: 1.3 },
    /**
     * 하늘에서 나오는 봇의 키 배율: 화면 높이에서 scale배(폭 12~26m 화면에서 0.6m 봇은 60m 밖에서 몇 px라 보이지 않음, 브라우저 확인)이고
     * 내려오며 1배로 줄어 땅에 닿을 때는 다른 봇과 같습니다. [추정]
     */
    skyScale: 4,
    /** 하늘에서 내려앉는 곳의 반지름 범위(m)와 시각(base + perRootMeter × √높이, s). 천천히 떠 내려옵니다(살랑임 sway m) */
    float: { land: [12, 26] as const, base: 1.2, perRootMeter: 0.45, sway: 0.8 },
  },
  /** ① 스팸 댓글 블록 */
  spam: {
    /** 비가 시작하는 l과 다 내리는 l. 블록 i는 start + span × (i/cap)^(1/curve)에 태어나 갈수록 촘촘해집니다 */
    start: 0.06,
    span: 0.92,
    curve: 1.7,
    cap: { desktop: 260, phone: 90 },
    pool: { desktop: 24, phone: 8 },
    /** 캐릭터 둘레의 떨어지는 반지름(m) */
    radius: 3.4,
    /** 떨어지기 시작하는 높이(m, 내려앉을 자리 위) */
    dropHeight: 12,
    /** 블록 크기(m): 글자 띠 */
    size: [0.78, 0.26, 0.3] as const,
    /** 쌓기 격자(m) */
    cell: 0.42,
    /** 글자(블록마다 하나). 반복 문구와 "좋아요". 사람·상표 이름은 넣지 않습니다 */
    phrases: ["좋아요", "좋아요 좋아요", "ㅋㅋㅋㅋㅋ", "구독 눌러요", "LIKE ♥ LIKE", "광고 아님", "맞팔해요", "대박 대박"] as const,
  },
  /** ② 필터 버블 */
  bubble: {
    start: 0.33,
    /** 같은 그림이 번지는 거리(m, 탑 위 화면 사이): 0에서 maxSpread까지 spreadSpan 동안. 정면에 같은 그림의 덩어리와 그 둘레의 깜빡임이 함께 보이는 크기 */
    spreadSpan: 0.3,
    maxSpread: 9,
    /** 먼 화면의 깜빡임: 시작 l, 다 퍼지는 길이, 한 화면이 바뀌는 빠르기(Hz, 3 이하) */
    flickerStart: 0.38,
    flickerSpan: 0.26,
    flickerHz: 2.2,
    /** 깜빡임 색(자극적인 원색) */
    colors: ["#ff2bd6", "#00f0ff", "#fff200", "#ff3b30", "#39ff14", "#ff8a00"] as const,
    /** 반투명 구: 시작 l, 다 짙어지는 길이, 반지름(m, 추적 카메라 약 6.9m보다 커서 카메라가 구 안), 바깥을 흐리는 불투명도 */
    sphereStart: 0.36,
    sphereSpan: 0.16,
    sphereRadius: 9,
    sphereOpacity: 0.5,
  },
  /** ③ 과잉 */
  excess: {
    start: 0.58,
    /** 복제 수가 cap에 닿는 l(그 뒤도 cap) */
    full: 1,
    /** 늘어나는 모양(지수가 클수록 끝에 몰려 늘어남) */
    curve: 1.35,
    replicas: { desktop: 600, phone: 200 },
    skyReplicas: { desktop: 48, phone: 16 },
    /** 복제가 바깥으로 자라는 줄기(부모가 앞선 복제일 확률) */
    chain: 0.62,
    /** 넘친 TV가 떨어지는 수, 물리 몸 수, 떨어지는 l 구간 */
    falls: { desktop: 60, phone: 24 },
    fallPool: { desktop: 16, phone: 6 },
    fallWindow: [0.7, 0.98] as const,
    /** 떨어질 때 바깥으로 튀는 빠르기(m/s) */
    fallKick: 1.6,
    /** HUD Load에 더하는 노이즈 비율: start에서 0, overAt에 1(초과, 배경이 붉어짐), 1에서 peak */
    overAt: 0.8,
    peak: 1.5,
  },
  /** 7c 질문: 노이즈가 한순간에 멈추고 화면이 모두 꺼짐 */
  quiet: {
    /** 장면 조명에 곱하는 값(홀의 어두움 0.12와 비슷) */
    light: 0.1,
    /** 안개색 */
    fog: "#07070a",
    /** 꼭대기 빨간 전구(1988의 보주): 공 반지름과 빛무리 지름(m) */
    bulbRadius: 0.32,
    haloSize: 7,
  },
} as const;
