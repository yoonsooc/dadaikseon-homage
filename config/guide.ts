// GUIDE의 대사와 손짓(초안 docs/guide-lines-draft.md). 사용자가 나중에 다듬을 글이라 값만 둡니다.
// 상황(topic)마다 줄의 목록이고, GUIDE 가까이에서 C를 누를 때마다 한 줄씩 넘어갑니다(마지막 줄은 다시 누르면 되풀이).
// 상황을 고르는 규칙과 줄 번호는 lib/guide.ts(guideTopic, advanceTalk)가 정합니다.
// - text: 말풍선과 HUD 한 줄 안내(GUIDE — “…”)에 같은 글이 뜹니다. 짧게 씁니다(휴대폰에서 두 줄 안).
// - gesture: 그 줄을 말하며 하는 손짓. Wave(손 흔들기)·Point(가리키기)·Beckon(손짓으로 부르기)은 한 번, Talk(말하기)는 말풍선이 떠 있는 동안 되풀이.
// - point: true인 줄은 GUIDE가 제자리에서 안테나 밑 차단기(CutBox) 쪽으로 돌아 가리킵니다(앞장서 걷지 않음).
//   GUIDE는 꼭대기까지 함께 가지 않으므로, 봇이 나올 때(7b)와 불이 꺼졌을 때(7c) 꼭대기로 올라가 신호를 끊어 달라고 부탁합니다.
//   계단은 오래 걸리므로 안테나에 가까운 탑 화면을 눌러 줌인하면 그 아래 턱으로 바로 간다는 것(lib/tower의 towerStandPoint)도 알려 줍니다.
//   그 줄부터 차단기 위의 빛기둥과 화면 끝 화살표(GUIDE_MARK)가 켜지고, 끊거나 7b 앞으로 되감으면 꺼집니다(lib/guide의 markerShown).
// 이 파일은 node --test에서도 그대로 불러오므로 다른 모듈을 import하지 않습니다.

export type GuideGesture = "Wave" | "Point" | "Talk" | "Beckon";

export interface GuideLine {
  text: string;
  gesture: GuideGesture;
  point?: boolean;
}

export const GUIDE_LINES = {
  /** 7a, 처음 만남 */
  first: [
    { text: "…여긴 처음 오셨군요.", gesture: "Wave" },
    { text: "온통 화면뿐이죠. 다들 볼거리라고 쏟아내요.", gesture: "Wave" },
    { text: "가까이서 들여다보세요. 곧 아실 거예요.", gesture: "Wave" },
  ],
  /** 화면을 너무 많이 켬(부하 초과, 파수꾼 역할) */
  sentinel: [{ text: "화면을 너무 많이 켰어요. 몇 개는 끌게요.", gesture: "Point" }],
  /** 7b 노이즈(화면에서 봇이 나오기 시작), 깨기 전. GUIDE는 따라가지 않으므로 꼭대기로 올라가 신호를 끊어 달라고 부탁합니다 */
  beforeBreak: [
    { text: "보이세요? 화면마다 봇이 쏟아져 나와요.", gesture: "Talk" },
    { text: "이 신호는 저 꼭대기 안테나에서 와요.", gesture: "Point", point: true },
    { text: "안테나 밑 신호 차단기를 끊어 주세요.", gesture: "Point", point: true },
    { text: "안테나 가까운 화면을 클릭하면 빨리 갈 수 있어요.", gesture: "Point", point: true },
    { text: "길이 막히면 앞의 화면을 깨 보세요. X를 길게요.", gesture: "Talk" },
  ],
  /** 화면을 깬 뒤 */
  afterBreak: [
    { text: "보셨죠. 깨야 비로소 멈춰요.", gesture: "Beckon" },
    { text: "이 신호들은 저 꼭대기 안테나에서 와요.", gesture: "Point", point: true },
    { text: "안테나 가까운 화면을 클릭하면 빨리 갈 수 있어요.", gesture: "Point", point: true },
    { text: "저 꼭대기, 안테나 밑 차단기예요.", gesture: "Point", point: true },
  ],
  /** 안테나 앞 */
  antenna: [
    { text: "여기 차단기가 있어요.", gesture: "Point", point: true },
    { text: "이제 이 신호를 끊어 주세요.", gesture: "Point", point: true },
  ],
  /** 봇에 둘러싸임 */
  occupied: [
    { text: "발이 묶였어요. 봇이 너무 많아요.", gesture: "Talk" },
    { text: "위로 스크롤해서 이전 시기로 돌아가세요.", gesture: "Talk" },
  ],
  /** 탈출 중 */
  escape: [{ text: "나가요. 이쪽이에요.", gesture: "Beckon" }],
  /** 탈출 뒤 */
  done: [
    { text: "…드디어 새벽이 밝네요.", gesture: "Wave" },
    { text: "화면이 무너지고 나서야 사람들이 나왔어요.", gesture: "Wave" },
    { text: "고마워요. 이제 화면 밖을 보세요.", gesture: "Wave" },
  ],
  /** 7c, 탈출 없이 스크롤로 도착 */
  quiet: [
    { text: "화면은 다 꺼졌어요. 꼭대기 붉은 불빛만 남았네요.", gesture: "Talk" },
    { text: "신호는 아직 살아 있어요. 꼭대기로 올라가 주세요.", gesture: "Point", point: true },
    { text: "안테나 밑 차단기에서 신호를 끊어 주세요.", gesture: "Point", point: true },
    { text: "안테나 가까운 화면을 클릭하면 빨리 갈 수 있어요.", gesture: "Point", point: true },
  ],
} as const satisfies Record<string, readonly GuideLine[]>;

