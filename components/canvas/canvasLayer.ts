import { useThree } from "@react-three/fiber";
import { useLayoutEffect } from "react";

// 화면 DOM(TvScreen의 drei <Html occlude="blending">)이 장면 뒤에 숨는 까닭은 캔버스가 그 DOM보다 위(z-index)에 있고,
// 구멍 재질이 알파 0을 쓴 자리에서만 뒤의 DOM이 비치기 때문입니다. drei <Html>은 붙을 때(useLayoutEffect, occlude가 바뀔 때만)
// 캔버스의 z-index·position·pointer-events를 제 occlude 값에 맞춰 덮어쓰므로, occlude 없는 <Html>(GUIDE 말풍선)이 붙으면
// 캔버스의 z-index가 비워져 모든 화면 DOM(z-index 0 ~ 8,388,634)이 캔버스 위로, 곧 탑 앞으로 올라옵니다(Phase 17a에서 잰 원인).

/** occlude="blending"이 캔버스에 주는 자리(drei의 zIndexRange 기본 [16777271, 0]의 가운데). 화면 DOM은 이보다 아래에 놓입니다 */
export const CANVAS_LAYER = { zIndex: String(Math.floor(16777271 / 2)), position: "absolute", pointerEvents: "none" } as const;

/** 캔버스를 화면 DOM 위의 자리로 되돌립니다 */
export function pinCanvasLayer(canvas: HTMLCanvasElement): void {
  Object.assign(canvas.style, CANVAS_LAYER);
}

/**
 * occlude 없는 drei <Html>의 바로 뒤 형제로 둡니다. 형제의 layout effect는 앞에서부터 돌므로 <Html>이 캔버스 스타일을 비운 다음에
 * 이것이 다시 채웁니다. 화면 DOM이 아직 하나도 없어도 같은 값이라(첫 TvScreen이 붙을 때 drei가 주는 값) 해가 없습니다.
 */
export function CanvasLayerGuard(): null {
  const gl = useThree((state) => state.gl);
  useLayoutEffect(() => pinCanvasLayer(gl.domElement), [gl]);
  return null;
}
