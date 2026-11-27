"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  DynamicDrawUsage,
  LinearFilter,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Quaternion,
  SRGBColorSpace,
  Vector3,
  type Group,
  type InstancedMesh,
  type Mesh,
} from "three";
import { CHASSIS_SIZE } from "@/config/monitors";
import { CRT_SIZES, CRT_SPECS, LCD_SIZES, type CrtSize, type LcdSize } from "@/config/originalTower";
import { CINEMA, MORPH, SHIFT } from "@/config/transition";
import { ballisticBody, rewindBody } from "@/lib/collapse";
import { cellUv, morphPose, screenStage, wholeCell, type MorphPose } from "@/lib/morph";
import { isLcdUnit } from "@/lib/restoration";
import { ORIGINAL_LAYOUT } from "./activeWorld";
import { CHASSIS, createTowerChassisGeometry } from "./crtGeometry";
import { eraShift, eraWarmup } from "./eraSignals";
import type { GradientAtlas } from "./gradientAtlas";
import { loadCrtModels, loadLcdModels, type CrtModels, type LcdModels } from "./models";
import { DROP_UNITS, MORPH_PLAN, shiftPhysics } from "./shiftPlan";
import { applyBody, useTowerBodies } from "./panelBodies";

// 원작 탑 → 미래 탑으로 바뀌는 동안(연출의 A가 0과 swapAt 사이)에만 그리는 탑. 미래 탑(TvTower)은 그동안 숨고, 원작 탑(OriginalTower)은
// 지지직이 다 번진 handover까지 함께 보입니다(그때까지 여기서는 원작 화면 위에 지지직 판만 얹음).
// TV마다 자세는 lib/morph의 morphPose(A의 함수), 화면은 screenStage(원작 채널 → 지지직 → 그림 → 2×2 → 3×3 → 탑 전체 → 흰색)입니다.
// 본체: 브라운관 다섯 크기(은색, InstancedMesh), 복원 때 LCD로 바뀐 위쪽 266대의 LCD 두 크기, 미래 TV 섀시 하나(InstancedMesh).
// LCD는 브라운관과 같은 상자(원점·치수)라 같은 자세 식을 씁니다. 그래서 연출의 첫 모습이 재점등(6)이 끝난 탑(브라운관 + LCD)과 같습니다.
// 화면: 1,003장의 판을 합친 동적 BufferGeometry 하나(드로 콜 1). 자리는 매 프레임 꼭짓점에 쓰고, 그림 자리(UV)와 밝기(꼭짓점 색)는 단계가
// 바뀐 판만 씁니다. 그림은 아틀라스 CanvasTexture 한 장(gradient 넷의 정지 프레임 + 지지직 + 흰색 + 검정)이고 재질은 내장 MeshBasicMaterial
// (vertexColors)이라 두 렌더러에서 같습니다. 인스턴스마다 UV를 바꾸는 일은 내장 재질로 할 수 없어 "인스턴싱 우선"의 예외입니다(AGENTS.md, 보고서 14장).
// 떨어지는 102대는 떨어져 나간 뒤 물리(CollapsePhysics)의 자세를, 물리가 없으면 탄도(lib/collapse)를 따릅니다(번쩍임에 탑과 함께 사라짐).

const CHASSIS_GEOMETRY = createTowerChassisGeometry();

/** 떨어지는 TV의 집 자세(원작 자리)와 쌓인 자리(되감기의 출발점) */
const DROP_HOMES = DROP_UNITS.map((i) => {
  const unit = MORPH_PLAN.units[i];
  const drop = unit.drop!;
  const home = { center: unit.from.center, quat: unit.from.quat };
  return { home, rest: ballisticBody(unit.from.center, unit.from.dims, unit.from.quat, drop.velocity, drop.spin, 30) };
});
const DROP_SLOT = new Map(DROP_UNITS.map((unit, k) => [unit, k]));

