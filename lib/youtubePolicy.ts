// YouTube API 서비스 정책에 맞추는 판정. 화면 컴포넌트는 이 함수들의 답만 따릅니다.
// - 썸네일은 고치지 않고 보여 준다: 노이즈·깨기·꺼짐·탈출·미래 장면처럼 화면에 효과가 걸리는 동안에는
//   YouTube 화면을 우리 그림(gradient)으로 먼저 바꾼다(mayShowThumbnail, substituteTile). 필드 TV는 탈출 결말이 끝나면
//   효과가 걷혀 다시 보여 준다(fieldMayShowThumbnail).
// - 플레이어는 한 번에 하나, 줌인한 TV에서만, 아동용 여부를 조회한 영상만, 화면에 200×200px 이상일 때만 띄운다(playbackAllowed).
//   붙여 넣은 영상은 영상 확인 서버가 상태를 조회했고 임베드할 수 있을 때만 "조회한 영상"이 된다(checkedEmbedAllowed).
//   아동용 영상도 띄운다: 사이트에 추적·분석·광고가 없고 플레이어는 youtube-nocookie.com이다. 조회(정책 III.E.4.j)는 그대로 한다.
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

/**
 * 필드 TV의 썸네일을 그대로 보여도 되는지. mayShowThumbnail과 같되, 탈출 결말이 끝난 뒤(escape "done")에는 다시 보여 줍니다.
 * 그때는 노이즈 시계가 멈추고 봇이 모두 사라졌으며 필드 TV 앞의 어두운 유리도 걷혀(lib/escape의 fieldScreensDark),
 * 필드 TV 화면에 걸리는 효과가 없습니다. 탑·하늘·무너진 더미의 화면은 그대로 우리 그림입니다.
 */
export function fieldMayShowThumbnail(effects: ThumbnailEffects, noiseStart: number = NOISE_START): boolean {
  return mayShowThumbnail(effects, noiseStart) || (effects.escape === "done" && effects.shift === "idle");
}

/** 캡처 모드를 켜는 주소 인자 이름과 값: `?youtube=off` */
export const YOUTUBE_CAPTURE_PARAM = "youtube";
const CAPTURE_OFF_VALUES = new Set(["off", "0", "false", "no"]);

/**
 * 홍보용 캡처 모드인지. 주소 인자 `youtube=off`(0·false·no도)이면 true입니다. 이때는 YouTube 썸네일·플레이어·로고·
 * YouTube 고지를 하나도 띄우지 않고, 모든 YouTube 화면을 효과 구간과 같은 우리 gradient 판(substituteTile)으로 바꿉니다.
 * 홍보용 스크린숏·영상이 다른 게시자의 썸네일을 YouTube 밖으로 옮기지 않게 하려는 것입니다. 주소 인자는 클라이언트에서만 읽습니다.
 */
export function youtubeCaptureOff(search: string): boolean {
  const value = new URLSearchParams(search).get(YOUTUBE_CAPTURE_PARAM);
  return value !== null && CAPTURE_OFF_VALUES.has(value.trim().toLowerCase());
}

export interface YouTubeVisibility {
  /** 캡처 모드(youtubeCaptureOff) */
  captureOff: boolean;
  /** 목록이 30일 안에 받은 것인지(정책 III.E.4) */
  fresh: boolean;
  effects: ThumbnailEffects;
  /** 필드 TV의 화면인지(fieldMayShowThumbnail). 없으면 탑·하늘 화면의 판정입니다. */
  field?: boolean;
}

/**
 * 지금 YouTube 썸네일·플레이어(와 그 로고·제목 띠)를 화면에 띄워도 되는지: 캡처 모드가 아니고, 목록이 기한 안이고,
 * 효과가 걸리지 않는 동안(mayShowThumbnail)만. 장면의 모든 YouTube 화면과 HUD의 로고가 이 답 하나를 따릅니다(components/canvas/youtubeGate).
 */
export function youtubeVisible(input: YouTubeVisibility, noiseStart: number = NOISE_START): boolean {
  const effectsClear = input.field ? fieldMayShowThumbnail(input.effects, noiseStart) : mayShowThumbnail(input.effects, noiseStart);
  return !input.captureOff && input.fresh && effectsClear;
}

/**
 * 줌인한 TV에서 "영상 주소로 화면 바꾸기"를 막는 까닭. 지금 그 화면에 YouTube를 띄울 수 없으면 바꿔도 우리 그림만 보여 버그처럼
 * 보이므로, 버튼을 끄고 까닭을 적습니다. capture: 캡처 모드, stale: 목록이 기한을 넘김, effects: 노이즈 장면·탈출 등 효과 구간
 * (필드 TV는 탈출이 끝나면 다시 됨). 띄울 수 있으면 null
 */
export type PasteBlock = "capture" | "stale" | "effects" | null;

export function pasteBlock(input: YouTubeVisibility, noiseStart: number = NOISE_START): PasteBlock {
  if (input.captureOff) return "capture";
  if (!input.fresh) return "stale";
  const clear = input.field ? fieldMayShowThumbnail(input.effects, noiseStart) : mayShowThumbnail(input.effects, noiseStart);
  return clear ? null : "effects";
}

/**
 * 플레이어(iframe)를 띄워도 되는 영상인지: 아동용 여부를 빌드 때 조회한 영상(true·false)만. 조회하지 못한 영상(null·undefined,
 * 붙여 넣은 주소 포함)은 띄우지 않습니다. 아동용(true)도 띄웁니다: 사이트가 추적·분석·광고를 하지 않고 youtube-nocookie.com으로 넣기 때문입니다.
 */
export function embedAllowed(madeForKids: boolean | null | undefined): boolean {
  return typeof madeForKids === "boolean";
}

/** 영상 확인 서버(workers/video-check)가 알려 준 붙여 넣은 영상의 상태. 모르면 null */
export interface VideoStatus {
  madeForKids: boolean | null;
  embeddable: boolean | null;
}

/**
 * 붙여 넣은 영상(빌드 목록에 없는 영상)을 플레이어로 띄워도 되는지: 서버가 상태를 조회했고(아동용 여부가 true·false,
 * 정책 III.E.4.j) 임베드할 수 있다고 답했을 때만. 상한·실패·찾지 못함(null)이나 임베드 불가(false)는 썸네일과 YouTube 링크만입니다.
 * 빌드 목록의 영상은 빌드 때 임베드할 수 없는 것을 이미 뺐으므로 embedAllowed만 봅니다.
 */
export function checkedEmbedAllowed(status: VideoStatus | null | undefined): boolean {
  return status != null && status.embeddable === true && embedAllowed(status.madeForKids);
}

/**
 * 붙여 넣은 영상이 playbackAllowed·embedAllowed에 넘길 아동용 여부: checkedEmbedAllowed일 때만 서버가 준 값, 아니면 null(모름)이라
 * 플레이어를 띄우지 않습니다. 화면 쪽(components/canvas/youtubeGate)은 이 값만 씁니다.
 */
export function checkedMadeForKids(status: VideoStatus | null | undefined): boolean | null {
  return checkedEmbedAllowed(status) ? status!.madeForKids : null;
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
  /** 영상의 아동용 여부(조회하지 못했으면 null). true·false 모두 재생하고 null만 막습니다. */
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
