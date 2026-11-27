import { useEffect, useSyncExternalStore } from "react";
import { useThree } from "@react-three/fiber";
import { BoxGeometry, BufferGeometry, Color, Float32BufferAttribute, InstancedMesh, type Intersection, type MeshStandardMaterial, type Raycaster } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { CRT_DIMENSIONS as CRT, SCREEN_CENTER } from "@/config/monitors";
import { TOWER } from "@/config/tower";
import { SURFACE } from "@/config/surface";
import { panelFit, panelHitBox, panelPick, type PanelBody } from "@/lib/panels";
import { casingNeutralUv, casingUv } from "@/lib/surface";
import { TOWER_TVS } from "@/lib/tvs";
import { BODY_FRONT_Z, OUTER_HEIGHT, OUTER_WIDTH } from "./crtGeometry";
import { loadPanelModels, type PanelModels } from "./models";
import { loadSurfaceTextures, type SurfaceTextures } from "./surfaces";

// 미래 탑의 2026 화면 몸(Phase 13d). 그림 자리(0.96 × 0.72m, 섀시 로컬의 SCREEN_CENTER)는 그대로 두고 그 둘레에 Fable의 5mm 베젤 패널을 맞춥니다.
// 화면 그림·덮개·번짐·DOM 화면·7b 겹·깨짐·미래 전환의 화면 판이 모두 이 자리를 쓰므로 바꾸지 않습니다(lib/panels의 panelFit).
// 몸은 셋: flat(평면 패널), curved(1800R 곡면 패널), block(디딤돌·내민 큰 TV·7b 복제·탈출의 더미처럼 밟고 서는 것: 옛 섀시 크기의 상자 앞에 평면 패널).
// block의 상자는 충돌 상자(섀시 크기)와 같은 높이라 그 위에 선 캐릭터의 발이 뜨지 않습니다. 셋 다 은색 트림 시트 재질 하나를 쓰고, 흑연색은
// 인스턴스 색으로 곱합니다. 모델이 오기 전(과 못 받았을 때)에는 그리는 쪽이 옛 CRT 섀시를 그대로 씁니다.

export interface TowerBodies {
  flat: BufferGeometry;
  curved: BufferGeometry;
  block: BufferGeometry;
  material: MeshStandardMaterial;
  /**
   * 밟는 상자(block)의 은색 재질(Phase 14b): material의 복제에 노멀·거칠기·AO만 몸 아틀라스(uv1)로 바꿈. 옆면은 도장 금속, 윗면은 닳은 미끄럼 방지 결.
   * 색·금속도·AO는 트림 시트(uv) 그대로라 앞 패널은 예전 모습이고, 표면 텍스처가 없으면 material과 같은 모습입니다.
   */
  blockMaterial: MeshStandardMaterial;
  /** 인스턴스 색 없이 흑연색으로 그리는 쪽(미래 전환의 섀시, 7b 복제, 탈출의 더미)의 재질: material의 복제에 색만 흑연색 */
  graphite: MeshStandardMaterial;
}

/** 패널의 유리 면을 그림(SCREEN_CENTER z + 4mm)보다 2mm 뒤에 둡니다. */
const GLASS_Z = SCREEN_CENTER[2] + TOWER.panels.glassZ;
const PICTURE = { width: CRT.screenWidth, height: CRT.screenHeight, center: [SCREEN_CENTER[0], SCREEN_CENTER[1], GLASS_Z] as const };

function fitPanel(source: BufferGeometry, model: { width: number; height: number; screenZ: number }): BufferGeometry {
  const fit = panelFit(model, TOWER.panels.bezel, PICTURE);
  const geometry = source.clone();
  geometry.translate(...fit.translate);
  geometry.scale(...fit.scale);
  geometry.translate(...fit.center);
  geometry.computeBoundingSphere();
  return geometry;
}

