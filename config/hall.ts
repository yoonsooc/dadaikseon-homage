// 원작 시기(프롤로그 ~ 2022 재점등)의 공간: 원형 홀, 나선 경사로, 천창. 치수는 「다다익선 오마주 시나리오」의 [추정] 값입니다.
// 단위는 미터, 탑의 축이 (0, 0)이고 바닥은 y = 0입니다. node --test에서도 불러오므로 다른 모듈을 import하지 않습니다.

export const HALL = {
  /** 홀 벽 안쪽 면의 반지름. 붕괴(미래 전환) 전에는 이 벽이 걷는 경계입니다. */
  wallRadius: 18,
  /** 벽 두께(보이는 모양만, 걷는 경계는 안쪽 면) */
  wallThickness: 0.5,
  /** 천장 높이와 가운데 정사각 천창의 한 변 */
  ceiling: 22,
  skylight: 7,
  /**
   * 시작 자리: 홀 1층 바닥, 탑(−z 쪽)을 바라봄. 탑 밑동(기단 바깥 반지름 약 4.3m)에서 4.3m 떨어져,
   * 수평에 가까운 시작 시선에 탑의 아래 네 단쯤이 들어옵니다. 추적 카메라(6.53m 뒤)는 z 15.1, 세로 휴대폰(8.48m 뒤)은 z 17.1로 벽(18m) 안쪽,
   * 머리 위 경사로 첫 바퀴(+z에서 4.5m) 아래입니다.
   */
  spawn: { x: 0, z: 8.6, yaw: Math.PI },
} as const;

/**
 * 나선 경사로. 바닥(높이 0)에서 시작해 위에서 볼 때 반시계 방향으로 2.5바퀴 돌며 15m까지 오릅니다(기울기 약 6%).
 * 한 바퀴에 6m씩 오르므로 겹친 바퀴 사이의 머리 위 공간은 6m − 두께입니다.
 * 폭 4.5m라 바깥 끝(18m)이 홀 벽에 붙습니다(사용자 결정. 예전의 폭 3.5m와 벽 사이 1m 틈, 바깥 난간벽은 없앰). 휴대폰 카메라가 홀 안에 들어오게 홀을 16m에서 18m로 키우며 안쪽 끝도 11.5m에서 13.5m로 옮겼습니다(사용자 결정).
 * 바깥쪽 난간은 홀 벽이 대신하고, 벽이 무너진 미래 세계에서는 바깥 끝이 열려 있습니다(떨어져도 피해 없음).
 * 높이 함수와 충돌은 lib/hall.ts(해석식)에 있습니다.
 */
export const RAMP = {
  innerRadius: 13.5,
  width: 4.5,
  turns: 2.5,
  rise: 15,
  /**
   * 경사로가 시작하는 방위(라디안). 방위는 atan2(x, z)로 재므로 0이 +z(시작 자리 쪽), π/2가 +x입니다.
   * 시작 자리 뒤(+z)에서 경사로 높이가 4.5m가 되도록(시작에서 3/4바퀴) +x 쪽(π/2)에서 시작합니다: +x 0m → −z 1.5m →
   * −x 3m → +z 4.5m → … → 끝은 −x 15m. 그래서 시작 화면의 카메라는 경사로 첫 바퀴 아래, 머리 위로 약 1.8m 여유가 있는 자리에 섭니다.
   */
  startAngle: Math.PI / 2,
  /** 오르는 방향: 1이면 방위가 늘어나는 쪽(위에서 볼 때 반시계)입니다. */
  direction: 1,
  /** 경사로 판의 두께 */
  thickness: 0.3,
  /** 안쪽 난간벽(탑 쪽): 두께와 경사로 면에서의 높이. 위에 나무 손잡이가 얹힙니다. 더블점프(1.3m)로 넘을 수 있습니다. */
  parapetThickness: 0.14,
  parapetHeight: 1.0,
  /** 경사로 끝(15m)에 세운 막이 벽의 높이. 끝에서 걸어 나가 떨어지지 않게 합니다. */
  endWallHeight: 1.2,
} as const;

/** 시기에 따른 홀 조명의 세기(1이 밝은 홀). 시기별 값은 lib/eraTower.ts가 진행률로 섞습니다. */
export const HALL_LIGHT = {
  /** 프롤로그: 어두운 홀 */
  dark: 0.12,
  /** 1988·2003, 재점등 뒤 */
  full: 1,
  /** 2018 소등 ~ 복원 */
  dim: 0.28,
} as const;

/** 홀의 색과 재질(거친 연베이지 벽, 갈색 마름모 타일 바닥, 목재 손잡이, 둥근 조명) */
export const HALL_LOOK = {
  wall: "#d9cdb4",
  /** 천장 미장에 곱하는 색(벽보다 조금 밝음) */
  ceilingTint: "#efe8d8",
  floor: "#7a5238",
  floorLine: "#4f3424",
  ramp: "#d3c6ab",
  rail: "#8a5a35",
  steel: "#2b2d31",
  lamp: "#fff3d6",
  skylight: "#dfe9f5",
  /** 마름모 타일 한 칸의 대각선 길이 */
  tile: 1.2,
  /** 천장의 둥근 조명: 개수와 놓인 반지름 */
  lamps: 16,
  lampRadius: 14.8,
} as const;