/** 원작 탑의 TV 번호 → LCD인지(5c 뒤) */
const LCD_UNIT = ORIGINAL_LAYOUT.units.map(isLcdUnit);

/** 묶음마다 들어갈 수 있는 최대 TV 수: 크기별 본체(브라운관, LCD) */
const CAPACITY = (() => {
  const crt = new Map<CrtSize, number>(CRT_SIZES.map((size) => [size, 0]));
  const lcd = new Map<LcdSize, number>(LCD_SIZES.map((size) => [size, 0]));
  for (const unit of MORPH_PLAN.units) {
    if (LCD_UNIT[unit.index]) lcd.set(unit.size as LcdSize, (lcd.get(unit.size as LcdSize) ?? 0) + 1);
    else crt.set(unit.size, (crt.get(unit.size) ?? 0) + 1);
  }
  return { crt, lcd, chassis: MORPH_PLAN.units.filter((u) => u.to).length };
})();

// ---------- 화면 아틀라스(512×512): gradient 넷(256×192씩) + 지지직 + 흰색 + 검정 ----------
const ATLAS = 512;
const CELL = { w: 256, h: 192 };
const NOISE = { x: 0, y: 384, w: 256, h: 128 };
const WHITE = { x: 256, y: 384, w: 128, h: 128 };
const BLACK = { x: 384, y: 384, w: 128, h: 128 };
type Rect = { x: number; y: number; w: number; h: number };
const motifRect = (k: number): Rect => ({ x: (k % 2) * CELL.w, y: Math.floor(k / 2) * CELL.h, w: CELL.w, h: CELL.h });

/** 아틀라스의 자리(픽셀 사각형 안의 0~1 좌표, v는 아래가 0) → 텍스처 UV. 가장자리 1px은 이웃 칸이 번지지 않게 비웁니다. */
function atlasU(rect: Rect, u: number): number {
  return (rect.x + 1 + Math.min(1, Math.max(0, u)) * (rect.w - 2)) / ATLAS;
}
function atlasV(rect: Rect, v: number): number {
  return 1 - (rect.y + 1 + (1 - Math.min(1, Math.max(0, v))) * (rect.h - 2)) / ATLAS;
}

function createAtlas(): { canvas: HTMLCanvasElement; texture: CanvasTexture } {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = ATLAS;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, ATLAS, ATLAS);
    // 지지직: 회색 낟알
    const image = ctx.createImageData(NOISE.w, NOISE.h);
    let s = 9;
    for (let i = 0; i < image.data.length; i += 4) {
      s = (s * 1664525 + 1013904223) >>> 0;
      const v = 40 + ((s >>> 24) / 255) * 200;
      image.data[i] = image.data[i + 1] = image.data[i + 2] = v;
      image.data[i + 3] = 255;
    }
    ctx.putImageData(image, NOISE.x, NOISE.y);
    ctx.fillStyle = "#fff";
    ctx.fillRect(WHITE.x, WHITE.y, WHITE.w, WHITE.h);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  // 칸 가장자리가 섞이지 않게 밉맵 없이(그림이 부드러운 gradient라 멀리서도 거칠지 않음)
  texture.generateMipmaps = false;
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  return { canvas, texture };
}

/** gradient 넷의 지금 그림을 아틀라스에 옮김(정지 프레임). 그림이 아직 없으면 false */
function copyMotifs(canvas: HTMLCanvasElement, atlas: GradientAtlas): boolean {
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  let copied = 0;
  MORPH.motifs.forEach((id, k) => {
    const source = atlas.texture(id)?.image as CanvasImageSource | undefined;
    if (!source) return;
    const rect = motifRect(k);
    ctx.drawImage(source, rect.x, rect.y, rect.w, rect.h);
    copied++;
  });
  return copied === MORPH.motifs.length;
}

const UNITS = MORPH_PLAN.units.length;

