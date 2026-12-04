// 세계의 단위는 미터로 봅니다. 바닥은 y = 0이고, yaw는 Y축 회전(0이면 +Z를 바라봄)입니다.
// 이 파일은 node --test에서도 그대로 불러오므로 다른 모듈을 import하지 않습니다.

export const WORLD = {
  /** 걸을 수 있는 원형 영역의 반지름. 그 밖은 보이지 않는 벽입니다. */
  // 타워의 밑반지름이 8.6m라서, 그 둘레에 필드 TV를 놓고 걸어 다닐 폭(약 35m)을 남긴 값입니다.
  radius: 44,
  // 미래 세계의 기준 자리(예전의 시작 지점). 정면(-Z)에 필드 TV FLD_01(화면 z ≈ 30.85)이 있습니다.
  // 지금 접속하면 원작 홀 안(config/hall.ts의 HALL.spawn)에서 시작하고, 이 자리는 미래 세계의 구도를 지키는 테스트
  // (lib/camera.test.ts, lib/tower.test.ts, lib/sky.test.ts)가 씁니다. 홀(반지름 18m) 밖입니다.
  spawn: { x: 0, z: 36, yaw: Math.PI },
} as const;

export const CHARACTER = {
  /** 충돌에 쓰는 세로 원기둥의 반지름과 높이 */
  radius: 0.24,
  height: 1,
  walkSpeed: 3.2,
  runSpeed: 6,
  /** 목표 속도로 수렴하는 빠르기(1/s). 공중에서는 방향을 천천히만 바꿀 수 있습니다. */
  groundResponse: 14,
  airResponse: 8,
  /** 진행 방향으로 몸을 돌리는 빠르기(1/s) */
  turnResponse: 14,
  gravity: 24,
  // 점프 높이 = jumpSpeed² / (2 × gravity) ≈ 0.65m, 더블점프는 그 두 배인 약 1.3m.
  // 필드 TV의 윗면(0.92m × scale, 최대 약 1.1m)은 한 번으로는 못 오르고 더블점프로만 오릅니다.
  jumpSpeed: 5.6,
  maxJumps: 2,
  /** 이보다 낮은 턱은 걸어서 올라섭니다. */
  stepHeight: 0.05,
  /**
   * 디딤 턱(충돌체의 step 표시, 지금은 탑 받침 TOWER.plinth의 0.25m 단)은 땅에 서 있을 때 이 높이까지 걸어서 올라섭니다.
   * 탑의 단·디딤돌에는 표시가 없어 stepHeight 그대로이고, 단 높이가 더블점프보다 높다는 불변식은 그대로입니다.
   */
  stepUp: 0.27,
} as const;

/**
 * 사용자 캐릭터의 모습(public/models/human_hidden.glb, components/canvas/playerModel.tsx). 검정 바가지 머리, 흰 마스크, 갈색 누빔 재킷,
 * 작은 꽃무늬의 밝은 바지, 짙은 펠트 실내화. 모형의 서 있는 키는 0.999m(폭 0.32m, 깊이 0.21m, 발이 원점)라 scale 1이면 CHARACTER.height(1m)와
 * 맞고 충돌 원기둥(반지름 0.24m) 안에 듭니다. 걸음은 실제 수평 빠르기로 Idle → Walk(1.0m/s 클립, walkFrom부터) → Run(3.2m/s 클립, runFrom ~ runFull)을
 * 섞고(걷기 빠르기 3.2m/s에서는 Run이 제 빠르기), 공중에서는 airBlend초에 걸쳐 Run의 한 장(airTime초)에 멈춰 섭니다. 모형이 오기 전에는 기본 도형 모형(Character)입니다.
 */
export const PLAYER_FIGURE = {
  /** 모형이 오기 전의 대신 모형(단단한 노드 모형). 그리는 모형은 skinnedUrl */
  url: "/models/human_hidden.glb",
  /** 스키닝 사용자 캐릭터(Fable의 hero_skinned, 뼈 22개, 클립 Idle·Walk·Run·Sprint·Start·Stop·Land·Jump·Roll·Pull, 걸음은 LOCOMOTION) */
  skinnedUrl: "/models/hero_skinned.glb",
  scale: 1,
  walkFrom: 0.15,
  runFrom: 1.4,
  runFull: 2.2,
  airBlend: 0.12,
  airTime: 0.13,
} as const;

