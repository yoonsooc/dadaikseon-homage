import { useEffect, useMemo, useRef, type RefObject } from "react";
import { TOWER_PLINTH } from "@/lib/tvs";
import { useFrame } from "@react-three/fiber";
import {
  AdditiveBlending,
  CanvasTexture,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  PlaneGeometry,
  RGBAFormat,
  SRGBColorSpace,
  UnsignedByteType,
  type Color,
  type Fog,
  type InstancedMesh,
  type Vector3,
} from "three";
import { SCREEN_CENTER } from "@/config/monitors";
import { TOWER } from "@/config/tower";
import { SCREEN_SHAPE } from "@/lib/crtScreen";
import { fogFade, glassStrength, glowPixels, glowPlateSize, lightChanged, poolPixels, type GlowShape, type LightView, type PoolShape, type Rgb } from "@/lib/light";
import { FRONT_Z } from "./crtGeometry";

// 후처리 없이 흉내 내는 타워의 빛(계산은 lib/light.ts, 모양은 config/tower.ts의 light, 세기는 look과 config/sky.ts).
//
// 1. 유리 반사: 주사선 덮개 그림의 RGB에 대각선 하이라이트를 함께 구워 두고(lib/crtScreen.ts의 glassAt), 덮개의 인스턴스 색으로
//    TV마다 세기를 줍니다. 세기는 매 프레임 카메라와 화면의 각도로 CPU에서 구합니다(약 750대, 곱셈 몇 번씩). 드로 콜은 늘지 않습니다.
// 2. 화면 둘레의 번짐: 화면보다 조금 큰 판(가운데는 비고 가장자리 바깥이 밝은 그림)을 가산 혼합으로 InstancedMesh 하나에 그립니다.
//    인스턴스 색은 그 화면 그림의 평균색 × TV의 색조입니다. 드로 콜 하나.
// 3. 바닥의 빛 웅덩이: 타워 밑동 둘레 바닥에 방사형으로 옅어지는 원판 하나(가산 혼합). 색은 방위마다 맨 아래 단 화면의 색입니다. 드로 콜 하나.
// 가산 혼합 재질은 안개를 끕니다(안개색이 더해져 뿌옇게 뜸). 대신 안개에 묻히는 만큼 CPU에서 세기를 줄입니다(1, 2).
// 셋 다 장식이라 포인터 판정에서 뺍니다. 움직이지 않으므로 동작 줄이기와 상관없습니다.

/** 포인터 판정에서 빠지게 하는 raycast. 탑 TV의 호버·클릭을 가리지 않습니다. */
export const NO_RAYCAST = () => null;

const GLOW_SHAPE: GlowShape = {
  width: SCREEN_SHAPE.width,
  height: SCREEN_SHAPE.height,
  radius: SCREEN_SHAPE.radius,
  margin: TOWER.light.glowMargin,
  gap: TOWER.light.glowGap,
};
/** 번짐 판을 베젤 앞면에서 띄우는 거리(m). 강조 테두리(앞면 + 1mm)보다 앞이고, 깊이 오프셋으로 멀리서도 베젤에 묻히지 않습니다. */
const GLOW_LIFT = 0.003;

/** 번짐 판: 화면 가운데에 맞춘 사각형. 큰 TV는 인스턴스 행렬의 배율만큼 커집니다. */
export const GLOW_GEOMETRY = (() => {
  const [width, height] = glowPlateSize(GLOW_SHAPE);
  return new PlaneGeometry(width, height).translate(SCREEN_CENTER[0], SCREEN_CENTER[1], FRONT_Z + GLOW_LIFT);
})();

/** 번짐 그림(한 번만 만듦). 흰색에 알파가 세기라 화면 위(알파 0)는 캔버스의 알파, 곧 줌인한 DOM 화면의 구멍을 건드리지 않습니다. */
const GLOW_TEXTURE = (() => {
  const { pixels, width, height } = glowPixels(GLOW_SHAPE);
  const texture = new DataTexture(pixels, width, height, RGBAFormat, UnsignedByteType);
  texture.generateMipmaps = true;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
})();

/** 화면 둘레 번짐의 재질. opacity가 시각에 따른 세기(config/sky.ts의 screenGlow × look.glow)입니다. */
export function ScreenGlowMaterial({ opacity }: { opacity: number }) {
  return (
    <meshBasicMaterial
      map={GLOW_TEXTURE}
      transparent
      opacity={opacity}
      blending={AdditiveBlending}
      depthWrite={false}
      toneMapped={false}
      fog={false}
      polygonOffset
      polygonOffsetFactor={-1}
      polygonOffsetUnits={-4}
    />
  );
}

// 받침(Phase 16a)이 덮는 안쪽은 받침의 맨 아래 단 바깥에서부터 빛이 퍼집니다.
const POOL: PoolShape = { inner: TOWER_PLINTH[0]?.radius ?? TOWER.tiers[0].radius, ...TOWER.light.pool };
/** 웅덩이 원판을 바닥에서 띄우는 거리(m). 걸을 수 있는 영역의 경계 표시(1cm)보다 조금 높습니다. */
const POOL_LIFT = 0.015;