/** 패널 뒤판(정면 −Z를 보는 면)의 UV 가운데. 밟는 상자에 이 한 점의 트림 색을 칠합니다(뒤판과 같은 무광 하우징 색). */
function backUv(geometry: BufferGeometry): [number, number] {
  const normal = geometry.getAttribute("normal");
  const uv = geometry.getAttribute("uv");
  let u = 0;
  let v = 0;
  let n = 0;
  for (let i = 0; i < normal.count; i++) {
    if (normal.getZ(i) < -0.9) {
      u += uv.getX(i);
      v += uv.getY(i);
      n += 1;
    }
  }
  return n > 0 ? [u / n, v / n] : [0.5, 0.5];
}

/**
 * 밟는 상자: 옛 디딤돌 섀시의 본체 자리(폭·높이 × 0.985, 깊이 bodyDepth, 앞면 BODY_FRONT_Z)에 평면 패널을 붙임.
 * uv1(Phase 14b): 상자의 면은 몸 아틀라스의 칸(윗면 B, 나머지 A), 패널은 평평한 칸 C의 한 점(lib/surface의 casingUv)
 */
function blockGeometry(panel: BufferGeometry): BufferGeometry {
  const box = new BoxGeometry(OUTER_WIDTH * 0.985, OUTER_HEIGHT * 0.985, CRT.bodyDepth).toNonIndexed();
  box.translate(0, 0, BODY_FRONT_Z - CRT.bodyDepth / 2);
  const faceUv = box.getAttribute("uv");
  const uv1: number[] = [];
  // toNonIndexed 뒤의 상자는 면마다 삼각형 둘(꼭짓점 6개), 면 순서는 +x, −x, +y, −y, +z, −z
  for (let i = 0; i < faceUv.count; i++) uv1.push(...casingUv(Math.floor(i / 6), faceUv.getX(i), faceUv.getY(i)));
  box.setAttribute("uv1", new Float32BufferAttribute(uv1, 2));
  const [u, v] = backUv(panel);
  box.setAttribute("uv", new Float32BufferAttribute(Array.from({ length: box.getAttribute("position").count }, () => [u, v]).flat(), 2));
  const flatPanel = (panel.index ? panel.toNonIndexed() : panel.clone()) as BufferGeometry;
  const neutral = casingNeutralUv();
  flatPanel.setAttribute("uv1", new Float32BufferAttribute(Array.from({ length: flatPanel.getAttribute("position").count }, () => neutral).flat(), 2));
  const merged = mergeGeometries([box, flatPanel]);
  box.dispose();
  flatPanel.dispose();
  if (!merged) throw new Error("밟는 상자를 합치지 못했습니다");
  uv1Tangents(merged);
  merged.computeBoundingSphere();
  return merged;
}

/** 밟는 상자의 재질에 몸 아틀라스(uv1)의 노멀·거칠기·AO를 붙입니다. */
function withCasing(material: MeshStandardMaterial, surfaces: SurfaceTextures | null): MeshStandardMaterial {
  if (!surfaces) return material;
  const roughness = surfaces.casingRough;
  roughness.channel = 1;
  material.roughnessMap = roughness;
  material.roughness = 1;
  // 같은 텍스처의 R은 AO(윗면의 홈·닳은 자리). 트림 시트의 AO(상자는 한 점)를 대신합니다.
  material.aoMap = roughness;
  material.aoMapIntensity = 1;
  if (surfaces.casingNormal) {
    surfaces.casingNormal.channel = 1;
    material.normalMap = surfaces.casingNormal;
    // uv1 방향의 탄젠트(uv1Tangents)와 쓰는 OpenGL 노멀이라 y를 뒤집지 않습니다(트림 시트의 −y와 다름).
    material.normalScale.set(SURFACE.casing.normalScale, SURFACE.casing.normalScale);
  }
  material.needsUpdate = true;
  return material;
}

