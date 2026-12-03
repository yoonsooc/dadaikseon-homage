// 깨기(X), 봇 점령 잠금, 안테나의 "신호 끊기"와 탈출 결말, 갇혀 있던 사람들, NPC 안내, 쓰러진 TV를 밟고 오르기의 값.
// 계산은 lib/escape.ts(순수 함수와 테스트), 그리기는 components/canvas/Escape.tsx·People.tsx·TowerNoise.tsx, 물리는 NoisePhysics.tsx입니다.
// 모든 값은 직접 보고 고른 [추정]입니다. node --test에서도 불러오므로 다른 모듈을 import하지 않습니다.

/** 깨기: X를 길게(터치는 "깨기" 버튼). 7b·7c의 미래 세계에서 C와 같은 대상(앞에 선 탑 화면)이나 꼭대기 안테나 밑동의 차단기에서 */
export const BREAK = {
  /**
   * 누르고 있어야 하는 시간(s). 둥근 게이지가 이 동안 찹니다. 대상마다 다름(전에는 둘 다 0.5초):
   * 탑 화면 깨기(screen)는 짧게, 탈출 결말을 여는 차단기의 신호 끊기(antenna)는 더 길게(잘못 누르지 않게, 무게 있게)
   */
  holdSeconds: { screen: 0.9, antenna: 1.5 },
  /** 다 찼을 때 진동(ms, navigator.vibrate가 있는 기기만) */
  vibrateMs: 28,
  /** 금이 이웃 화면으로 번지는 빠르기(m/s, 화면 가운데 사이 거리)와 번지는 끝(m). 필터 버블이 번지는 것의 반대 */
  spreadSpeed: 1.6,
  radius: 3.2,
  /** 버블의 근원(마지막으로 본 화면)을 깨면 더 멀리 번짐(m) */
  sourceRadius: 9,
  /**
   * 깬 순간의 반응(lib/escape의 breakKick, 깬 뒤의 시각만의 함수). 캐릭터 동작은 없고 카메라와 화면만 반응합니다.
   * - 카메라: seconds 동안 amplitude(m)로 frequency(Hz) 떨리고 roll(rad)만큼 기울며, fovKick(°, 음수 = 당김)으로 순간 당겼다가 fovSeconds에 풀림
   * - 깬 화면: 화면 면이 흰빛으로 번쩍이고(flash.peak에서 flash.seconds에 꺼짐) 둘레 번짐이 grow배까지 퍼짐(components/canvas/BreakFlash)
   * 동작 줄이기에서는 흔들림·당김·퍼짐 없이 번쩍임만 합니다. [추정]
   */
  kick: {
    seconds: 0.32,
    amplitude: 0.035,
    frequency: 24,
    roll: 0.012,
    fovKick: -1.8,
    fovSeconds: 0.24,
    flash: { seconds: 0.3, peak: 0.95, grow: 0.7 },
  },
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
  /**
   * 안테나의 차단기에 닿았다고 보는 자리: 맨 위 단의 턱 위(발 높이가 턱 − minDrop 이상)이고 차단기 기준점(CutPoint)에서 수평 reach(m) 안.
   * 안테나 충돌 원기둥(반지름 0.6) 옆에 선 캐릭터의 가운데는 축에서 0.84m, 차단기는 0.4m라 정면에서 0.44m, 45°에서 0.63m, 옆(90°)부터는 0.93m로 닿지 않습니다.
   */
  antenna: {
    reach: 0.8,
    minDrop: 0.15,
    /**
     * 레버 당기기(캐릭터 hero_skinned의 Pull, 1.4초): 누르는 동안 버팀 구간(0 ~ grip초)을 게이지대로 재생하고, 끊으면 grip ~ end초(잡아 내림과 반동)를
     * E로 재생한 뒤 rest초 머물다 release초에 풀어 걸음 자세로 돌아갑니다. 게이지 앞 grab 몫에서 몫이 0 → 1로 오릅니다.
     * 그동안 모습만 레버 끝(TOWER.antenna.leverGrip)에서 차단기의 바깥 방향으로 stand(m) 떨어진 곳에 서서 탑 축 쪽을 보게 옮깁니다(몸의 자리·충돌은 그대로).
     * stand는 Pull 클립의 버팀 자세에서 발(원점)부터 두 손 가운데까지의 앞 거리로, 앱에서 레버 끝과 손을 재어 맞춘 값입니다.
     */
    pull: { grip: 1.0, end: 1.4, grab: 0.12, rest: 0.25, release: 0.35, stand: 0.2 },
  },
  /** 전체 길이(s) */
  seconds: 15.5,
  /**
   * 끊은 직후의 짧은 멈춤: seconds초 동안 카메라가 차단기를 비춰 다 내려간 레버와 꺼진 신호등을 보여 준 뒤 높은 자리로 물러납니다.
   * ease초에 추적 자세에서 차단기 쪽으로 다가가고, 차단기 앞(안테나 축 → 차단기 방향)에서 side(rad)만큼 비낀 쪽 distance(m), 위로 lift(m)에 섭니다.
   * 물러나기는 seconds ~ blackout[0](3.8초)에 약 30m를 갑니다(가장 빠를 때 초속 12m 아래, lib/escape.test.ts). 예전의 1.3초(초속 30m 넘음)를
   * 늘리며 그 뒤의 시간표(shatter 끝 ~ seconds)를 모두 2.5초 뒤로 옮겼습니다.
   */
  cutHold: { seconds: 0.8, ease: 0.35, distance: 2.6, lift: 1.1, side: 0.8, fov: 40 },
  /**
   * 화면이 위에서부터 깨지는 구간(E, 꼭대기 → 밑동). 끝은 무너짐(collapse[0])보다 앞이라 탑이 더미로 바뀌는 순간에는 모든 화면이 이미 금 간
   * 그림입니다(5.9였을 때 밑동의 화면 몇 줄이 바뀌는 순간에 7b 그림에서 깨진 유리로 튐)
   */
  shatter: [0.2, 5.7] as const,
  /** 암전(E): 이 사이에 캐릭터를 땅의 자리로 옮기고 카메라를 넓은 자리로 컷합니다 */
  blackout: [4.6, 5.6] as const,
  /** 탑이 무너지는 구간(E): TV는 위에서부터 이 구간 안에 떨어지기 시작합니다 */
  collapse: [5.8, 10.1] as const,
  /** 떨어지는 TV가 바깥으로 튀는 빠르기(m/s)의 범위 */
  kick: [0.25, 1.5] as const,
  /** 쌓기 격자(m)와 한 칸에 쌓이는 높이의 상한(m, 무너진 판 위에서부터). 이미 그만큼 쌓인 칸에 떨어진 TV는 바깥 칸으로 굴러감 */
  cell: 0.75,
  pileMax: 1.2,
  /** 단의 속 기둥·턱 판이 주저앉는 구간(E)과 끝 높이(단마다 판 두께만큼 겹쳐 쌓임) */
  sink: [6.3, 10.3] as const,
  plateStack: 0.32,
  /**
   * 무너질 때 안테나가 쓰러지는 모습(lib/escape의 antennaFall, 물리 엔진 없이 처음 한 번 계산해 표로 둠).
   * - 무너짐(collapse[0])에 lean(rad)만큼 기운 채 spin(rad/s)으로 기울기 시작해, 밑동을 축으로 넘어지는 막대처럼 점점 빨라집니다.
   * - 밑동은 맨 위 단을 따라 내려오되 단이 중력보다 빨리 빠지면 받침에서 떨어져 자유 낙하합니다(전에는 1.6초에 30m, 중력보다 빨랐음).
   * - 판 더미(판 높이 + 맨 위 판 밖은 pile m)에 닿으면 bounce 몫으로 한 번 튕긴 뒤 그 자리에 눕습니다. step은 계산 간격(s). [추정]
   */
  antennaFall: { lean: 0.004, spin: 0.08, bounce: 0.28, pile: 0.45, step: 1 / 240 },
  /** 갇혀 있던 사람들이 더미에서 나와 걷는 구간(E): 앞쪽(PEOPLE.startShare)에 나오기 시작해 끝까지는 모두 고리에 섬 */
  people: [9.1, 14.9] as const,
  /** 봇이 하나씩 사라지는 구간(E). 캐릭터에게 가까운 봇부터(둘러싼 고리가 열림) */
  bots: [9.7, 13.7] as const,
  /** 카메라가 넓은 자리에서 추적 자세로 돌아오는 구간(E) */
  cameraBack: [13.5, 15.5] as const,
  /** 옮겨 놓는 땅의 자리: 탑 축에서 거리(m). 방위는 캐릭터가 오른 계단 쪽(정면 +Z 기준으로 같은 방위) */
  groundDistance: 22,
  /** 컷 전 카메라: 축에서 거리, 꼭대기 위로 높이, 겨누는 곳이 꼭대기에서 내려간 거리(m) */
  high: { distance: 30, lift: 12, drop: 12 },
  /** 넓은 자리의 카메라: 축에서 거리, 높이, 겨누는 높이(m), 연출 동안 도는 각(rad). 무너진 뒤(collapse 끝)에는 near로 다가감 */
  wide: { distance: 36, height: 13, aim: 10, orbit: 0.35, fov: 46, near: { distance: 24, height: 6.5, aim: 2 } },
  /** 연출 중 조명: 깨짐이 다 내려오면 이 배율, 정적(cameraBack 시작)부터 7c와 같은 어두움 */
  dim: 0.5,
  /**
   * 결말의 새벽: 탑이 다 무너질 무렵부터 at 구간에 걸쳐 어두운 정적이 새벽빛으로 걷힙니다(E만의 함수 lib/escape의 escapeDawn, 끝나면 1).
   * 반구광·키 라이트·환경맵 세기는 그 시각의 하늘 값에서 아래 값(시각과 상관없는 절대값)으로 섞고(SceneRoot), 안개는 7c의 어두운 색에서 fog로,
   * 배경은 globals.css의 새벽 층(html의 --dawn)으로 바뀝니다. 무너진 더미의 깨진 유리는 base(밝기 배율)로 하늘을 비추고, glowShare만큼은
   * 남은 빛(glow, 깜빡이지 않음)으로 은은하게 켜져 있어 판·몸이 읽힙니다. structure·plate는 주저앉은 속 기둥·턱 판의 색입니다.
   */
  dawn: {
    at: [9.7, 14.7] as const,
    hemiSky: "#ffe4cf",
    hemiGround: "#6f6676",
    hemiIntensity: 1.05,
    keyIntensity: 2.6,
    keyColor: "#ffd6aa",
    environment: 0.42,
    fog: "#ecd0bf",
    glass: { dark: 0.32, base: 0.72, glow: 1.35, glowShare: 0.16, fadeIn: 1.8 },
    structure: { dark: "#0c0c0e", dawn: "#56565e" },
    /** 주저앉은 턱 판의 새벽 색(어두울 때는 섀시 색) */
    plate: "#4a4b53",
    /**
     * 새벽이 이 몫 이상 밝아지면 <html data-dawn="bright">: 판 없이 장면 위에 놓인 오른쪽 위 링크(개인정보처리방침·YouTube 약관·출처)를
     * 검은 글자로 바꿉니다(밝은 새벽 하늘에서 흰 글자가 묻히지 않게, app/globals.css). [추정]
     */
    hudInk: 0.5,
    /**
     * 미래 하늘 스크린(7c에 꺼진 섀시·어두운 유리와 7b의 복제)을 숨기는 새벽의 몫: 아직 어두운 하늘에 묻혀 있을 때 숨겨
     * 밝은 새벽 하늘에 두꺼운 검은 상자로 남지 않게(lib/escape의 skyScreensShown). 섀시가 불투명 재질이라 흐리지 않고 이 순간에 숨김
     */
    skyHide: 0.06,
    /**
     * 새벽의 해(components/canvas/Horizon의 DawnSun, 계산 lib/escape의 dawnSun). 캐릭터가 내려선 방위의 반대편, 곧 무너진 탑 너머에서
     * 새벽이 rise 구간을 지나는 동안 지평선 아래 elevation[0]°에서 elevation[1]°까지 떠오릅니다(새벽만의 함수라 되감기·건너뛰기에서 맞음).
     * size는 해 원반의 지름(m), halo는 둘레 빛무리 판이 원반의 몇 배인지, distance는 세계 가운데에서의 거리(m, 바닥 280m 안).
     * rays는 해에서 뻗는 빛줄기(길이·폭 m, 가산 혼합의 세기, 도는 빠르기 rad/s, 동작 줄이기에서는 멈춤). [추정]
     */
    sun: {
      rise: [0.12, 1] as const,
      elevation: [-3, 6.5] as const,
      distance: 255,
      size: 22,
      halo: 6,
      color: "#fff6e2",
      haloColor: "#ffb27a",
      rays: { count: 9, length: 150, width: 9, opacity: 0.2, spin: 0.012 },
    },
  },
  /** 끝나면 스크롤을 옮겨 놓는 진행률(7c 질문의 판이 보이는 자리). 연출 중 7c의 정적(화면 꺼짐·빨간 전구)은 cameraBack 시작부터 */
  settle: 0.935,
  /** Rapier 몸으로 떨어지는 TV 수(캐릭터에게 가까운 것), 기기 등급별 */
  pool: { desktop: 24, phone: 8 },
} as const;

