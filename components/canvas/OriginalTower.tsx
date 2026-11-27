"use client";

import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Matrix4, MeshBasicMaterial, Quaternion, Vector3, type InstancedMesh, type Mesh, type Texture } from "three";
import { HALL_LOOK } from "@/config/hall";
import { CRT_SIZES, type CrtSize, type LcdSize } from "@/config/originalTower";
import { RESTORE_PHYSICS } from "@/config/restoration";
import { eraScene, unitAt, type UnitKey } from "@/lib/eraTower";
import { STATIC_TILE } from "@/lib/look";
import { unitKey, type TowerUnit } from "@/lib/originalTower";
import { isLcdUnit, lcdSwap, restoreAt, type Pose } from "@/lib/restoration";
import { useGridStore } from "@/lib/store";
import { ORIGINAL_LAYOUT } from "./activeWorld";
import type { GradientAtlas } from "./gradientAtlas";
import { loadAntennaModel, loadCrtModels, loadLcdModels, loadPanelModels, type CrtModels, type LcdModels } from "./models";
import { loadSurfaceTextures } from "./surfaces";
import { createInspectTexture } from "./restoreTextures";
import { REMOVED, REMOVED_SLOT, RESTORE_KEYS, removedDisplay, restorePhysics } from "./restorePlan";
import { createTowerChannels } from "./towerChannels";

// 원작 탑(TV 1,003대). 크기(5) × 묶음마다 InstancedMesh 하나입니다:
// 검은 본체, 은색 본체, 화면 유리(꺼진 화면), 채널 셋(시험 신호, 추상 도형, gradient), 지지직, 점검 화면(5c).
// 10·6인치는 LCD 묶음(본체, 유리, 채널 셋, 점검 화면)이 더 있어 5c에 LCD로 바뀐 위쪽 266대를 그 뒤로(5d, 6, 미래 전환의 첫 모습) 그립니다.
// 5c에 떼어 낸 TV는 제자리를 벗어난 동안 크기마다의 "옮기는" 묶음(은색 본체 + 유리)으로 그리고, 자세는 물리(RestorePhysics) 또는
// 계산식(lib/restoration의 removedPose)입니다(restorePlan의 removedDisplay).
// TV마다의 모습(본체 색, 화면 상태, LCD)은 lib/eraTower의 unitAt이 진행률로 정하고, 묶음마다 보일 TV의 행렬만 앞에서부터 채워
// InstancedMesh.count를 그 수로 줄입니다(크기 0 행렬로 비워 두면 보이지 않는 칸도 정점 계산을 해서 삼각형이 두 배가 됨).
// 보이는 수가 0인 묶음은 그리지 않으므로, 시기마다 실제 드로 콜은 그때 쓰는 묶음만큼입니다.
// 채널은 대각선 줄로 미리 나눠 두었고(lib/originalTower), 같은 채널의 TV는 같은 텍스처를 씁니다(TV마다 DOM은 없음).
// 터치 기기(또는 `?lod=1`)는 LOD1 지오메트리(삼각형 약 30%)를 씁니다(LCD는 LOD가 하나).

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
  /** 시기 판정에 쓰는 TV마다의 값(lib/originalTower의 unitKey + 복원 시각) */
  keys: UnitKey[];
  /** 정면 방향(LCD 교체 때 앞으로 밀어 냄) */
  fronts: Vector3[];
  /** 떼어 낼 TV면 REMOVED 안의 번호, 아니면 -1 */
  removed: number[];
  /** 채널별 TV 수(CRT 묶음과 LCD 묶음의 크기) */
  channelCount: [number, number, number];
  lcdCount: number;
  lcdChannelCount: [number, number, number];
  moverCount: number;
}

function buildBatches(): SizeBatch[] {
  return CRT_SIZES.map((size) => {
    const units = ORIGINAL_LAYOUT.units.filter((u) => u.size === size);
    const channelCount: [number, number, number] = [0, 0, 0];
    const lcdChannelCount: [number, number, number] = [0, 0, 0];
    units.forEach((u) => {
      channelCount[u.channel] += 1;
      if (isLcdUnit(u)) lcdChannelCount[u.channel] += 1;
    });
    return {
      size,
      units,
      body: units.map((u) => unitMatrix(u)),
      screen: units.map((u) => unitMatrix(u, SCREEN_LIFT)),
      keys: units.map((u) => ({ ...unitKey(u, ORIGINAL_LAYOUT), restore: RESTORE_KEYS[u.index] })),
      fronts: units.map((u) => new Vector3(...u.front)),
      removed: units.map((u) => REMOVED_SLOT.get(u.index) ?? -1),
      channelCount,
      lcdCount: units.filter(isLcdUnit).length,
      lcdChannelCount,
      moverCount: REMOVED.filter((item) => item.size === size).length,
    };
  });
}

