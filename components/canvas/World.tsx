import { useEffect, useMemo } from "react";
import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from "three";
import type { SkyPalette } from "@/config/sky";
import { HALL_REFLECT } from "@/config/hall";
import { SURFACE } from "@/config/surface";
import { WORLD } from "@/config/world";
import { uvRepeat } from "@/lib/surface";
import { useEnvReflection } from "./envLight";
import { tiled, useSurface } from "./surfaces";

// 바닥 원판의 반지름. 가장자리가 안개 속에 완전히 묻히는 크기입니다: 걸을 수 있는 반지름(44m)에 카메라가 물러나는 거리와
// 안개가 끝나는 거리를 더한 값으로, 세로 화면(물러남 1.5배)에서 44 + 9.9 + 225 ≈ 279m입니다. 카메라의 far(400m)보다는 가까워야 합니다.
const GROUND_RADIUS = 280;
/** 격자 한 칸의 크기(m) = 판석 한 장 */
const CELL = SURFACE.field.cell;
/** 바닥 원판의 UV 0~1이 덮는 길이(m) */
const SPAN = GROUND_RADIUS * 2;

/**
 * 텍스처를 받기 전(과 `?surface=off`, 받지 못했을 때)의 격자 한 칸 그림. 반복해서 깔면 움직일 때 속도와 방향이 읽힙니다.
 * 바탕은 밝은 회색으로 그려 두고 시각에 따른 색(config/sky.ts의 ground)을 재질 색으로 곱합니다. 곱하기는 어둡게만 할 수 있어서,
 * 낮(흰색을 곱함)에 가장 밝은 바닥이 되도록 바탕을 밝게 잡았습니다.
 */
function createGridTexture(): CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const context = canvas.getContext("2d");
  if (context) {
    context.fillStyle = "#9ea4ad";
    context.fillRect(0, 0, size, size);
    context.strokeStyle = "rgb(255 255 255 / 0.34)";
    context.lineWidth = 3;
    context.strokeRect(0, 0, size, size); // 칸의 테두리가 이웃 칸과 만나 격자선이 됩니다
    context.fillStyle = "rgb(255 255 255 / 0.24)";
    context.fillRect(size / 2 - 5, size / 2 - 1, 10, 2); // 칸 가운데의 작은 십자 표식
    context.fillRect(size / 2 - 1, size / 2 - 5, 2, 10);
  }
  const texture = new CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.repeat.setScalar((GROUND_RADIUS * 2) / CELL);
  texture.anisotropy = 8; // 비스듬히 누운 바닥에서 격자선이 뭉개지지 않게
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/**
 * 바닥과 걸을 수 있는 영역의 경계 표시. 바닥 색은 낮에 밝고 밤에 어둡습니다(palette.ground를 재질 색으로 곱함).
 * Phase 14b: 연마한 콘크리트 판석(한 장 = 격자 한 칸 2m, 밝은 줄눈). 알베도 8m·노멀 2m·거칠기 5.7m·큰 얼룩(aoMap) 47m를 겹쳐
 * 반복이 눈에 띄지 않게 하고, 거칠기와 얼룩이 환경 반사를 자리마다 다르게 끊습니다(config/surface.ts).
 */
export function World({ palette }: { palette: SkyPalette }) {
  const grid = useMemo(() => createGridTexture(), []);
  useEffect(() => () => grid.dispose(), [grid]);
  const floor = useEnvReflection(HALL_REFLECT.future.gain);
  useSurface(floor, (t, m) => {
    const f = SURFACE.field;
    m.map = tiled(t.fieldAlbedo, uvRepeat(SPAN, f.albedo.period));
    if (t.fieldNormal) {
      m.normalMap = tiled(t.fieldNormal, uvRepeat(SPAN, f.normal.period));
      m.normalScale.setScalar(f.normal.scale);
    }
    m.roughnessMap = tiled(t.fieldRough, uvRepeat(SPAN, f.rough.period));
    m.aoMap = tiled(t.fieldMacro, uvRepeat(SPAN, f.macro.period));
    m.aoMapIntensity = f.macro.intensity;
    m.roughness = f.roughness;
    m.metalness = f.metalness;
  });

  return (
    <group rotation-x={-Math.PI / 2}>
      <mesh>
        <circleGeometry args={[GROUND_RADIUS, 96]} />
        <meshStandardMaterial ref={floor} map={grid} color={palette.ground} roughness={HALL_REFLECT.future.roughness} metalness={HALL_REFLECT.future.metalness} />
      </mesh>
      {/* 보이지 않는 벽이 있는 자리 */}
      <mesh position-z={0.01}>
        <ringGeometry args={[WORLD.radius, WORLD.radius + 0.08, 128]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.3} depthWrite={false} />
      </mesh>
    </group>
  );
}