/**
 * 스키닝 캐릭터의 걸음(Fable의 hero_skinned·guide_skinned, skinned.json). 클립은 모두 제자리(in place)이고
 * 걸음 클립(Walk·Run·Sprint)은 왼발이 위상 0.0, 오른발이 0.5에 땅을 디딥니다. lib/locomotion이 실제 수평 빠르기로
 * Idle → Walk → Run → Sprint를 섞고(이웃한 두 클립만), 걸음 클립은 하나의 정규화 위상을 함께 씁니다(timeScale = 빠르기 / 클립 빠르기).
 * - clips: 클립 이름 → [길이(s), 제 빠르기(m/s)]
 * - idleTo: 이 빠르기(m/s)에서 Idle이 다 빠지고 Walk만 남음(그 아래는 Idle과 Walk를 섞음)
 * - fade: 한 번만 하는 클립(Start·Stop·Land)과 공중 자세(Jump)로 섞는 시간(s)
 * - start: 쉬던(restFor초 이상, rest m/s 아래) 몸이 from(m/s)을 넘으면 Start
 * - stop: 최근 recent초 안에 from(m/s) 이상으로 달리다 below(m/s) 아래로 서면 Stop
 * - land: 공중에 minAir초 넘게 있다 내려앉으면 Land(roll의 높이·빠르기를 넘으면 Roll). Pull(레버 당기기)은 걸음과 따로 Player가 정함(lib/escape의 pullPose)
 * - lean: 가속에 앞으로(pitch, 라디안/(m/s²)), 도는 데 옆으로(roll, 라디안/(m/s²), 구심 가속 = 빠르기 × 도는 빠르기), 상한 max(라디안), 따라가는 빠르기 rate(1/s)
 */
export const LOCOMOTION = {
  clips: {
    Idle: [5, 0],
    Walk: [0.7, 1.2],
    Run: [0.55, 3.2],
    Sprint: [0.45, 6],
    Start: [0.35, 0],
    Stop: [0.4, 0],
    Land: [0.3, 0],
    Jump: [0.8, 0],
    Roll: [0.8, 0],
    Pull: [1.4, 0],
  },
  idleTo: 0.6,
  fade: 0.12,
  start: { rest: 0.2, restFor: 0.25, from: 0.6 },
  stop: { from: 2.4, below: 0.3, recent: 0.3 },
  land: { minAir: 0.18 },
  /** 높은 데서 떨어져 내려앉으면 Land 대신 앞구르기(Roll): 공중에서 가장 높았던 발 높이에서 minDrop(m) 넘게 내려왔고 minSpeed(m/s) 넘게 움직일 때. [추정] */
  roll: { minDrop: 2.0, minSpeed: 1.2 },
  lean: { pitch: 0.012, roll: 0.008, max: 0.1, rate: 8 },
} as const;

