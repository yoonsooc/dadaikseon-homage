"use client";

import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import { BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute, type Group, type MeshBasicMaterial, type MeshStandardMaterial } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { SHIFT } from "@/config/transition";
import { TOWER } from "@/config/tower";
import { plinthLiftAt } from "@/lib/morph";
import { plinthTop } from "@/lib/tower";
import { TOWER_PLINTH } from "@/lib/tvs";
import { activeWorld } from "./activeWorld";
import { eraLight, eraShift, eraWarmup } from "./eraSignals";
import { MORPH_PLAN } from "./shiftPlan";
import { tiled, useSurface } from "./surfaces";

// 미래 탑 밑의 둥근 계단식 받침(Phase 16a, "미래 타워는 바닥에 너무 딱 붙어 있다").
// 단(lib/tower의 towerPlinth)마다 원기둥 하나를 합친 지오메트리 하나(콘크리트: 14b 표면 질감의 field 맵)와, 단 모서리마다 가는 발광 띠를
// 합친 지오메트리 하나(내장 MeshBasicMaterial)로 드로 콜 둘입니다. 걷기 충돌체는 lib/tower의 towerColliders가 같은 단으로 만듭니다.
//
// 보이기: 미래 세계에서는 늘, 미래 장면(13a) 중에는 변하는 탑의 가장 낮은 밑면 밑에서 따라 올라옴(lib/morph의 plinthLiftAt, A만의 함수).
// 원작 홀 시기에는 숨깁니다. 불러오는 동안에는 셰이더를 미리 만들도록 보이게 둡니다.
// 빛: 띠의 밝기는 장면 조명의 비율(eraLight.factor, 7c에 어두워짐)과 탈출 결말의 새벽(eraLight.dawn)을 따릅니다. 깜빡이지 않습니다.
// SceneRoot에서 EraWorld 뒤에 두어, 그 묶음(Noise의 7c 어둡게 포함)이 이번 프레임의 eraLight를 다 쓴 다음에 읽습니다.

const TOP = plinthTop(TOWER);
const CONFIG = TOWER.plinth;

/** 단마다 원기둥(윗면 + 옆면). UV는 미터 단위(윗면 = 수평 자리, 옆면 = 둘레 · 높이)라 맵의 반복은 tiled 한 번으로 맞춥니다. */
function stepsGeometry(): BufferGeometry {
  const parts = TOWER_PLINTH.map((step, index) => {
    const bottom = index === 0 ? 0 : TOWER_PLINTH[index - 1].yMax;
    const height = step.yMax - bottom;
    const cylinder = new CylinderGeometry(step.radius, step.radius, height, 128, 1, false).toNonIndexed();
    cylinder.translate(0, bottom + height / 2, 0);
    return cylinder;
  });
  const merged = mergeGeometries(parts);
  parts.forEach((part) => part.dispose());
  if (!merged) throw new Error("받침 지오메트리를 합치지 못했습니다");
  const position = merged.getAttribute("position");
  const normal = merged.getAttribute("normal");
  const uv: number[] = [];
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    if (Math.abs(normal.getY(i)) > 0.5) uv.push(x, z);
    else uv.push(Math.atan2(x, z) * Math.hypot(x, z), y);
  }
  merged.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  merged.computeBoundingSphere();
  return merged;
}

/** 단 모서리마다 가는 띠: 윗면 바깥 모서리 바로 아래 옆면에 두른 열린 원통 */
function linesGeometry(): BufferGeometry {
  const { width, height } = CONFIG.light;
  const parts = TOWER_PLINTH.map((step) => {
    const band = new CylinderGeometry(step.radius + width * 0.1, step.radius + width * 0.1, height, 128, 1, true).toNonIndexed();
    band.translate(0, step.yMax - height / 2 - 0.01, 0);
    return band;
  });
  const merged = mergeGeometries(parts);
  parts.forEach((part) => part.dispose());
  if (!merged) throw new Error("받침 빛 띠를 합치지 못했습니다");
  return merged;
}

const LINE = new Color(CONFIG.light.color);

export function Plinth() {
  const group = useRef<Group>(null);
  const stone = useRef<MeshStandardMaterial>(null);
  const line = useRef<MeshBasicMaterial>(null);
  const steps = useMemo(() => stepsGeometry(), []);
  const lines = useMemo(() => linesGeometry(), []);
  useSurface(stone, (t, m) => {
    const s = CONFIG.surface;
    m.map = tiled(t.fieldAlbedo, 1 / s.period);
    if (t.fieldNormal) {
      m.normalMap = tiled(t.fieldNormal, 1 / s.period);
      m.normalScale.setScalar(s.normalScale);
    }
    m.roughnessMap = tiled(t.fieldRough, 1 / s.period);
    m.aoMap = tiled(t.fieldMacro, 1 / (s.period * 4));
    m.aoMapIntensity = 0.6;
  });

  useFrame(() => {
    const root = group.current;
    if (!root) return;
    const { phase } = eraShift.state;
    const a = eraShift.amount;
    const shifting = (phase === "forward" || phase === "reverse") && a > 0 && a < SHIFT.swapAt;
    const future = activeWorld.mode === "future" && !shifting;
    root.visible = !eraWarmup.done || future || shifting;
    // 미래 장면 중에는 바닥 밑에서 올라옴(A만의 함수). 미래 세계에서는 다 올라온 자리
    root.position.y = shifting ? plinthLiftAt(MORPH_PLAN, a, TOP) - TOP : 0;
    const material = line.current;
    if (material) {
      const level = Math.max(Math.min(eraLight.factor, 1.5), eraLight.dawn);
      material.color.copy(LINE).multiplyScalar(CONFIG.light.intensity * level);
    }
  });

  return (
    <group ref={group} visible={false}>
      <mesh geometry={steps} raycast={() => null} receiveShadow>
        <meshStandardMaterial ref={stone} color={CONFIG.surface.color} roughness={CONFIG.surface.roughness} metalness={0} />
      </mesh>
      <mesh geometry={lines} raycast={() => null}>
        <meshBasicMaterial ref={line} color={CONFIG.light.color} toneMapped={false} />
      </mesh>
    </group>
  );
}
