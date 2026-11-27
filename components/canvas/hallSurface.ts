import type { CanvasTexture } from "three";
import { HALL, HALL_LOOK } from "@/config/hall";
import { SURFACE } from "@/config/surface";
import { uvRepeat } from "@/lib/surface";
import { plasterTexture, terrazzoTexture } from "./surfaceCanvas";

// 원작 홀 집안의 색 그림(Phase 14b): 바닥·경사로의 테라초, 벽·천장·무너지는 조각의 미장. 원작 홀의 갈색 타일과 거친 연베이지 벽의 색은 그대로입니다.

/** 테라초 조각 색: 홀 바닥은 크림·짙은 갈색·흰 조각, 경사로는 회색·흰·따뜻한 조각 */
const CHIPS = {
  floor: ["#c4ab8e", "#3d2a1f", "#9a7454", "#d6c3a8", "#5c3f2c"],
  ramp: ["#8f8a80", "#4a443c", "#efe9dc", "#b49a78", "#c1b59c"],
} as const;

/** 홀 바닥(마름모 줄눈, 캔버스 한 장 = 타일 2 × 2) 또는 경사로(줄눈 없음)의 테라초 그림. 반복은 쓰는 쪽이 정합니다. */
export function hallSurface(kind: "floor" | "ramp"): CanvasTexture {
  if (kind === "floor") {
    return terrazzoTexture({
      size: 512,
      base: HALL_LOOK.floor,
      chips: CHIPS.floor,
      diamond: { tiles: SURFACE.hall.tilesPerCanvas, line: HALL_LOOK.floorLine, width: 5 },
      seed: 3,
    });
  }
  return terrazzoTexture({ size: 512, base: HALL_LOOK.ramp, chips: CHIPS.ramp, seed: 5 });
}

/** 벽(원통 UV: 둘레·높이)·천장(UV = 미터)·무너지는 조각(반복은 그쪽)의 미장 그림 */
export function hallPlaster(kind: "wall" | "ceiling" | "chunk"): CanvasTexture {
  const p = SURFACE.plaster;
  if (kind === "ceiling") {
    const texture = plasterTexture({ size: 512, base: HALL_LOOK.wall, panel: (512 * p.ceilingPanel) / p.ceilingPeriod, seed: 13 });
    texture.repeat.setScalar(1 / p.ceilingPeriod);
    return texture;
  }
  const texture = plasterTexture({ size: 512, base: HALL_LOOK.wall, seed: kind === "wall" ? 7 : 11 });
  if (kind === "wall") texture.repeat.set(uvRepeat(2 * Math.PI * HALL.wallRadius, p.period), uvRepeat(HALL.ceiling, p.period));
  return texture;
}
