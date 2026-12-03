"use client";

// 미래 세계의 지평선(내장 재질만, 포인터 판정에서 빠짐).
// - HorizonHaze: 세계 둘레의 원통 하나(드로 콜 하나). 바닥은 안개 끝에서 안개색이 되고 그 위는 CSS 하늘이라 지평선에 띠가 졌습니다.
//   원통은 안개 끝(최대 195m)보다 멀어 재질의 안개가 늘 다 덮으므로, 색을 따로 맞추지 않아도 그때의 안개색(시각·질문 장면·새벽)과 같고
//   두 렌더러의 안개 계산을 그대로 따릅니다. 알파만 아래(불투명)에서 위(투명)로 옅어지게 그려 바닥이 하늘로 스며듭니다(config/sky의 SKY.haze).
// - DawnSun: 탈출 결말의 새벽에 무너진 탑 너머로 떠오르는 해(원반과 빛무리 판 하나 + 빛줄기 판 하나, 가산 혼합, 안개 끔). 자리는 새벽만의
//   함수(lib/escape의 dawnSun)이고 새벽 전에는 숨깁니다. 빛줄기는 천천히 돌고 동작 줄이기에서는 멈춥니다(config/escape의 ESCAPE.dawn.sun).
// - Skyline: 지평선 둘레(118~230m)의 데이터 기둥과 계단식 탑 실루엣(상자 하나를 InstancedMesh로, 드로 콜 하나). 안개를 켠 단색(그때의 안개색 × tint)이라
//   먼 것은 안개색으로 다 묻혀 하늘 위 실루엣만 남고 가까운 줄이 한 겹 진합니다. 탈출 결말의 새벽에 차례로 땅속으로 내려갑니다(lib/sky의
//   skylineLayout·skylineSink, config/sky의 SKY.skyline). 새벽만의 함수라 되감기·건너뛰기에서 맞습니다.

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  AdditiveBlending,
  BackSide,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CylinderGeometry,
  Float32BufferAttribute,
  type Fog,
  type Group,
  type InstancedMesh,
  Matrix4,
  type Mesh,
  type MeshBasicMaterial,
  PlaneGeometry,
  Quaternion,
  SRGBColorSpace,
  Vector3,
} from "three";
import { ESCAPE } from "@/config/escape";
import { SKY } from "@/config/sky";
import { dawnSun } from "@/lib/escape";
import { skylineLayout, skylineSink } from "@/lib/sky";
import { hash01, smooth } from "@/lib/quat";
import { eraLight } from "./eraSignals";
import { escapeSignals } from "./escapeSignals";
import { NO_RAYCAST } from "./screenLight";

const HAZE = SKY.haze;
const SUN = ESCAPE.dawn.sun;

/** 원통: 땅속 sink에서 height까지, 안쪽 면을 그림 */
const HAZE_GEOMETRY = (() => {
  const span = HAZE.height + HAZE.sink;
  return new CylinderGeometry(HAZE.radius, HAZE.radius, span, 96, 1, true).translate(0, span / 2 - HAZE.sink, 0);
})();

