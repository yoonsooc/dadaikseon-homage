"use client";

import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Matrix4, MeshBasicMaterial, Vector3, type InstancedMesh, type Mesh, type Texture } from "three";
import { HALL_LOOK } from "@/config/hall";
import { CRT_SIZES, type CrtSize } from "@/config/originalTower";
import { eraScene, unitAt, type ScreenMode } from "@/lib/eraTower";
import { STATIC_TILE } from "@/lib/look";
import { unitKey, type TowerUnit } from "@/lib/originalTower";
import { useGridStore } from "@/lib/store";
import { ORIGINAL_LAYOUT } from "./activeWorld";
import type { GradientAtlas } from "./gradientAtlas";
import { loadCrtModels, type CrtModels } from "./models";
import { createTowerChannels } from "./towerChannels";

// 원작 탑(TV 1,003대). 크기(5) × 묶음마다 InstancedMesh 하나라 드로 콜은 크기마다 일곱 개입니다:
// 검은 본체, 은색 본체, 화면 유리(꺼진 화면), 채널 셋(시험 신호, 추상 도형, gradient), 지지직.
// TV마다의 모습(본체 색, 화면 상태)은 lib/eraTower의 unitAt이 진행률로 정하고, 묶음마다 보일 TV의 행렬만 앞에서부터 채워
// InstancedMesh.count를 그 수로 줄입니다(크기 0 행렬로 비워 두면 보이지 않는 칸도 정점 계산을 해서 삼각형이 두 배가 됨).
// 채널은 대각선 줄로 미리 나눠 두었고(lib/originalTower), 같은 채널의 TV는 같은 텍스처를 씁니다(TV마다 DOM은 없음).
// 터치 기기(또는 `?lod=1`)는 LOD1 지오메트리(삼각형 약 30%)를 씁니다.

/** 켜진 화면 판은 유리 판보다 1.5mm 앞에 둡니다(같은 지오메트리, z 싸움 방지). */
const SCREEN_LIFT = 0.0015;

function unitMatrix(unit: TowerUnit, lift = 0): Matrix4 {
  const front = new Vector3(...unit.front);
  const up = new Vector3(...unit.up);
  const right = new Vector3().crossVectors(up, front);
  const origin = new Vector3(...unit.origin).addScaledVector(front, lift);
  return new Matrix4().makeBasis(right, up, front).setPosition(origin);
}

interface SizeBatch {
  size: CrtSize;
  units: TowerUnit[];
  body: Matrix4[];
  screen: Matrix4[];
  /** 시기 판정에 쓰는 TV마다의 값(lib/originalTower의 unitKey) */
  keys: ReturnType<typeof unitKey>[];
  /** 채널별로 묶음 안의 칸 번호 → 그 크기 안의 TV 순서 */
  channels: [number[], number[], number[]];
}

function buildBatches(): SizeBatch[] {
  return CRT_SIZES.map((size) => {
    const units = ORIGINAL_LAYOUT.units.filter((u) => u.size === size);
    const channels: [number[], number[], number[]] = [[], [], []];
    units.forEach((u, i) => channels[u.channel].push(i));
    return {
      size,
      units,
      body: units.map((u) => unitMatrix(u)),
      screen: units.map((u) => unitMatrix(u, SCREEN_LIFT)),
      keys: units.map((u) => unitKey(u, ORIGINAL_LAYOUT)),
      channels,
    };
  });
}

interface BatchRefs {
  black: InstancedMesh | null;
  silver: InstancedMesh | null;
  channel: [InstancedMesh | null, InstancedMesh | null, InstancedMesh | null];
  noise: InstancedMesh | null;
}