export const FOLLOW_CAMERA = {
  /** 세로 시야각(도) */
  fov: 42,
  /** 기준점(캐릭터 머리 위)에서 카메라까지의 거리 */
  distance: 6.6,
  /**
   * 좁은 화면에서 물러나는 배율(components/canvas/focus의 followPullback). 세로 시야각이 고정이라 화면이 referenceAspect(폭/높이)보다
   * 좁아지면 가로로 보이는 범위가 줄어, 그만큼 거리를 늘립니다. maxPullback은 그 상한입니다. 세로 휴대폰에서는 8.58m 뒤에 서서
   * 원작 홀의 시작 자리(HALL.spawn)에서도 벽 안에 들어옵니다(그래서 홀과 미래 세계의 카메라 거리가 같음). 줄인 가로 범위는
   * 세로 화면의 시야각(TOUCH_HUD.fov)을 넓혀 메웁니다.
   */
  referenceAspect: 1.2,
  maxPullback: 1.3,
  // 카메라가 기준점에서 볼 때 수평에서 올라간 각(라디안). 클수록 위에서 내려다보고, 음수면 기준점보다 낮은 곳에서 올려다봅니다.
  // 접속했을 때와 줌인을 풀었을 때의 값이며, 수평에 가까운 시선입니다: 카메라 높이 약 2.44m, 시선은 수평에서 약 1.2° 아래.
  // 더 낮추면 시작 화면에서 캐릭터의 머리가 정면 TV의 화면을 가리고, 겨누는 높이를 더 올리면 캐릭터의 발이 화면 아래로 나갑니다.
  pitch: 0.15,
  // 시점을 위아래로 움직일 수 있는 범위(minPitch ~ maxPitch)는 두 구간으로 나뉩니다.
  // - 궤도 구간(orbitMinPitch ~ maxPitch): 카메라가 기준점 둘레를 돕니다. 가장 내려다봤을 때(maxPitch)는 약 56° 아래를 보고,
  //   orbitMinPitch에서는 카메라가 바닥에서 약 0.33m까지 내려와 약 17° 위를 봅니다.
  // - 올려다보기 구간(minPitch ~ orbitMinPitch): 카메라는 가장 낮은 그 자리에 두고 겨누는 방향만 더 올립니다(lib/camera의 aimRise).
  //   minPitch에서 시선은 약 60° 위입니다. 타워(첨탑 끝 37.6m) 발치에서 꼭대기를 보려면 약 45° 이상 올려다봐야 하는데,
  //   궤도만으로는 카메라가 바닥에 닿아 17°에서 멈춥니다. 이 구간에서는 캐릭터가 화면 아래로 나갑니다.
  minPitch: -0.92,
  orbitMinPitch: -0.17,
  maxPitch: 1.05,
  /** 카메라가 세계 바닥에서 이보다 낮게 내려가지 않습니다. 좁은 화면처럼 거리가 늘어나 orbitMinPitch만으로는 바닥에 닿는 경우를 막습니다. */
  minHeight: 0.3,
  /** 캐릭터 발에서 기준점까지의 높이. 카메라는 이 점을 중심으로 돌고, 시야가 막히면 이 점 쪽으로 당겨집니다. */
  lookHeight: 1.45,
  // 카메라가 겨누는 높이(캐릭터 발 기준). 기준점보다 위를 겨눠 캐릭터를 화면 아래쪽에 두고 그 위로 먼 곳이 보이게 합니다.
  // 시작 지점에서 캐릭터의 발, 정면 TV의 화면, 타워의 아래쪽 다섯 단쯤이 한 화면에 들어옵니다. 그 위는 올려다봐야 보입니다.
  aimHeight: 2.3,
  /** Q/E로 시점을 좌우로 돌리는 빠르기(rad/s). 한 바퀴에 약 4초입니다. */
  turnRate: 1.6,
  /** R/F로 시점을 위아래로 움직이는 빠르기(rad/s). 끝에서 끝까지 약 2.2초, 시작 시선에서 끝까지 올려다보는 데 약 1.2초입니다. */
  tiltRate: 0.9,
  /** 고정 회전량(라디안/px). 장면 끌기는 이제 화면 시야각에 맞춘 TOUCH_LOOK·MOUSE_LOOK을 쓰고, 이 값은 lib/camera의 dragView와 그 상한 비교에만 남습니다. */
  dragSensitivity: 0.005,
  /** 캐릭터를 따라붙는 빠르기(1/s). 높이는 더 느리게 따라가 점프할 때 화면이 덜 흔들립니다. */
  positionResponse: 12,
  heightResponse: 5,
} as const;

/**
 * 추적 카메라가 가림에 반응하는 방식("경사로 카메라 흔들림" 수정, 계산은 lib/camera의 stepClear·slideInside·followTravelYaw).
 * 홀 회랑을 벽에 붙어 오를 때 카메라 자리가 벽 바깥으로 나가, 막힘 비율(16칸으로 잰 값)이 칸마다 바로 당겨지고 천천히 풀리기를 되풀이해
 * 시점이 흔들리며 몇 단계로 확대되던 문제를 고칩니다.
 */