/**
 * uv1 방향의 탄젠트(xyz + 손잡이 w)를 삼각형마다 구해 넣습니다(합친 지오메트리는 인덱스 없음).
 * 탄젠트가 없으면 WebGPU의 노드 재질은 노멀 맵의 접평면을 늘 uv(채널 0)의 미분으로 세우는데(TangentUtils), 상자의 uv는 한 점이라
 * 노멀 맵이 사라집니다(WebGL은 맵의 채널을 따름). 탄젠트를 주면 두 렌더러 모두 이 값을 씁니다. uv1이 한 점인 패널은 아무 수직 방향.
 */
function uv1Tangents(geometry: BufferGeometry): void {
  const pos = geometry.getAttribute("position");
  const nor = geometry.getAttribute("normal");
  const uv = geometry.getAttribute("uv1");
  const out = new Float32Array(pos.count * 4);
  const v = (a: { getX(i: number): number; getY(i: number): number; getZ(i: number): number }, i: number) => [a.getX(i), a.getY(i), a.getZ(i)];
  for (let i = 0; i + 2 < pos.count; i += 3) {
    const [p0, p1, p2] = [v(pos, i), v(pos, i + 1), v(pos, i + 2)];
    const e1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
    const e2 = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
    const du1 = [uv.getX(i + 1) - uv.getX(i), uv.getY(i + 1) - uv.getY(i)];
    const du2 = [uv.getX(i + 2) - uv.getX(i), uv.getY(i + 2) - uv.getY(i)];
    const det = du1[0] * du2[1] - du2[0] * du1[1];
    for (let k = 0; k < 3; k++) {
      const n = v(nor, i + k);
      let t: number[];
      let w = 1;
      if (Math.abs(det) > 1e-12) {
        const r = 1 / det;
        t = [0, 1, 2].map((c) => (e1[c] * du2[1] - e2[c] * du1[1]) * r);
        const b = [0, 1, 2].map((c) => (e2[c] * du1[0] - e1[c] * du2[0]) * r);
        const d = t[0] * n[0] + t[1] * n[1] + t[2] * n[2];
        t = t.map((c, j) => c - n[j] * d);
        const cross = [n[1] * t[2] - n[2] * t[1], n[2] * t[0] - n[0] * t[2], n[0] * t[1] - n[1] * t[0]];
        w = cross[0] * b[0] + cross[1] * b[1] + cross[2] * b[2] < 0 ? -1 : 1;
      } else {
        t = Math.abs(n[0]) < 0.9 ? [1 - n[0] * n[0], -n[0] * n[1], -n[0] * n[2]] : [-n[1] * n[0], 1 - n[1] * n[1], -n[1] * n[2]];
      }
      const len = Math.hypot(t[0], t[1], t[2]) || 1;
      out.set([t[0] / len, t[1] / len, t[2] / len, w], (i + k) * 4);
    }
  }
  geometry.setAttribute("tangent", new Float32BufferAttribute(out, 4));
}

function buildBodies(models: PanelModels, surfaces: SurfaceTextures | null): TowerBodies {
  const flat = fitPanel(models.flat, TOWER.panels.flat);
  const curved = fitPanel(models.curved, TOWER.panels.curved);
  // 밟는 상자의 패널은 정점 속성을 상자와 맞춥니다(위치·노멀·UV)
  for (const name of Object.keys(flat.attributes)) if (!["position", "normal", "uv"].includes(name)) flat.deleteAttribute(name);
  const graphite = withCasing(models.material.clone(), surfaces);
  graphite.color.setRGB(...TOWER.panels.graphite);
  const blockMaterial = withCasing(models.material.clone(), surfaces);
  return { flat, curved, block: blockGeometry(flat), material: models.material, blockMaterial, graphite };
}

// ---------- 공유 상태(한 번만 만듦) ----------

