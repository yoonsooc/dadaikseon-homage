// 2022(원작 홀) → 미래(7a)로 넘어가는 연출. 「다다익선 오마주 시나리오」 0절(Phase 11 뒤 결정), 2절 7a, 3절, 6절.
// 진행률이 경계(7a의 시작)를 앞으로 넘으면 스크롤과 조작을 잠그고 12.5초 동안 원작 탑이 미래 탑으로 바뀌며 홀이 무너집니다.
// 뒤로 넘으면 짧게(3.0초) 거꾸로 돌아갑니다. 동작 줄이기 설정에서는 연출 없이 0.6초 동안 어두워졌다 밝아집니다.
// 계산은 lib/transition.ts(상태 기계), lib/morph.ts(탑), lib/collapse.ts(벽·천장 조각), lib/cinematic.ts(카메라).
// 숫자는 모두 추정값이라 직접 보고 조정합니다. node --test에서도 불러오므로 다른 모듈을 import하지 않습니다.
//
// 연출의 시간은 A(0~1)로 셉니다. A = 0이 원작 홀(2022 끝), A = 1이 미래 세계입니다. 앞으로 갈 때 A = 지난 시간 / forwardSeconds,
// 뒤로 갈 때 A = 1 − 지난 시간 / reverseSeconds입니다. 탑·조각·화면은 A의 함수라 되감기도 같은 함수로 거꾸로 갑니다
// (앞으로 떨어지는 조각과 TV만 물리로 움직이고, 되감기는 물리 없이 원래 자리로 날아 돌아옵니다).
// 아래 값은 읽기 쉽게 앞으로 가는 연출의 초(s)로 적고 at()으로 A로 바꿉니다(Phase 13a 다듬기의 12.5초 타임라인, 보고서 14장).
//
// 장면의 박자(초): 0~1.2 잠금·홀 안 낮은 자리 → 1.0~1.8 지지직이 아래에서 위로, 조명이 깜빡이다 꺼짐 → 1.8~3.0 빠질 102대가 꺼지고
// 위에서부터 튕겨 나감 → 2.4~3.0 미래 그림이 아래에서 위로 켜짐 → 3.0~7.4 성장 전선(아래가 미래 격자로 자라고 위는 원작 모양 그대로 올라탐),
// 잠긴 단부터 2×2 → 3×3 → 약 4.2 충돌(천창 유리, 흰 막, 흔들림, 빛) → 천장 고리 넷이 차례로 → 6.2~9.0 벽이 위에서부터 돌아가며 넘어짐
// → 8.8~10.15 먼 자리(9.0~9.9 탑 전체가 그림 세 장) → 10.15 번쩍임(탑·세계 교체) → 끝 영웅 자세 → 12.5 잠금 풀림, 1.6초에 추적 자세로.

const FORWARD = 12.5;
/** 앞으로 가는 연출의 초 → A */
const at = (seconds: number) => seconds / FORWARD;

