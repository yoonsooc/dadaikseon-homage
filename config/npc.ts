// 숨어 있는 NPC("숨은 나")의 자리와 시간 값.
// 이 파일은 node --test에서도 그대로 불러오므로 다른 모듈을 import하지 않습니다.

export const NPC = {
  /**
   * 평소 서 있는 자리. 시작 지점(0, 36)에서 보면 타워 바로 뒤(맨 아래 단에서 약 1.6m)라 가려 보이지 않습니다.
   * yaw는 캐릭터와 같은 기준(0이면 +Z)이고, 타워를 등지고 섭니다.
   */
  home: { x: 0, y: 0, z: -10.2, yaw: Math.PI },
  /** TV 옆에 설 때, 사용자가 줌인하며 서는 자리에서 옆으로 비키는 거리(m) */
  sideStep: 0.7,

  // 행동 사이의 시간(ms). 워프와 끄기가 한 프레임에 끝나면 무슨 일이 있었는지 보이지 않으므로 간격을 둡니다.
  // 한 대를 끄는 데 actMs + restMs(약 1.1초)가 걸립니다.
  /** 초과를 알아챈 뒤 움직이기까지. 이 동안 머리 위 !와 바뀐 몸 색이 먼저 보입니다. */
  noticeMs: 800,
  /** TV 옆으로 워프한 뒤 화면을 끄거나 사용자를 멈추기까지 */
  actMs: 700,
  /** 한 가지를 끝낸 뒤 다음 자리로 옮기기까지 */
  restMs: 400,

  /** 사용자를 멈춘 뒤 TV 조작을 막는 시간(ms) */
  lockMs: 5000,
  /** C로 말을 걸었을 때 말풍선(…)이 떠 있는 시간(ms) */
  speechMs: 2600,
  /** 행동을 다시 판단하는 주기(ms). 렌더 루프가 멈추는 Full 모드에서도 돌아야 해서 타이머로 돌립니다. */
  tickMs: 100,

  /** 몸 색. 사용자의 캐릭터(밝은 회색)와 구분되는 어두운 색이고, 경고 상태에서는 붉게 바뀝니다. */
  color: { calm: "#3f4654", alert: "#dc2626", accent: "#a3e635", alertAccent: "#fde047" },

  /**
   * 모습(Phase 13d-2): Fable의 「숨은 나」(public/models/human_hidden.glb, components/canvas/npcModel.tsx). 모형은 키 1.0m라 scale 1이면
   * 캐릭터(키 1.0m, 머리 꼭대기 1.025m)와 같은 키입니다. 같은 키로 둔 까닭은 이 NPC가 "숨은 나", 곧 캐릭터의 다른 모습이라서이고,
   * 군중(PEOPLE.scale 0.9~1.06)도 이 키 둘레라 셋이 한 장면에서 같은 사람 크기로 읽힙니다.
   * 걸음은 움직이는 빠르기로 클립을 고릅니다: walkFrom(m/s) 아래는 Idle, 그 위는 Walk(timeScale = 빠르기 / 1.0m/s),
   * runFrom ~ runFull 사이에서 Run(3.2m/s)으로 넘어갑니다(안내 걸음 GUIDE.speed 2.6m/s에서 Walk만 쓰면 발이 지나치게 빨라짐).
   * 경고 상태는 재질의 은은한 붉은 빛(alertGlow, 머리 위 느낌표와 함께)입니다.
   */
  figure: { url: "/models/human_hidden.glb", scale: 1, walkFrom: 0.15, runFrom: 1.7, runFull: 2.3, alertGlow: 0.35 },
} as const;
