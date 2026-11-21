import { useSyncExternalStore } from "react";
import { SKY } from "@/config/sky";
import { localHour, parseTime, skyAt, type SkyState } from "./sky";

// 지금 시각의 하늘 색. 브라우저의 현지 시각을 1분마다 다시 읽습니다(위치 권한은 쓰지 않습니다).
// `?time=`이 있으면 처음 읽은 값으로 고정합니다. 글로 이동해 주소의 인자가 사라져도 같은 시각을 유지합니다.

let forced: number | null | undefined;
let current: SkyState | null = null;
let timer: ReturnType<typeof setInterval> | undefined;
const listeners = new Set<() => void>();

function read(): SkyState {
  if (forced === undefined) forced = parseTime(new URLSearchParams(window.location.search).get("time"));
  return skyAt(forced ?? localHour(new Date()));
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  timer ??= setInterval(() => {
    current = read();
    listeners.forEach((notify) => notify());
  }, SKY.refreshMs);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer !== undefined) {
      clearInterval(timer);
      timer = undefined;
    }
  };
}

function snapshot(): SkyState {
  current ??= read();
  return current;
}

/**
 * 하늘 상태. 서버(정적 프리렌더)에서는 방문자의 시각을 모르므로 null입니다.
 * 첫 화면의 배경은 <head>의 인라인 스크립트(lib/sky.ts의 skyBootScript)가 이미 맞춰 두었습니다.
 */
export function useSky(): SkyState | null {
  return useSyncExternalStore(subscribe, snapshot, () => null);
}