/**
 * 갇혀 있던 사람들(Fable의 군중 human_crowd, 그리기 components/canvas/People.tsx, 모형 peopleModel.ts, 계산 lib/escape의 peoplePlans·personPose와 lib/people).
 * 사람마다 더미 속(emerge)에서 솟아 나와 비틀거리고(Stumble 클립, 발이 미끄러지지 않게 클립의 뿌리 거리 곡선대로), 걷거나 뛰어(Walk·Run) 고리(ring)에
 * 서서 더미를 돌아보며 숨을 고릅니다(Idle). 모두 E만의 함수이고, 동작 줄이기에서는 E가 곧바로 끝(seconds)이라 끝 자세로 섭니다.
 */
export const PEOPLE = {
  count: { desktop: 40, phone: 16 },
  /** NPC가 사람들 맨 앞에서 이끄는 빠르기의 기준(m/s, Escape의 escapeLeadSpot이 1.4배로 씀) */
  walkSpeed: 1.6,
  /** 더미에서 나오는 반지름(m, 축에서). 더미는 축에서 약 10.5m까지 빈틈이 없어, 그 안에서는 낮은 곳을 골라 더미 위를 넘어 나옵니다 */
  emerge: 9,
  /** 높이 제한(route.maxHeight) 아래로 나갈 틈이 emerge + 2m 안에 없을 때 나오는 자리를 찾는 바깥 끝(m, emerge에서 더함) */
  emergeOuter: 3.5,
  /** 무너진 더미(축에서 약 11.5m까지) 바깥, 땅의 자리(22m) 안 */
  ring: [13, 16.5] as const,
  /** 키 배율 범위(모형은 1.0m, 캐릭터와 같은 키) */
  scale: [0.9, 1.06] as const,
  /** 나오기 시작하는 E를 people 구간 앞쪽 이 몫 안에 흩뜨림 */
  startShare: 0.25,
  /** 더미 틈에서 솟아 나오는 시간(s)과 처음 깊이(m) */
  rise: { seconds: 0.5, depth: 0.9 },
  /** 클립(human.json): 제 빠르기(m/s)와 길이(s). 빠르기 범위(m/s)는 클립의 timeScale = 빠르기 / 제 빠르기로 맞춤 */
  walk: { clipSpeed: 1, duration: 0.8, speed: [1.05, 1.5] as const },
  run: { clipSpeed: 3.2, duration: 0.52, speed: [2.4, 3.2] as const, share: 0.3 },
  idle: { duration: 6 },
  /** Stumble(한 번, 2.4s): 뿌리가 움직이는 거리 곡선([s, m], 0.1s 간격으로 줄임). 끝나면 Walk의 왼발 디딤으로 이어짐 */
  stumble: {
    duration: 2.4,
    curve: [
      [0, 0], [0.1, 0.109], [0.2, 0.253], [0.3, 0.43], [0.4, 0.613], [0.5, 0.787], [0.6, 0.947], [0.7, 1.086], [0.8, 1.202], [0.9, 1.296],
      [1, 1.368], [1.1, 1.424], [1.2, 1.472], [1.3, 1.519], [1.4, 1.57], [1.5, 1.627], [1.6, 1.694], [1.7, 1.773], [1.8, 1.86], [1.9, 1.954],
      [2, 2.052], [2.1, 2.153], [2.2, 2.254], [2.3, 2.355], [2.4, 2.455],
    ] as ReadonlyArray<readonly [number, number]>,
  },
  /** 클립이 바뀔 때 섞는 시간(s), 다 와서 더미 쪽으로 몸을 돌리는 시간(s) */
  blend: 0.25,
  turn: 0.8,
  /**
   * 다 와서 선 뒤(새벽): 사람마다 번호만의 함수로, stretch.share 몫이 delay초 쉬다 기지개(Stretch 2.8초, 한 번)를 켜고,
   * 그 뒤(기지개를 안 하면 선 뒤) lookUp.share 몫이 delay초 뒤 하늘을 올려다봅니다(LookUp 4초, 되풀이). 나머지는 Idle. [추정]
   */
  after: {
    stretch: { share: 0.55, delay: [0.8, 3.4] as const, duration: 2.8 },
    lookUp: { share: 0.6, delay: [0.3, 2.4] as const, duration: 4 },
  },
  /**
   * 더미를 피해 가는 길(lib/people): 격자 칸(m), 덮는 반 변(m), 상자를 부풀리는 사람의 반 폭(m), 높이 1m 위를 걷는 값과 1m 오르내리는 값,
   * 사람마다 자기 방위에서 벗어나도 되는 각(rad), 칸 길을 펴는 이웃 점 수, 길이 오를 수 있는 가장 높은 발 높이(m, 큰 판 위 3~5m로
   * 올라가 0.6m 남짓에 1~5m를 내려오던 것을 막음. 이보다 높은 칸은 돌아가고, 나오는 자리도 이 높이 아래에서 고름)
   */
  route: { cell: 0.3, extent: 19, pad: 0.22, height: 3, climb: 4, sector: 0.9, smooth: 2, maxHeight: 1.2 },
  /**
   * 차림: 변형 여섯(human.json의 crowd.variants, 머리 장식 노드와 슬롯 짝. 값이 슬롯 이름이면 그 슬롯의 색)과 슬롯마다의 팔레트(sRGB).
   * 군중 텍스처는 색 없는 흰 천이라 최종 색 = 텍스처 × 인스턴스 색입니다.
   */
  look: {
    variants: [
      { id: "crop_tee", gear: ["Hair_Crop"], sleeve: "top", forearm: "skin", shin: "bottom", gearTint: "hair" },
      { id: "long_knit", gear: ["Hair_Long"], sleeve: "top", forearm: "top", shin: "bottom", gearTint: "hair" },
      { id: "bun_vest", gear: ["Hair_Bun"], sleeve: "accent", forearm: "sleeve", shin: "bottom", gearTint: "hair" },
      { id: "pony_shorts", gear: ["Hair_Pony"], sleeve: "top", forearm: "top", shin: "skin", gearTint: "hair" },
      { id: "cap_jacket", gear: ["Hair_Crop", "Cap"], sleeve: "top", forearm: "top", shin: "bottom", gearTint: "accent" },
      { id: "hood_up", gear: ["Hood"], sleeve: "top", forearm: "top", shin: "bottom", gearTint: "top" },
    ],
    palette: {
      skin: ["#e3b594", "#edc3a4", "#c99472", "#dba987", "#a97650", "#e6ba9b", "#8a5c3e"],
      hair: ["#4d3a2c", "#4b3226", "#1f1c1d", "#6b4b30", "#211d1c", "#2a2422", "#8a6a48"],
      top: ["#c9c5ba", "#7f8d6b", "#b9523f", "#40708f", "#4b5058", "#6b5b8d", "#d9cfb4", "#8c3f4a", "#3f6b5c", "#a8b4c2"],
      bottom: ["#3b4759", "#2f2f35", "#5c6571", "#d6d0c0", "#8b9097", "#24272c", "#6a5a48"],
      shoe: ["#e4e0d8", "#34343a", "#d6d2ca", "#3b3b40", "#202024", "#7a5a40"],
      accent: ["#e8e3d8", "#d0a83b", "#c94f3d", "#2d4a6b", "#eae6dc"],
    },
  },
} as const;

