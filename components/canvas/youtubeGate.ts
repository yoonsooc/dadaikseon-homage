import { useEffect, useSyncExternalStore } from "react";
import { useGridStore, type GridState } from "@/lib/store";
import { feedAgeDays, madeForKidsIndex, type VideoFeed } from "@/lib/videoFeed";
import { mayShowThumbnail } from "@/lib/youtubePolicy";

// 장면이 YouTube 정책 판정(lib/youtubePolicy)을 읽는 자리(Phase 14e).
// - 영상 목록(VideoFeed)의 아동용 여부는 페이지마다 고정이라 모듈 값으로 둡니다. drei <Html>의 화면 DOM은 따로 된 React 루트라
//   컨텍스트가 닿지 않기 때문입니다. SceneLoader가 처음 그릴 때 한 번 넣습니다.
// - 썸네일을 그대로 보여도 되는지는 스토어의 시기·미래 장면·탈출 단계만의 함수라, 값이 바뀔 때만 다시 그립니다.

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

/** 영상의 아동용 여부. 목록에 없는 영상(붙여 넣은 주소)은 null(모름) */
export function madeForKidsOf(videoId: string): boolean | null {
  return kids.get(videoId) ?? null;
}

export const selectThumbnailsShown = (state: Pick<GridState, "era" | "shift" | "escape">) =>
  fresh && mayShowThumbnail({ progress: state.era.progress, shift: state.shift, escape: state.escape });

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
