// 스크롤 시기(era)의 구간과 자막. 사이트의 글은 모두 이 파일에 있습니다. 고치면 다시 빌드합니다(개발 서버는 자동).
// 진행률은 0(맨 위)에서 1(맨 끝)까지이고, 구간 경계는 「다다익선 오마주 시나리오」의 값에서 시작해 직접 보고 조정한 추정값입니다
// (5c를 0.06 → 0.12로 늘리고 그만큼 0~4와 6을 줄임. 7a~7c와 홀이 끝나는 0.62는 그대로).
// 자막의 사실은 「다다익선 레퍼런스」에서 [확인]으로 표시한 것만 씁니다. 메시지 문장은 시나리오의 원문에서 따왔습니다.
// node --test에서도 불러오므로 다른 모듈을 import하지 않습니다.

/** 구간 id. 시나리오 구간 표의 # 열과 같습니다. */
export type EraSegmentId = "0" | "1" | "2" | "3" | "4" | "5a" | "5b" | "5c" | "5d" | "6" | "7a" | "7b" | "7c";

export interface EraCaption {
  /** 자막 위의 작은 머리글(연도, 구간 이름) */
  kicker: string;
  /** 자막 제목 */
  title: string;
  /** 한두 문장. 사실은 레퍼런스의 [확인] 항목만 씁니다. */
  body: string;
  /** 메시지에서 따온 한두 문장(선택). 인용 모양으로 보입니다. */
  quote?: string;
}

export interface EraSegment {
  id: EraSegmentId;
  /** 이 구간이 끝나는 진행률(0~1). 시작은 앞 구간의 끝(첫 구간은 0)입니다. 마지막 구간은 1이어야 합니다. */
  end: number;
  /** 오른쪽 진행 표시에 이 구간의 시작을 눈금으로 적을 때의 글자. 없으면 눈금을 두지 않습니다. */
  marker?: string;
  caption: EraCaption;
}