function createScreens(): BufferGeometry {
  const geometry = new BufferGeometry();
  const position = new BufferAttribute(new Float32Array(UNITS * 4 * 3), 3).setUsage(DynamicDrawUsage);
  const uv = new BufferAttribute(new Float32Array(UNITS * 4 * 2), 2).setUsage(DynamicDrawUsage);
  const color = new BufferAttribute(new Float32Array(UNITS * 4 * 3).fill(1), 3).setUsage(DynamicDrawUsage);
  const index = new Uint16Array(UNITS * 6);
  for (let i = 0; i < UNITS; i++) {
    const v = i * 4;
    index.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], i * 6);
  }
  geometry.setAttribute("position", position);
  geometry.setAttribute("uv", uv);
  geometry.setAttribute("color", color);
  geometry.setIndex(new BufferAttribute(index, 1));
  return geometry;
}

const position = new Vector3();
const quaternion = new Quaternion();
const scale = new Vector3();
const up = new Vector3();
const right = new Vector3();
const matrix = new Matrix4();

function writeBody(mesh: InstancedMesh, slot: number, pose: Pick<MorphPose, "center" | "quat" | "dims">, size: CrtSize | "future") {
  quaternion.set(pose.quat[0], pose.quat[1], pose.quat[2], pose.quat[3]);
  if (size === "future") {
    scale.set(pose.dims[0] / CHASSIS_SIZE[0], pose.dims[1] / CHASSIS_SIZE[1], pose.dims[2] / CHASSIS_SIZE[2]);
    position.set(pose.center[0], pose.center[1], pose.center[2]);
  } else {
    const spec = CRT_SPECS[size].size;
    scale.set(pose.dims[0] / spec[0], pose.dims[1] / spec[1], pose.dims[2] / spec[2]);
    // 브라운관 모델의 원점은 바닥 가운데라 본체 가운데에서 위 방향으로 반 높이만큼 내려 놓습니다.
    up.set(0, 1, 0).applyQuaternion(quaternion);
    position.set(pose.center[0], pose.center[1], pose.center[2]).addScaledVector(up, -pose.dims[1] / 2);
  }
  mesh.setMatrixAt(slot, matrix.compose(position, quaternion, scale));
}

/** 단계마다 판의 그림 자리·밝기를 다시 써야 하는지 가리는 수(같으면 그대로 둠). 지지직은 매 프레임 바뀜 */
function stageCode(stage: ReturnType<typeof screenStage>): number {
  switch (stage.kind) {
    case "hidden":
      return 0;
    case "static":
      return -1;
    case "black":
      return 2;
    case "white":
      return 3;
    case "whole":
      return -2;
    case "tile":
      return 10 + stage.tile * 2 + (stage.shade < 1 ? 1 : 0);
    case "merge":
      return 100 + stage.span * 1000 + stage.cell.tile * 100 + stage.cell.cy * 10 + stage.cell.cx;
  }
}

