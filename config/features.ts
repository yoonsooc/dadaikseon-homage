import { normalizeCheckUrl } from "../lib/videoCheck.ts";

/**
 * 영상 확인 서버(Cloudflare Worker, workers/video-check)의 공개 주소(Phase 17d). 빌드 설정 NEXT_PUBLIC_VIDEO_CHECK_URL에서 읽습니다.
 * 비밀 값이 아닙니다(키는 Worker의 비밀 변수에만 있음). 비었거나 틀리면 null이고, 그러면 아래 pasteUrl도 꺼집니다.
 * Next는 `process.env.NEXT_PUBLIC_…`를 이 모양 그대로 쓸 때만 빌드 때 값으로 바꿔 넣습니다.
 */
export const VIDEO_CHECK_URL: string | null = normalizeCheckUrl(process.env.NEXT_PUBLIC_VIDEO_CHECK_URL);

/**
 * 켜고 끄는 기능(Phase 16b, 17d).
 * - pasteUrl: 줌인한 TV의 "영상 주소로 화면 바꾸기" 버튼과 주소 붙여 넣기 대화상자(components/ui/UrlInputModal).
 *   붙여 넣은 영상은 상태(아동용·임베드 여부)를 조회해야 재생할 수 있어(정책 III.E.4.j), 영상 확인 서버 주소가 있을 때만 켭니다.
 *   주소가 없으면 Phase 16b~17c와 똑같이 꺼져 있습니다.
 */
export const FEATURES = {
  pasteUrl: VIDEO_CHECK_URL !== null,
} as const;