/** 세로 알파 띠(흰색). 원통의 v는 아래 0 → 위 1이고 캔버스의 맨 윗줄이 v 1입니다. */
function hazeTexture(): CanvasTexture {
  const rows = 128;
  const canvas = document.createElement("canvas");
  canvas.width = 4;
  canvas.height = rows;
  const ctx = canvas.getContext("2d")!;
  const span = HAZE.height + HAZE.sink;
  for (let row = 0; row < rows; row++) {
    const y = HAZE.height - ((row + 0.5) / rows) * span;
    const alpha = y <= 0 ? 1 : Math.max(0, 1 - y / HAZE.height) ** HAZE.power;
    ctx.fillStyle = `rgba(255,255,255,${alpha.toFixed(4)})`;
    ctx.fillRect(0, row, 4, 1);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

export function HorizonHaze() {
  const texture = useMemo(() => hazeTexture(), []);
  useEffect(() => () => texture.dispose(), [texture]);
  return (
    <mesh geometry={HAZE_GEOMETRY} renderOrder={-3} frustumCulled={false} raycast={NO_RAYCAST}>
      {/* 안개를 켜 둔 채 그려 색이 늘 그때의 안개색(원통이 안개 끝보다 멀어 다 덮임) */}
      <meshBasicMaterial map={texture} transparent opacity={HAZE.opacity} side={BackSide} depthWrite={false} />
    </mesh>
  );
}

/** 해 원반과 빛무리(판 한 장): 가운데 원반(판 폭의 1/halo)은 불투명, 둘레는 빛무리 색으로 옅어짐 */
function sunTexture(): CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const c = size / 2;
  const disc = 1 / SUN.halo;
  const glow = ctx.createRadialGradient(c, c, 0, c, c, c);
  glow.addColorStop(0, SUN.color);
  glow.addColorStop(disc * 0.92, SUN.color);
  glow.addColorStop(disc * 1.08, hexAlpha(SUN.haloColor, 0.75));
  glow.addColorStop(Math.min(0.98, disc * 2.4), hexAlpha(SUN.haloColor, 0.32));
  glow.addColorStop(1, hexAlpha(SUN.haloColor, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** 빛줄기 한 줄: u(길이) 방향으로 옅어지고 v(폭) 방향 가운데가 진함 */
function rayTexture(): CanvasTexture {
  const w = 128;
  const h = 32;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  const image = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    const across = Math.exp(-(((y + 0.5) / h - 0.5) ** 2) / 0.03);
    for (let x = 0; x < w; x++) {
      const along = (1 - (x + 0.5) / w) ** 1.6;
      const i = (y * w + x) * 4;
      image.data[i] = image.data[i + 1] = image.data[i + 2] = 255;
      image.data[i + 3] = Math.round(255 * across * along);
    }
  }
  ctx.putImageData(image, 0, 0);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function hexAlpha(hex: string, alpha: number): string {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

/** 빛줄기 판들을 한 지오메트리로: 해 가운데에서 바깥으로 뻗는 사각형 count장(각·길이는 번호만의 함수) */
const RAY_GEOMETRY = (() => {
  const { count, length, width } = SUN.rays;
  const start = SUN.size * 0.35;
  const positions: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  for (let k = 0; k < count; k++) {
    const angle = (k / count) * Math.PI * 2 + (hash01(k * 7.13 + 1.7) - 0.5) * 0.5;
    const reach = start + length * (0.6 + 0.4 * hash01(k * 3.31 + 0.4));
    const half = (width / 2) * (0.7 + 0.6 * hash01(k * 5.7 + 2.2));
    const ux = Math.cos(angle);
    const uy = Math.sin(angle);
    const corner = (r: number, side: number) => positions.push(ux * r - uy * side, uy * r + ux * side, 0);
    const base = positions.length / 3;
    corner(start, -half);
    corner(reach, -half);
    corner(reach, half);
    corner(start, half);
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  return geometry;
})();

const SUN_GEOMETRY = new PlaneGeometry(SUN.size * SUN.halo, SUN.size * SUN.halo);

export function DawnSun() {
  const sunMap = useMemo(() => sunTexture(), []);
  const rayMap = useMemo(() => rayTexture(), []);
  useEffect(
    () => () => {
      sunMap.dispose();
      rayMap.dispose();
    },
    [sunMap, rayMap],
  );
  const root = useRef<Group>(null);
  const disc = useRef<Mesh>(null);
  const rays = useRef<Mesh>(null);
  const reduced = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)"), []);

  useFrame(({ clock }) => {
    const group = root.current;
    if (!group) return;
    const sun = dawnSun(eraLight.dawn, escapeSignals.azimuth);
    group.visible = sun.visible;
    if (!sun.visible) return;
    group.position.set(...sun.position);
    // 판이 세계 가운데(같은 높이)를 바라봄: 캐릭터는 반지름 44m 안이라 늘 거의 정면
    group.lookAt(0, sun.position[1], 0);
    if (disc.current) (disc.current.material as MeshBasicMaterial).opacity = smooth(Math.min(1, eraLight.dawn * 2.5));
    if (rays.current) {
      (rays.current.material as MeshBasicMaterial).opacity = SUN.rays.opacity * sun.lift;
      rays.current.rotation.z = reduced.matches ? 0 : clock.elapsedTime * SUN.rays.spin;
    }
  });

  return (
    <group ref={root} visible={false}>
      <mesh ref={disc} geometry={SUN_GEOMETRY} renderOrder={-2} frustumCulled={false} raycast={NO_RAYCAST}>
        <meshBasicMaterial map={sunMap} transparent opacity={0} blending={AdditiveBlending} depthWrite={false} toneMapped={false} fog={false} />
      </mesh>
      <mesh ref={rays} geometry={RAY_GEOMETRY} renderOrder={-2} frustumCulled={false} raycast={NO_RAYCAST}>
        <meshBasicMaterial
          map={rayMap}
          color={SUN.haloColor}
          transparent
          opacity={0}
          blending={AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
          fog={false}
        />
      </mesh>
    </group>
  );
}

const SKYLINE = SKY.skyline;
const BOXES = skylineLayout();
/** 바닥 가운데가 원점인 1m 상자 */
const BOX_GEOMETRY = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
const UP = new Vector3(0, 1, 0);
const boxMatrix = new Matrix4();
const boxPlace = new Vector3();
const boxTurn = new Quaternion();
const boxSize = new Vector3();

export function Skyline() {
  const mesh = useRef<InstancedMesh>(null);
  /** 마지막으로 행렬을 쓴 새벽 값(새벽이 바뀔 때만 다시 씀) */
  const written = useRef(Number.NaN);

  useFrame(({ scene }) => {
    const boxes = mesh.current;
    if (!boxes) return;
    const fog = scene.fog as Fog | null;
    if (fog) (boxes.material as MeshBasicMaterial).color.copy(fog.color).multiplyScalar(SKYLINE.tint);
    const dawn = eraLight.dawn;
    if (dawn === written.current) return;
    written.current = dawn;
    // 다 묻힌 뒤에는 그리지 않음
    boxes.visible = !(dawn >= SKYLINE.sink.span[1]);
    BOXES.forEach((box, i) => {
      const sunk = skylineSink(dawn, box.sinkAt) * box.top;
      boxTurn.setFromAxisAngle(UP, box.yaw);
      boxMatrix.compose(boxPlace.set(box.x, box.base - sunk, box.z), boxTurn, boxSize.set(box.width, box.height, box.depth));
      boxes.setMatrixAt(i, boxMatrix);
    });
    boxes.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh
      ref={mesh}
      args={[BOX_GEOMETRY, undefined, BOXES.length]}
      // 세계 둘레를 다 덮으므로 컬링하지 않음(드로 콜 하나)
      frustumCulled={false}
      raycast={NO_RAYCAST}
      dispose={null}
    >
      {/* 안개를 켠 반투명 단색: 먼 것은 안개색으로 묻히고, 깊이를 쓰지 않아 겹친 기둥은 겹칠수록 짙음(지평선 안개 띠·무늬 뒤에 그려짐) */}
      <meshBasicMaterial transparent opacity={SKYLINE.opacity} depthWrite={false} />
    </instancedMesh>
  );
}