export const ERA_SEGMENTS: readonly EraSegment[] = [
  {
    id: "0",
    end: 0.04,
    caption: {
      kicker: "Prologue",
      title: "백남준 〈다다익선〉",
      body: "1988년, 국립현대미술관 과천관 중앙 홀에 TV 모니터 1,003대를 쌓은 탑이 세워졌습니다.",
    },
  },
  {
    id: "1",
    end: 0.12,
    marker: "1988",
    caption: {
      kicker: "1988",
      title: "점등",
      body: "1988년 9월 15일, 다보탑을 본뜬 1,003대의 비디오 탑에 불이 켜집니다. 백남준이 구상하고 건축가 김원이 구조를 설계했으며, 삼성전자가 TV를 제공했습니다.",
      quote: "김원은 공간에 맞추어 300대 초안을 1,000대로 늘리자 제안했고, 백남준은 '많을수록 좋지'라며 개천절(10월 3일)을 뜻하는 1,003대로 탑을 세웠습니다. 그는 수많은 이미지 중 단 하나라도 닿아 소통으로 이어지길 바랐습니다.",
    },
  },
  {
    id: "2",
    end: 0.18,
    caption: {
      kicker: "1988 — 2003",
      title: "노후",
      body: "열이 위로 몰리면서 상단 모니터부터 고장이 잦아졌고, 시간이 흐르며 브라운관과 영상 매체가 하나씩 꺼져 갔습니다.",
    },
  },
  {
    id: "3",
    end: 0.23,
    marker: "2003",
    caption: {
      kicker: "2003",
      title: "다다익선 2.1",
      body: "모니터 1,003대는 모두 은색 CRT 모니터로 대체되었습니다. 영상은 비디오테이프에서 DVD로 옮겼습니다.",
    },
  },
  {
    id: "4",
    end: 0.29,
    marker: "2018",
    caption: {
      kicker: "2018",
      title: "소등",
      body: "반복된 수리 끝에도 노후는 멈추지 않았습니다. 2018년 2월, 안전과 화재 위험 때문에 탑의 전원이 꺼졌습니다.",
    },
  },
  {
    id: "5a",
    end: 0.34,
    caption: {
      kicker: "2019",
      title: "복원 계획",
      body: "2019년 9월, 미술관은 3개년 보존 및 복원 계획을 발표했습니다.",
    },
  },
  {
    id: "5b",
    end: 0.39,
    caption: {
      kicker: "2019 — 2022",
      title: "장막",
      body: "복원하는 동안 탑은 회색 천 장막에 가려져 있었습니다.",
    },
  },
  {
    id: "5c",
    end: 0.51,
    caption: {
      kicker: "2019 — 2022",
      title: "수리",
      body: "원형 보존을 위해 브라운관을 유지하기로 하고, 모니터마다 고유 번호를 매겼습니다. 737대를 수리하거나 교체하고, 위쪽 6인치와 10인치 266대는 LCD로 바꿨습니다.",
    },
  },
  {
    id: "5d",
    end: 0.56,
    caption: {
      kicker: "2022",
      title: "시험 가동",
      body: "2022년 1월 17일부터 여섯 달 동안 시험 가동을 했습니다.",
    },
  },
  {
    id: "6",
    end: 0.62,
    marker: "2022",
    caption: {
      kicker: "2022",
      title: "재점등",
      body: "2022년 9월 15일, 1988년 점등과 같은 날 34주년에 탑이 다시 켜졌습니다.",
      quote: "다시 켜진 1,003대. 그러나 그사이 화면은 미술관 밖, 손안과 거리까지 셀 수 없이 불어났습니다.",
    },
  },
  {
    id: "7a",
    end: 0.7,
    marker: "2026",
    caption: {
      kicker: "2026",
      title: "다다익선에서 과유불급으로",
      body: "1986년 인류 디지털 정보량의 1,000만 배 이상(2026년 연간 221ZB 이상)이 쏟아지는 현실에서, 백남준이 꿈꾸던 '많을수록 좋다'는 전제는 무너졌습니다.",
      quote: "무한 복제와 자동 생성의 시대에, 양적 풍요는 더 이상 질적 소통을 보장하지 않습니다.",
    },
  },
  {
    id: "7b",
    end: 0.92,
    caption: {
      kicker: "2026 — AI Slop & Clickbait",
      title: "노이즈",
      body: "의미도 맥락도 없이 자동 양산되는 AI Slop과, 클릭만 낚아채려 자극을 파는 Clickbait와 봇이 화면을 점령했습니다. 더 많은 화면은 소통의 창이 아니라, 진실을 가리고 불안을 증폭시키는 필터 버블이 됩니다.",
      quote: "많을수록 좋다(多多益善)던 믿음은, 많을수록 진실이 묻히고 소음만 남는 역설로 뒤집혔습니다.",
    },
  },
  {
    id: "7c",
    end: 1,
    caption: {
      kicker: "Question",
      title: "질문",
      body: "모든 화면이 꺼진 자리, 1988년에 처음 켜졌던 꼭대기의 붉은 보주(전구) 하나만 남습니다. 쏟아지는 AI Slop과 Clickbait의 소음 속에서, 우리는 지금 무엇을 보고 있습니까.",
    },
  },
];

/**
 * 페이지 스크롤의 길이. 진행률 1만큼이 화면 높이의 몇 배인지입니다. 구간마다의 높이는 (끝 − 시작) × 이 값 × 화면 높이입니다.
 * 값이 클수록 같은 휠·밀기로 시기가 천천히 바뀝니다. 마지막 구간(질문과 원문)은 글 판을 화면 가운데에 고정하므로 구획 높이가
 * 이 몫에 화면 하나를 더한 값이고, 스크롤 길이는 다른 구간과 같은 몫입니다(app/globals.css의 .era-section[data-last], .era-final).
 */
export const ERA_SCROLL_SCREENS = 16;

/**
 * 터치 기기의 ▲▼ 단추(components/ui/EraScroll의 .era-step)를 누르고 있는 동안의 스크롤 빠르기(화면 높이/초, lib/eraRail의 holdScrollSpeed).
 * 누르는 동안에만 움직이고 떼면 멈춥니다. 처음에는 startSpeed로 천천히 움직여 한 구간(평균 화면 약 1.2개)에 2초 남짓 걸리고,
 * rampSeconds 동안 계속 누르면 maxSpeed까지 고르게 빨라집니다. [추정]
 */
export const ERA_HOLD = {
  startSpeed: 0.5,
  maxSpeed: 1.6,
  rampSeconds: 1.5,
} as const;

