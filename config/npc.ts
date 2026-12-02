// 숨어 있는 NPC(이름 GUIDE, 안내자, 군중 모형의 후드 차림이라 사용자 캐릭터와 구별됨)의 자리와 시간 값.
// 이 파일은 node --test에서도 그대로 불러오므로 다른 모듈을 import하지 않습니다.

export const NPC = {
  /**
   * 안내하지 않을 때 서 있는 자리. 시작 지점(0, 36)에서 보면 타워 바로 뒤(맨 아래 단에서 약 1.6m)라 가려 보이지 않습니다.
   * 2026(7a)부터는 캐릭터 곁으로 나와 안내합니다(components/canvas/Npc).
   * yaw는 캐릭터와 같은 기준(0이면 +Z)이고, 타워를 등지고 섭니다.
   */
  home: { x: 0, y: 0, z: -10.2, yaw: Math.PI },
  /** TV 옆에 설 때, 사용자가 줌인하며 서는 자리에서 옆으로 비키는 거리(m) */
  sideStep: 0.7,
  /**
   * TV 워프를 따라오기(2026 안내 중): 줌인으로 캐릭터가 warp(m)보다 멀리 옮겨 가면(TV 클릭 등) GUIDE도 그 TV 옆자리(sideStep)로
   * 워프해 곁에 섭니다. 캐릭터가 그 줌인 자리에서 leave(m)보다 멀어지면 다시 평소 자리(계단 어귀 등)로 돌아갑니다. [추정]
   */
  follow: { warp: 3, leave: 4 },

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

  /** 모형이 오기 전(기본 도형 모형)의 몸 색. 경고 상태에서는 붉게 바뀝니다. */
  color: { calm: "#3f4654", alert: "#dc2626", accent: "#a3e635", alertAccent: "#fde047" },

  /**
   * 모습: 사용자 캐릭터의 모습은 따로이고(config/world.ts의 PLAYER_FIGURE), NPC는 군중 모형(public/models/human_crowd.glb)의
   * 한 변형을 고정 색으로 입습니다(components/canvas/npcModel.tsx). 변형 hood_up(후드를 쓴 차림, 머리카락이 보이지 않음)에 짙은 청색 후드티와
   * 숯색 바지, 밝은 운동화라 캐릭터(검정 바가지 머리, 갈색 재킷, 밝은 꽃무늬 바지)와 실루엣·색이 모두 다릅니다. look의 색은 슬롯(skin·hair·top·
   * bottom·shoe·accent)의 sRGB이고 sleeve·forearm·shin·gear는 변형의 짝대로 이 색에서 정합니다(lib/people의 fixedLook).
   * 모형 키 0.99m라 scale 1이면 캐릭터와 같은 키입니다(군중 PEOPLE.scale 0.9~1.06도 이 둘레).
   * 걸음은 움직이는 빠르기로 클립을 고릅니다: walkFrom(m/s) 아래는 Idle, 그 위는 Walk(timeScale = 빠르기 / 1.0m/s),
   * runFrom ~ runFull 사이에서 Run(3.2m/s)으로 넘어갑니다(안내 걸음 GUIDE.speed 2.6m/s에서 Walk만 쓰면 발이 지나치게 빨라짐).
   * 경고 상태는 재질의 은은한 붉은 빛(alertGlow, 머리 위 느낌표와 함께)입니다.
   */
  figure: {
    /** 모형이 오기 전의 대신 모형(군중 모형의 hood_up 차림). 그리는 모형은 skinnedUrl */
    url: "/models/human_crowd.glb",
    /** 스키닝 GUIDE(Fable의 guide_skinned, 뼈 22개, 걸음 클립 + 손짓 Talk·Beckon·Point·Wave, 걸음은 config/world.ts의 LOCOMOTION) */
    skinnedUrl: "/models/guide_skinned.glb",
    scale: 1,
    walkFrom: 0.15,
    runFrom: 1.7,
    runFull: 2.3,
    alertGlow: 0.35,
    look: { variant: "hood_up", skin: "#dba987", hair: "#211d1c", top: "#2d4a6b", bottom: "#2f2f35", shoe: "#e4e0d8", accent: "#d0a83b" },
  },
} as const;
