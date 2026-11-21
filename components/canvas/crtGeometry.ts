import { BoxGeometry, BufferGeometry, ExtrudeGeometry, Float32BufferAttribute, Path, Shape } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { CHASSIS_SIZE, CRT_DIMENSIONS as CRT, SCREEN_CENTER } from "@/config/monitors";
import { SCREEN_SHAPE, buildScreenMesh } from "@/lib/crtScreen";

// CRT 섀시의 형상. 필드 TV(CrtMonitor)와 타워 TV(TvTower)가 같은 치수와 재질을 씁니다.
// 모니터 로컬 좌표의 원점은 섀시 중심이고 +Z가 화면 정면입니다.

export const [OUTER_WIDTH, OUTER_HEIGHT] = CHASSIS_SIZE;
/** 본체 앞면(= 화면이 놓이는 면)과 돌출 베젤 앞면의 Z */
export const BODY_FRONT_Z = SCREEN_CENTER[2];
export const FRONT_Z = BODY_FRONT_Z + CRT.bezelDepth;
const BEVEL = 0.012;

// AGENTS.md 3장: 무광 검정 베젤(#111113~#18181b, 거칠기 0.3~0.35, 금속성 0.7)
export const CHASSIS = { color: "#141416", roughness: 0.33, metalness: 0.7 } as const;

/** 꺼진 화면의 유리. 매끈해서 환경맵이 은은하게 비칩니다. */
export const DARK_GLASS = { color: "#07080a", roughness: 0.16, metalness: 0.55 } as const;

/** 화면 면이 본체 앞면에서 떠 있는 거리. DOM 화면의 구멍 면과 텍스처 화면이 같은 자리에 놓입니다. */
export const SCREEN_LIFT = 0.004;

function roundedRect<T extends Path>(path: T, cx: number, cy: number, w: number, h: number, r: number): T {
  const x = cx - w / 2;
  const y = cy - h / 2;
  path.moveTo(x + r, y);
  path.lineTo(x + w - r, y);
  path.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false);
  path.lineTo(x + w, y + h - r);
  path.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2, false);
  path.lineTo(x + r, y + h);
  path.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI, false);
  path.lineTo(x, y + r);
  path.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false);
  return path;
}

// 네 면의 돌출 베젤: 화면 개구부를 뚫은 둥근 사각형을 앞으로 압출합니다.
// 모서리를 깎아(bevel) 림 라이트가 가장자리에 가는 하이라이트로 맺히게 합니다.
export const FRAME_SHAPE = roundedRect(new Shape(), 0, 0, OUTER_WIDTH, OUTER_HEIGHT, 0.035);
FRAME_SHAPE.holes.push(
  roundedRect(new Path(), SCREEN_CENTER[0], SCREEN_CENTER[1], CRT.screenWidth, CRT.screenHeight, 0.012),
);
export const FRAME_EXTRUDE = {
  depth: CRT.bezelDepth - BEVEL,
  bevelEnabled: true,
  bevelThickness: BEVEL,
  bevelSize: BEVEL,
  bevelOffset: -BEVEL, // 깎아 낸 뒤에도 바깥 치수와 개구부 치수가 그대로 유지됩니다
  bevelSegments: 3,
  curveSegments: 6,
};

// 화면 개구부를 두르는 얇은 강조 테두리. 커서가 올라가거나 초점을 받으면 강조색으로 켜집니다.
const TRIM_WIDTH = 0.008;
export const TRIM_SHAPE = roundedRect(
  new Shape(),
  SCREEN_CENTER[0],
  SCREEN_CENTER[1],
  CRT.screenWidth + (BEVEL + TRIM_WIDTH) * 2,
  CRT.screenHeight + (BEVEL + TRIM_WIDTH) * 2,
  0.012 + BEVEL + TRIM_WIDTH,
);
TRIM_SHAPE.holes.push(
  roundedRect(
    new Path(),
    SCREEN_CENTER[0],
    SCREEN_CENTER[1],
    CRT.screenWidth + BEVEL * 2,
    CRT.screenHeight + BEVEL * 2,
    0.012 + BEVEL,
  ),
);

