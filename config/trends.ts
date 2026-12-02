// 타워의 Trend 화면에 쓰는 영상 목록 설정.
// 이 파일은 node --test에서도 그대로 불러오므로 다른 모듈을 import하지 않습니다.

export interface TrendVideo {
  /** 11자리 YouTube 영상 ID */
  videoId: string;
  title: string;
  /**
   * YouTube Data API의 `status.madeForKids`(아동용 영상인지). 빌드 때 받은 값이고, 모르면 null입니다.
   * 플레이어(iframe)는 이 값을 조회한 영상(true·false)에만 띄웁니다(lib/youtubePolicy의 embedAllowed, 아동용도 재생).
   */
  madeForKids: boolean | null;
}

export const TRENDS = {
  /** 검색할 지역(search.list의 regionCode) */
  regionCode: "KR",
  /** 검색어 하나에서 받아 오는 개수(API 상한 50). 임베드 불가·비공개 영상을 걸러 내고 남은 것을 씁니다(아동용도 남김). */
  maxResults: 50,
  /** 응답을 기다리는 한도(ms). 넘기면 고정 목록으로 대체합니다. */
  timeoutMs: 8000,
  /**
   * 빌드 때 검색(docs/feed-worker.md 0단계). 검색어 차례대로 search.list를 부르고, 받은 차례를 바꾸지 않고 이어 붙입니다(정책 III.C.5).
   * 화면에는 검색어를 그대로 적고, 영상이나 게시자를 "AI Slop"이나 한쪽 정치색으로 부르지 않습니다.
   */
  search: {
    /** 기본 검색어. 빌드 환경 변수 VIDEO_QUERIES("|"로 나눔)가 있으면 그것을 씁니다(lib/searchFeed의 searchQueries) */
    queries: ["AI generated video", "AI 영상", "쇼츠 자동 생성"],
    /** VIDEO_QUERIES로 받는 검색어의 상한: 개수(검색어 하나에 할당량 100)와 한 검색어의 글자 수 */
    maxQueries: 5,
    maxQueryLength: 80,
    relevanceLanguage: "ko",
    /** 먼저 쓰는 safeSearch. 결과가 minStrictResults편보다 적은 검색어만 fallbackSafeSearch로 한 번 더 찾습니다(할당량 100 더). */
    safeSearch: "strict",
    fallbackSafeSearch: "moderate",
    minStrictResults: 10,
  },
  /** 빌드 결과를 로컬에서 다시 쓰는 캐시(git이 무시하는 자리). CI(process.env.CI)에서는 늘 새로 받습니다. 키는 담지 않습니다. */
  cache: {
    file: "node_modules/.cache/grid-video-feed.json",
    maxAgeMs: 12 * 3600 * 1000,
  },
  /** 고정 목록을 쓸 때의 출처 이름 */
  fallbackLabel: "고정 목록 · Blender 오픈 무비(YouTube)",
  /**
   * 화면에 적는 영상 제목에서 바꿔 쓰는 구절([찾을 글, 바꿀 글]). 받은 제목의 뜻은 그대로 두고 문장 부호만 고칩니다
   * (사용자 요청: 단어를 잇는 '·'를 쉼표로). 그 구절이 없는 제목은 그대로입니다(lib/videoFeed의 tidyTitle).
   */
  titleFixes: [["대본·영상·자막·음성까지", "대본, 영상, 자막, 음성까지"]],
} as const;

// YOUTUBE_API_KEY가 없거나 API 호출이 실패했을 때 쓰는 고정 목록.
// 다른 사이트에 임베드해 재생되는 것을 확인한 Blender 오픈 무비만 넣었습니다(대수보다 짧으면 돌려 씁니다).
export const FALLBACK_TRENDS: TrendVideo[] = [
  { videoId: "aqz-KE-bpKQ", title: "Big Buck Bunny", madeForKids: null },
  { videoId: "WhWc3b3KhnY", title: "Spring", madeForKids: null },
  { videoId: "R6MlUcmOul8", title: "Tears of Steel", madeForKids: null },
  { videoId: "eRsGyueVLvQ", title: "Sintel", madeForKids: null },
  { videoId: "_cMxraX_5RE", title: "Sprite Fright", madeForKids: null },
  { videoId: "mN0zPOpADL4", title: "Agent 327: Operation Barbershop", madeForKids: null },
  { videoId: "Y-rmzh0PI3c", title: "Cosmos Laundromat", madeForKids: null },
  { videoId: "SkVqJ1SGeL0", title: "Caminandes 3: Llamigos", madeForKids: null },
  { videoId: "TLkA0RELQ1g", title: "Elephants Dream", madeForKids: null },
  { videoId: "lqiN98z6Dak", title: "Glass Half", madeForKids: null },
  { videoId: "PVGeM40dABA", title: "Coffee Run", madeForKids: null },
  { videoId: "UXqq0ZvbOnk", title: "Charge", madeForKids: null },
];