let bodies: TowerBodies | null = null;
let started = false;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** 2026 화면 몸. 모델이 오기 전에는 null(그리는 쪽이 옛 CRT 섀시를 씀). 처음 부르는 쪽이 받기를 시작합니다. */
export function useTowerBodies(): TowerBodies | null {
  const gl = useThree((state) => state.gl);
  useEffect(() => {
    if (started) return;
    started = true;
    // 표면 텍스처는 못 받아도(null) 몸은 만듭니다.
    Promise.all([loadPanelModels(gl), loadSurfaceTextures(gl)])
      .then(([models, surfaces]) => {
        bodies = buildBodies(models, surfaces);
        listeners.forEach((listener) => listener());
      })
      .catch((error: unknown) => {
        started = false;
        console.error("[tower] 2026 화면 모델을 불러오지 못했습니다", error);
      });
  }, [gl]);
  return useSyncExternalStore(subscribe, () => bodies, () => null);
}

/** InstancedMesh의 지오메트리·재질을 2026 몸으로 바꿉니다(인스턴스 행렬·수는 그대로). 경계 구도 다시 구합니다. */
// ---------- 포인터 판정(Phase 16a) ----------
// 2026 패널의 몸은 그림 자리가 뚫린 테두리(5mm 베젤)라, 화면을 누른 광선이 몸을 지나 뒤의 속 기둥(포인터를 막는 묶음)에 먼저 닿아
// 탑 TV를 누를 수 없었습니다(옛 CRT 섀시는 화면 뒤가 막힌 상자). 그림을 그리는 화면 묶음은 TV마다 묶음이 바뀌어 판정을 달지 않으므로,
// 몸 묶음의 레이캐스트만 몸 + 그림 자리를 덮는 상자(lib/panels의 panelHitBox)로 바꿉니다. 그리는 지오메트리·드로 콜은 그대로입니다.

const HIT_DEPTH = 0.06;
const hitBoxes = new WeakMap<BufferGeometry, BufferGeometry>();

function hitGeometry(geometry: BufferGeometry): BufferGeometry {
  let hit = hitBoxes.get(geometry);
  if (!hit) {
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const bounds = geometry.boundingBox!;
    const box = panelHitBox({ min: bounds.min.toArray(), max: bounds.max.toArray() }, PICTURE, HIT_DEPTH);
    hit = new BoxGeometry(box.max[0] - box.min[0], box.max[1] - box.min[1], box.max[2] - box.min[2]);
    hit.translate((box.max[0] + box.min[0]) / 2, (box.max[1] + box.min[1]) / 2, (box.max[2] + box.min[2]) / 2);
    hit.computeBoundingSphere();
    hit.computeBoundingBox();
    hitBoxes.set(geometry, hit);
  }
  return hit;
}

/** 몸 묶음(InstancedMesh)의 raycast 대신 쓰는 함수: 인스턴스마다 판정 상자로 맞힘(instanceId는 그대로) */
export function panelRaycast(this: InstancedMesh, raycaster: Raycaster, intersects: Intersection[]): void {
  const geometry = this.geometry;
  this.geometry = hitGeometry(geometry);
  try {
    InstancedMesh.prototype.raycast.call(this, raycaster, intersects);
  } finally {
    this.geometry = geometry;
  }
}

export function applyBody(mesh: InstancedMesh | null, geometry: BufferGeometry, material: MeshStandardMaterial): void {
  if (!mesh) return;
  mesh.geometry = geometry;
  mesh.material = material;
  mesh.computeBoundingSphere();
}

// ---------- 탑 TV마다의 몸과 색 ----------

/** 탑 TV마다(TOWER_TVS 순서) 몸의 종류 */
export const PANEL_PICKS = TOWER_TVS.map((tv) =>
  panelPick({ id: tv.id, size: tv.tower?.size ?? 1, pushed: tv.tower?.pushed ?? 0 }, TOWER.panels),
);
const GRAPHITE = new Color(...TOWER.panels.graphite);
const SILVER = new Color(1, 1, 1);
/** 탑 TV마다 곱할 몸 색(은색 그대로 또는 흑연색) */
export const PANEL_TINTS = PANEL_PICKS.map((pick) => (pick.silver ? SILVER : GRAPHITE));
/** 몸의 종류별 TV 번호 */
export function panelIndices(body: PanelBody): number[] {
  return PANEL_PICKS.flatMap((pick, index) => (pick.body === body ? [index] : []));
}
