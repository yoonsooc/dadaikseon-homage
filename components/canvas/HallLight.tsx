"use client";

// 원작 홀 천창의 빛기둥과 먼지(내장 재질만, 포인터 판정에서 빠짐). Hall의 천창 유리 묶음 안에 붙어 유리와 함께 무너짐의 충돌(BREAK_AT)에 사라집니다.
// - 빛기둥: 천창에서 비스듬히 내려와 바닥에 닿는 상자의 옆면 넷 + 안쪽 빛살 판 몇 장 + 바닥의 빛 자리를 한 지오메트리로(가산, 드로 콜 하나).
//   위가 밝고 아래로 스러지며 판의 가로 가장자리도 스러져, 상자의 모서리가 선으로 보이지 않습니다.
// - 먼지: 빛기둥 안을 맴돌며 천천히 가라앉는 작은 원판(InstancedMesh 하나, 판은 늘 카메라를 봄, 인스턴스 색으로 반짝임).
//   자리는 시각만의 함수(lib/hall의 dustAt)이고 동작 줄이기에서는 멈춥니다.
// 모양(스러짐)은 텍스처 없이 정점 색으로 냅니다. WebGPU 렌더러는 선형 공간에서 섞어 옅은 가산 빛이 WebGL2보다 훨씬 옅으므로 색에 webgpuGain을 곱합니다.
// 세기는 천창 유리처럼 홀 조명(eraLight.factor)을 따라 줄어듭니다(config/hall의 HALL_SHAFT).

import { useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  AdditiveBlending,
  BufferGeometry,
  CircleGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  type InstancedMesh,
  Matrix4,
  type Mesh,
  type MeshBasicMaterial,
  type Object3D,
  Vector3,
} from "three";
import { HALL, HALL_SHAFT } from "@/config/hall";
import { dustAt, dustMotes, shaftPoint } from "@/lib/hall";
import { hash01 } from "@/lib/quat";
import { eraLight } from "./eraSignals";
import { NO_RAYCAST } from "./screenLight";

const DUST = HALL_SHAFT.dust;
const MOTES = dustMotes();

/** 가로 몫(0~1)의 종 모양: 가운데 1, 가장자리 0 */
const bell = (t: number) => Math.sin(Math.PI * t) ** 1.5;
/** 옆면의 세로 스러짐: 천창(s 0) 1 → 바닥(s 1) fade */
const fadeDown = (s: number) => HALL_SHAFT.fade + (1 - HALL_SHAFT.fade) * (1 - s) ** 1.3;
/** 밝기 → 정점 색. 2.2제곱은 처음 sRGB 그림으로 맞춘 밝기(색 → 선형)를 그대로 두려는 것 */
const level = (value: number) => value ** 2.2;
/** 판 하나를 나누는 칸: 가로(종 모양)와 세로(스러짐) */
const ACROSS = [0, 0.15, 0.32, 0.5, 0.68, 0.85, 1];
const DOWN = [0, 0.1, 0.25, 0.45, 0.7, 1];

/** 옆면 넷(u·v 몫으로 둘레를 돎), 안쪽 빛살 판, 바닥의 빛 자리. 판마다 격자로 나눠 정점 색(세기)을 줌. */
const SHAFT_GEOMETRY = (() => {
  const positions: number[] = [];
  const colors: number[] = [];
  const index: number[] = [];
  /** 격자 판: point(i, j)가 자리, glow(i, j)가 세기 */
  const grid = (columns: number[], rows: number[], point: (a: number, b: number) => [number, number, number], glow: (a: number, b: number) => number) => {
    const base = positions.length / 3;
    for (const b of rows) {
      for (const a of columns) {
        positions.push(...point(a, b));
        const c = level(glow(a, b));
        colors.push(c, c, c);
      }
    }
    const w = columns.length;
    for (let j = 0; j < rows.length - 1; j++) {
      for (let i = 0; i < w - 1; i++) {
        const k = base + j * w + i;
        index.push(k, k + 1, k + w + 1, k, k + w + 1, k + w);
      }
    }
  };
  /** 위에서 아래로 내려가는 판: 천창 단면의 a(가로 몫)에서 b까지 */
  const sheet = (from: [number, number], to: [number, number], gain: number) =>
    grid(
      ACROSS,
      DOWN,
      (t, s) => shaftPoint(s, from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t),
      (t, s) => gain * bell(t) * fadeDown(s),
    );
  const corners: [number, number][] = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  corners.forEach((corner, k) => sheet(corner, corners[(k + 1) % 4], 1));
  // 안쪽 빛살: 빛기둥 안 한 점을 지나는 좁은 판(각·폭·자리는 번호만의 함수)
  const half = HALL.skylight / 2;
  for (let k = 0; k < HALL_SHAFT.streaks.count; k++) {
    const [w0, w1] = HALL_SHAFT.streaks.width;
    const width = (w0 + (w1 - w0) * hash01(k * 3.7 + 11)) / half / 2;
    const angle = hash01(k * 5.3 + 2) * Math.PI;
    const cu = (hash01(k * 7.1 + 5) - 0.5) * 1.2;
    const cv = (hash01(k * 9.7 + 3) - 0.5) * 1.2;
    const du = Math.cos(angle) * width;
    const dv = Math.sin(angle) * width;
    sheet([cu - du, cv - dv], [cu + du, cv + dv], HALL_SHAFT.streaks.gain * (0.6 + 0.4 * hash01(k * 2.9 + 7)));
  }
  // 바닥의 빛 자리: 빛기둥이 바닥에 닿는 정사각형(가로·세로 모두 종 모양). 바닥 타일 바로 위.
  const { scale, lift, gain } = HALL_SHAFT.floor;
  grid(
    ACROSS,
    ACROSS,
    (a, b) => {
      const [x, , z] = shaftPoint(1, (a * 2 - 1) * scale, (b * 2 - 1) * scale);
      return [x, lift, z];
    },
    (a, b) => gain * bell(a) * bell(b),
  );
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  geometry.setIndex(index);
  return geometry;
})();

