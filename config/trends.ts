// 타워의 Trend 화면에 쓰는 영상 목록 설정.
// 이 파일은 node --test에서도 그대로 불러오므로 다른 모듈을 import하지 않습니다.

export interface TrendVideo {
  /** 11자리 YouTube 영상 ID */
  videoId: string;
  title: string;
}

export const TRENDS = {
  /** YouTube Data API의 인기 급상승 차트를 가져올 지역 */
  regionCode: "KR",
  /** 한 번에 받아 오는 개수(API 상한 50). 임베드할 수 없는 영상을 걸러 내고 남은 것을 씁니다. */
  maxResults: 50,
  /** 응답을 기다리는 한도(ms). 넘기면 고정 목록으로 대체합니다. */
  timeoutMs: 8000,
} as const;

// YOUTUBE_API_KEY가 없거나 API 호출이 실패했을 때 쓰는 고정 목록.
// 다른 사이트에 임베드해 재생되는 것을 확인한 Blender 오픈 무비만 넣었습니다(대수보다 짧으면 돌려 씁니다).
export const FALLBACK_TRENDS: TrendVideo[] = [
  { videoId: "aqz-KE-bpKQ", title: "Big Buck Bunny" },
  { videoId: "WhWc3b3KhnY", title: "Spring" },
  { videoId: "R6MlUcmOul8", title: "Tears of Steel" },
  { videoId: "eRsGyueVLvQ", title: "Sintel" },
  { videoId: "_cMxraX_5RE", title: "Sprite Fright" },
  { videoId: "mN0zPOpADL4", title: "Agent 327: Operation Barbershop" },
  { videoId: "Y-rmzh0PI3c", title: "Cosmos Laundromat" },
  { videoId: "SkVqJ1SGeL0", title: "Caminandes 3: Llamigos" },
  { videoId: "TLkA0RELQ1g", title: "Elephants Dream" },
  { videoId: "lqiN98z6Dak", title: "Glass Half" },
  { videoId: "PVGeM40dABA", title: "Coffee Run" },
  { videoId: "UXqq0ZvbOnk", title: "Charge" },
];