/**
 * 스크롤이 아주 빨리 뛸 때(휠을 풀어 돌리는 무한 휠, 트랙패드 튕기기, End 키, 눈금 누르기) 장면과 자막이 따라가는 방식.
 * 스크롤 자체는 브라우저 기본 그대로 두고(휠을 가로채지 않음), 진행률을 둘로 나눕니다.
 * - target: 스크롤 위치에서 바로 나온 진행률(lib/era의 progressFromScroll)
 * - shown: 장면·자막·진행 표시가 쓰는 진행률. target을 부드럽게(지수 감쇠) 따라가되 1초에 maxRate보다 빨리 움직이지 않습니다
 *   (lib/era의 followProgress). 그래서 큰 점프도 순간이동 없이 시기를 차례로 빠르게 지나가고, 뒤 Phase의 물리·사건은
 *   shown이 경계를 차례로 넘는 순간(lib/era의 eraCrossings)에 걸면 됩니다.
 *
 * 숫자를 고른 까닭(모두 추정값이라 직접 보고 조정합니다):
 * - timeConstant 0.1초: 천천히 굴릴 때의 늦음. 일정한 속도로 굴리면 shown은 target보다 0.1초 늦고, 멈추면 0.3초 뒤 95%에 닿습니다.
 *   브라우저의 부드러운 휠 스크롤이 한 칸을 0.1~0.2초 동안 움직이므로 그보다 짧게 잡았습니다.
 * - maxRate 0.4/초: 맨 위 → 맨 끝(진행률 1) 점프가 약 2.5초(마지막 감쇠까지 약 3초). 화면 16개분 스크롤로 치면 1초에 화면 6.4개
 *   (1440×900에서 약 5,800px/초)이고, 손으로 굴리는 보통 속도는 이보다 느려 제한에 걸리지 않습니다. 구간 13개를 평균 0.2초씩
 *   지나가므로 "빨리 감기"로 보이고, 가장 긴 구간(7b 노이즈, 0.22)은 0.55초 동안 머뭅니다.
 * - 큰 점프의 문턱 = maxRate × timeConstant = 0.04: shown과 target의 차이가 이보다 크면 따라가기가 속도 제한에 걸린 상태
 *   (감쇠로 낼 속도 차이/τ가 maxRate보다 큼)이고, 이것을 "큰 점프"로 봅니다. 큰 점프 중 shown이 target과 다른 구간에 있으면
 *   자막을 비우고, 차이가 문턱 안으로 들어오면(멈추기 약 0.6초 전부터) 멈출 곳의 자막을 띄웁니다(lib/era의 captionFor).
 *   천천히 굴릴 때 차이는 0.01 안팎이라 이 문턱에 닿지 않아 자막이 스크롤과 함께 바로 바뀝니다. 1440×900에서 0.04는 약 540px.
 * - 동작 줄이기(prefers-reduced-motion: reduce)에서는 따라가지 않고 shown = target입니다(components/ui/EraScroll).
 * - snap 0.0001: 이만큼 가까우면 shown을 target에 맞춥니다(1440×900에서 약 1.4px).
 * - maxStep 0.1초: 한 프레임으로 셈하는 시간의 상한. 탭을 다녀오는 등 프레임이 오래 끊겨도 shown이 한 번에 0.04보다 뛰지 않습니다.
 */
export const ERA_FOLLOW = {
  timeConstant: 0.1,
  maxRate: 0.4,
  snap: 0.0001,
  maxStep: 0.1,
} as const;

export type EraFollow = { readonly [K in keyof typeof ERA_FOLLOW]: number };

/** 사이트 이름과 설명(<title>, 검색·공유 요약) */
export const SITE = {
  name: "다다익선 오마주",
  title: "다다익선 오마주 — 백남준 〈다다익선〉(1988) 비공식 3D 오마주",
  description:
    "백남준 〈다다익선〉이 만들어지고, 꺼지고, 다시 켜진 과정을 스크롤로 따라가고, 2026년 AI Slop과 Clickbait의 노이즈로 끝나는 3D 랜딩 페이지. 비공식 오마주이며 국립현대미술관과 무관합니다.",
  /** HUD 머리말의 큰 글자(라틴 글꼴)와 그 아래 한 줄 */
  wordmark: "DADAIKSEON",
  /** 터치 기기 HUD의 작은 표식. 글자 전체 대신 이 두 글자를 작은 네모에 넣습니다. */
  mark: "DD",
  tagline: "Unofficial homage // 1988 — 2026",
} as const;