/** 먼지 한 알: 가운데(정점 색 1)에서 둘레(0)로 스러지는 원판 */
const DUST_GEOMETRY = (() => {
  const geometry = new CircleGeometry(0.5, 10);
  const count = geometry.attributes.position.count;
  // CircleGeometry의 첫 정점이 가운데
  const colors = Array.from({ length: count * 3 }, (_, i) => (i < 3 ? 1 : 0));
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  return geometry;
})();

/** 조상까지 모두 보이는지(원작 홀이 숨은 미래 시기에는 먼지를 다시 쓰지 않음) */
function shown(object: Object3D | null): boolean {
  for (let o = object; o; o = o.parent) if (!o.visible) return false;
  return true;
}

const matrix = new Matrix4();
const place = new Vector3();
const size = new Vector3();
const tint = new Color();

export function SkylightShaft() {
  const shaft = useRef<Mesh>(null);
  const dust = useRef<InstancedMesh>(null);
  const reduced = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)"), []);
  const gl = useThree((state) => state.gl);
  /** 렌더러에 따른 색(WebGPU 렌더러면 webgpuGain배) */
  const base = useMemo(() => {
    const gain = "isWebGPURenderer" in gl && gl.isWebGPURenderer === true ? HALL_SHAFT.webgpuGain : 1;
    return new Color(HALL_SHAFT.color).multiplyScalar(gain);
  }, [gl]);
  // 인스턴스 색을 첫 그리기 전에 붙여 둡니다(WebGPU는 재질을 처음 만들 때 인스턴스 색이 있는지를 봄)
  useLayoutEffect(() => {
    const motes = dust.current;
    if (!motes) return;
    MOTES.forEach((_, i) => motes.setColorAt(i, tint.setRGB(0, 0, 0)));
    if (motes.instanceColor) motes.instanceColor.needsUpdate = true;
  }, []);

  useFrame(({ camera, clock }) => {
    const beam = shaft.current;
    const motes = dust.current;
    if (!beam || !motes || !shown(beam)) return;
    const light = 0.35 + 0.65 * eraLight.factor;
    const material = beam.material as MeshBasicMaterial;
    material.opacity = HALL_SHAFT.opacity * light;
    material.color.copy(base);
    const t = reduced.matches ? 0 : clock.elapsedTime;
    MOTES.forEach((mote, i) => {
      const { s, u, v, glow } = dustAt(mote, t);
      place.set(...shaftPoint(s, u, v));
      matrix.compose(place, camera.quaternion, size.set(mote.size, mote.size, 1));
      motes.setMatrixAt(i, matrix);
      motes.setColorAt(i, tint.copy(base).multiplyScalar(glow * light * DUST.opacity));
    });
    motes.instanceMatrix.needsUpdate = true;
    if (motes.instanceColor) motes.instanceColor.needsUpdate = true;
  });

  return (
    <group>
      <mesh ref={shaft} geometry={SHAFT_GEOMETRY} renderOrder={4} frustumCulled={false} raycast={NO_RAYCAST}>
        <meshBasicMaterial
          color={HALL_SHAFT.color}
          vertexColors
          transparent
          opacity={HALL_SHAFT.opacity}
          blending={AdditiveBlending}
          depthWrite={false}
          side={DoubleSide}
          toneMapped={false}
          fog={false}
        />
      </mesh>
      <instancedMesh
        ref={dust}
        args={[DUST_GEOMETRY, undefined, MOTES.length]}
        renderOrder={5}
        frustumCulled={false}
        raycast={NO_RAYCAST}
        dispose={null}
      >
        <meshBasicMaterial vertexColors transparent blending={AdditiveBlending} depthWrite={false} toneMapped={false} fog={false} />
      </instancedMesh>
    </group>
  );
}