/**
 * 천창의 빛기둥과 먼지(components/canvas/HallLight): 천창(한 변 7m, 높이 22m)에서 비스듬히 내려와 바닥에 닿는 가산 빛 상자 하나(옆면 넷,
 * 안쪽 빛살 판 streaks장, 바닥의 빛 자리를 한 지오메트리로, 드로 콜 하나)와 그 안을 떠도는 먼지(InstancedMesh 하나, 판은 늘 카메라를 봄).
 * 빛이 기운 각 tilt(도)와 내려가는 방위 azimuth(라디안, +z가 0, +x가 π/2)는 시작 화면(탑을 −z로 봄)의 오른쪽 앞 바닥에 빛이 닿게 고른 값입니다.
 * 바닥에서의 폭은 천창 × spread. 세기는 천창 유리처럼 홀 조명(eraLight.factor)에 따라 0.35 + 0.65 × factor배로 줄고, 천창 유리와 함께
 * 무너짐의 충돌(BREAK_AT)에 사라집니다(그 뒤의 빛기둥은 Collapse). 먼지는 동작 줄이기에서 멈춥니다. [추정]
 */
export const HALL_SHAFT = {
  tilt: 24,
  azimuth: 1.15,
  spread: 1.04,
  color: "#fff0d2",
  opacity: 0.42,
  /** 옆면이 바닥에서 남는 세기(천창 1 → 바닥 fade) */
  fade: 0.3,
  /**
   * WebGPU 렌더러에서 빛기둥·먼지의 색에 곱하는 값. WebGLRenderer(`?renderer=webgl`)는 sRGB 화면에 바로 섞어 옅은 가산 빛도 또렷한데,
   * WebGPURenderer는 선형 공간에서 섞은 뒤 sRGB로 바꿔 같은 값이 훨씬 옅습니다(18b에서 두 렌더러로 확인). 밝은 벽 위에서 두 렌더러가 비슷해 보이는 값. [추정]
   */
  webgpuGain: 2.6,
  /** 바닥의 빛 자리: 빛기둥 바닥 단면 × scale, 바닥 위 lift(m), 세기 배율 */
  floor: { scale: 1.08, lift: 0.015, gain: 1.3 },
  /** 안쪽 빛살 판의 수와 폭(m) 범위, 세기 배율 */
  streaks: { count: 5, width: [0.5, 1.6] as const, gain: 0.8 },
  dust: {
    count: 170,
    /** 먼지 한 알의 지름(m) 범위 */
    size: [0.035, 0.08] as const,
    /** 제자리에서 맴도는 폭(m)과 빠르기(rad/s) */
    drift: 0.35,
    speed: [0.05, 0.16] as const,
    /** 천천히 가라앉는 빠르기(m/s). 빛기둥 아래 끝에 닿으면 위로 돌아갑니다. */
    fall: 0.03,
    /** 반짝임: 세기가 1 − twinkle ~ 1 사이를 오감 */
    twinkle: 0.65,
    opacity: 0.9,
    /** 빛기둥의 높이 몫(위 0 ~ 바닥 1) 중 먼지가 떠 있는 구간 */
    band: [0.12, 0.96] as const,
    seed: 1988,
  },
} as const;

/**
 * 미래에서 홀로 되돌아올 때의 구출. 원작 탑 → 미래 세계의 전환 연출 자체는 config/transition.ts에 있습니다.
 */
export const ERA_SWITCH = {
  /** 미래에서 홀로 돌아올 때 홀 밖(벽 반지름 바깥)에 있으면 이 시간(s) 동안 암전하고 홀 안으로 옮깁니다. */
  rescueSeconds: 0.4,
  /** 옮겨 놓을 반지름(같은 방위, 탑과 경사로 사이의 빈 바닥). 되감기 카메라가 홀 안에서 캐릭터 옆에 섭니다. */
  rescueRadius: 10.6,
} as const;

/**
 * 환경맵 반사: 앱 안에서 만든 방(three의 RoomEnvironment)을 PMREM으로 구운 환경맵을 재질에 직접 붙이고(envMap), 재질마다 세기를 줍니다.
 * 재질에 envMap이 없으면 두 렌더러 모두 장면의 environmentIntensity(시각·시기별, config/sky.ts)를 쓰므로, 세기는 그 값 × gain입니다
 * (그래서 홀이 어두워지는 시기에는 반사도 함께 어두워짐). 바닥 타일은 거칠기를 낮춰 반사가 보이게 하되, 홀의 따뜻한 색이 하얗게 씻기지 않는 값입니다. [추정]
 */
export const HALL_REFLECT = {
  /** 홀 바닥(마름모 타일) */
  floor: { roughness: 0.24, metalness: 0.12, gain: 3.2 },
  /** 경사로 난간 */
  rail: { roughness: 0.38, metalness: 0.35, gain: 2.0 },
  /** 천창의 강철 틀 */
  steel: { roughness: 0.3, metalness: 0.8, gain: 1.6 },
  /** 미래 세계의 격자 바닥 */
  future: { roughness: 0.62, metalness: 0.08, gain: 1.6 },
} as const;