/** 페이지 맨 끝에 두는 메시지 원문 */
export const ERA_MESSAGE = {
  paragraphs: [
    "수많은 영상과 메시지가 오히려 소통과 공감을 방해하는 역설은 2026년의 미디어 환경에서 극단적으로 드러나고 있습니다.",
    "1988년 백남준이 《다다익선》을 구상할 당시, 그는 방송을 수백만 개의 알을 낳아 그중 일부만 수정되는 '물고기 알'에 비유했습니다. 1,003대의 모니터를 쌓아 올린 이유는 쏟아지는 이미지 가운데 단 하나라도 관람객에게 닿아 의미로 공명하고 소통으로 이어지길 바랐기 때문입니다. 하지만 양적 확장이 극대화된 2026년 오늘날에는 다음과 같은 균열이 발생하고 있습니다.",
  ],
  listTitle: "2026년 미디어 환경과의 대비",
  list: [
    "진정한 '소통'에서 'AI Slop과 조작'으로: 백남준이 기대한 '많은 메시지 중 하나라도 의미를 전달하는 우연과 공명'은, 오늘날 인간의 의도 없이 자동 양산되는 AI Slop과 알고리즘 봇(Bot), 댓글 조작이 만들어 내는 정보 과잉과 스팸(Noise)에 묻히고 있습니다.",
    "공감의 확장 대신 'Clickbait와 필터 버블'로: 더 많은 화면이 서로 다른 세계를 이해하는 창이 되기보다, 클릭과 체류 시간만 낚아채는 자극적 Clickbait와 각자 보고 싶은 것만 보게 만드는 알고리즘으로 인해 단절과 양극화가 심화되고 있습니다.",
    "'다다익선(많을수록 좋다)'에서 '과유불급'으로: 과거에는 물리적 모니터 1,003대를 쌓아 올리는 것만으로도 경이로운 연결의 상징이었지만, 복제 비용이 0에 가까워진 2026년의 디지털 시대에는 '양적 풍요가 질적 소통을 보장하지 않는다'는 한계가 명확히 드러납니다.",
  ],
  closing:
    "결국 2026년에 《다다익선》을 다시 바라보는 일은 백남준의 낙관적 비전을 그대로 추앙하는 데 그치지 않고, \"AI Slop과 Clickbait가 쏟아지는 화면 속에서 우리는 여전히 인간적인 의미와 진실한 연결을 지켜내고 있는가\"라는 질문을 던지는 과정이 됩니다.",
  disclaimer: "비공식 오마주이며 국립현대미술관과 무관합니다.",
} as const;

export interface EraSource {
  /** 출처 이름(매체·날짜). 볼트 노트에 제목·저자가 적혀 있지 않은 것은 매체만 적습니다. */
  name: string;
  /** 이 출처에서 가져와 자막에 쓴 사실 */
  facts: string;
  /** 주소(노트에 적힌 것만). 없으면 글자만 */
  url?: string;
}

/**
 * 마지막 판의 출처·크레딧. 출처는 자막에 쓴 [확인] 사실의 근거로 「다다익선 레퍼런스」에 적힌 것만 옮겼습니다(없는 출처를 만들지 않음).
 * 링크는 그 노트에 주소가 있는 것만 답니다.
 */