type Triple = [InstancedMesh | null, InstancedMesh | null, InstancedMesh | null];

interface BatchRefs {
  black: InstancedMesh | null;
  silver: InstancedMesh | null;
  glass: InstancedMesh | null;
  channel: Triple;
  noise: InstancedMesh | null;
  inspect: InstancedMesh | null;
  lcdBody: InstancedMesh | null;
  lcdGlass: InstancedMesh | null;
  lcdChannel: Triple;
  lcdInspect: InstancedMesh | null;
  moverBody: InstancedMesh | null;
  moverGlass: InstancedMesh | null;
}

const emptyRefs = (): BatchRefs => ({
  black: null,
  silver: null,
  glass: null,
  channel: [null, null, null],
  noise: null,
  inspect: null,
  lcdBody: null,
  lcdGlass: null,
  lcdChannel: [null, null, null],
  lcdInspect: null,
  moverBody: null,
  moverGlass: null,
});

function allMeshes(ref: BatchRefs): Array<InstancedMesh | null> {
  return [ref.black, ref.silver, ref.glass, ...ref.channel, ref.noise, ref.inspect, ref.lcdBody, ref.lcdGlass, ...ref.lcdChannel, ref.lcdInspect, ref.moverBody, ref.moverGlass];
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

const shifted = new Matrix4();
const shiftedScreen = new Matrix4();
const poseMatrix = new Matrix4();
const poseQuat = new Quaternion();
const poseOrigin = new Vector3();
const unitScale = new Vector3(1, 1, 1);
const front = new Vector3();

function matrixFromPose(pose: Pose, lift: number, target: Matrix4): Matrix4 {
  poseQuat.set(pose.quat[0], pose.quat[1], pose.quat[2], pose.quat[3]);
  front.set(0, 0, 1).applyQuaternion(poseQuat);
  poseOrigin.set(pose.origin[0], pose.origin[1], pose.origin[2]).addScaledVector(front, lift);
  return target.compose(poseOrigin, poseQuat, unitScale);
}

interface TowerModels {
  crt: CrtModels;
  lcd: LcdModels | null;
}

export function OriginalTower({ atlas }: { atlas: GradientAtlas }) {
  const gl = useThree((state) => state.gl);
  const [models, setModels] = useState<TowerModels | null>(null);
  const batches = useMemo(() => buildBatches(), []);
  const refs = useRef<BatchRefs[]>(batches.map(() => emptyRefs()));
  const bulb = useRef<Mesh>(null);
  const channels = useMemo(() => createTowerChannels(), []);
  /** 마지막으로 반영한 진행률. 바뀔 때만 행렬을 다시 씁니다(떼어 낸 TV가 물리로 움직이는 동안은 매 프레임). */
  const applied = useRef<number | null>(null);
  const [lod] = useState<0 | 1>(() => {
    const query = new URLSearchParams(window.location.search).get("lod");
    if (query === "0" || query === "1") return Number(query) as 0 | 1;
    return window.matchMedia("(pointer: coarse)").matches ? 1 : 0;
  });

  useEffect(() => {
    let alive = true;
    // LCD는 없어도 탑은 그립니다(그때 위쪽 266대는 브라운관 그대로).
    // 미래 탑의 2026 화면·안테나(Phase 13d, 합쳐 약 0.6MB)도 이 단계에서 받아 둡니다. 불러오기 화면 뒤의 셰이더 미리 만들기(compileAsync)가
    // 그 재질까지 덮게 하려는 것이고, 못 받아도 탑은 옛 섀시·원뿔로 그립니다(받은 결과는 panelBodies·Antenna가 같은 약속에서 씀).
    const extras = Promise.all([
      loadPanelModels(gl).catch((error: unknown) => console.error("[tower] 2026 화면 모델을 불러오지 못했습니다", error)),
      loadAntennaModel(gl).catch((error: unknown) => console.error("[tower] 안테나 모델을 불러오지 못했습니다", error)),
      // 바닥·경사로·벽·밟는 상자의 표면 텍스처(Phase 14b, 약 0.9MB, 휴대폰 약 0.2MB)도 같은 단계에서: 미리 만들기가 그 재질까지 덮게
      loadSurfaceTextures(gl),
    ]);
    Promise.all([loadCrtModels(gl), loadLcdModels(gl).catch((error: unknown) => (console.error("[tower] LCD 모델을 불러오지 못했습니다", error), null)), extras])
      .then(([crt, lcd]) => {
        if (alive) setModels({ crt, lcd });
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
  const inspectMap = useMemo(() => createInspectTexture(), []);
  const screenMaterials = useMemo(() => {
    const make = (map: Texture | null) => new MeshBasicMaterial({ map, toneMapped: false });
    return {
      channel: [make(channels.signal), make(channels.shapes), make(gradientMap)] as const,
      noise: make(noiseMap),
      inspect: make(inspectMap),
    };
  }, [channels, gradientMap, noiseMap, inspectMap]);
  useEffect(
    () => () => {
      screenMaterials.channel.forEach((m) => m.dispose());
      screenMaterials.noise.dispose();
      screenMaterials.inspect.dispose();
      inspectMap?.dispose();
    },
    [screenMaterials, inspectMap],
  );

  useFrame(() => {
    const store = useGridStore.getState();
    const progress = store.era.progress;
    const scene = eraScene(progress);
    if (scene.world !== "hall") return;
    channels.update(performance.now());
    const bulbMaterial = bulb.current?.material as MeshBasicMaterial | undefined;
    bulbMaterial?.color.set(scene.bulb ? BULB_ON : BULB_OFF);
    if (!models) return;
    // 켜진 화면의 밝기: 5d 시험 가동은 어둡고 6 재점등에서 끝까지 밝아짐(lib/eraTower의 screenLevel). 채널 재질은 모든 묶음이 나눠 쓰므로
    // 메시에서 꺼내 색(지도 곱)만 바꿉니다.
    for (const ref of refs.current) {
      for (const mesh of [...ref.channel, ...ref.lcdChannel]) (mesh?.material as MeshBasicMaterial | undefined)?.color.setScalar(scene.screenLevel);
    }

    // 불러오는 동안(첫 프레임 단계 전)은 모든 묶음을 한 대씩 보이게 둬 그 재질의 셰이더가 불러오기 화면 뒤에서 만들어지게 합니다
    // (점검 화면·LCD처럼 처음 몇 시기에는 쓰지 않는 묶음도).
    if (store.boot.marks.frame === undefined) {
      for (const ref of refs.current) {
        for (const mesh of allMeshes(ref)) {
          if (!mesh) continue;
          mesh.count = Math.min(1, mesh.instanceMatrix.count);
          mesh.visible = true;
        }
      }
      applied.current = null;
      return;
    }

    const now = performance.now();
    // 떼어 낸 TV가 물리로 움직이거나 물리 자세에서 계산식 자세로 섞이는 동안은 진행률이 그대로여도 다시 씁니다.
    const moving = restorePhysics.live.some((v) => v === 1) || Array.from(restorePhysics.since).some((t) => now - t < RESTORE_PHYSICS.blendSeconds * 1000 + 50);
    if (applied.current === progress && !moving) return;
    applied.current = progress;
    const repair = restoreAt(progress).repair;
    const lcdReady = models.lcd !== null;

    batches.forEach((batch, b) => {
      const mesh = refs.current[b];
      let black = 0;
      let silver = 0;
      let glass = 0;
      let noise = 0;
      let inspect = 0;
      let lcdBody = 0;
      let lcdInspect = 0;
      let movers = 0;
      const lit = [0, 0, 0];
      const lcdLit = [0, 0, 0];
      batch.units.forEach((unit, i) => {
        // 떼어 낸 TV: 제자리를 벗어난 동안은 옮기는 묶음(화면 꺼짐)
        const k = batch.removed[i];
        if (k >= 0) {
          const display = removedDisplay(k, repair, now);
          if (!display.inSlot) {
            mesh.moverBody?.setMatrixAt(movers, matrixFromPose(display.pose, 0, poseMatrix));
            mesh.moverGlass?.setMatrixAt(movers, poseMatrix);
            movers++;
            return;
          }
        }
        const key = batch.keys[i];
        const state = unitAt(progress, key);
        let body = batch.body[i];
        let screen = batch.screen[i];
        // LCD 교체 중: 브라운관이 앞으로 빠지고 LCD가 들어옴
        const lcdAt = key.restore?.lcdAt ?? Infinity;
        if (Number.isFinite(lcdAt) && repair > 0 && repair < 1) {
          const swap = lcdSwap(repair, lcdAt);
          if (swap.offset > 0) {
            const f = batch.fronts[i];
            body = shifted.copy(body);
            body.elements[12] += f.x * swap.offset;
            body.elements[13] += f.y * swap.offset;
            body.elements[14] += f.z * swap.offset;
            screen = shiftedScreen.copy(screen);
            screen.elements[12] += f.x * swap.offset;
            screen.elements[13] += f.y * swap.offset;
            screen.elements[14] += f.z * swap.offset;
          }
        }
        if (state.lcd && lcdReady) {
          mesh.lcdBody?.setMatrixAt(lcdBody, body);
          mesh.lcdGlass?.setMatrixAt(lcdBody, body);
          lcdBody++;
          if (state.screen === "on") mesh.lcdChannel[unit.channel]?.setMatrixAt(lcdLit[unit.channel]++, screen);
          else if (state.screen === "inspect") mesh.lcdInspect?.setMatrixAt(lcdInspect++, screen);
          return;
        }
        if (state.silver) mesh.silver?.setMatrixAt(silver++, body);
        else mesh.black?.setMatrixAt(black++, body);
        mesh.glass?.setMatrixAt(glass++, body);
        if (state.screen === "static") mesh.noise?.setMatrixAt(noise++, screen);
        else if (state.screen === "on") mesh.channel[unit.channel]?.setMatrixAt(lit[unit.channel]++, screen);
        else if (state.screen === "inspect") mesh.inspect?.setMatrixAt(inspect++, screen);
      });
      const counts: Array<[InstancedMesh | null, number]> = [
        [mesh.black, black],
        [mesh.silver, silver],
        [mesh.glass, glass],
        [mesh.noise, noise],
        [mesh.inspect, inspect],
        [mesh.lcdBody, lcdBody],
        [mesh.lcdGlass, lcdBody],
        [mesh.lcdInspect, lcdInspect],
        [mesh.moverBody, movers],
        [mesh.moverGlass, movers],
        ...mesh.channel.map((m, c): [InstancedMesh | null, number] => [m, lit[c]]),
        ...mesh.lcdChannel.map((m, c): [InstancedMesh | null, number] => [m, lcdLit[c]]),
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
        const model = models.crt[batch.size];
        const body = model.body[lod];
        const screen = model.screen[lod];
        const n = batch.units.length;
        const ref = refs.current[b];
        const lcd = models.lcd && batch.lcdCount > 0 ? models.lcd[batch.size as LcdSize] : null;
        return (
          <group key={batch.size}>
            <instancedMesh ref={(m) => void (ref.black = m)} args={[body, model.black, n]} frustumCulled={false} />
            <instancedMesh ref={(m) => void (ref.silver = m)} args={[body, model.silver, n]} frustumCulled={false} />
            <instancedMesh ref={(m) => void (ref.glass = m)} args={[screen, model.glass, n]} frustumCulled={false} />
            {batch.channelCount.map((count, c) =>
              count === 0 ? null : (
                <instancedMesh key={c} ref={(m) => void (ref.channel[c] = m)} args={[screen, screenMaterials.channel[c], count]} frustumCulled={false} />
              ),
            )}
            <instancedMesh ref={(m) => void (ref.noise = m)} args={[screen, screenMaterials.noise, n]} frustumCulled={false} />
            <instancedMesh ref={(m) => void (ref.inspect = m)} args={[screen, screenMaterials.inspect, n]} frustumCulled={false} />
            {batch.moverCount > 0 && (
              <>
                <instancedMesh ref={(m) => void (ref.moverBody = m)} args={[body, model.silver, batch.moverCount]} frustumCulled={false} />
                <instancedMesh ref={(m) => void (ref.moverGlass = m)} args={[screen, model.glass, batch.moverCount]} frustumCulled={false} />
              </>
            )}
            {lcd && (
              <>
                <instancedMesh ref={(m) => void (ref.lcdBody = m)} args={[lcd.body, lcd.material, batch.lcdCount]} frustumCulled={false} />
                <instancedMesh ref={(m) => void (ref.lcdGlass = m)} args={[lcd.screen, lcd.glass, batch.lcdCount]} frustumCulled={false} />
                {batch.lcdChannelCount.map((count, c) =>
                  count === 0 ? null : (
                    <instancedMesh
                      key={`lcd${c}`}
                      ref={(m) => void (ref.lcdChannel[c] = m)}
                      args={[lcd.screen, screenMaterials.channel[c], count]}
                      frustumCulled={false}
                    />
                  ),
                )}
                <instancedMesh ref={(m) => void (ref.lcdInspect = m)} args={[lcd.screen, screenMaterials.inspect, batch.lcdCount]} frustumCulled={false} />
              </>
            )}
          </group>
        );
      })}
    </group>
  );
}