/**
 * 사람·NPC·봇과 캐릭터의 부딪힘(계산 lib/bump). 걷기 충돌체(lib/character의 Collider, 밟고 설 수 있는 것)와 따로, 매 프레임
 * 그린 자리에서 원기둥(움직이는 것)을 다시 만들어 캐릭터 둘레 near(m) 안의 것만 봅니다. 반지름은 모형의 폭에 캐릭터와 같은 여유를 준 값:
 * 캐릭터(폭 0.32m)의 충돌 반지름이 0.24m이므로 사람(군중 모형 폭 0.324m, 키 1m) 0.24 × 키 배율, 봇(폭 0.263m, 키 0.62m) 0.2 × 배율.
 * people(사람·NPC)은 단단함: 캐릭터가 걸어 들어가며 더 겹치지 못하고, 이미 겹쳐 있으면(사람이 걸어 들어옴) hardPush(m/s, 뛰는 사람 3.2m/s보다
 * 빠름)로 밀려 나옵니다. 단단한 것 둘 이상과 pressed(m) 넘게 겹쳐 있으면 그 프레임은 무르게(사이로 빠져나감).
 * bots는 무름: 막지 않고 softPush(m/s, 캐릭터가 걷는 3.2m/s보다 느림)로만 밀어 둘러싸여도 언제든 걸어 나갈 수 있습니다.
 * sidestep: 걷는 사람·이끄는 NPC의 길이 캐릭터에게서 clear(m) 안으로 지나면 그리는 자리만 옆으로 비킴(길·계획은 그대로, E만의 함수).
 * 길 방향으로 앞 ahead(m)·뒤 behind(m) 안에서 부드럽게 커지고 작아지며, 그리는 쪽이 rate(1/s)로 따라감(동작 줄이기는 바로).
 */
