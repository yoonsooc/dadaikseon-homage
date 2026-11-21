// Full 모드: 줌인한 TV의 화면 DOM을 Fullscreen API로 브라우저 전체에 올립니다.
//
// 화면 DOM은 drei <Html transform> 안에 있어 조상에 3D 변환이 걸려 있지만, 전체 화면이 된 요소는
// 브라우저의 최상위 레이어로 올라가 조상의 변환을 받지 않습니다(Chromium에서 확인). 요소를 옮기지 않으므로
// 안의 iframe도 다시 불러오지 않고 재생이 이어집니다.

/** 줌인한 TV의 화면 요소. 화면 DOM은 별도 React 루트에 있어 ref 대신 선택자로 찾습니다. */
export function focusedScreenElement(): HTMLElement | null {
  return document.querySelector<HTMLElement>('.crt-screen[data-interactive="true"]');
}

/**
 * 요소 단위 전체 화면을 쓸 수 있는지. iPhone의 Safari처럼 지원하지 않는 환경에서는 카메라가 화면에
 * 다가가는 방식으로 대신합니다. `?full=pose`로 그 대체 경로를 강제할 수 있습니다(검증용).
 */
export function canFullscreen(): boolean {
  if (new URLSearchParams(window.location.search).get("full") === "pose") return false;
  return document.fullscreenEnabled === true && typeof document.documentElement.requestFullscreen === "function";
}

/** 지금 전체 화면인 요소가 TV 화면(또는 그 안의 플레이어)인지 */
export function isScreenFullscreen(): boolean {
  return document.fullscreenElement?.closest(".crt-screen") != null;
}
