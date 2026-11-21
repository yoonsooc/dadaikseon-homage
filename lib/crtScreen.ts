// 걷는 동안의 텍스처 화면을 CRT답게 보이게 하는 순수 계산. three.js에 기대지 않아 node --test로 검증합니다.
//
// 1. 화면 면의 모양: 모서리가 둥글고 가운데가 살짝 볼록한 면. 정점과 UV를 여기서 만들고, crtGeometry.ts가 BufferGeometry로 옮깁니다.
//    UV는 위치에서 바로 구하므로 0~1이 화면 사각형 전체이고, 둥근 모서리는 그 사각형의 귀퉁이를 잘라 낸 것입니다
//    (CSS의 border-radius와 같은 방식이라 줌인한 DOM 화면과 그림이 맞습니다).
// 2. 화면 위에 얹는 덮개의 그림: 가로 주사선과 가장자리가 어두워지는 비네트는 알파(가리는 정도)에, 유리 반사의 대각선 하이라이트는
//    RGB에 굽습니다(세기는 TV마다 덮개의 인스턴스 색으로, components/canvas/crtOverlay.tsx와 screenLight.tsx).
import { CRT_DIMENSIONS } from "../config/monitors.ts";

/** 줌인한 DOM 화면(app/globals.css의 .crt-screen)의 모서리 반지름(px)과 폭(px). 걷는 화면도 같은 비율로 둥글게 합니다. */
export const DOM_CORNER_PX = 14;
export const DOM_WIDTH_PX = 640;

export interface ScreenShape {
  width: number;
  height: number;
  /** 모서리 반지름(m) */
  radius: number;
  /** 가운데가 앞으로 나오는 거리(m). 가장자리는 0입니다. */
  bulge: number;
  /** 모서리 하나의 호를 나누는 수 */
  cornerSegments: number;
  /** 한 변의 곧은 부분을 나누는 수 */
  sideSegments: number;
  /** 가운데에서 가장자리까지 둘레를 몇 겹으로 나누는지(볼록함을 표현할 정점) */
  rings: number;
}

// 텍스처 화면의 모양. 모서리는 줌인한 DOM 화면(640px 폭에 반지름 14px)과 같은 비율로 둥글게 하고,
// 가운데를 6mm 앞으로 내밀어 볼록한 유리처럼 합니다. 베젤이 화면보다 70mm 앞에 있으므로 뚫고 나오지 않습니다.
// 큰 TV는 이 면을 인스턴스 행렬로 키우므로 반지름과 볼록함도 같은 배율로 커집니다(DOM 화면도 같은 배율로 커집니다).
// 화면 재질이 빛을 받지 않는 meshBasicMaterial이라 볼록함은 주로 꺼진 화면(유리 재질)의 반사와 비스듬한 시선에서 드러납니다.
// 삼각형은 한 면에 168개입니다(평면일 때 2개). 화면 묶음과 덮개가 함께 써서 타워 전체로 약 30만 개입니다.
export const SCREEN_SHAPE: ScreenShape = {
  width: CRT_DIMENSIONS.screenWidth,
  height: CRT_DIMENSIONS.screenHeight,
  radius: (CRT_DIMENSIONS.screenWidth * DOM_CORNER_PX) / DOM_WIDTH_PX,
  bulge: 0.006,
  cornerSegments: 3,
  sideSegments: 3,
  rings: 4,
};

export interface ScreenMesh {
  /** x, y, z를 차례로(화면 중심이 원점, +Z가 정면) */
  positions: number[];
  uvs: number[];
  /** 앞(+Z)에서 볼 때 반시계로 감은 삼각형 */
  indices: number[];
}

/** 둥근 사각형의 둘레(반시계, 아래 변 오른쪽 끝의 호에서 시작). 같은 점이 두 번 나오지 않습니다. */
export function screenOutline(shape: Pick<ScreenShape, "width" | "height" | "radius" | "cornerSegments" | "sideSegments">): Array<[number, number]> {
  const { width: w, height: h, cornerSegments, sideSegments } = shape;
  const r = Math.min(shape.radius, w / 2, h / 2);
  const corners: Array<[number, number, number]> = [
    [w / 2 - r, -h / 2 + r, -Math.PI / 2],
    [w / 2 - r, h / 2 - r, 0],
    [-w / 2 + r, h / 2 - r, Math.PI / 2],
    [-w / 2 + r, -h / 2 + r, Math.PI],
  ];
  const points: Array<[number, number]> = [];
  corners.forEach(([cx, cy, start], index) => {
    for (let step = 0; step < cornerSegments; step++) {
      const angle = start + (Math.PI / 2) * (step / cornerSegments);
      points.push([cx + r * Math.cos(angle), cy + r * Math.sin(angle)]);
    }
    const end = start + Math.PI / 2;
    const from: [number, number] = [cx + r * Math.cos(end), cy + r * Math.sin(end)];
    const [nx, ny, nextStart] = corners[(index + 1) % 4];
    const to: [number, number] = [nx + r * Math.cos(nextStart), ny + r * Math.sin(nextStart)];
    for (let step = 0; step < sideSegments; step++) {
      const t = step / sideSegments;
      points.push([from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]);
    }
  });
  return points;
}

/** 화면 위 한 점이 앞으로 나온 거리. 가장자리(사각형의 네 변)에서 0, 가운데에서 bulge입니다. */
export function bulgeAt(x: number, y: number, shape: Pick<ScreenShape, "width" | "height" | "bulge">): number {
  const u = Math.min(1, Math.abs(x) / (shape.width / 2));
  const v = Math.min(1, Math.abs(y) / (shape.height / 2));
  return shape.bulge * (1 - u * u) * (1 - v * v);
}

