"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  BackSide,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  type InstancedMesh,
  type MeshBasicMaterial,
  Matrix4,
  Path,
  RepeatWrapping,
  SRGBColorSpace,
  Shape,
  ShapeGeometry,
} from "three";
import { HALL, HALL_LOOK, RAMP } from "@/config/hall";
import { RAMP_OUTER, RAMP_SWEEP, rampEndCollider, rampHeightAt } from "@/lib/hall";
import { eraLight } from "./eraSignals";

// 원작 시기의 공간: 원형 홀 벽(거친 연베이지), 갈색 마름모 타일 바닥, 천장과 정사각 천창, 둥근 조명, 나선 경사로(난간벽 + 나무 손잡이).
// 경사로의 모양은 lib/hall.ts의 높이 함수(rampHeightAt)를 그대로 따라 만들어 걷는 면과 보이는 면이 같습니다.
// 조명이 어두워지는 시기(프롤로그, 2018 ~ 복원)에는 천창과 둥근 조명의 밝기도 eraLight.factor를 따라 줄어듭니다.

/** 경사로를 나누는 칸 수(한 바퀴에 96칸). 칸 하나가 약 0.87m(가운데 줄)입니다. */
const SEGMENTS = Math.round(RAMP.turns * 96);

function noiseTexture(base: string, size: number, speckle: number, seed: number): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, size, size);
    let s = seed;
    const rand = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < size * size * 0.18; i++) {
      const v = rand();
      ctx.fillStyle = v > 0.5 ? `rgb(255 255 255 / ${speckle * rand()})` : `rgb(0 0 0 / ${speckle * rand()})`;
      ctx.fillRect(Math.floor(rand() * size), Math.floor(rand() * size), 1 + Math.floor(rand() * 2), 1 + Math.floor(rand() * 2));
    }
  }
  const texture = new CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** 갈색 마름모 타일: 45° 돌린 정사각형 격자. 한 장이 타일 하나(대각선)입니다. */
function diamondTexture(): CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = HALL_LOOK.floor;
    ctx.fillRect(0, 0, size, size);
    // 타일마다 살짝 다른 밝기
    const tones = ["rgb(255 255 255 / 0.05)", "rgb(0 0 0 / 0.07)"];
    ctx.fillStyle = tones[0];
    ctx.beginPath();
    ctx.moveTo(size / 2, 0);
    ctx.lineTo(size, size / 2);
    ctx.lineTo(size / 2, size);
    ctx.lineTo(0, size / 2);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = HALL_LOOK.floorLine;
    ctx.lineWidth = 5;
    ctx.stroke();
  }
  const texture = new CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.repeat.setScalar((HALL.wallRadius * 2) / HALL_LOOK.tile);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/**
 * 나선을 따라 가는 띠 여러 장을 한 지오메트리로. 띠마다 (sweep, 단면의 점 두 개)를 이어 사각형을 만들고, 띠끼리는 정점을 나누지 않아
 * 모서리가 날카롭게 음영됩니다. section(s)는 그 sweep에서의 단면 점들 [반지름, 높이]의 쌍 목록입니다.
 */
