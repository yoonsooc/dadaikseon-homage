import { useEffect, useSyncExternalStore } from "react";
import { useGridStore, type GridState } from "@/lib/store";
import { feedAgeDays, madeForKidsIndex, type VideoFeed } from "@/lib/videoFeed";
import { checkedMadeForKids, pasteBlock, youtubeCaptureOff, youtubeVisible, type PasteBlock, type VideoStatus } from "@/lib/youtubePolicy";

// 장면이 YouTube 정책 판정(lib/youtubePolicy)을 읽는 자리.
// - 영상 목록(VideoFeed)의 아동용 여부는 페이지마다 고정이라 모듈 값으로 둡니다. drei <Html>의 화면 DOM은 따로 된 React 루트라
//   컨텍스트가 닿지 않기 때문입니다. SceneLoader가 처음 그릴 때 한 번 넣습니다.
// - 썸네일을 그대로 보여도 되는지는 스토어의 시기·미래 장면·탈출 단계만의 함수라, 값이 바뀔 때만 다시 그립니다.
//   필드 TV는 탈출 결말이 끝난 뒤에도 보여 주므로 판정을 따로 둡니다(selectFieldThumbnailsShown).

let kids = new Map<string, boolean | null>();
/** 목록이 30일 안에 받은 것인지(정책 III.E.4). 예약 재빌드가 멈춰 오래된 목록이면 썸네일·플레이어를 띄우지 않습니다. */
let fresh = true;
/** 받은 목록을 쓰는 기한(일) */
export const FEED_MAX_AGE_DAYS = 30;

/** 목록을 넣습니다(SceneLoader). */
export function registerFeed(feed: Pick<VideoFeed, "videos" | "fixed" | "fetchedAt">): void {
  kids = madeForKidsIndex(feed);
  fresh = (feedAgeDays(feed.fetchedAt, Date.now()) ?? 0) < FEED_MAX_AGE_DAYS;
}

/** 붙여 넣은 영상마다 영상 확인 서버가 알려 준 상태. 이 방문 동안만 메모리에 두고 저장하지 않습니다. */
const checked = new Map<string, VideoStatus>();

/** 붙여 넣은 영상의 상태를 넣습니다(UrlInputModal이 assignVideo 전에 부름, 그래야 그 TV가 다시 그릴 때 읽음). */
export function registerCheckedVideo(videoId: string, status: VideoStatus): void {
  checked.set(videoId, status);
}

/** 붙여 넣은 영상의 확인 결과(묻지 않았으면 undefined) */
export function checkedStatusOf(videoId: string): VideoStatus | undefined {
  return checked.get(videoId);
}

/**
 * 영상의 아동용 여부. 목록의 영상은 빌드 때 조회한 값, 붙여 넣은 영상은 서버가 조회했고 임베드할 수 있을 때만 그 값
 * (lib/youtubePolicy의 checkedEmbedAllowed). 그 밖에는 null(모름)이라 playbackAllowed·embedAllowed가 막습니다.
 */
export function madeForKidsOf(videoId: string): boolean | null {
  const listed = kids.get(videoId);
  if (typeof listed === "boolean") return listed;
  return checkedMadeForKids(checked.get(videoId));
}

// 홍보용 캡처 모드(`?youtube=off`). 주소 인자는 페이지마다 고정이라 처음 물을 때 한 번 읽어 둡니다.
// 서버 HTML(window 없음)에서는 꺼진 것(false)으로 둡니다.
let captureOff: boolean | undefined;

/** 캡처 모드인지(lib/youtubePolicy의 youtubeCaptureOff). 켜져 있으면 YouTube 썸네일·플레이어·로고·고지를 하나도 띄우지 않습니다. */
export function youtubeOff(): boolean {
  if (captureOff === undefined) {
    if (typeof window === "undefined") return false;
    captureOff = youtubeCaptureOff(window.location.search);
  }
  return captureOff;
}

const noSubscribe = () => () => {};

/** 캡처 모드인지(React). 서버 HTML과 첫 하이드레이션은 false이고 그다음 그리기에서 주소 인자를 따릅니다. */
export function useYouTubeOff(): boolean {
  return useSyncExternalStore(noSubscribe, youtubeOff, () => false);
}

type GateState = Pick<GridState, "era" | "shift" | "escape">;

const visible = (state: GateState, field: boolean) =>
  youtubeVisible({ captureOff: youtubeOff(), fresh, field, effects: { progress: state.era.progress, shift: state.shift, escape: state.escape } });

/** 탑·하늘 화면의 YouTube를 그대로 보여도 되는지 */
export const selectThumbnailsShown = (state: GateState) => visible(state, false);

/** 필드 TV 화면의 YouTube를 그대로 보여도 되는지(탈출 결말이 끝난 뒤에도 보여 줌, lib/youtubePolicy의 fieldMayShowThumbnail) */
export const selectFieldThumbnailsShown = (state: GateState) => visible(state, true);

/** TV 종류에 맞는 판정 */
export const selectTvThumbnailsShown = (state: GateState, kind: "field" | "tower") => visible(state, kind === "field");

/** 줌인한 TV에서 영상 주소로 바꾸기를 막는 까닭(lib/youtubePolicy의 pasteBlock) */
export const selectPasteBlock = (state: GateState, kind: "field" | "tower"): PasteBlock =>
  pasteBlock({ captureOff: youtubeOff(), fresh, field: kind === "field", effects: { progress: state.era.progress, shift: state.shift, escape: state.escape } });

/** 어느 YouTube 화면이든 그대로 보일 수 있는지(HUD의 YouTube 로고) */
export const selectAnyThumbnailsShown = (state: GateState) => visible(state, false) || visible(state, true);

// 플레이어 앞을 덮는 판(개인정보처리방침, Feed URL 대화상자, 빠른 메뉴)이 열려 있는 수. 열려 있는 동안은 플레이어를 내리고 썸네일만 둡니다(RMF).
let covers = 0;
const coverListeners = new Set<() => void>();
function setCovers(next: number) {
  covers = next;
  coverListeners.forEach((listener) => listener());
}

/** 플레이어 앞을 덮을 수 있는 판이 열려 있는 동안 부릅니다(열려 있으면 true). */
export function usePlayerCover(open: boolean): void {
  useEffect(() => {
    if (!open) return;
    setCovers(covers + 1);
    return () => setCovers(covers - 1);
  }, [open]);
}

/** 플레이어 앞을 덮는 판이 하나라도 열려 있는지 */
export function usePlayerCovered(): boolean {
  return useSyncExternalStore(
    (listener) => {
      coverListeners.add(listener);
      return () => coverListeners.delete(listener);
    },
    () => covers > 0,
    () => false,
  );
}

/** 지금 YouTube 썸네일·플레이어를 그대로 보여도 되는지(효과가 걸리는 동안은 false) */
export function useThumbnailsShown(): boolean {
  return useGridStore(selectThumbnailsShown);
}

/** 필드 TV의 YouTube 썸네일·플레이어를 그대로 보여도 되는지 */
export function useFieldThumbnailsShown(): boolean {
  return useGridStore(selectFieldThumbnailsShown);
}