export const FOLLOW_SMOOTH = {
  clear: {
    // 막히면 빠르게(시간 상수 1/30초, 60fps에서 두 프레임 안쪽) 당기되 한 프레임에 뛰지 않습니다.
    inRate: 30,
    /** 풀릴 때 돌아가는 빠르기(1/s). 전과 같습니다. */
    outRate: 4,
    /** 마지막으로 더 막힌 뒤 이 시간(s) 동안은 풀려도 물러나지 않습니다. 번갈아 막는 것 때문에 들락날락하지 않게 합니다. */
    hold: 0.4,
  },
  wall: {
    // 원작 홀에서 카메라 자리가 벽 안쪽 면에서 이만큼(m) 안으로 들어오지 못하면, 당기기 전에 벽을 따라 안쪽으로 비껴 섭니다.
    // 홀 가림 판정(lib/hall의 hallClearFraction)의 여유 0.2m보다 조금 큽니다.
    inset: 0.25,
    /** 비껴 서는 각(캐릭터 둘레, 라디안)의 상한. 약 30°. 더 비껴야 하면 나머지는 당기기로 풉니다(시점과 걷는 방향이 너무 어긋나지 않게). */
    maxSwing: 0.52,
    /**
     * 원래 자리가 바깥 방향 바로 뒤에 가까울 때 섞는 폭(바깥 방향과 이루는 각의 sin). 약 20°. 이 안에서는 벽 안쪽까지 당긴 자리와
     * 비껴 선 자리를 섞어, 비낄 쪽이 왼쪽 ↔ 오른쪽으로 바뀌어도 카메라가 건너뛰지 않습니다(lib/camera의 slideInside).
     */
    blend: 0.34,
  },
  travel: {
    // 경사로에서 앞으로만 걸을 때(옆걸음 없음) 시점을 캐릭터가 실제로 가는 방향(벽에 미끄러진 방향)으로 천천히 돌립니다.
    /** 따라 도는 빠르기(1/s, 남은 각에 곱함) */
    rate: 1.5,
    /** 가장 빠른 회전(rad/s). 약 57°/s */
    maxRate: 1,
    /** 이보다 느리거나(m/s) 빠르면(순간 이동) 돌리지 않습니다. */
    minSpeed: 1,
    maxSpeed: 15,
    /** 가는 방향이 시점에서 이보다 많이 어긋나면(뒤로 밀림 등) 돌리지 않습니다(라디안, 약 69°). */
    maxAngle: 1.2,
    /** 드래그·Q/E로 시점을 돌린 뒤 이 시간(s) 동안은 돌리지 않습니다. 드래그하는 동안에는 늘 멈춥니다. */
    resume: 1.2,
  },
} as const;

/**
 * 시작 연출(인트로). 불러오기가 끝나면 이 구도에서 시작해 시작 지점의 추적 카메라 자세(WORLD.spawn, FOLLOW_CAMERA.pitch)까지
 * 날아온 뒤 조작이 풀립니다. 경로 계산은 lib/intro.ts, 재생은 components/canvas/CameraRig.tsx.
 */
export const INTRO = {
  // 시작 구도: 원작 홀에서 탑 왼쪽 앞(−1.6, 5.4)에 선 캐릭터가 탑 쪽에서 왼쪽으로 0.15rad(약 8.6°) 비낀 방향(yaw π + 0.15)을 보고
  // 시점을 끝까지 올린(minPitch) 추적 카메라 자세. 카메라는 (−0.63, 0.33, 11.8)에서 탑 왼쪽 위를 약 60° 올려다봅니다
  // (경사로 안쪽 끝 13.5m보다 1.7m 안쪽, 홀을 키우기 전에는 경사로 첫 바퀴의 아래 가장자리였음). 초점이 탑 왼쪽에 있어 탑은 화면 가운데보다 오른쪽에 보입니다.
  // 캐릭터는 시작 자리(HALL.spawn, (0, 8.6))에 있으므로 이 구도에는 보이지 않습니다.
  // 시작 자리가 홀 안으로 옮겨 오며 (−3, 9)에서 바꿨습니다(그 자리는 이제 시작 자리보다 뒤라 물러나는 비행이 안 됨).
  from: { x: -1.6, z: 5.4, yaw: Math.PI + 0.15, pitch: FOLLOW_CAMERA.minPitch },
  /** 시작 구도에 머무는 시간(s). 불러오기 화면이 걷히는 동안(BOOT.fadeMs) 이 구도를 보여 줍니다. */
  hold: 0.6,
  // 시작 구도에서 시작 자세까지 나는 시간(s). 경로는 lib/intro.ts의 introPose: 위로 솟지 않고 곧바로 물러나며
  // 시선이 내려오고, 필드 TV 사이 틈(정면 FLD_01과 왼쪽 앞 FLD_02 사이)과 캐릭터 옆을 지나 캐릭터 뒤로 들어갑니다.
  // 2026-11-21 사용자 요청("시작 애니메이션 속도를 더 빠르게")으로 3.6초에서 줄였습니다.
  duration: 2.2,
  /** 진행률에 거는 GSAP 이징. power2보다 출발이 덜 굼떠 머묾이 끝나자마자 움직임이 보입니다. */
  ease: "power1.inOut",
} as const;