export function MorphTower({ atlas }: { atlas: GradientAtlas }) {
  const gl = useThree((state) => state.gl);
  const [models, setModels] = useState<CrtModels | null>(null);
  const [lcdModels, setLcdModels] = useState<LcdModels | null>(null);
  const group = useRef<Group>(null);
  const crt = useRef(new Map<CrtSize, InstancedMesh | null>());
  const lcdMeshes = useRef(new Map<LcdSize, InstancedMesh | null>());
  const chassis = useRef<InstancedMesh>(null);
  const screenMesh = useRef<Mesh>(null);
  const codes = useRef(new Int32Array(UNITS).fill(-99));
  const copied = useRef(false);
  const [lod] = useState<0 | 1>(() => {
    const query = new URLSearchParams(window.location.search).get("lod");
    if (query === "0" || query === "1") return Number(query) as 0 | 1;
    return window.matchMedia("(pointer: coarse)").matches ? 1 : 0;
  });

  useEffect(() => {
    let alive = true;
    // 원작 탑과 같은 모델(불러오기는 한 번만, 같은 약속을 나눠 씀)
    loadCrtModels(gl)
      .then((loaded) => alive && setModels(loaded))
      .catch(() => undefined);
    loadLcdModels(gl)
      .then((loaded) => alive && setLcdModels(loaded))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [gl]);

  const screens = useMemo(() => createScreens(), []);
  const sheet = useMemo(() => createAtlas(), []);
  const screenMaterial = useMemo(() => new MeshBasicMaterial({ map: sheet.texture, vertexColors: true, toneMapped: false }), [sheet]);
  const chassisMaterial = useMemo(() => new MeshStandardMaterial({ ...CHASSIS }), []);
  // 미래 TV 섀시: 2026 화면 모델이 오면 평면 패널(흑연색)로 바꿉니다(Phase 13d). 미래 탑의 곡면·밟는 상자·은색은 흰 번쩍임의 꼭대기(swapAt)에 바뀌어 보이지 않습니다.
  const panelBodies = useTowerBodies();
  useEffect(() => {
    if (panelBodies) applyBody(chassis.current, panelBodies.flat, panelBodies.graphite);
  }, [panelBodies]);
  useEffect(
    () => () => {
      screens.dispose();
      sheet.texture.dispose();
      screenMaterial.dispose();
      chassisMaterial.dispose();
    },
    [screens, sheet, screenMaterial, chassisMaterial],
  );

  useFrame((state) => {
    // 그림의 정지 프레임: 미리 만들기가 끝난 뒤 한 번 아틀라스에 옮기고 GPU에 올려 둠(연출 첫 프레임에 올리지 않게)
    const map = (screenMesh.current?.material as MeshBasicMaterial | undefined)?.map;
    if (!copied.current && eraWarmup.done && map && copyMotifs(map.image as HTMLCanvasElement, atlas)) {
      copied.current = true;
      map.needsUpdate = true;
      try {
        (state.gl as unknown as { initTexture?: (t: typeof map) => void }).initTexture?.(map);
      } catch {
        // 처음 그릴 때 올라갑니다.
      }
    }

    const { phase } = eraShift.state;
    const a = eraShift.amount;
    const running = (phase === "forward" || phase === "reverse") && a > 0 && a < SHIFT.swapAt;
    const root = group.current;
    // 불러오는 동안에는 셰이더를 미리 만들도록 보이게 둡니다(EraWorld의 compileAsync).
    if (root) root.visible = !eraWarmup.done || running;
    if (!running || !models) return;

    const forward = phase === "forward";
    const physics = shiftPhysics.ready && shiftPhysics.run === eraShift.run;
    const bodies = a >= MORPH.handover;
    const counts = new Map<CrtSize, number>(CRT_SIZES.map((size) => [size, 0]));
    const lcdCounts = new Map<LcdSize, number>(LCD_SIZES.map((size) => [size, 0]));
    let chassisCount = 0;
    const meshes = crt.current;
    /** 브라운관 본체 하나를 씀(LCD로 바뀐 TV는 LCD 묶음, LCD 모델이 없으면 브라운관) */
    const writeCrt = (index: number, size: CrtSize, pose: Pick<MorphPose, "center" | "quat" | "dims">) => {
      const lcd = LCD_UNIT[index] && lcdModels ? lcdMeshes.current.get(size as LcdSize) : null;
      if (lcd) {
        writeBody(lcd, lcdCounts.get(size as LcdSize)!, pose, size);
        lcdCounts.set(size as LcdSize, lcdCounts.get(size as LcdSize)! + 1);
        return;
      }
      const mesh = meshes.get(size);
      if (mesh) writeBody(mesh, counts.get(size)!, pose, size);
      counts.set(size, counts.get(size)! + 1);
    };
    const pos = screens.getAttribute("position") as BufferAttribute;
    const uvAttr = screens.getAttribute("uv") as BufferAttribute;
    const colorAttr = screens.getAttribute("color") as BufferAttribute;
    const P = pos.array as Float32Array;
    const U = uvAttr.array as Float32Array;
    const C = colorAttr.array as Float32Array;
    let paint = false;
    // 탑 전체 그림의 가운데 장: 먼 자리의 방위(카메라 쪽)
    const wholeCenter = eraShift.azimuth + (CINEMA.keys[4].turn + CINEMA.keys[5].turn) / 2;
    const wholeWidth = (Math.PI * 2) / 3;

    MORPH_PLAN.units.forEach((unit, i) => {
      const drop = unit.drop;
      let pose: MorphPose | null = null;
      if (drop && a >= drop.at) {
        // 떨어진 TV: 앞으로는 물리(없으면 탄도), 되감기는 쌓인 자리에서 날아 돌아옴. 화면은 그리지 않음(본체 유리만)
        const k = DROP_SLOT.get(i)!;
        let center = unit.from.center;
        let quat = unit.from.quat;
        if (forward) {
          if (physics && shiftPhysics.dropLive[k]) {
            const p = shiftPhysics.drop;
            center = [p[k * 7], p[k * 7 + 1], p[k * 7 + 2]];
            quat = [p[k * 7 + 3], p[k * 7 + 4], p[k * 7 + 5], p[k * 7 + 6]];
          } else {
            const fall = ballisticBody(unit.from.center, unit.from.dims, unit.from.quat, drop.velocity, drop.spin, (a - drop.at) * SHIFT.forwardSeconds);
            center = fall.center;
            quat = fall.quat;
          }
        } else {
          const back = rewindBody(DROP_HOMES[k].home, DROP_HOMES[k].rest, unit.from.dims, drop.at, a);
          if (back.visible) {
            center = back.center;
            quat = back.quat;
          } else center = [0, -100, 0];
        }
        writeCrt(unit.index, unit.size, { center, quat, dims: unit.from.dims });
      } else {
        pose = morphPose(unit, a, MORPH_PLAN.rise);
        if (bodies) {
          if (pose.body === "crt") {
            writeCrt(unit.index, unit.size, pose);
          } else if (chassis.current) {
            writeBody(chassis.current, chassisCount++, pose, "future");
          }
        }
      }

      // 화면 판(꼭짓점 넷: 왼아래, 오른아래, 왼위, 오른위)
      const stage = pose ? screenStage(unit, a) : ({ kind: "hidden" } as const);
      const p = i * 12;
      if (stage.kind === "hidden" || !pose) {
        P.fill(0, p, p + 12);
      } else {
        quaternion.set(pose.quat[0], pose.quat[1], pose.quat[2], pose.quat[3]);
        right.set(pose.screenSize[0] / 2, 0, 0).applyQuaternion(quaternion);
        up.set(0, pose.screenSize[1] / 2, 0).applyQuaternion(quaternion);
        const [cx, cy, cz] = pose.screenCenter;
        for (let v = 0; v < 4; v++) {
          const sx = v % 2 === 0 ? -1 : 1;
          const sy = v < 2 ? -1 : 1;
          P[p + v * 3] = cx + right.x * sx + up.x * sy;
          P[p + v * 3 + 1] = cy + right.y * sx + up.y * sy;
          P[p + v * 3 + 2] = cz + right.z * sx + up.z * sy;
        }
      }
      const code = stageCode(stage);
      if (code === codes.current[i] && code >= 0) return;
      codes.current[i] = code;
      paint = true;
      const t = i * 8;
      const c = i * 12;
      let shade = 1;
      const setRect = (rect: Rect, u0: number, u1: number, v0: number, v1: number) => {
        U[t] = atlasU(rect, u0);
        U[t + 1] = atlasV(rect, v0);
        U[t + 2] = atlasU(rect, u1);
        U[t + 3] = atlasV(rect, v0);
        U[t + 4] = atlasU(rect, u0);
        U[t + 5] = atlasV(rect, v1);
        U[t + 6] = atlasU(rect, u1);
        U[t + 7] = atlasV(rect, v1);
      };
      switch (stage.kind) {
        case "hidden":
        case "black":
          setRect(BLACK, 0.25, 0.75, 0.25, 0.75);
          break;
        case "white":
          setRect(WHITE, 0.25, 0.75, 0.25, 0.75);
          break;
        case "static": {
          // 지지직: 낟알 판에서 자리를 매 프레임 옮겨 흔들림
          const ox = Math.random() * 0.6;
          const oy = Math.random() * 0.4;
          setRect(NOISE, ox, ox + 0.4, oy, oy + 0.6);
          break;
        }
        case "tile":
          setRect(motifRect(stage.tile), 0, 1, 0, 1);
          shade = stage.shade;
          break;
        case "merge": {
          const uv = cellUv(stage.span, stage.cell.cx, stage.cell.cy, MORPH_PLAN.frames[unit.tier]);
          setRect(motifRect(stage.cell.tile), uv.u0, uv.u1, uv.v0, uv.v1);
          break;
        }
        case "whole": {
          // 판의 가운데 방위로 장을 고르고, 꼭짓점마다 방위·높이로 그 장 안의 자리
          const center = Math.atan2(pose!.screenCenter[0], pose!.screenCenter[2]);
          const cell = wholeCell(center, wholeCenter);
          const rect = motifRect(cell.sector);
          for (let v = 0; v < 4; v++) {
            const x = P[p + v * 3];
            const y = P[p + v * 3 + 1];
            const z = P[p + v * 3 + 2];
            let d = Math.atan2(x, z) - center;
            if (d > Math.PI) d -= Math.PI * 2;
            if (d < -Math.PI) d += Math.PI * 2;
            U[t + v * 2] = atlasU(rect, cell.u + d / wholeWidth);
            U[t + v * 2 + 1] = atlasV(rect, y / MORPH_PLAN.top);
          }
          break;
        }
      }
      C.fill(shade, c, c + 12);
    });

    pos.needsUpdate = true;
    if (paint) {
      uvAttr.needsUpdate = true;
      colorAttr.needsUpdate = true;
    }
    const finish = (mesh: InstancedMesh | null | undefined, count: number) => {
      if (!mesh) return;
      mesh.count = count;
      mesh.visible = count > 0;
      mesh.instanceMatrix.needsUpdate = true;
    };
    for (const size of CRT_SIZES) finish(meshes.get(size), counts.get(size)!);
    for (const size of LCD_SIZES) finish(lcdMeshes.current.get(size), lcdCounts.get(size)!);
    finish(chassis.current, chassisCount);
  });

  return (
    <group ref={group} visible={false}>
      {models &&
        CRT_SIZES.map((size) => (
          <instancedMesh
            key={size}
            ref={(mesh) => void crt.current.set(size, mesh)}
            args={[models[size].body[lod], models[size].silver, Math.max(1, (CAPACITY.crt.get(size) ?? 0) + (lcdModels ? 0 : (CAPACITY.lcd.get(size as LcdSize) ?? 0)))]}
            frustumCulled={false}
          />
        ))}
      {lcdModels &&
        LCD_SIZES.map((size) => (
          <instancedMesh
            key={`lcd${size}`}
            ref={(mesh) => void lcdMeshes.current.set(size, mesh)}
            args={[lcdModels[size].body, lcdModels[size].material, CAPACITY.lcd.get(size) ?? 1]}
            frustumCulled={false}
          />
        ))}
      <instancedMesh ref={chassis} args={[CHASSIS_GEOMETRY, chassisMaterial, CAPACITY.chassis]} frustumCulled={false} />
      <mesh ref={screenMesh} geometry={screens} material={screenMaterial} frustumCulled={false} />
    </group>
  );
}
