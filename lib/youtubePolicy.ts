// YouTube API 서비스 정책에 맞추는 판정(Phase 14e). 화면 컴포넌트는 이 함수들의 답만 따릅니다.
// - 썸네일은 고치지 않고 보여 준다: 노이즈·깨기·꺼짐·탈출·미래 장면처럼 화면에 효과가 걸리는 동안에는
//   YouTube 화면을 우리 그림(gradient)으로 먼저 바꾼다(mayShowThumbnail, substituteTile).
// - 플레이어는 한 번에 하나, 줌인한 TV에서만, 아동용이 아님이 확인된 영상만, 화면에 200×200px 이상일 때만 띄운다(playbackAllowed).
// node --test로 검증하므로 상대 경로 .ts만 import합니다.
import { NOISE_START } from "./noise.ts";

/** 썸네일을 그대로 보여도 되는지 따지는 데 쓰는 장면 상태(스토어의 값) */
export interface ThumbnailEffects {
  /** 시기 진행률(shown) */
  progress: number;
  /** 미래 장면(2022 → 미래)의 단계. "idle"이 아니면 번쩍임·암전·무너짐이 화면 위를 지납니다. */
  shift: string;
  /** 탈출 결말의 단계. "idle"이 아니면 깨짐·무너짐·더미가 있습니다. */
  escape: string;
}

/**
 * YouTube 썸네일을 화면에 그대로 보여도 되는지. 7b 노이즈(깜빡임·색조·복제·버블)부터 7c 꺼짐, 깨기(7b·7c에서만 됨)와
 * 탈출 결말, 미래 장면의 번쩍임·암전 동안은 false라서, 그 사이 YouTube 화면은 우리 gradient로 바뀌어 효과를 받습니다.
 */
export function mayShowThumbnail(effects: ThumbnailEffects, noiseStart: number = NOISE_START): boolean {
  return effects.progress < noiseStart && effects.shift === "idle" && effects.escape === "idle";
}

/** 플레이어(iframe)를 띄워도 되는 영상인지: 아동용이 아님(madeForKids === false)이 확인된 영상만. 모르면(null·undefined) 띄우지 않습니다. */
export function embedAllowed(madeForKids: boolean | null | undefined): boolean {
  return madeForKids === false;
}

/** 정책(RMF)의 플레이어 최소 크기(CSS px) */
export const PLAYER_MIN_PX = 200;
/** 경계에서 붙였다 뗐다 하지 않도록 두는 여유(CSS px) */
export const PLAYER_FIT_SLACK = 16;

/**
 * 화면에 그려지는 플레이어의 크기(CSS px)가 최소 크기를 넘는지. 이미 띄운 플레이어는 최소 크기 아래로 내려가야 내리고,
 * 띄우지 않은 플레이어는 최소 크기 + 여유를 넘어야 띄웁니다(경계에서 깜빡이지 않게).
 */
export function playerFits(width: number, height: number, shown: boolean, min: number = PLAYER_MIN_PX, slack: number = PLAYER_FIT_SLACK): boolean {
  const need = shown ? min : min + slack;
  return Math.min(width, height) >= need;
}

export interface PlaybackInput {
  /** 이 TV가 줌인한 TV인지. 한 번에 하나뿐이므로 "자동 재생 플레이어는 하나"가 저절로 지켜집니다. */
  focused: boolean;
  /** 방문자가 이 TV의 영상을 켰는지(스토어의 streamSince) */
  streaming: boolean;
  /** 지금 썸네일을 그대로 보여도 되는지(mayShowThumbnail) */
  thumbnails: boolean;
  /** 영상의 아동용 여부(모르면 null) */
  madeForKids: boolean | null | undefined;
  /** 화면에 그려지는 크기가 최소 크기를 넘는지(playerFits) */
  fits: boolean;
}

/** 이 TV에 플레이어(iframe)를 띄울지 */
export function playbackAllowed(input: PlaybackInput): boolean {
  return input.focused && input.streaming && input.thumbnails && input.fits && embedAllowed(input.madeForKids);
}

/** 640×480 화면 DOM이 화면에 그려지는 CSS 크기: 화면 폭이 기기 화소로 몇 개인지와 화소 배율에서 */
export function renderedScreenSize(devicePixelsWide: number, dpr: number, aspect: number = 480 / 640): { width: number; height: number } {
  const width = devicePixelsWide / Math.max(dpr, 0.01);
  return { width, height: width * aspect };
}

/**
 * YouTube 화면 대신 띄울 우리 그림(gradient의 판). 같은 TV는 늘 같은 그림이라 되감아도 바뀌지 않습니다.
 * tiles가 비어 있으면 undefined(부르는 쪽이 꺼진 화면으로 둠).
 */
export function substituteTile(id: string, tiles: readonly string[]): string | undefined {
  if (tiles.length === 0) return undefined;
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619) >>> 0;
  return tiles[hash % tiles.length];
}

/** 링크: YouTube 서비스 약관, Google 개인정보처리방침, 이 페이지의 개인정보처리방침 판(#privacy) */
export const YOUTUBE_TERMS_URL = "https://www.youtube.com/t/terms";
export const GOOGLE_PRIVACY_URL = "http://www.google.com/policies/privacy";
export const PRIVACY_HASH = "#privacy";
/** 공식 "developed with YouTube" 로고(developers.google.com의 YouTube 브랜딩 안내에서 받은 원본, 700×250) */
export const YOUTUBE_LOGO = {
  src: "/brand/developed-with-youtube-sentence-case-light.png",
  width: 700,
  height: 250,
  /** 그림 둘레의 투명한 여백(px, 원본 기준): 글자는 (104, 94) ~ (600, 155) */
  inset: { top: 94, right: 100, bottom: 95, left: 104 },
  alt: "developed with YouTube",
} as const;

/** YouTube에서 그 영상을 여는 주소(로고와 "YouTube에서 보기" 링크) */
export function youtubeWatchUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
}

/** 처음 온 방문자에게 한 번 보이는 고지를 닫았는지 기억하는 localStorage 키 */
export const NOTICE_STORAGE_KEY = "grid-system:youtube-notice";

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** 고지를 닫았는지. 저장소가 막혀 있으면 false(다시 보임)이고 예외는 밖으로 나오지 않습니다. */
export function readNoticeDismissed(storage: () => StorageLike | null | undefined): boolean {
  try {
    return storage()?.getItem(NOTICE_STORAGE_KEY) === "dismissed";
  } catch {
    return false;
  }
}

/** 고지를 닫았다고 적습니다. 실패하면 false */
export function writeNoticeDismissed(storage: () => StorageLike | null | undefined): boolean {
  try {
    const target = storage();
    if (!target) return false;
    target.setItem(NOTICE_STORAGE_KEY, "dismissed");
    return true;
  } catch {
    return false;
  }
}