function TowerStructure({ bulb }: { bulb: RefObject<Mesh | null> }) {
  // 단 사이의 철골 틀과 단 안쪽의 어두운 심(모니터 뒤 틈이 비어 보이지 않게), 기단의 받침, 수직봉, 빨간 전구.
  const { base, tiers, pole } = ORIGINAL_LAYOUT;
  const cores = useMemo(() => {
    const list: Array<{ radius: number; bottom: number; top: number }> = [];
    let below = 0;
    for (const tier of tiers) {
      list.push({ radius: Math.max(0.12, tier.radius * 0.72), bottom: below, top: tier.top });
      below = tier.top;
    }
    return list;
  }, [tiers]);
  return (
    <group>
      {/* 기단 받침: 누운 TV 고리 아래의 낮은 원판들 */}
      <mesh position-y={0.06}>
        <cylinderGeometry args={[base.radius + 0.04, base.radius + 0.08, 0.12, 64]} />
        <meshStandardMaterial color={HALL_LOOK.steel} roughness={0.7} metalness={0.3} />
      </mesh>
      {[0, 1, 2].map((i) => (
        <mesh key={i} position-y={0.12 + 0.05 + i * 0.1}>
          <cylinderGeometry args={[base.radius - 0.28 * (i + 1) + 0.14, base.radius - 0.28 * (i + 1) + 0.14, 0.1 + 0.001, 64]} />
          <meshStandardMaterial color={HALL_LOOK.steel} roughness={0.7} metalness={0.3} />
        </mesh>
      ))}
      {cores.map((core, i) => (
        <mesh key={i} position-y={(core.bottom + core.top) / 2}>
          <cylinderGeometry args={[core.radius, core.radius, core.top - core.bottom, 24]} />
          <meshStandardMaterial color="#141518" roughness={0.6} metalness={0.4} />
        </mesh>
      ))}
      <mesh position-y={(pole.bottom + pole.top) / 2}>
        <cylinderGeometry args={[pole.radius, pole.radius, pole.top - pole.bottom, 12]} />
        <meshStandardMaterial color={HALL_LOOK.steel} roughness={0.5} metalness={0.6} />
      </mesh>
      <mesh ref={bulb} position-y={ORIGINAL_LAYOUT.bulb.y}>
        <sphereGeometry args={[ORIGINAL_LAYOUT.bulb.radius, 20, 14]} />
        <meshBasicMaterial color="#3a0b0b" toneMapped={false} />
      </mesh>
    </group>
  );
}

const BULB_ON = "#ff2a1f";
const BULB_OFF = "#3a0b0b";

