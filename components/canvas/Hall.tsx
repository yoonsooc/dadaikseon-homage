"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  BackSide,
  Color,
  DoubleSide,
  type Group,
  type InstancedMesh,
  type MeshBasicMaterial,
  type MeshStandardMaterial,
  Matrix4,
  Path,
  Shape,
  ShapeGeometry,
} from "three";
import { HALL, HALL_LOOK, HALL_REFLECT } from "@/config/hall";
import { SURFACE } from "@/config/surface";
import { uvRepeat } from "@/lib/surface";
import { applyEnvReflection, useEnvReflection } from "./envLight";
import { hallPlaster, hallSurface } from "./hallSurface";
import { tiled, useSurface, type SurfaceTextures } from "./surfaces";
import { eraLight, eraShift, eraWarmup } from "./eraSignals";
import { BREAK_AT, SHELL_HANDOVER } from "./shiftPlan";
import { SkylightShaft } from "./HallLight";

// 원작 시기의 공간: 원형 홀 벽(거친 연베이지), 갈색 마름모 타일 바닥, 천장과 정사각 천창(빛기둥과 먼지는 HallLight.tsx), 둥근 조명. 나선 경사로는 번쩍임까지 서 있어 Ramp.tsx에 따로 있습니다.
// 조명이 어두워지는 시기(프롤로그, 2018 ~ 복원)에는 천창과 둥근 조명의 밝기도 eraLight.factor를 따라 줄어듭니다.
// 미래 전환(eraShift.amount)에서 금이 가기 시작하면 매끈한 벽·천장·조명은 숨고 같은 자리의 조각(Collapse.tsx)이 무너집니다. 조명은 그 전에
// 이미 꺼져 있고(연출 1.8초), 천창 유리와 틀은 충돌(BREAK_AT)까지 남았다가 유리 파편(Collapse)으로 터집니다.

/** 바닥 타일이 미래의 바닥으로 흐려지는 A 구간 */
const FLOOR_FADE = [0.7, 0.86] as const;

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

/** 미장 노멀·거칠기·큰 얼룩을 붙입니다. spanU·spanV는 UV 0~1이 덮는 길이(m, 천장처럼 UV가 미터면 1). 무너지는 조각(Collapse)도 씁니다. */
export function applyPlaster(t: SurfaceTextures, m: MeshStandardMaterial, spanU: number, spanV: number): void {
  const p = SURFACE.plaster;
  if (t.plasterNormal) {
    m.normalMap = tiled(t.plasterNormal, uvRepeat(spanU, p.normal.period), uvRepeat(spanV, p.normal.period));
    m.normalScale.setScalar(p.normal.scale);
  }
  m.roughnessMap = tiled(t.fieldRough, uvRepeat(spanU, p.rough.period), uvRepeat(spanV, p.rough.period));
  m.roughness = p.roughness;
  m.aoMap = tiled(t.fieldMacro, uvRepeat(spanU, p.macro.period), uvRepeat(spanV, p.macro.period));
  m.aoMapIntensity = p.macro.intensity;
}

