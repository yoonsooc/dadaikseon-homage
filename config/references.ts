// "출처·레퍼런스" 판의 레퍼런스(Phase 17e). 판은 어느 시기에서든 주소 끝 #references로 열고(새 주소 없음), 글은 app/page.tsx의
// 정적 HTML에 들어 있습니다. 출처·크레딧은 config/era.ts의 ERA_CREDITS를 같은 판에서 씁니다.
//
// 소개 글의 사실은 아래 링크에서 확인한 것과 「다다익선 오마주 시나리오」에 적힌 것만 씁니다(2026-11-28 확인).
// - Grid System: YouTube oEmbed의 영상 제목 "[Electronic] Grid System - DJMAX OST", 채널 "DJMAX Music Cafe". 작곡가 이름 Tsukasa는
//   사용자가 알려 준 것이고 영상의 공개 정보(oEmbed)로는 확인하지 못했습니다.
// - 다다익선: MMCA 소장품 페이지의 작가·제작연도 1988·재료("영상 설치; 4채널 영상, 컬러, 사운드; 모니터 1,003대, 철 구조물")
// - 디아블로몬의 역습: 도에이 애니메이션 작품 페이지의 "劇場版", "2001年3月3日公開"
//
// 그림 규칙: YouTube 썸네일은 고치지 않고(덮개·필터·자르기 없음) i.ytimg.com에서 바로 받아 YouTube 영상으로 가는 링크로 씁니다(14e).
// MMCA의 그림·로고, 원작 사진, 백남준의 영상은 쓰지 않습니다. 〈다다익선〉 칸의 그림은 이 사이트의 1988 장면을 우리가 찍은 렌더입니다.
// 디지몬 칸에는 그림을 두지 않습니다(공식 그림은 저작물이고, 봇은 그 작품을 닮지 않게 새로 만듦). 이 작품은 봇 무리의 발상과 미래(2026) 세계의
// 배경 두 곳의 참고입니다(사용자 결정, Phase 17g).
// 방문자에게 보이는 글에는 내부 이름(7b·7c·Phase N)을 쓰지 않습니다(Phase 17g). 장면은 "노이즈 장면", "미래(2026) 세계"처럼 적습니다.

/** 판을 여는 주소 끝. 이 id를 가진 요소는 두지 않습니다(브라우저가 그 자리로 스크롤해 시기가 바뀌지 않게). */
export const REFERENCES_HASH = "#references";

export interface ReferenceImage {
  src: string;
  alt: string;
  width: number;
  height: number;
  /** youtube: 고치지 않은 YouTube 썸네일(영상으로 가는 링크) / render: 이 사이트의 장면을 찍은 그림 */
  kind: "youtube" | "render";
  caption: string;
}

export interface Reference {
  id: string;
  title: string;
  byline: string;
  intro: readonly string[];
  link: { href: string; label: string };
  image?: ReferenceImage;
}

export const REFERENCES_TITLE = "출처·레퍼런스";

export const REFERENCES: readonly Reference[] = [
  {
    id: "grid-system",
    title: "Grid System",
    byline: "Tsukasa · YouTube 영상",
    intro: [
      "걸어 다니는 이 3D 세계의 시각과 격자(그리드) 구성에 영감을 준 영상입니다.",
      "YouTube의 영상 제목은 「[Electronic] Grid System - DJMAX OST」, 올린 채널은 DJMAX Music Cafe입니다. 작곡가 이름(Tsukasa)은 영상의 공개 정보로는 확인하지 못했습니다.",
    ],
    link: { href: "https://www.youtube.com/watch?v=L0228qWCZ6g", label: "YouTube에서 보기" },
    image: {
      src: "https://i.ytimg.com/vi/L0228qWCZ6g/hqdefault.jpg",
      alt: "YouTube 영상 「[Electronic] Grid System - DJMAX OST」의 썸네일",
      width: 480,
      height: 360,
      kind: "youtube",
      caption: "YouTube 영상 · DJMAX Music Cafe · 썸네일은 YouTube에서 그대로 받아 보여 줍니다.",
    },
  },
  {
    id: "dadaikseon",
    title: "백남준, 〈다다익선〉(1988)",
    byline: "국립현대미술관 소장품",
    intro: [
      "이 사이트가 바치는 원작입니다. 국립현대미술관 소장품 자료에 따르면 모니터 1,003대와 철 구조물로 된 영상 설치(4채널 영상, 컬러, 사운드)입니다.",
      "이 사이트는 비공식 오마주이고, 탑과 홀은 공개 자료의 글을 읽고 다시 만든 것입니다.",
    ],
    link: { href: "https://www.mmca.go.kr/collections/collectionsDetailPage.do?wrkinfoSeqno=3036", label: "국립현대미술관 소장품 페이지" },
    image: {
      src: "/references/tower-1988.jpg",
      alt: "이 사이트의 1988 장면: 홀 가운데 TV 탑을 3D로 다시 만든 렌더",
      width: 960,
      height: 600,
      kind: "render",
      caption: "이 사이트의 1988 장면을 찍은 그림입니다(직접 만든 3D 렌더, 오마주). 원작 사진이 아닙니다.",
    },
  },
  {
    id: "diaboromon",
    title: "디지몬 어드벤처 02: 디아블로몬의 역습",
    byline: "도에이 애니메이션 · 극장판(2001년 3월 3일 개봉)",
    intro: [
      "두 곳에서 이 작품을 참고했습니다. 스스로 복제하는 프로그램이 네트워크를 뒤덮는다는 발상은 노이즈 장면의 봇 무리에, 그리고 미래(2026) 세계의 배경에도 영감을 주었습니다.",
      "봇의 생김새·이름·색은 이 작품과 관계없이 새로 만들었고, 이 작품의 그림은 쓰지 않았습니다.",
    ],
    link: { href: "https://lineup.toei-anim.co.jp/ja/movie/digimon_diavolo/", label: "도에이 애니메이션 작품 소개" },
  },
];

/** 판 맨 아래의 "AI 모델 사용"(Phase 17g). docs/model-use-cases.md를 한 줄씩 줄인 것이고 사용량 숫자는 적지 않습니다. */
export const AI_MODELS_TITLE = "AI 모델 사용";
export const AI_MODELS: readonly { model: string; use: string }[] = [
  { model: "Claude Opus 5.5", use: "계획, 구현, 검증" },
  { model: "Claude Fable 5.2", use: "3D 어셋과 연출 품평" },
  { model: "Claude Sonnet 5.5", use: "사실 조사" },
  { model: "Claude Haiku 5.5", use: "웹 페이지 읽기" },
  { model: "Gemini Hydrogen", use: "자막,메시지 환각 검토 및 수정" },
  { model: "OpenAI luna-6-high", use: "규칙, 문서 초안" },
];
export const AI_MODELS_NOTE = "모든 결과물은 사람이 고르고 고쳤으며, 자막의 사실은 출처와 다시 맞춰 보았습니다.";