export function OriginalTower({ atlas }: { atlas: GradientAtlas }) {
  const gl = useThree((state) => state.gl);
  const [models, setModels] = useState<CrtModels | null>(null);
  const batches = useMemo(() => buildBatches(), []);
  const refs = useRef<BatchRefs[]>(batches.map(() => ({ black: null, silver: null, channel: [null, null, null], noise: null })));
  const bulb = useRef<Mesh>(null);
  const channels = useMemo(() => createTowerChannels(), []);
  /** 마지막으로 반영한 진행률. 바뀔 때만 행렬을 다시 씁니다. */
  const applied = useRef<number | null>(null);
  const [lod] = useState<0 | 1>(() => {
    const query = new URLSearchParams(window.location.search).get("lod");
    if (query === "0" || query === "1") return Number(query) as 0 | 1;
    return window.matchMedia("(pointer: coarse)").matches ? 1 : 0;
  });

  useEffect(() => {
    let alive = true;
    loadCrtModels(gl)
      .then((loaded) => {
        if (alive) setModels(loaded);
      })
      .catch((error: unknown) => console.error("[tower] CRT 모델을 불러오지 못했습니다", error))
      .finally(() => useGridStore.getState().markBoot("models"));
    return () => {
      alive = false;
    };
  }, [gl]);
  useEffect(() => () => channels.dispose(), [channels]);

  const gradientMap = useMemo<Texture | null>(() => {
    const id = atlas.tileIds.find((tile) => tile !== STATIC_TILE);
    return (id && atlas.texture(id)) || null;
  }, [atlas]);
  const noiseMap = useMemo<Texture | null>(() => atlas.texture(STATIC_TILE) ?? null, [atlas]);
  const screenMaterials = useMemo(() => {
    const make = (map: Texture | null) => new MeshBasicMaterial({ map, toneMapped: false });
    return {
      channel: [make(channels.signal), make(channels.shapes), make(gradientMap)] as const,
      noise: make(noiseMap),
    };
  }, [channels, gradientMap, noiseMap]);
  useEffect(
    () => () => {
      screenMaterials.channel.forEach((m) => m.dispose());
      screenMaterials.noise.dispose();
    },
    [screenMaterials],
  );

  useFrame(() => {
    const progress = useGridStore.getState().era.progress;
    const scene = eraScene(progress);
    if (scene.world !== "hall") return;
    channels.update(performance.now());
    const bulbMaterial = bulb.current?.material as MeshBasicMaterial | undefined;
    bulbMaterial?.color.set(scene.bulb ? BULB_ON : BULB_OFF);
    if (!models || applied.current === progress) return;
    applied.current = progress;
    batches.forEach((batch, b) => {
      const mesh = refs.current[b];
      let black = 0;
      let silver = 0;
      let noise = 0;
      const lit = [0, 0, 0];
      batch.units.forEach((unit, i) => {
        const state = unitAt(progress, batch.keys[i]);
        if (state.silver) mesh.silver?.setMatrixAt(silver++, batch.body[i]);
        else mesh.black?.setMatrixAt(black++, batch.body[i]);
        const screen: ScreenMode = state.screen;
        if (screen === "static") mesh.noise?.setMatrixAt(noise++, batch.screen[i]);
        else if (screen === "on") mesh.channel[unit.channel]?.setMatrixAt(lit[unit.channel]++, batch.screen[i]);
      });
      const counts: Array<[InstancedMesh | null, number]> = [
        [mesh.black, black],
        [mesh.silver, silver],
        [mesh.noise, noise],
        ...mesh.channel.map((m, c): [InstancedMesh | null, number] => [m, lit[c]]),
      ];
      for (const [target, count] of counts) {
        if (!target) continue;
        target.count = count;
        target.visible = count > 0;
        target.instanceMatrix.needsUpdate = true;
      }
    });
  });

  if (!models) return <TowerStructure bulb={bulb} />;

  return (
    <group>
      <TowerStructure bulb={bulb} />
      {batches.map((batch, b) => {
        const model = models[batch.size];
        const body = model.body[lod];
        const screen = model.screen[lod];
        const n = batch.units.length;
        const ref = refs.current[b];
        return (
          <group key={batch.size}>
            <instancedMesh ref={(m) => void (ref.black = m)} args={[body, model.black, n]} frustumCulled={false} />
            <instancedMesh ref={(m) => void (ref.silver = m)} args={[body, model.silver, n]} frustumCulled={false} />
            <Glass geometry={screen} material={model.glass} matrices={batch.body} />
            {batch.channels.map((members, c) =>
              members.length === 0 ? null : (
                <instancedMesh
                  key={c}
                  ref={(m) => void (ref.channel[c] = m)}
                  args={[screen, screenMaterials.channel[c], members.length]}
                  frustumCulled={false}
                />
              ),
            )}
            <instancedMesh ref={(m) => void (ref.noise = m)} args={[screen, screenMaterials.noise, n]} frustumCulled={false} />
          </group>
        );
      })}
    </group>
  );
}

/** 화면 유리(모델의 Screen 재질). 늘 모든 TV에 그려 두고, 켜진 화면은 그 앞에 얹습니다. */
function Glass({ geometry, material, matrices }: { geometry: InstancedMesh["geometry"]; material: InstancedMesh["material"]; matrices: Matrix4[] }) {
  const mesh = useRef<InstancedMesh>(null);
  useEffect(() => {
    const target = mesh.current;
    if (!target) return;
    matrices.forEach((matrix, i) => target.setMatrixAt(i, matrix));
    target.instanceMatrix.needsUpdate = true;
  }, [matrices]);
  return <instancedMesh ref={mesh} args={[geometry, material, matrices.length]} frustumCulled={false} />;
}