export function Hall() {
  // 표면: 바닥은 테라초 마름모 타일, 벽·천장은 뿜칠 미장(그림은 캔버스, 굴곡·거칠기·큰 얼룩은 공용 KTX2)
  const wallMap = useMemo(() => hallPlaster("wall"), []);
  const ceilingMap = useMemo(() => hallPlaster("ceiling"), []);
  const floorMap = useMemo(() => {
    const texture = hallSurface("floor");
    texture.repeat.setScalar((HALL.wallRadius * 2) / (HALL_LOOK.tile * SURFACE.hall.tilesPerCanvas));
    return texture;
  }, []);
  const ceiling = useMemo(() => ceilingGeometry(), []);
  useEffect(
    () => () => {
      [wallMap, ceilingMap, floorMap].forEach((t) => t.dispose());
      ceiling.dispose();
    },
    [wallMap, ceilingMap, floorMap, ceiling],
  );
  const wallMaterial = useRef<MeshStandardMaterial>(null);
  const ceilingMaterial = useRef<MeshStandardMaterial>(null);
  const lamps = useRef<InstancedMesh>(null);
  const skylight = useRef<MeshBasicMaterial>(null);
  /** 무너질 때 조각(Collapse)으로 바뀌는 매끈한 벽·천장·조명 */
  const shell = useRef<Group>(null);
  /** 충돌에 파편으로 터지는 천창 유리와 틀 */
  const glass = useRef<Group>(null);
  const floor = useRef<MeshStandardMaterial>(null);
  useSurface(floor, (t, m) => {
    const span = HALL.wallRadius * 2;
    const h = SURFACE.hall;
    if (t.terrazzoNormal) {
      m.normalMap = tiled(t.terrazzoNormal, uvRepeat(span, h.normal.period));
      m.normalScale.setScalar(h.normal.scale);
    }
    m.roughnessMap = tiled(t.fieldRough, uvRepeat(span, h.rough.period));
    m.roughness = h.roughness;
  });
  // 벽(원통, UV u = 둘레 · v = 높이)과 천장(ShapeGeometry, UV = 미터)
  const circumference = 2 * Math.PI * HALL.wallRadius;
  useSurface(wallMaterial, (t, m) => applyPlaster(t, m, circumference, HALL.ceiling));
  useSurface(ceilingMaterial, (t, m) => applyPlaster(t, m, 1, 1));
  /** 천창의 강철 틀(환경맵 반사) */
  const steelA = useEnvReflection(HALL_REFLECT.steel.gain);
  const steelB = useEnvReflection(HALL_REFLECT.steel.gain);

  useEffect(() => {
    const mesh = lamps.current;
    if (!mesh) return;
    LAMP_MATRICES.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.instanceMatrix.needsUpdate = true;
  }, []);

  const lampColor = useMemo(() => new Color(HALL_LOOK.lamp), []);
  const skyColor = useMemo(() => new Color(HALL_LOOK.skylight), []);
  useFrame(({ scene }) => {
    const k = eraLight.factor;
    // 바닥 타일의 반사(환경맵)
    applyEnvReflection(floor.current, scene.environmentIntensity, HALL_REFLECT.floor.gain);
    const lampMaterial = lamps.current?.material as MeshBasicMaterial | undefined;
    // 둥근 조명은 홀 조명에 따라 켜지고 꺼지고, 천창은 바깥 빛이라 덜 어두워집니다. 미래 전환에서 홀 조명이 꺼지면(0.3) 조명은 완전히 꺼진 색
    const out = eraShift.amount > 0 && k <= 0.31;
    lampMaterial?.color.copy(lampColor).multiplyScalar(out ? 0.04 : Math.max(0.08, k));
    skylight.current?.color.copy(skyColor).multiplyScalar(0.35 + 0.65 * k);
    // 미래 전환: 금이 가기 시작하면 매끈한 껍데기 대신 조각(Collapse)이 그 자리에 서고, 바닥 타일은 끝 무렵 미래의 바닥으로 흐려집니다.
    const a = eraShift.amount;
    if (shell.current) shell.current.visible = !eraWarmup.done || a < SHELL_HANDOVER;
    if (glass.current) glass.current.visible = !eraWarmup.done || a < BREAK_AT;
    const fade = floor.current;
    if (fade) {
      const opacity = 1 - Math.min(1, Math.max(0, (a - FLOOR_FADE[0]) / (FLOOR_FADE[1] - FLOOR_FADE[0])));
      fade.opacity = opacity;
      const transparent = opacity < 1;
      if (fade.transparent !== transparent) {
        fade.transparent = transparent;
        fade.depthWrite = !transparent;
        fade.needsUpdate = true;
      }
    }
  });

  return (
    <group>
      {/* 바닥 */}
      <mesh rotation-x={-Math.PI / 2} position-y={0.001}>
        <circleGeometry args={[HALL.wallRadius + 0.02, 96]} />
        <meshStandardMaterial ref={floor} map={floorMap} roughness={HALL_REFLECT.floor.roughness} metalness={HALL_REFLECT.floor.metalness} />
      </mesh>
      <group ref={shell}>
        {/* 벽: 안쪽 면만 */}
        <mesh position-y={HALL.ceiling / 2}>
          <cylinderGeometry args={[HALL.wallRadius, HALL.wallRadius, HALL.ceiling, 96, 1, true]} />
          <meshStandardMaterial ref={wallMaterial} map={wallMap} roughness={0.95} metalness={0} side={BackSide} />
        </mesh>
        {/* 천장과 천창 */}
        <mesh geometry={ceiling} position-y={HALL.ceiling}>
          <meshStandardMaterial ref={ceilingMaterial} map={ceilingMap} color={HALL_LOOK.ceilingTint} roughness={0.95} side={DoubleSide} />
        </mesh>
        {/* 둥근 조명 */}
        <instancedMesh ref={lamps} args={[undefined, undefined, HALL_LOOK.lamps]} frustumCulled={false}>
          <circleGeometry args={[0.42, 24]} />
          <meshBasicMaterial color={HALL_LOOK.lamp} toneMapped={false} side={DoubleSide} />
        </instancedMesh>
      </group>
      <group ref={glass}>
        {/* 천창에서 내려오는 빛기둥과 먼지(유리와 함께 충돌에 사라짐) */}
        <SkylightShaft />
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
          <meshStandardMaterial ref={steelA} color={HALL_LOOK.steel} roughness={HALL_REFLECT.steel.roughness} metalness={HALL_REFLECT.steel.metalness} />
        </mesh>
        <mesh position-y={HALL.ceiling + 0.55} rotation-y={Math.PI / 2}>
          <boxGeometry args={[HALL.skylight, 0.08, 0.12]} />
          <meshStandardMaterial ref={steelB} color={HALL_LOOK.steel} roughness={HALL_REFLECT.steel.roughness} metalness={HALL_REFLECT.steel.metalness} />
        </mesh>
      </group>
    </group>
  );
}
