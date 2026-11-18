const VIDEO_ID = /^[\w-]{11}$/;
const HAS_SCHEME = /^[a-z][a-z\d+.-]*:\/\//i;
const YOUTUBE_HOSTS = new Set(["youtube.com", "m.youtube.com", "music.youtube.com", "youtube-nocookie.com"]);

/** 개인정보 보호 강화 모드 임베드 도메인. postMessage 명령의 대상 origin으로도 씁니다. */
export const YOUTUBE_EMBED_ORIGIN = "https://www.youtube-nocookie.com";

/**
 * YouTube URL에서 11자리 영상 ID를 추출합니다.
 * 표준(`youtube.com/watch?v=`), 단축(`youtu.be/`), Shorts, embed, live 주소와 ID 자체를 받습니다.
 * YouTube가 아닌 주소나 형식이 맞지 않는 입력은 null입니다. iframe 주소는 항상 이 ID로만 만들기 때문에
 * 사용자가 붙여 넣은 임의의 URL이 그대로 삽입되지 않습니다.
 */
export function extractYouTubeId(input: string): string | null {
  const value = input.trim();
  if (VIDEO_ID.test(value)) return value;

  let url: URL;
  try {
    url = new URL(HAS_SCHEME.test(value) ? value : `https://${value}`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;

  const host = url.hostname.replace(/^www\./, "");
  let candidate: string | null | undefined;
  if (host === "youtu.be") {
    candidate = url.pathname.split("/")[1];
  } else if (YOUTUBE_HOSTS.has(host)) {
    candidate =
      url.pathname === "/watch"
        ? url.searchParams.get("v")
        : url.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/)?.[1];
  }
  return candidate && VIDEO_ID.test(candidate) ? candidate : null;
}

/**
 * 모니터 화면용 임베드 주소. 브라우저 자동 재생 정책 때문에 음소거 상태로 시작하고,
 * `enablejsapi`로 초점을 떠날 때 postMessage 음소거 명령을 받을 수 있게 합니다.
 */
export function youtubeEmbedUrl(videoId: string, pageOrigin: string): string {
  const params = new URLSearchParams({
    autoplay: "1",
    mute: "1",
    playsinline: "1",
    rel: "0",
    enablejsapi: "1",
    origin: pageOrigin,
  });
  return `${YOUTUBE_EMBED_ORIGIN}/embed/${videoId}?${params}`;
}

/** 4:3(480×360) 썸네일. 16:9 영상은 위아래 검은 띠가 들어 있어 4:3 CRT 화면에 그대로 맞습니다. */
export function youtubePosterUrl(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}