function helixStrips(sections: Array<(h: number) => [[number, number], [number, number]]>, closeEnds: boolean): BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  const point = (sweep: number, r: number, y: number) => {
    const angle = RAMP.startAngle + RAMP.direction * sweep;
    positions.push(Math.sin(angle) * r, y, Math.cos(angle) * r);
  };
  for (const section of sections) {
    const start = positions.length / 3;
    for (let i = 0; i <= SEGMENTS; i++) {
      const sweep = (i / SEGMENTS) * RAMP_SWEEP;
      const [[r0, y0], [r1, y1]] = section(rampHeightAt(sweep));
      point(sweep, r0, y0);
      point(sweep, r1, y1);
    }
    for (let i = 0; i < SEGMENTS; i++) {
      const a = start + i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  if (closeEnds) {
    // 끝 단면(경사로 판의 끝, 15m)
    const end = RAMP_SWEEP;
    const h = rampHeightAt(end);
    const start = positions.length / 3;
    point(end, RAMP.innerRadius, h - RAMP.thickness);
    point(end, RAMP_OUTER, h - RAMP.thickness);
    point(end, RAMP.innerRadius, h);
    point(end, RAMP_OUTER, h);
    indices.push(start, start + 1, start + 2, start + 1, start + 3, start + 2);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function rampGeometry(): BufferGeometry {
  const { innerRadius: ri, parapetThickness: pt, parapetHeight: ph, thickness: t } = RAMP;
  const ro = RAMP_OUTER;
  return helixStrips(
    [
      // 윗면(걷는 면), 아랫면
      (h) => [[ri + pt, h], [ro - pt, h]],
      (h) => [[ro, h - t], [ri, h - t]],
      // 안쪽 난간벽: 탑 쪽 면, 경사로 쪽 면
      (h) => [[ri, h + ph], [ri, h - t]],
      (h) => [[ri + pt, h], [ri + pt, h + ph]],
      // 바깥 난간벽: 벽 쪽 면, 경사로 쪽 면
      (h) => [[ro, h - t], [ro, h + ph]],
      (h) => [[ro - pt, h + ph], [ro - pt, h]],
    ],
    true,
  );
}

/** 난간벽 위의 나무 손잡이: 난간보다 조금 넓은 납작한 띠(윗면과 양옆) */
function railGeometry(): BufferGeometry {
  const { innerRadius: ri, parapetThickness: pt, parapetHeight: ph } = RAMP;
  const ro = RAMP_OUTER;
  const w = 0.03;
  const cap = 0.06;
  const rail = (a: number, b: number) => [
    (h: number): [[number, number], [number, number]] => [[a - w, h + ph + cap], [b + w, h + ph + cap]],
    (h: number): [[number, number], [number, number]] => [[a - w, h + ph], [a - w, h + ph + cap]],
    (h: number): [[number, number], [number, number]] => [[b + w, h + ph + cap], [b + w, h + ph]],
  ];
  return helixStrips([...rail(ri, ri + pt), ...rail(ro - pt, ro)], false);
}

/** 가운데에 정사각 구멍(천창)이 난 둥근 천장. 아래(−y)를 봅니다. */
function ceilingGeometry(): ShapeGeometry {
  const shape = new Shape();
  shape.absarc(0, 0, HALL.wallRadius + HALL.wallThickness, 0, Math.PI * 2, false);
  const half = HALL.skylight / 2;
  const hole = new Path();
  hole.moveTo(-half, -half);
  hole.lineTo(half, -half);
  hole.lineTo(half, half);
  hole.lineTo(-half, half);
  hole.closePath();
  shape.holes.push(hole);
  const geometry = new ShapeGeometry(shape, 64);
  geometry.rotateX(Math.PI / 2);
  return geometry;
}

const LAMP_MATRICES = Array.from({ length: HALL_LOOK.lamps }, (_, i) => {
  const angle = (i / HALL_LOOK.lamps) * Math.PI * 2 + Math.PI / HALL_LOOK.lamps;
  return new Matrix4()
    .makeRotationX(Math.PI / 2)
    .setPosition(Math.sin(angle) * HALL_LOOK.lampRadius, HALL.ceiling - 0.02, Math.cos(angle) * HALL_LOOK.lampRadius);
});

export function Hall() {
  const wallMap = useMemo(() => {
    const texture = noiseTexture(HALL_LOOK.wall, 256, 0.22, 7);
    texture.repeat.set(24, 6);
    return texture;
  }, []);
  const floorMap = useMemo(() => diamondTexture(), []);
  const ramp = useMemo(() => rampGeometry(), []);
  const rail = useMemo(() => railGeometry(), []);
  const ceiling = useMemo(() => ceilingGeometry(), []);
  useEffect(
    () => () => {
      [wallMap, floorMap].forEach((t) => t.dispose());
      [ramp, rail, ceiling].forEach((g) => g.dispose());
    },
    [wallMap, floorMap, ramp, rail, ceiling],
  );
  const lamps = useRef<InstancedMesh>(null);
  const skylight = useRef<MeshBasicMaterial>(null);
  const end = rampEndCollider();

  useEffect(() => {
    const mesh = lamps.current;
    if (!mesh) return;
    LAMP_MATRICES.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.instanceMatrix.needsUpdate = true;
  }, []);

  const lampColor = useMemo(() => new Color(HALL_LOOK.lamp), []);
  const skyColor = useMemo(() => new Color(HALL_LOOK.skylight), []);
  useFrame(() => {
    const k = eraLight.factor;
    const lampMaterial = lamps.current?.material as MeshBasicMaterial | undefined;
    // 둥근 조명은 홀 조명에 따라 켜지고 꺼지고, 천창은 바깥 빛이라 덜 어두워집니다.
    lampMaterial?.color.copy(lampColor).multiplyScalar(Math.max(0.08, k));
    skylight.current?.color.copy(skyColor).multiplyScalar(0.35 + 0.65 * k);
  });

  return (
    <group>
      {/* 바닥 */}
      <mesh rotation-x={-Math.PI / 2} position-y={0.001}>
        <circleGeometry args={[HALL.wallRadius + 0.02, 96]} />
        <meshStandardMaterial map={floorMap} roughness={0.55} metalness={0} />
      </mesh>
      {/* 벽: 안쪽 면만 */}
      <mesh position-y={HALL.ceiling / 2}>
        <cylinderGeometry args={[HALL.wallRadius, HALL.wallRadius, HALL.ceiling, 96, 1, true]} />
        <meshStandardMaterial map={wallMap} roughness={0.95} metalness={0} side={BackSide} />
      </mesh>
      {/* 천장과 천창 */}
      <mesh geometry={ceiling} position-y={HALL.ceiling}>
        <meshStandardMaterial map={wallMap} color="#efe8d8" roughness={0.95} side={DoubleSide} />
      </mesh>
      <mesh rotation-x={Math.PI / 2} position-y={HALL.ceiling + 0.6}>
        <planeGeometry args={[HALL.skylight, HALL.skylight]} />
        <meshBasicMaterial ref={skylight} color={HALL_LOOK.skylight} toneMapped={false} side={DoubleSide} />
      </mesh>
      {/* 천창 둘레의 틀(네 변) */}
      {[0, 1, 2, 3].map((i) => (
        <mesh key={i} rotation-y={(i * Math.PI) / 2} position-y={HALL.ceiling + 0.3}>
          <boxGeometry args={[HALL.skylight + 0.2, 0.6, 0.1]} />
          <meshStandardMaterial color="#cfc6b3" roughness={0.9} />
        </mesh>
      ))}
      {/* 천창의 틀(가운데 십자) */}
      <mesh position-y={HALL.ceiling + 0.55}>
        <boxGeometry args={[HALL.skylight, 0.08, 0.12]} />
        <meshStandardMaterial color={HALL_LOOK.steel} />
      </mesh>
      <mesh position-y={HALL.ceiling + 0.55} rotation-y={Math.PI / 2}>
        <boxGeometry args={[HALL.skylight, 0.08, 0.12]} />
        <meshStandardMaterial color={HALL_LOOK.steel} />
      </mesh>
      {/* 둥근 조명 */}
      <instancedMesh ref={lamps} args={[undefined, undefined, HALL_LOOK.lamps]} frustumCulled={false}>
        <circleGeometry args={[0.42, 24]} />
        <meshBasicMaterial color={HALL_LOOK.lamp} toneMapped={false} side={DoubleSide} />
      </instancedMesh>
      {/* 나선 경사로 */}
      <mesh geometry={ramp}>
        <meshStandardMaterial color={HALL_LOOK.ramp} roughness={0.9} metalness={0} side={DoubleSide} />
      </mesh>
      <mesh geometry={rail}>
        <meshStandardMaterial color={HALL_LOOK.rail} roughness={0.55} metalness={0} side={DoubleSide} />
      </mesh>
      {/* 경사로 끝의 막이 벽 */}
      {end.kind === "box" && (
        <mesh position={[end.x, (end.yMin + end.yMax) / 2, end.z]} rotation-y={end.yaw}>
          <boxGeometry args={[end.halfX * 2, end.yMax - end.yMin, end.halfZ * 2]} />
          <meshStandardMaterial color={HALL_LOOK.ramp} roughness={0.9} />
        </mesh>
      )}
    </group>
  );
}