export type GuideTopic = keyof typeof GUIDE_LINES;

/**
 * 차단기 표시: GUIDE가 가리키는 줄부터 끊을 때까지(또는 7b 앞으로 되감을 때까지) 안테나 밑 차단기(CutBox)를 알립니다.
 * - 빛기둥: 차단기 위로 선 가는 세로 기둥(내장 meshBasicMaterial, 더하기 섞기, 안개 끔). 땅에서도 보이게 높이 height(m).
 *   밝기는 pulseHz로 천천히 숨 쉬듯(깜빡임 3Hz 이하), 동작 줄이기에서는 base 그대로 멈춤.
 * - 고리: 차단기 둘레 바닥에 얇은 고리 하나(같은 재질).
 * - 화살표: 차단기가 화면 밖이면 화면 끝(margin px 안쪽)에 그쪽을 가리키는 HUD 화살표와 거리(m).
 */
export const GUIDE_MARK = {
  height: 40,
  radius: 0.09,
  color: "#fde68a",
  base: 0.55,
  swing: 0.25,
  pulseHz: 0.8,
  ring: { inner: 0.42, outer: 0.5 },
  arrow: { margin: 44 },
} as const;

/** 말할 때 몸을 캐릭터 쪽으로 돌리는 빠르기(1/s) */
export const GUIDE_FACE_RATE = 6;

/** 말풍선. 캔버스 위 DOM(drei <Html>)이고 머리 위 이 높이(m)에 뜹니다 */
export const GUIDE_BUBBLE = {
  height: 1.32,
  /** 떠 있는 시간(ms) = max(NPC.speechMs, baseMs + 글자 수 × msPerChar). 한국어 한 줄을 읽을 만큼 */
  baseMs: 1400,
  msPerChar: 110,
} as const;

/**
 * GUIDE 머리 위의 "C" 표시: 지금 상황의 대사를 아직 듣지 않았으면(lib/guide의 freshTalk) 말풍선 안의 C 키캡처럼 흰 정육면체에 검은 C가
 * 떠서 말을 걸라고 알립니다. 경고(!)가 떠 있거나 말하는 동안은 숨깁니다.
 * 정육면체 한 변(m)과 색, C(고리의 3/4)의 반지름·굵기(m)와 색, 머리 위 높이(m), 위아래로 떠는 폭(m)과 빠르기(Hz, 동작 줄이기에서는 멈춤)
 */
export const GUIDE_FRESH = {
  size: 0.13,
  /** 모서리를 둥글린 반지름(m, 키캡처럼) */
  round: 0.03,
  color: "#f8fafc",
  radius: 0.034,
  tube: 0.0105,
  ink: "#18181b",
  lift: 0.2,
  bob: 0.02,
  hz: 1.1,
} as const;