export const SHIFT = {
  /** 앞으로(2022 → 미래) 연출의 길이(s) */
  forwardSeconds: FORWARD,
  /** 뒤로(미래 → 2022) 되감는 길이(s). 처음 0.4초는 암전(그동안 카메라를 홀 안으로 컷) */
  reverseSeconds: 3.0,
  /** 되감기 처음의 암전(s): 이만큼 검게 덮었다가 걷힙니다(lib/eraTower의 rescueBlackout과 같은 모양) */
  reverseBlackout: 0.4,
  /** 동작 줄이기 설정의 어두워졌다 밝아지는 전환(s). 가운데에서 세계가 바뀝니다. */
  fadeSeconds: 0.6,
  /**
   * 연출이 도는 동안 장면·자막이 쓰는 진행률(shown)을 붙잡아 두는 자리: 경계 바로 앞(2022의 끝). 홀 쪽 값이라 진행률만 보는 곳
   * (줌인 막기, 커서 등)은 연출 중에 홀로 봅니다.
   */
  holdBefore: 1e-4,
  /** 앞으로 끝나면 스크롤을 옮겨 놓는 진행률: 경계 + 이만큼(7a의 시작, 1440×900에서 약 58px 안) */
  settleAfter: 0.004,
  /** 장면 중 자막은 제목 한 줄만, 먼 자리에서 이 A 구간에 띄웁니다(판 없이 글자 그림자). 본문은 잠금이 풀린 뒤(settle.caption)입니다. */
  title: [at(8.9), at(10.9)] as const,
  /**
   * 화면 전체의 흰 번쩍임(DOM 막, 순백 단색): 시작 A, 꼭대기까지 오르는 A 길이, 꼭대기(불투명 1) 유지, 꺼지는 길이.
   * 탑 교체·조각 지우기·하늘 스크린과 필드 TV 등장은 꼭대기 유지 구간 안(swapAt)에 둡니다. 그 앞 0.25초에 탑의 화면이 위에서 아래로 하얘집니다.
   */
  flash: { start: at(10.15), rise: at(0.06), hold: at(0.08), decay: at(0.45), opacity: 1 },
  /** 원작 → 미래 탑으로 그리는 것을 바꾸는 A(번쩍임 꼭대기 유지 구간의 가운데) */
  swapAt: at(10.15 + 0.06 + 0.04),
  /** 충돌(탑이 천장에 닿음)의 흰 막: 불투명도와 길이(s) */
  crashFlash: { opacity: 0.35, seconds: 0.12 },
  /** 위아래 검은 띠가 걷히기 시작하는 A(번쩍임) */
  barsOff: at(10.15),
  /** 잠금이 풀린 뒤(초): 카메라가 추적 자세로 보간하는 길이, HUD가 올라오기 시작하는 때와 길이, 본문 자막이 뜨는 때 */
  settle: { camera: 1.6, hud: 1.2, hudFade: 0.6, caption: 1.6 },
  /** 벽·천장 물리(Rapier, 지연 로드)를 미리 불러 두기 시작하는 진행률(5c 복원 무렵). 연출이 시작될 때까지 WASM 준비를 끝냅니다. */
  preloadAt: 0.45,
} as const;

/**
 * 원작 탑 1,003대 → 미래 탑 901대. 아래에서부터 높이 순으로 짝을 짓고(아래는 아래로), 남는 102대는 떨어집니다.
 * 시간 값은 모두 A입니다. TV마다의 때는 "시작 + 높이 순위 × 퍼짐"(rank 0 맨 아래 ~ 1 맨 위)입니다.
 */
export const MORPH = {
  /** 지지직(신호가 끊김)이 아래에서 위로 번지는 때: 시작과 퍼짐. 그 전에는 원작 탑(채널 그림)이 그대로 켜져 있습니다. */
  staticFrom: at(1.0),
  staticSpread: at(0.6),
  /** 원작 탑(OriginalTower) → 변하는 탑(MorphTower)으로 본체를 넘기는 A(모든 화면이 지지직인 때) */
  handover: at(1.65),
  /** 빠질 102대의 화면이 꺼지는 때와, 위에서부터 튕겨 나가는 때(시작, 퍼짐) */
  dropOff: at(1.8),
  dropFrom: at(2.0),
  dropSpread: at(1.0),
  /** 떨어지는 TV가 탑에서 튕겨 나가는 빠르기(m/s): 바깥 [최소, 최대], 위 */
  dropSpeed: [4, 7] as const,
  dropUp: 1.5,
  dropCount: 102,
  /** 미래 그림이 아래에서 위로 켜지는 때(시작, 퍼짐)와 켜질 때의 흰 깜빡임 길이 */
  tileFrom: at(2.4),
  tileSpread: at(0.6),
  blink: at(0.06),
  /**
   * 성장 전선: TV마다 움직이기 시작하는 때 = start + 높이 순위 × stagger + 난수 × jitter, 걸리는 시간 duration.
   * 아직 출발하지 않은 위쪽 TV는 원작 고리 모양 그대로, 아래가 자란 만큼(전선 순위의 높이 차) 통째로 올라탑니다(lib/morph의 riseOffset).
   */
  start: at(3.0),
  stagger: at(2.7),
  jitter: at(0.15),
  duration: at(1.5),
  /** 날아가는 동안 위로 솟는 정도(m) */
  lift: 0.5,
  /** 도착(움직임 안의 진행 u ≥ overshootFrom)에 바깥으로 넘쳤다 제자리로 오는 양(m) */
  overshoot: 0.06,
  overshootFrom: 0.92,
  /** 브라운관 본체가 미래 TV 섀시로 바뀌고 화면이 흰색으로 깜빡이는 때(u). 깜빡임 길이는 blink(약 60ms) */
  swapBody: 0.9,
  /**
   * 묶음: 단이 다 잠긴(그 단의 마지막 TV가 도착한) 뒤 two초에 2×2, three초에 3×3. 묶음은 고리 둘레로 초당 perSecond개씩 차례로 바뀌고,
   * 바뀔 때마다 검은 한 프레임(black초)과 흰 white초를 둡니다. 2×2 동안 묶음에 들지 않는 셋째 줄은 밝기 dim으로 낮춥니다.
   */
  merge: { two: 0.35, three: 1.2, perSecond: 12, black: 0.02, white: 0.06, dim: 0.15 },
  /** 먼 자리에서 탑 전체가 그림 세 장(방위 120°씩)이 되는 A 구간. 그 뒤 화면이 위에서 아래로 whiten초 동안 하얘지고 번쩍임 */
  whole: [at(9.0), at(9.9)] as const,
  whiten: 0.25,
  /** 미래 화면의 그림: 가운데에 도형이 하나인 gradient(content/gradients의 id). 묶음마다 (묶음 번호 + 단) % 4로 이웃이 다르게 */
  motifs: ["halo", "rays", "conic", "beam"] as const,
} as const;