/** 불러오기 화면(components/ui/BootScreen.tsx). 단계와 판정은 lib/boot.ts. */
export const BOOT = {
  // 이 시간(ms)이 지나도 준비가 끝나지 않으면: 렌더러가 떴으면 그대로 시작하고, 렌더러조차 없으면 3D 없는 안내를 보여 줍니다.
  timeoutMs: 15000,
  /** 환경맵과 화면 그림이 준비된 뒤 실제로 그려야 하는 프레임 수. WebGPU는 첫 몇 프레임에 파이프라인을 만듭니다. */
  settleFrames: 3,
  /** 불러오기 화면이 사라지는 시간(ms). app/globals.css의 .boot-screen 전환과 맞춥니다. */
  fadeMs: 600,
} as const;

export const INTERACTION = {
  /** 화면 앞 지점에서 이 거리 안에 있어야 합니다. */
  range: 2.6,
  /** 화면 법선과 "화면 → 캐릭터" 방향의 내적 하한. 화면 앞쪽에 서 있어야 합니다. */
  frontCos: 0.35,
  /** 캐릭터 정면과 "캐릭터 → 화면" 방향의 내적 하한. 화면 쪽을 보고 있어야 합니다. */
  facingCos: 0.2,
  /** 줌인할 때 캐릭터를 세워 두는 자리: 섀시 앞면에서 떨어진 거리 */
  standOff: 1.4,
  /** 캐릭터 발에서 눈까지의 높이. 화면이 위아래로 쌓인 타워에서는 눈높이에 가까운 줄을 고릅니다. */
  eyeHeight: 0.75,
  /** 화면 중심이 눈높이에서 이보다 멀면(위 단의 화면, TV 위에 올라섰을 때의 그 TV) 고르지 않습니다. */
  verticalReach: 0.9,
} as const;

/** 터치 화면의 가상 조이스틱 */
export const TOUCH = {
  /** 손잡이가 중심에서 움직일 수 있는 거리(px) */
  stickRadius: 40,
  /** 이 비율보다 적게 밀면 입력으로 보지 않습니다(손가락을 올려놓기만 한 상태) */
  deadZone: 0.14,
  /** 이 비율 이상 밀면 달립니다("끝까지 밀기"). 그보다 적으면 민 만큼의 속도로 걷습니다. */
  runThreshold: 0.92,
} as const;

/** 렌더 해상도 배율(devicePixelRatio)의 상한 */
export const RENDER = {
  maxDpr: 2,
  // 터치 기기(거친 포인터)의 상한. 화소 밀도 3배 화면을 2배로만 그려도 픽셀 수가 데스크톱(1배)의 4배라서 낮춥니다.
  // 1.5 → 1.25로 낮춤(390×844 화면에서 픽셀 74만 → 51만, 약 69%). 휴대폰은 화면 빛 번짐·반투명 판이 많아
  // 픽셀 수가 곧 GPU 부담입니다(실기기로 재지 못해 어림).
  touchMaxDpr: 1.25,
} as const;

/**
 * 터치 기기의 HUD(lib/touchHud).
 * - idleMs: 화면을 만지지 않은 채 이만큼 지나면 조이스틱·버튼이 idleOpacity로 흐려지고, 다시 만지면 restOpacity로 돌아옵니다.
 * - hintMs: 한 줄 안내가 같은 내용으로 이만큼 떠 있으면 숨깁니다(내용이 바뀌면 다시 뜸).
 * - fov: 세로 화면의 추적 카메라 세로 시야각(도). 화면 비(폭/높이)가 from 이상이면 FOLLOW_CAMERA.fov 그대로, to 이하이면 max이고 그 사이는 고르게 넓힙니다.
 */
