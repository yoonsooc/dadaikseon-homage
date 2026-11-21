// TV 화면을 바꾸는 조작(전원, 영상 지정, 처음 화면으로)의 순수 계산. 스토어(lib/store.ts)가 그대로 부릅니다.
// node --test로 검증하므로 screens.ts 말고는 import하지 않습니다.
//
// 모든 함수는 바뀐 부분만 담은 객체를 돌려주고, 아무 일도 하지 않을 때는 null을 돌려줍니다.
// 깨진 화면(고장 난 TV)은 어떤 조작도 받지 않습니다. 그 규칙을 여기 한곳에 둡니다.
import { SCREEN_OFF, isBroken, type ScreenState } from "./screens.ts";

export interface ScreenBook {
  /** TV별 현재 화면 */
  screens: Record<string, ScreenState>;
  /** TV별 처음 화면 */
  defaults: Record<string, ScreenState>;
  /** 꺼진 TV를 켰을 때 띄울 화면 */
  wake: Record<string, ScreenState>;
  /** 스트리밍 중인 TV → 시작 시각(ms) */
  streamSince: Record<string, number>;
}

export type ScreenPatch = Partial<ScreenBook>;

function without<T>(record: Record<string, T>, id: string): Record<string, T> {
  if (!(id in record)) return record;
  const next = { ...record };
  delete next[id];
  return next;
}

/** 화면이 영상이면 스트림을 (이미 있으면 시작 시각을 유지한 채) 켜고, 아니면 끕니다. */
function streamsFor(
  streamSince: Record<string, number>,
  id: string,
  screen: ScreenState,
  now: number,
): Record<string, number> {
  if (screen.kind !== "youtube") return without(streamSince, id);
  return id in streamSince ? streamSince : { ...streamSince, [id]: now };
}

/** 줌인할 수 있는 TV인지. 깨진 화면만 안 됩니다(꺼진 화면은 줌인해서 켤 수 있습니다). */
export function canFocus(book: Pick<ScreenBook, "screens">, id: string): boolean {
  return !isBroken(book.screens[id]);
}

/** 카메라가 TV에 도착했을 때: 영상 화면이면 스트리밍을 시작합니다. */
export function activateScreen(book: ScreenBook, id: string, now: number): ScreenPatch | null {
  const screen = book.screens[id];
  return screen?.kind === "youtube" ? { streamSince: streamsFor(book.streamSince, id, screen, now) } : null;
}

/** YouTube 영상을 지정하고 바로 스트리밍합니다. */
export function assignVideo(book: ScreenBook, id: string, videoId: string, now: number): ScreenPatch | null {
  if (isBroken(book.screens[id])) return null;
  const screen: ScreenState = { kind: "youtube", videoId };
  return {
    screens: { ...book.screens, [id]: screen },
    streamSince: streamsFor(book.streamSince, id, screen, now),
  };
}

/** 처음 화면으로 되돌립니다. */
export function resetScreen(book: ScreenBook, id: string): ScreenPatch | null {
  if (isBroken(book.screens[id])) return null;
  const screen = book.defaults[id] ?? SCREEN_OFF;
  return {
    screens: { ...book.screens, [id]: screen },
    // 기본 화면이 영상이면 보던 스트림을 이어 가고(없던 스트림을 새로 켜지는 않습니다), 아니면 끕니다.
    streamSince: screen.kind === "youtube" ? book.streamSince : without(book.streamSince, id),
  };
}

export function powerOff(book: ScreenBook, id: string): ScreenPatch | null {
  const screen = book.screens[id];
  if (!screen || screen.kind === "off" || isBroken(screen)) return null;
  return {
    screens: { ...book.screens, [id]: SCREEN_OFF },
    wake: { ...book.wake, [id]: screen },
    streamSince: without(book.streamSince, id),
  };
}

export function powerOn(book: ScreenBook, id: string, now: number): ScreenPatch | null {
  if (book.screens[id]?.kind !== "off") return null;
  const screen = book.wake[id] ?? book.defaults[id];
  if (!screen || screen.kind === "off" || isBroken(screen)) return null;
  return {
    screens: { ...book.screens, [id]: screen },
    streamSince: streamsFor(book.streamSince, id, screen, now),
  };
}