/**
 * 홀 벽·천장을 미리 쪼갠 조각. 금이 천창에서 벽으로 달린 뒤, 탑이 천장(22m)에 닿는 순간 천창 유리가 터지고 천장 고리 넷이 차례로,
 * 그다음 벽이 위에서부터 카메라 반대쪽부터 돌아오며 넘어집니다. 휴대폰은 조각·파편·먼지 수를 줄입니다.
 */
export const COLLAPSE = {
  /** 데스크톱·휴대폰의 벽 세로 줄 수, 가로 단 수, 천장 고리마다의 조각 수(안쪽 고리부터), 천창 유리 파편 수, 잔파편 상한, 먼지 상한 */
  desktop: { columns: 40, rows: 5, rings: [12, 18, 24, 30] as readonly number[], shards: 36, debris: 600, dust: 120, dustScale: 1, shaft: true },
  phone: { columns: 24, rows: 4, rings: [8, 10, 14, 18] as readonly number[], shards: 24, debris: 200, dust: 40, dustScale: 0.6, shaft: false },
  /** 천장 고리의 바깥 반지름(m). 첫 고리의 안쪽은 천창의 정사각 구멍입니다. */
  ringRadii: [7.5, 10.5, 13.5, 16.5] as readonly number[],
  /** 천장 판 두께(m) */
  ceilingThickness: 0.45,
  /** 단 경계를 줄마다 흔드는 양(m). 벽돌처럼 엇갈려 깨집니다. */
  rowJitter: 0.7,
  /**
   * 금: 충돌 lead초 전부터 천창 둘레에서 벽 쪽으로 speed(m/s)로 달립니다(조각 경계를 따라 얇은 어두운 띠). 폭(m)과 색.
   * 그 뒤 떨어지기 crackLead(A) 전부터 조각이 두 번 계단으로 덜컹입니다(jolts: 그 구간 안의 때와 벌어짐 m).
   */
  crack: { lead: 0.6, speed: 22, width: [0.03, 0.06] as const, color: "#2a251d" },
  crackLead: 0.07,
  jolts: [
    { at: 0, gap: 0.03 },
    { at: 0.55, gap: 0.1 },
  ] as const,
  /** 천장 고리 넷이 떨어지는 때(충돌 뒤 초). 고리마다 카메라 방위 ±sector 부채꼴이 먼저, 나머지는 lag초 뒤입니다. 옆으로 sideways m/s */
  rings: { delays: [0.25, 0.65, 1.1, 1.6] as readonly number[], sector: (50 * Math.PI) / 180, lag: 0.25, sideways: 3 },
  /**
   * 벽: 충돌 뒤 wallDelay(A)에 시작해 카메라 반대쪽에서 돌아오며(방위 퍼짐), 위에서부터(높이 퍼짐) 넘어집니다. 카메라 쪽은 카메라가 먼 자리에
   * 닿을 때 마지막으로 앞에서 넘어집니다. 기준 방위는 카메라 방위 + frontTurn(먼 자리의 방위 차)입니다.
   */
  wallDelay: at(2.0),
  wallAzimuthSpread: 0.16,
  wallHeightSpread: 0.05,
  frontTurn: 0.45,
  jitter: 0.02,
  /** 떨어질 때의 처음 빠르기(m/s): 바깥 [최소, 최대], 위, 둘레 방향 최대, 도는 빠르기(rad/s) 최대 */
  outward: [2.5, 6] as const,
  up: 0.8,
  tangential: 0.6,
  spin: 3,
  /** 깨진 옆면(조각 상자의 둘레 네 면)의 꼭짓점 색과, 떨어진 뒤 조각 전체를 낮추는 배율 */
  brokenSide: "#6b5f4d",
  brokenSideShade: 0.55,
  fallenShade: 0.65,
  /** 천창 유리 파편: 처음 빠르기(위 [최소, 최대], 바깥 [최소, 최대]) m/s, 불투명도 */
  shardSpeed: { up: [4, 9] as const, out: [2, 6] as const },
  shardOpacity: 0.5,
  /** 잔파편(물리 없음, 탄도): 조각마다 수 [최소, 최대], 크기(m), 빠르기(m/s), 도는 빠르기(rad/s), 사는 시간(s) */
  debris: { perChunk: [2, 3] as const, size: [0.2, 0.8] as const, speed: [3, 8] as const, spin: [4, 10] as const, life: 2 },
  /** 먼지: 색, 조각 몇 개마다 하나, 지름(m), 사는 시간(s), 불투명도 단계(나이에 따라 옮겨 감). 줄어들지 않고 흐려집니다. */
  dust: { color: "#9a8f7c", every: 2, size: [4, 7] as const, life: 2, levels: [0.5, 0.35, 0.2, 0.1] as readonly number[] },
  /** 벽이 땅에 닿는 둘레의 먼지 치마: 장수, 반지름 [최소, 최대], 지름 [최소, 최대] */
  skirt: { count: 24, radius: [18, 24] as const, size: [8, 12] as const },
  /** 충돌의 빛: 홀 조명 배율이 low(꺼진 홀) → pop → settle로 popSeconds 동안. 천창 구멍에서 내려오는 빛기둥은 shaftSeconds초 */
  light: { low: 0.3, pop: 1.25, settle: 1.0, popSeconds: 0.5, shaftSeconds: 1.5, shaftOpacity: 0.32 },
  /** 홀 조명이 깜빡이다 꺼지는 때(초): 깜빡이기 시작, 꺼짐 */
  lightsFlicker: 1.0,
  lightsOut: 1.8,
  /** 조각 잡티 텍스처(256px)의 반복: 홀 벽(256px에 24×6)과 잡티 밀도를 맞춤 */
  noiseRepeat: [0.6, 1.2] as const,
} as const;