export const TOUCH_HUD = {
  idleMs: 3500,
  restOpacity: 0.78,
  idleOpacity: 0.3,
  hintMs: 4500,
  fov: { from: 1, to: 0.5, max: 55 },
} as const;

/**
 * 터치 가로 밀기의 시점 회전(lib/touchLook). 마우스·펜은 아래 MOUSE_LOOK입니다.
 * 1px당 회전량 = 배율 × 가로 시야각 ÷ 화면 폭. 배율 1이면 화면 가운데 물체가 손가락과 같은 거리만큼 움직입니다.
 * 세로 휴대폰(390×844, 세로 시야각 55°)에서 천천히 밀면 약 0.0016rad/px(전의 0.005보다 약 3배 느림, 탑에서 멈추기 쉬움),
 * 빠르게 튕기면 약 0.0042rad/px(화면 폭을 한 번 튕기면 약 95°)입니다.
 * - slowGain·fastGain: 천천히(slowSpeed px/s 이하)·빠르게(fastSpeed 이상) 밀 때의 배율, 그 사이는 부드럽게 늘어남
 * - speedTime: 빠르기를 고르게 하는 시간(s)
 * - maxJump: 한 이벤트의 이동이 화면 짧은 변의 이 몫을 넘으면 건너뜀으로 보고 돌리지 않음
 */
export const TOUCH_LOOK = {
  slowGain: 1.3,
  fastGain: 3.5,
  slowSpeed: 300,
  fastSpeed: 1500,
  speedTime: 0.08,
  maxJump: 0.35,
} as const;

/**
 * 마우스·펜 끌기의 시점 회전(lib/touchLook의 lookPerPixel). 좌우·위아래 모두 화면 시야각에 맞춘 회전량에 배율을 곱합니다.
 * 데스크톱(1000×490, 세로 시야각 42°)에서 천천히 끌면 약 0.0016rad/px(예전 고정값 0.005의 약 1/3, 탑에서 멈추기 쉬움),
 * 빠르게 끌면 약 0.0037rad/px로 예전과 비슷하게 크게 돌 수 있습니다.
 */
export const MOUSE_LOOK = {
  slowGain: 1.2,
  fastGain: 2.8,
  slowSpeed: 400,
  fastSpeed: 2500,
  speedTime: 0.08,
  maxJump: 0.35,
} as const;

/**
 * 터치 방향 패드의 시점 돌리기(lib/touchLook의 padDirection·padTurnRate, components/ui/TouchControls의 LookPad).
 * 위·아래는 키보드 R·F와 같은 FOLLOW_CAMERA.tiltRate(0.9rad/s)를 그대로 씁니다.
 * 좌우는 천천히 미는 가로 끌기와 같은 회전량으로 시작합니다: 세로 휴대폰(390×844, 세로 시야각 55°)에서 300px/s로 민 손가락만큼,
 * 약 0.48rad/s(27°/s, 화면 폭을 약 0.9초에). 같은 방향으로 0.5초 넘게 누르고 있으면 0.8초 동안 2.2배(약 1.06rad/s)까지 빨라집니다.
 * - deadZone: 패드 가운데의 쉬는 자리(반지름의 몫)
 * - maxTurnRate: 넓은 화면(가로 태블릿)에서도 키보드 Q·E보다 빠르지 않게
 */
export const TOUCH_PAD = {
  deadZone: 0.2,
  swipeSpeed: TOUCH_LOOK.slowSpeed,
  rampDelay: 0.5,
  rampTime: 0.8,
  boost: 2.2,
  maxTurnRate: FOLLOW_CAMERA.turnRate,
} as const;