/** 화면 개구부를 덮는 면(모니터 로컬 좌표). 둥근 모서리에 가운데가 볼록합니다(lib/crtScreen.ts의 SCREEN_SHAPE). 텍스처 화면, 꺼진 화면, 주사선 덮개가 씁니다. */
export function createScreenGeometry(): BufferGeometry {
  const mesh = buildScreenMesh(SCREEN_SHAPE);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(mesh.positions, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(mesh.uvs, 2));
  geometry.setIndex(mesh.indices);
  geometry.computeVertexNormals();
  geometry.translate(SCREEN_CENTER[0], SCREEN_CENTER[1], SCREEN_CENTER[2] + SCREEN_LIFT);
  return geometry;
}

/**
 * 타워 TV용으로 단순화한 섀시(본체 + 베젤)를 지오메트리 하나로 합칩니다. 수백 대를 인스턴싱으로 그리므로
 * 둥근 모서리와 버튼은 빼고 삼각형 수를 줄였습니다. 본체는 뒤로 갈수록 좁아져 CRT의 뒤통수 모양이 되고,
 * 둥글게 둘러 세웠을 때 이웃한 TV의 뒤쪽이 서로 파고들지 않습니다.
 *
 * flatTop을 켜면 폭만 좁아지고 높이는 그대로라 윗면이 수평입니다. 계단의 디딤돌로 밀려 나온 TV에 씁니다.
 * 밀려 나오면 윗면이 드러나는데, 충돌체는 평평한 상자라서 뒤로 기운 윗면 위에서는 발이 떠 보입니다.
 */
export function createTowerChassisGeometry({ flatTop = false }: { flatTop?: boolean } = {}): BufferGeometry {
  const body = new BoxGeometry(OUTER_WIDTH * 0.985, OUTER_HEIGHT * 0.985, CRT.bodyDepth);
  const position = body.getAttribute("position");
  const backHeight = flatTop ? 1 : 0.84;
  for (let index = 0; index < position.count; index++) {
    if (position.getZ(index) < 0) position.setXY(index, position.getX(index) * 0.78, position.getY(index) * backHeight);
  }
  body.translate(0, 0, BODY_FRONT_Z - CRT.bodyDepth / 2);
  body.computeVertexNormals();

  const frame = new ExtrudeGeometry(FRAME_SHAPE, { ...FRAME_EXTRUDE, bevelSegments: 1, curveSegments: 2 });
  frame.translate(0, 0, BODY_FRONT_Z);

  const flatBody = body.toNonIndexed();
  const merged = mergeGeometries([flatBody, frame]);
  body.dispose();
  flatBody.dispose();
  frame.dispose();
  return merged;
}

/**
 * 타워의 큰 TV용 섀시. 치수는 키우기 전의 로컬 치수(lib/tower.ts의 bigTvFrame().local)로 받고, 인스턴스 행렬이 키웁니다.
 * 화면 구멍은 보통 TV와 같은 자리·크기라서 화면 면, 테두리, DOM 화면이 그대로 맞습니다. 옆·위 베젤이 얇고(키운 뒤 0.07m)
 * 아래 턱이 두껍습니다. 베젤이 얇아 모서리를 깎는 폭도 줄였습니다.
 */
export function createBigChassisGeometry(local: { width: number; height: number; centerY: number }): BufferGeometry {
  const bevel = 0.004;
  const depth = 0.4;
  const shape = roundedRect(new Shape(), 0, local.centerY, local.width, local.height, 0.014);
  shape.holes.push(roundedRect(new Path(), SCREEN_CENTER[0], SCREEN_CENTER[1], CRT.screenWidth, CRT.screenHeight, 0.008));
  const frame = new ExtrudeGeometry(shape, {
    depth: CRT.bezelDepth - bevel,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: 1,
    curveSegments: 2,
  });
  frame.translate(0, 0, BODY_FRONT_Z);

  const body = new BoxGeometry(local.width * 0.985, local.height * 0.985, depth);
  const position = body.getAttribute("position");
  for (let index = 0; index < position.count; index++) {
    // 폭만 좁힙니다. 윗면이 수평이라, 앞으로 내민 큰 TV 위에 선 캐릭터의 발이 뜨지 않습니다.
    if (position.getZ(index) < 0) position.setX(index, position.getX(index) * 0.8);
  }
  body.translate(0, local.centerY, BODY_FRONT_Z - depth / 2);
  body.computeVertexNormals();

  const flatBody = body.toNonIndexed();
  const merged = mergeGeometries([flatBody, frame]);
  body.dispose();
  flatBody.dispose();
  frame.dispose();
  return merged;
}