/**
 * 카메라 흔들림(앞으로 가는 연출에서만, A의 함수). 충돌에 amplitude(m)·roll(rad), frequency(Hz) 사이, decay초 지수 감쇠, 화각 +fovKick°을
 * fovSeconds 동안. 천장이 떨어지는 동안은 ceilingAmplitude로 약하게.
 */
export const SHAKE = {
  amplitude: 0.25,
  roll: (1.2 * Math.PI) / 180,
  frequency: [18, 22] as const,
  decay: 0.6,
  fovKick: 3,
  fovSeconds: 0.12,
  ceilingAmplitude: 0.06,
} as const;

/**
 * 연출 카메라. 캐릭터 뒤(추적 자세)에서 홀 안 낮은 자리로 들어가 원작 탑을 올려다보고, 경사로 안쪽 끝(11.5m)보다 안(반지름 10.5~10.8m)에서
 * 수직으로 올라 지붕을 지나고, 방위를 돌며 물러나 미래 탑 전체가 보이는 먼 자리에 섭니다. 번쩍임 뒤에는 캐릭터 방위의 영웅 자세로 내려와 머물고,
 * 잠금이 풀리면 추적 자세로 보간합니다(CameraRig).
 * 자리는 연출을 시작할 때 카메라가 있던 방위(θ)를 기준으로 한 원기둥 좌표(반지름, 높이)이고, 시선은 탑의 축 위 한 점입니다.
 */