export const BUMP = {
  near: 6,
  people: { radius: 0.24, height: 1 },
  bots: { radius: 0.2, height: 0.62 },
  hardPush: 3.5,
  softPush: 1.6,
  pressed: 0.03,
  sidestep: { clear: 0.7, ahead: 1.6, behind: 1.0, rate: 7 },
} as const;

/** NPC의 안내(7b·탈출) */
export const GUIDE = {
  /** 캐릭터 옆에 서는 거리(m)와 안테나 쪽(계단 어귀)으로 비키는 몫 */
  distance: 2.2,
  /** 길에서 옆으로 비키는 거리(m) */
  side: 1.4,
  /** 걸음 빠르기(m/s) */
  speed: 2.6,
  /**
   * 2026(7a, 노이즈 전)에 서는 자리(lib/escape의 greetSpot): 캐릭터에서 탑 축 쪽으로 ahead(m), 탑을 볼 때 왼쪽으로 side(m).
   * 미래 전환이 끝나면 카메라가 캐릭터 너머 탑을 보므로 캐릭터 왼쪽 앞, 휴대폰 화면(가로 시야각 약 27°) 안에 섭니다. [추정]
   */
  greet: { ahead: 1.5, side: 1.3 },
  /** 말(짧게). 말을 걸면(C) HUD에 뜹니다. 깨기 전·깬 뒤·안테나 근처 */
  lines: {
    breakFirst: "화면을 깨. 길게 눌러.",
    toAntenna: "안테나로. 꼭대기 차단기에서 길게.",
    atAntenna: "지금. 신호를 끊어.",
    escape: "나가자. 이쪽이야.",
    done: "…고마워.",
  },
} as const;