/**
 * 화면 면: 가운데 점 하나와, 둘레를 가운데 쪽으로 줄인 rings겹의 둥근 사각형을 잇습니다.
 * 정점은 1 + rings × 둘레의 점 수, 삼각형은 둘레의 점 수 × (2 × rings − 1)개입니다.
 */
export function buildScreenMesh(shape: ScreenShape): ScreenMesh {
  const outline = screenOutline(shape);
  const count = outline.length;
  const mesh: ScreenMesh = { positions: [], uvs: [], indices: [] };
  const add = (x: number, y: number) => {
    mesh.positions.push(x, y, bulgeAt(x, y, shape));
    mesh.uvs.push(x / shape.width + 0.5, y / shape.height + 0.5);
  };
  add(0, 0);
  for (let ring = 1; ring <= shape.rings; ring++) {
    const scale = ring / shape.rings;
    for (const [x, y] of outline) add(x * scale, y * scale);
  }
  const at = (ring: number, index: number) => 1 + (ring - 1) * count + (index % count);
  for (let index = 0; index < count; index++) mesh.indices.push(0, at(1, index), at(1, index + 1));
  for (let ring = 1; ring < shape.rings; ring++) {
    for (let index = 0; index < count; index++) {
      const a = at(ring, index), b = at(ring, index + 1), c = at(ring + 1, index + 1), d = at(ring + 1, index);
      mesh.indices.push(a, d, c, a, c, b);
    }
  }
  return mesh;
}

// ---------- 덮개(주사선 + 비네트)

export interface OverlayLook {
  /** 주사선 한 줄이 가리는 정도(0~1). 줄과 틈이 번갈아 있어 멀리서는 화면이 이 값의 절반만큼 어두워집니다. */
  scanlines: number;
  /** 네 귀퉁이가 가려지는 정도(0~1). 가운데는 0이고 가장자리로 갈수록 커집니다. */
  vignette: number;
  /** 유리 반사의 세기(0~1). 0보다 크면 그림의 RGB에 하이라이트를 굽습니다(세기 자체는 인스턴스 색이 정하므로 그림은 늘 최대 밝기). */
  glass?: number;
}

/** 덮개 그림의 크기(정사각형, 2의 거듭제곱이라 밉맵 단계마다 정확히 절반이 됩니다). */
export const OVERLAY_SIZE = 256;
/**
 * 주사선의 수. 그림 2줄(px)에 주사선 하나라서, 밉맵 한 단계 아래(128px)에서는 줄과 틈이 한 화소로 섞여 고른 회색이 됩니다.
 * 그래서 화면이 작게 보일수록 주사선이 물결 무늬 없이 고르게 옅어집니다. DOM 화면(480px에 3px마다 1줄, 160줄)과 비슷한 촘촘함입니다.
 */
export const SCANLINE_COUNT = OVERLAY_SIZE / 2;

const smoothstep = (edge0: number, edge1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

/** 비네트가 시작되는 거리와 끝(귀퉁이)의 거리. 거리는 화면 중심에서 귀퉁이까지를 1로 잰 값입니다. DOM 화면의 CSS도 같은 값을 씁니다. */
export const VIGNETTE_FROM = 0.45;

/** 화면 가운데에서 잰 거리 d(0~1, 귀퉁이가 1)에서 비네트가 가리는 정도 */
export function vignetteAt(d: number, vignette: number): number {
  return vignette * smoothstep(VIGNETTE_FROM, 1, d);
}

/** 덮개 그림의 한 화소(x, y는 0부터, y는 위에서 아래로)의 알파(0~1) */
export function overlayAlpha(x: number, y: number, look: OverlayLook, size = OVERLAY_SIZE): number {
  const line = y % 2 === 0 ? look.scanlines : 0;
  const u = ((x + 0.5) / size) * 2 - 1;
  const v = ((y + 0.5) / size) * 2 - 1;
  const edge = vignetteAt(Math.hypot(u, v) / Math.SQRT2, look.vignette);
  return 1 - (1 - line) * (1 - edge);
}

/**
 * 유리 반사 하이라이트의 모양(0~1). u, v는 화면의 UV(왼쪽 아래가 0)입니다.
 * 왼쪽 위를 비스듬히 지나는 넓은 띠와 그 위의 가는 띠, 위쪽 가장자리가 조금 밝은 윤입니다(창이나 조명이 둥근 유리에 비친 모양).
 */
export function glassAt(u: number, v: number): number {
  const d = u - v;
  const wide = Math.exp(-(((d + 0.3) / 0.11) ** 2));
  const thin = 0.5 * Math.exp(-(((d + 0.62) / 0.035) ** 2));
  const sheen = 0.2 * smoothstep(0.55, 1, v);
  return Math.min(1, wide + thin + sheen);
}

/**
 * 덮개 그림 전체(RGBA). 알파는 주사선·비네트가 가리는 정도이고, RGB는 유리 반사 하이라이트(glass가 0이면 검정)입니다.
 * 첫 줄이 화면의 아래(v = 0)입니다(DataTexture는 뒤집지 않습니다. 주사선과 비네트는 위아래가 같아 순서와 상관없습니다).
 * 셋 다 0이면 null(덮개를 얹지 않습니다).
 */
export function overlayPixels(look: OverlayLook, size = OVERLAY_SIZE): Uint8ClampedArray | null {
  const glass = (look.glass ?? 0) > 0;
  if (look.scanlines <= 0 && look.vignette <= 0 && !glass) return null;
  const pixels = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const offset = (y * size + x) * 4;
      if (glass) pixels[offset] = pixels[offset + 1] = pixels[offset + 2] = Math.round(glassAt((x + 0.5) / size, (y + 0.5) / size) * 255);
      pixels[offset + 3] = Math.round(overlayAlpha(x, y, look, size) * 255);
    }
  }
  return pixels;
}