/**
 * 어둠 속 캐릭터의 빛: 장면이 아주 어두우면(7c의 꺼진 조명, 빛이 아주 적은 밤) 캐릭터 몸이 은은하게 빛나 둘레를 밝힙니다.
 * 장면의 밝기 몫(lib/glow의 lightLevel: (하늘빛 + 키 라이트) × eraLight.factor, 새벽(eraLight.dawn)이면 새벽의 세기로 섞은 것 ÷ reference)이
 * full 이하면 다 켜지고 none 이상이면 꺼지며, 그 사이는 부드럽게 섞습니다. 켜고 끄기는 rate(1/s)로 천천히(튀지 않음).
 * 빛은 캐릭터 머리 위 height(m)의 PointLight(그림자 없음, 닿는 거리 distance m)이고, 몸 재질의 emissive를 emissive까지 올립니다.
 * PointLight는 늘 붙여 두고 세기만 0 ↔ intensity로 바꿉니다(늦게 붙이면 장면의 재질이 모두 다시 컴파일되어 멈춤).
 */
export const PLAYER_GLOW = {
  color: "#ffe6c7",
  intensity: 3.2,
  distance: 7,
  decay: 1.3,
  height: 1.15,
  forward: 0.25,
  emissive: 0.32,
  /** 밝기 몫의 기준(낮 팔레트의 하늘빛 0.9 + 키 라이트 2.6) */
  reference: 3.5,
  full: 0.12,
  none: 0.3,
  rate: 2.2,
} as const;

/**
 * 발밑 그림자: 매 프레임 캐릭터 바로 아래의 가장 높은 설 면(lib/shadow의 groundBelow: 캐릭터와 같은 충돌체·걷는 영역)에 붙습니다.
 * 땅에서 높이 h(m)만큼 떠 있으면 크기는 1 / (1 + h × shrink)(minScale 아래로는 줄지 않음), 짙기는 opacity × (1 − h / fade)로 옅어집니다.
 * probe는 발 높이보다 이만큼 높은 면까지 아래로 봄(선 면의 수치 오차).
 */
export const SHADOW_BLOB = {
  opacity: 0.32,
  lift: 0.012,
  shrink: 0.9,
  minScale: 0.3,
  fade: 7,
  probe: 0.02,
} as const;

/**
 * 탑으로 모이는 케이블(components/canvas/Cables, 배치 lib/cables): 바닥을 기어 탑 받침으로 모이는 굵은 케이블.
 * 필드 TV마다 그 받침대 밑에서 하나, 지평선 쪽(안개 속 far.from m)에서 오는 긴 것 far.count개. 긴 것은 받침 가까이에서 bundles개의 다발로 모여
 * 나란히(bundleGap m 간격) 들어갑니다. 필드 TV 묶음의 방위에서 far.clear(rad) 안으로는 지나가지 않습니다.
 * 모양: 반지름 radius(m) 범위의 관을 flatten배로 눌러 바닥에 눕힘. 가운데 점들을 옆으로 wander(m)만큼 흔들어 굽이지게.
 * 빛: 관을 따라 흐르는 하늘색 점선(발광 맵, dash m 주기에 duty 몫이 빛)이 초당 speed m로 탑 쪽으로 흐릅니다(동작 줄이기에서 멈춤).
 * 탈출(안테나를 끊음)이 시작되면 E 0 ~ off초 동안 깜빡이며 꺼지고, 되감으면 다시 켜집니다(lib/cables의 cableGlow, E만의 함수).
 * 걷는 충돌체가 아니라 그리기만 합니다(높이 약 0.1m라 발이 조금 묻힘). 지오메트리 하나(드로 콜 하나). [추정]
 */
export const CABLES = {
  far: { count: 12, from: 105, clear: 0.28 },
  bundles: 4,
  bundleGap: 0.3,
  /** 받침 맨 아래 단 바깥에서 이만큼(m) 들어간 곳에서 끝남(단 밑으로 묻힘) */
  tuck: 0.25,
  radius: [0.05, 0.09] as const,
  flatten: 0.6,
  wander: { points: 5, amount: [0.4, 2.4] as const },
  /** 관을 나누는 길이(m)와 둘레 칸 수 */
  segment: 0.8,
  radial: 6,
  color: "#202329",
  glow: { color: "#5fe3ff", intensity: 1.4, dash: 2.2, duty: 0.22, speed: 2.6, off: 0.7, flicker: 18 },
  seed: 2026,
} as const;