export const ERA_CREDITS = {
  sourcesTitle: "출처",
  sources: [
    {
      name: "성신여자대학교 논문(pp.44–57, 글의 사실만 인용)",
      facts: "1,003대와 단별 구성, 김원의 구조 설계와 삼성전자의 TV 제공, 2003년 전면 교체와 DVD 이전, 꼭대기의 빨간 전구(보주)",
    },
    {
      name: "국립현대미술관(MMCA) 소장품 자료, 김원 회고 인터뷰",
      facts: "다보탑 모티브, 300대 초안에서 개천절(10월 3일) 의미의 1,003대로 확장, '물고기 알' 소통 비유",
    },
    {
      name: "The Korea Times, 2022-09-19",
      facts: "1988년 9월 15일 점등, 2022년 9월 15일 재점등",
      url: "https://www.koreatimes.co.kr/lifestyle/arts-theater/20220919/nam-june-paiks-video-tower-returns-after-3-year-restoration",
    },
    {
      name: "The Korea Times, 2019-09-15",
      facts: "2018년 2월 안전과 화재 위험으로 가동 중단, 2019년 9월 3개년 보존 및 복원 계획과 브라운관 유지 결정",
      url: "https://www.koreatimes.co.kr/lifestyle/arts-theater/20190915/paik-nam-junes-video-tower-to-keep-crt-monitors",
    },
    { name: "서울신문, 2022(인터뷰)", facts: "고장이 위쪽에 몰림(열), 모니터마다 고유 번호" },
    {
      name: "에스콰이어 코리아, 2022",
      facts: "복원 중 장막, 2022년 1월 17일부터 시험 가동, 맨 아래 줄부터 한 줄씩 켜짐",
      url: "https://www.esquirekorea.co.kr/article/64212",
    },
    { name: "뉴시스, 2023", facts: "737대 수리 및 교체, 위쪽 6인치와 10인치 266대 LCD 교체(미술관 발표)" },
    {
      name: "Martin Hilbert & Priscila López, Science (2011)",
      facts: "1986년 전 세계 정보 저장 총량 2.6 EB, 그중 디지털 비중 0.8%(약 0.02 EB)",
    },
    {
      name: "IDC Global DataSphere",
      facts: "전 세계 연간 디지털 데이터 생성량 2026년 221 ZB 이상 전망",
    },
  ] as readonly EraSource[],
  /** 비공식 오마주 알림 */
  disclaimer: [
    "이 페이지는 백남준 〈다다익선〉(1988)에 바치는 비공식 오마주입니다. 국립현대미술관, 작가의 유족이나 재단과 관계가 없고 그들의 승인이나 후원을 받지 않았습니다.",
    "원작의 영상, 사진, 로고는 쓰지 않았습니다. 탑과 홀은 공개 자료의 글을 읽고 다시 만든 것이며 치수의 일부는 추정입니다.",
  ],
  creditsTitle: "만든 것과 쓴 것",
  credits: [
    "3D 모델은 이 프로젝트에서 만들었습니다. CRT 다섯 크기, LCD, 봇 「방울」, 2026 화면과 안테나, 사용자 캐릭터, 군중, GUIDE가 포함됩니다. gradient, 시험 신호, 노이즈 장면과 탑 전체 그림 세 장도 직접 그렸습니다(Blender 스크립트와 코드).",
    "화면에 들어간 영상은 Blender Studio(Blender Foundation)의 오픈 무비와 YouTube 영상입니다. 오픈 무비는 작품별 크리에이티브 커먼즈 저작자 표시 조건을 따릅니다. YouTube 영상은 'AI generated video', 'AI 영상', '쇼츠 자동 생성' 검색 결과에서 가져온 썸네일과 임베드 플레이어로 표시하며, 저작권은 각 게시자에게 있습니다. 사이트 제작 시 검색 결과를 받은 순서대로 노출합니다. YouTube API Services를 사용하고 썸네일이나 플레이어를 수정하거나 덮지 않습니다.",
    "바닥과 벽의 바탕 질감은 Poly Haven의 concrete_floor_worn_001(https://polyhaven.com/a/concrete_floor_worn_001)과 blue_metal_plate(https://polyhaven.com/a/blue_metal_plate)을 사용했습니다(CC0). 줄눈, 테라초, 미장과 미끄럼 방지 결은 코드로 만들었습니다.",
    "사용한 라이브러리: three.js, React Three Fiber, drei(Poimandres), Rapier(Dimforge), @react-three/rapier, Next.js, React, Zustand, GSAP, Basis Universal, meshoptimizer.",
    "글꼴: Michroma와 IBM Plex Mono(Google Fonts).",
  ],
} as const;

/**
 * 7c 질문 판의 최소화: 판이 줄어들며 "질문 보기" 버튼 자리로 날아가는 시간(ms)과, 동작 줄이기에서 대신 버튼을 잠깐 밝히는 시간(ms).
 * 줄어드는 크기의 아래 한계(판 대비 몫, 0이면 사라져 보여 버튼 자리가 안 보임)는 minScale입니다(lib/eraFinal의 minimizeMotion).
 */
export const ERA_FINAL_MOTION = { ms: 360, flashMs: 1200, minScale: 0.06 } as const;

/**
 * 판을 바깥 누르기로 닫기(출처 및 레퍼런스·개인정보처리방침 판의 어두운 바깥, 7c 질문 판 밖의 장면): 누른 자리에서 slop(CSS px) 안에서
 * ms 안에 뗀 것만 "누르기"로 봅니다. 장면을 끌어 시점을 돌리거나 길게 누른 것은 판을 닫지 않습니다(lib/dismiss의 isTap).
 */
export const PANEL_DISMISS = { slop: 8, ms: 600 } as const;
