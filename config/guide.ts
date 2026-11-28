// GUIDE의 대사와 손짓(Phase 15b, 초안 docs/guide-lines-draft.md). 사용자가 나중에 다듬을 글이라 값만 둡니다.
// 상황(topic)마다 줄의 목록이고, GUIDE 가까이에서 C를 누를 때마다 한 줄씩 넘어갑니다(마지막 줄은 다시 누르면 되풀이).
// 상황을 고르는 규칙과 줄 번호는 lib/guide.ts(guideTopic, advanceTalk)가 정합니다.
// - text: 말풍선과 HUD 한 줄 안내(GUIDE — “…”)에 같은 글이 뜹니다. 짧게 씁니다(휴대폰에서 두 줄 안).
// - gesture: 그 줄을 말하며 하는 손짓. Wave(손 흔들기)·Point(가리키기)·Beckon(손짓으로 부르기)은 한 번, Talk(말하기)는 말풍선이 떠 있는 동안 되풀이.
// - lead: true인 줄을 말하면 GUIDE가 앞장서서 안테나 계단으로 이끕니다(lib/guide의 leadStep).
// 이 파일은 node --test에서도 그대로 불러오므로 다른 모듈을 import하지 않습니다.

export type GuideGesture = "Wave" | "Point" | "Talk" | "Beckon";

export interface GuideLine {
  text: string;
  gesture: GuideGesture;
  lead?: boolean;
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
  /** 7b 노이즈, 깨기 전 */
  beforeBreak: [
    { text: "보이세요? 의미 없는 화면만 쌓이고 있어요.", gesture: "Talk" },
    { text: "눈앞을 다 가렸어요. 더는 못 버틸 거예요.", gesture: "Talk" },
    { text: "앞에 있는 화면을 깨 보세요. X를 길게 누르세요.", gesture: "Talk" },
  ],
  /** 화면을 깬 뒤 */
  afterBreak: [
    { text: "보셨죠. 깨야 비로소 멈춰요.", gesture: "Beckon" },
    { text: "이 신호들은 저 꼭대기 안테나에서 와요.", gesture: "Beckon" },
    { text: "차단기까지 안내할게요. 따라오세요.", gesture: "Beckon", lead: true },
  ],
  /** 안테나 앞 */
  antenna: [
    { text: "여기 차단기가 있어요.", gesture: "Point" },
    { text: "이제 이 신호를 끊어 주세요.", gesture: "Point" },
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
  quiet: [{ text: "화면은 다 꺼졌어요. 꼭대기 붉은 불빛만 남았네요.", gesture: "Talk" }],
} as const satisfies Record<string, readonly GuideLine[]>;

export type GuideTopic = keyof typeof GUIDE_LINES;

/**
 * 앞장서기(Phase 15b): "따라오세요" 뒤 안테나 계단 → 꼭대기 차단기 옆까지 미리 정한 길(lib/guide의 leadRoute)을 걷습니다.
 * 캐릭터가 길 위에서 있는 자리(길이 s)보다 ahead(m) 앞까지만 가고, 그보다 앞서 있거나 캐릭터가 gap(m)보다 멀면 서서 기다립니다.
 */
export const GUIDE_LEAD = {
  /** 캐릭터보다 앞서 걷는 거리(m, 길을 따라) */
  ahead: 3,
  /** 캐릭터와 이보다 멀어지면(곧은 거리) 기다림 */
  gap: 6,
  /** 걷는 빠르기(m/s). 걸음 클립은 lib/locomotion이 이 빠르기로 섞습니다 */
  speed: 2.2,
  /** 다시 걷기 시작하는 여유(m). 기다림과 걷기가 한 프레임마다 바뀌지 않게 */
  resume: 0.6,
  /** 길에서 계단 디딤돌·턱 위를 걸을 때 바깥쪽으로 비키는 몫(m, 몸 반지름 둘레) */
  ledgeInset: 0.45,
  /** 차단기 옆에 서는 거리(m). 캐릭터가 차단기 앞에 설 자리를 비움 */
  besideCut: 0.9,
  /** 턱 위를 원호로 걸을 때 나누는 각(라디안) */
  arcStep: 0.25,
  /** 몸(반지름)이 단의 원기둥·안테나·디딤돌 끝에서 더 떨어지는 여유(m, Phase 17a). 길이 탑 겉면을 파고들지 않게 */
  clearance: 0.06,
} as const;

/** 말할 때 몸을 캐릭터 쪽으로 돌리는 빠르기(1/s) */
export const GUIDE_FACE_RATE = 6;

/** 말풍선(Phase 15b). 캔버스 위 DOM(drei <Html>)이고 머리 위 이 높이(m)에 뜹니다 */
export const GUIDE_BUBBLE = {
  height: 1.32,
  /** 떠 있는 시간(ms) = max(NPC.speechMs, baseMs + 글자 수 × msPerChar). 한국어 한 줄을 읽을 만큼 */
  baseMs: 1400,
  msPerChar: 110,
} as const;
