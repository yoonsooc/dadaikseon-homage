import { useEffect, useSyncExternalStore } from "react";
import { useThree } from "@react-three/fiber";
import { BoxGeometry, BufferGeometry, Color, Float32BufferAttribute, type InstancedMesh, type MeshStandardMaterial } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { CRT_DIMENSIONS as CRT, SCREEN_CENTER } from "@/config/monitors";
import { TOWER } from "@/config/tower";
import { panelFit, panelPick, type PanelBody } from "@/lib/panels";
import { TOWER_TVS } from "@/lib/tvs";
import { BODY_FRONT_Z, OUTER_HEIGHT, OUTER_WIDTH } from "./crtGeometry";
import { loadPanelModels, type PanelModels } from "./models";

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
  /** 인스턴스 색 없이 흑연색으로 그리는 쪽(미래 전환의 섀시, 7b 복제, 탈출의 더미)의 재질: material의 복제에 색만 흑연색 */
  graphite: MeshStandardMaterial;
}

/** 패널의 유리 면을 그림(SCREEN_CENTER z + 4mm)보다 2mm 뒤에 둡니다. */
const GLASS_Z = SCREEN_CENTER[2] + 0.002;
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

/** 밟는 상자: 옛 디딤돌 섀시의 본체 자리(폭·높이 × 0.985, 깊이 bodyDepth, 앞면 BODY_FRONT_Z)에 평면 패널을 붙임 */
function blockGeometry(panel: BufferGeometry): BufferGeometry {
  const box = new BoxGeometry(OUTER_WIDTH * 0.985, OUTER_HEIGHT * 0.985, CRT.bodyDepth).toNonIndexed();
  box.translate(0, 0, BODY_FRONT_Z - CRT.bodyDepth / 2);
  const [u, v] = backUv(panel);
  box.setAttribute("uv", new Float32BufferAttribute(Array.from({ length: box.getAttribute("position").count }, () => [u, v]).flat(), 2));
  const flatPanel = panel.index ? panel.toNonIndexed() : panel;
  const merged = mergeGeometries([box, flatPanel]);
  box.dispose();
  if (flatPanel !== panel) flatPanel.dispose();
  if (!merged) throw new Error("밟는 상자를 합치지 못했습니다");
  merged.computeBoundingSphere();
  return merged;
}

function buildBodies(models: PanelModels): TowerBodies {
  const flat = fitPanel(models.flat, TOWER.panels.flat);
  const curved = fitPanel(models.curved, TOWER.panels.curved);
  // 밟는 상자의 패널은 정점 속성을 상자와 맞춥니다(위치·노멀·UV)
  for (const name of Object.keys(flat.attributes)) if (!["position", "normal", "uv"].includes(name)) flat.deleteAttribute(name);
  const graphite = models.material.clone();
  graphite.color.setRGB(...TOWER.panels.graphite);
  return { flat, curved, block: blockGeometry(flat), material: models.material, graphite };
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
    loadPanelModels(gl)
      .then((models) => {
        bodies = buildBodies(models);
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