function createPoolTexture(bins: readonly Rgb[]): CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  // 알파가 255인 그림이라 2D 캔버스에 넣어도 값이 바뀌지 않습니다(알파가 작으면 캔버스가 색을 미리 곱해 잃습니다).
  canvas.getContext("2d")?.putImageData(new ImageData(poolPixels(POOL, bins, size) as Uint8ClampedArray<ArrayBuffer>, size, size), 0, 0);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** 타워 밑동 둘레 바닥의 빛 웅덩이. bins는 방위마다 맨 아래 단 화면의 평균색(sRGB)이고, strength는 시각에 따른 세기입니다. */
export function FloorPool({ bins, strength }: { bins: readonly Rgb[]; strength: number }) {
  const texture = useMemo(() => createPoolTexture(bins), [bins]);
  useEffect(() => () => texture.dispose(), [texture]);
  return (
    <mesh rotation-x={-Math.PI / 2} position-y={POOL_LIFT} raycast={NO_RAYCAST} visible={strength > 0}>
      <circleGeometry args={[POOL.inner + POOL.reach, 72]} />
      <meshBasicMaterial
        map={texture}
        transparent
        opacity={strength}
        blending={AdditiveBlending}
        depthWrite={false}
        toneMapped={false}
        fog={false}
      />
    </mesh>
  );
}

/** 화면 가운데(베젤 앞면 높이)와 화면이 보는 방향(단위 벡터), 세계 좌표 */
export interface ScreenPoint {
  center: Vector3;
  normal: Vector3;
}

interface TowerLightProps {
  /** TV별 화면 자리(TOWER_TVS와 같은 순서) */
  points: readonly ScreenPoint[];
  /** 주사선 덮개 묶음(유리 반사의 세기를 인스턴스 색으로 넣음)과 그 묶음의 TV 번호 */
  overlay: RefObject<InstancedMesh | null>;
  lit: readonly number[];
  /** 화면 둘레 번짐 묶음과 그 TV 번호, TV별 번짐 색(선형) */
  glow: RefObject<InstancedMesh | null>;
  glowIndices: readonly number[];
  glowColors: readonly Color[];
  /** 유리 반사의 최대 세기(look.glass). 0이면 덮개의 인스턴스 색을 건드리지 않습니다. */
  glass: number;
}

interface LightFrame {
  eye: Vector3;
  near: number;
  far: number;
}

/** 덮개의 인스턴스 색에 TV마다 유리 반사 세기(시선 각 × 안개 배율)를 씁니다. */
function writeGlass(mesh: InstancedMesh | null, frame: LightFrame, points: readonly ScreenPoint[], lit: readonly number[], glass: number): void {
  const colors = glass > 0 ? mesh?.instanceColor : undefined;
  if (!colors) return;
  const { eye, near, far } = frame;
  for (let slot = 0; slot < lit.length; slot++) {
    const { center, normal } = points[lit[slot]];
    const dx = eye.x - center.x;
    const dy = eye.y - center.y;
    const dz = eye.z - center.z;
    const distance = Math.hypot(dx, dy, dz) || 1;
    const cos = (dx * normal.x + dy * normal.y + dz * normal.z) / distance;
    const k = glassStrength(cos, glass, TOWER.light.glassFace, TOWER.light.glassPower) * fogFade(distance, near, far);
    colors.setXYZ(slot, k, k, k);
  }
  colors.needsUpdate = true;
}

/** 번짐 판의 인스턴스 색에 TV마다 번짐 색 × 안개 배율을 씁니다. */
function writeGlow(mesh: InstancedMesh | null, frame: LightFrame, points: readonly ScreenPoint[], indices: readonly number[], base: readonly Color[]): void {
  const colors = mesh?.instanceColor;
  if (!colors) return;
  for (let slot = 0; slot < indices.length; slot++) {
    const index = indices[slot];
    const fade = fogFade(frame.eye.distanceTo(points[index].center), frame.near, frame.far);
    const color = base[index];
    colors.setXYZ(slot, color.r * fade, color.g * fade, color.b * fade);
  }
  colors.needsUpdate = true;
}

/**
 * 카메라 자리에서 TV마다 유리 반사 세기와 안개 배율을 구해 인스턴스 색에 넣습니다(약 750대, 인스턴스 색 두 벌을 다시 올림).
 * 세기는 카메라 자리로만 정해지므로(방향과 무관), 마지막으로 구한 자리에서 TOWER.light.relight(1mm)보다 덜 움직였고
 * 안개와 배치가 그대로면 건너뜁니다. 추적 카메라가 감쇠로 다가가며 1mm 아래로 계속 움직이는 프레임도 여기서 걸러집니다.
 */
export function useTowerLight({ points, overlay, lit, glow, glowIndices, glowColors, glass }: TowerLightProps): void {
  const last = useRef<{ view: LightView; refs: unknown[] } | null>(null);
  useFrame(({ camera, scene }) => {
    const fog = scene.fog as Fog | null;
    const frame: LightFrame = { eye: camera.position, near: fog?.near ?? 0, far: fog?.far ?? 0 };
    const view: LightView = { x: frame.eye.x, y: frame.eye.y, z: frame.eye.z, near: frame.near, far: frame.far };
    const refs = [lit, glowIndices, glowColors, glass, overlay.current, glow.current];
    const previous = last.current;
    const same = previous !== null && refs.every((value, index) => value === previous.refs[index]);
    if (same && !lightChanged(previous.view, view, TOWER.light.relight)) return;
    last.current = { view, refs };
    writeGlass(overlay.current, frame, points, lit, glass);
    writeGlow(glow.current, frame, points, glowIndices, glowColors);
  });
}