export const CINEMA = {
  /** 시작: 추적 자세 → 첫 걸쇠(A 구간). 반지름과 높이를 함께 보간합니다. */
  enter: [0, at(1.2)] as const,
  /** 걸쇠 자세들: A, 반지름, 높이, 시선 높이(축 위), 세로 화각(도), 시작 방위에서 더 돈 방위(rad) */
  keys: [
    { at: at(1.2), r: 10.5, y: 1.2, look: 9, fov: 72, turn: 0 },
    { at: at(4.0), r: 10.5, y: 2.4, look: 12, fov: 72, turn: 0.1 },
    { at: at(5.6), r: 10.8, y: 13, look: 19, fov: 72, turn: 0.14 },
    { at: at(7.2), r: 10.8, y: 28, look: 20, fov: 64, turn: 0.18 },
    // 먼 자리: 비평의 계산값(look 19.5, 화각 50)은 레터박스(9vh) 안에서 탑 밑동이 잘려 시선을 낮추고 끝을 조금 넓힘(테스트로 확인).
    // Phase 13d: 첨탑(4m) 대신 안테나(8m)라 끝이 4m 높아져 조금 물러나고(60 → 64, 57 → 61) 높이·시선·화각을 올림(r 60·fov 50이면 끝이 위 띠에 1.1° 잘림)
    { at: at(8.8), r: 64, y: 24, look: 19, fov: 52, turn: 0.45 },
    { at: at(10.15), r: 61, y: 24, look: 18.5, fov: 54, turn: 0.53 },
  ],
  /**
   * 끝 영웅 자세: 캐릭터 방위, 반지름 r(머무는 동안 r − rEnd만큼 다가감), 높이 = 발 + lift, 시선 높이 look, 화각 fov. 번쩍임 뒤 from에 내려오기
   * 시작해 arrive에 닿고 끝(A 1)까지 머뭅니다. 세로 화면은 반지름 × portrait. 안테나 끝(spireTop, 맨 위 턱 33.6m + 안테나 8m)과 캐릭터의 발이 화각 안(위아래 margin)에
   * 들지 않으면(캐릭터가 경사로 위에 있는 등) 시선을 둘 사이로 옮기고, 그래도 넘치면 반지름을 늘립니다(lib/cinematic의 heroShot).
   */
  hero: { from: at(10.2), arrive: at(11.6), r: 30, rEnd: 29, lift: 2.5, look: 14, fov: 58, portrait: 1.2, spireTop: 41.6, margin: (3 * Math.PI) / 180 },
  /** 상승 구간에 카메라 앞의 조각을 그리지 않는 거리: 조각의 반 크기 + 이만큼(그 밖의 구간은 near) */
  clearRise: 2.5,
  clearNear: 1.2,
  /** 휴대폰(세로 화면)에서는 화각 대신 거리를 늘립니다(먼 자리의 반지름 배율) */
  portraitPullback: 1.35,
  /** 끝난 뒤 추적 시선: 탑 쪽(캐릭터 방위 + π)에서 yaw만큼 돌리고 pitch로(궤도가 가장 낮은 시선, FOLLOW_CAMERA.orbitMinPitch) */
  endYaw: 0.6,
  endPitch: -0.17,
  /**
   * 되감기 카메라: 처음 암전(SHIFT.reverseBlackout) 동안 홀 안 넓은 자리(캐릭터 방위 + turn, 반지름 r, 높이 y, 시선 look, 화각 fov)로 컷하고,
   * 마지막 back초에 추적 자세로 돌아옵니다. turn은 캐릭터(구출 자리 10.6m)와 겹치지 않게 비켜 서는 방위입니다.
   * 시선은 축이 아니라 옆(방위 + aside, 반지름 aimRadius, 높이 look)의 벽·천장 쪽입니다. 축을 보면 다 자란 미래 탑(밑동 9.3m)이 1.2m 앞이라
   * 화면이 탑 화면으로만 찼습니다(브라우저 측정). 옆을 보면 다시 서는 벽·천장과 줄어드는 탑이 함께 보입니다.
   */
  rewind: { r: 10.5, y: 1.6, look: 17, fov: 70, turn: 0.15, back: 0.9, aside: 0.9, aimRadius: 12 },
  /** 되감기의 구출 뒤 추적 시선: 탑 쪽(방위 + π), pitch */
  rescuePitch: 0.15,
} as const;
