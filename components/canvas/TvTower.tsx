import { useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { useFrame, type ThreeElements, type ThreeEvent } from "@react-three/fiber";
import {
  Color,
  DoubleSide,
  InstancedBufferAttribute,
  Matrix4,
  SRGBColorSpace,
  ShapeGeometry,
  TextureLoader,
  type BufferGeometry,
  type Group,
  type InstancedMesh,
  type Texture,
} from "three";
import { SCREEN_CENTER } from "@/config/monitors";
import type { SkyPalette } from "@/config/sky";
import { TOWER } from "@/config/tower";
import type { TrendVideo } from "@/config/trends";
import { azimuthBins, type Rgb } from "@/lib/light";
import { STATIC_TILE, pickVersion, tileId, tvLook, type LookConfig } from "@/lib/look";
import { QUIET_START } from "@/lib/noise";
import { BROKEN_PATTERNS, isBroken } from "@/lib/screens";
import { useGridStore } from "@/lib/store";
import { TOWER_CORES, TOWER_TIERS, TOWER_TVS, towerBigFrame, type TvUnit } from "@/lib/tvs";
import { youtubePosterUrl } from "@/lib/youtube";
import { substituteTile } from "@/lib/youtubePolicy";
import { madeForKidsOf, useThumbnailsShown } from "./youtubeGate";
import { createBrokenTextures } from "./brokenGlass";
import { CHASSIS, DARK_GLASS, FRONT_Z, TRIM_SHAPE, createBigChassisGeometry } from "./crtGeometry";
import { CrtOverlayMaterial } from "./crtOverlay";
import type { GradientAtlas } from "./gradientAtlas";
import { FloorPool, GLOW_GEOMETRY, NO_RAYCAST, ScreenGlowMaterial, useTowerLight } from "./screenLight";
import { TvScreen, type ScreenLook } from "./TvScreen";
import { CHASSIS_GEOMETRY, SCREEN_GEOMETRY, SCREEN_POINTS, STEP_CHASSIS_GEOMETRY, TV_MATRICES } from "./towerParts";
import { TowerNoise } from "./TowerNoise";
import { AntennaMast } from "./Antenna";
import { PANEL_TINTS, applyBody, panelRaycast, panelIndices, useTowerBodies, type TowerBodies } from "./panelBodies";
import { noiseSignals } from "./noiseSignals";
import { escapeSignals } from "./escapeSignals";
import { escapeCutAt } from "@/lib/escape";

// 세계 중앙의 TV 타워(백남준 〈다다익선〉에서 가져온 단형 탑).
//
// TV가 약 1,000대라 한 대씩 메시로 만들면 드로 콜과 React 노드가 그만큼 늘어납니다. 그래서
// - 섀시는 InstancedMesh 넷(제자리의 TV, 계단의 디딤돌로 밀려 나온 TV, 2×2칸짜리 큰 TV, 3×3칸짜리 큰 TV),
// - 화면은 "그림별" InstancedMesh(gradient의 판마다 하나, 지지직 화면 하나, 깨진 화면의 무늬마다 하나, 꺼진 화면 하나)로 그립니다.
// 같은 그림의 화면은 같은 텍스처를 쓰고 내장 재질만으로 WebGPU와 WebGL2 양쪽에서 동작합니다.
// 썸네일이 제각각인 Trend 화면만 한 대씩 따로 그리고, DOM 화면(<Html>)은 줌인했거나 스트리밍 중인 TV에만 붙입니다.
//
// 같은 그림을 쓰는 TV가 서로 달라 보이도록 TV마다 두 가지를 다르게 줍니다. 둘 다 인스턴스 속성이라
// 텍스처도 드로 콜도 늘지 않습니다(어느 TV가 어떤 값인지는 lib/look.ts가 id에서 정합니다).
// - 반전: 화면 면의 인스턴스 행렬에 좌우·상하 뒤집기(-1배)를 곱합니다. 뒤집힌 면은 감기는 방향이 반대라
//   앞면만 그리는 재질에서는 사라지므로 화면 재질을 DoubleSide로 둡니다(조명을 받지 않는 재질이라 모습은 같습니다).
// - 색조·밝기: 인스턴스 색(setColorAt). 내장 재질이 텍스처 색에 곱합니다. 지지직·깨진 화면에는 밝기만 곱합니다.
//
// 켜진 텍스처 화면(gradient, 지지직, 깨짐) 위에는 주사선·비네트 덮개를 InstancedMesh 하나로 한 번 더 그립니다
// (crtOverlay.tsx). 꺼진 화면은 이미 어두운 유리 재질이라 덮개를 얹지 않습니다.
//
// YouTube 썸네일(Phase 14e, 정책): 고치지 않고 보여 줍니다. 덮개·색조·밝기·안개·반전을 주지 않고, 노이즈·깨기·꺼짐·탈출·미래 장면처럼
// 효과가 걸리는 동안(youtubeGate의 useThumbnailsShown이 false)은 그 TV를 우리 gradient 판(lib/youtubePolicy의 substituteTile)으로
// 먼저 바꿔 효과가 우리 그림에만 걸리게 합니다.
//
// 후처리 없이 흉내 내는 빛(screenLight.tsx): 덮개 그림에 구운 유리 반사(덮개의 인스턴스 색이 시선 각에 따른 세기),
// 켜진 화면 둘레의 번짐(InstancedMesh 하나, 가산 혼합), 타워 밑동 바닥의 빛 웅덩이(원판 하나). 드로 콜은 둘이 늡니다.

const TRIM_GEOMETRY = new ShapeGeometry(TRIM_SHAPE);

/** 첫 프레임 전에 덮개의 인스턴스 색을 만들어 두는 검정(반사 0). 세기는 매 프레임 useTowerLight가 넣습니다. */
const NO_GLASS = TOWER_TVS.map(() => new Color(0, 0, 0));
const isStep = (tv: TvUnit) => (tv.tower?.pushed ?? 0) > 0;
const sizeOf = (tv: TvUnit) => tv.tower?.size ?? 1;
/** 제자리의 TV와, 계단의 디딤돌로 밀려 나온 TV의 번호(TOWER_TVS의 인덱스) */
const WALL_TVS = TOWER_TVS.flatMap((tv, index) => (isStep(tv) || sizeOf(tv) > 1 ? [] : [index]));
const STEP_TVS = TOWER_TVS.flatMap((tv, index) => (isStep(tv) && sizeOf(tv) === 1 ? [index] : []));
// 큰 TV(2×2칸, 3×3칸)는 크기마다 섀시가 따로입니다. 베젤을 같은 두께로 얇게 두려면 모양이 달라야 하기 때문입니다.
// 화면 면은 보통 TV와 같은 묶음에 들어갑니다(인스턴스 행렬의 크기만 다름).
const BIG_CHASSIS = [2, 3]
  .map((size) => ({ size, indices: TOWER_TVS.flatMap((tv, index) => (sizeOf(tv) === size ? [index] : [])) }))
  .filter((group) => group.indices.length > 0)
  .map((group) => ({ ...group, geometry: createBigChassisGeometry(towerBigFrame(group.size).local) }));

/** 2026 화면 몸(Phase 13d)의 묶음: 평면(벽의 보통 TV·큰 TV), 곡면(벽의 보통 TV 일부), 밟는 상자(디딤돌·내민 큰 TV). 드로 콜 셋(옛 섀시는 넷) */
const PANEL_GROUPS = (["flat", "curved", "block"] as const).map((body) => ({ body, indices: panelIndices(body) }));

/** 섀시 묶음들. 2026 화면 모델이 오기 전(또는 못 받았을 때)에는 옛 CRT 섀시 넷을 그립니다. */
function TowerChassis({ onActivate }: { onActivate: (tv: TvUnit) => void }) {
  const bodies = useTowerBodies();
  if (!bodies) {
    return (
      <>
        <Chassis geometry={CHASSIS_GEOMETRY} indices={WALL_TVS} onActivate={onActivate} />
        <Chassis geometry={STEP_CHASSIS_GEOMETRY} indices={STEP_TVS} onActivate={onActivate} />
        {BIG_CHASSIS.map((group) => (
          <Chassis key={group.size} geometry={group.geometry} indices={group.indices} onActivate={onActivate} />
        ))}
      </>
    );
  }
  return (
    <>
      {PANEL_GROUPS.map((group) => (
        <Chassis
          key={group.body}
          geometry={bodies[group.body]}
          indices={group.indices}
          onActivate={onActivate}
          panel={{ bodies, geometry: bodies[group.body] }}
        />
      ))}
    </>
  );
}

const STRUCTURE = { color: "#0c0c0e", roughness: 0.55, metalness: 0.45 } as const;
/** 턱 판이 TV 앞면 모서리보다 바깥으로 나오는 길이 */
const PLATE_OVERHANG = 0.03;

interface BatchProps extends Omit<ThreeElements["instancedMesh"], "args" | "ref"> {
  geometry: BufferGeometry;
  /** 이 묶음에 들어가는 TV의 번호(TOWER_TVS의 인덱스) */
  indices: readonly number[];
  /** TV별 행렬(TOWER_TVS와 같은 순서). 주지 않으면 TV의 제자리 행렬입니다. */
  matrices?: readonly Matrix4[];
  /** TV별로 곱할 색(TOWER_TVS와 같은 순서). 주지 않으면 색을 곱하지 않습니다. */
  colors?: readonly Color[];
  /** 바깥에서 인스턴스 색을 매 프레임 고쳐 쓸 때 넘기는 ref */
  meshRef?: RefObject<InstancedMesh | null>;
  children: ReactNode;
}

/** 같은 지오메트리·재질을 쓰는 TV들을 드로 콜 하나로 그립니다. */
function Batch({ geometry, indices, matrices = TV_MATRICES, colors, meshRef, children, ...props }: BatchProps) {
  const own = useRef<InstancedMesh>(null);
  const mesh = meshRef ?? own;

  useLayoutEffect(() => {
    const target = mesh.current;
    if (!target) return;
    if (colors && !target.instanceColor) {
      // 첫 프레임 전에 만들어 두어, 처음부터 인스턴스 색이 있는 셰이더로 컴파일되게 합니다.
      const white = new Float32Array(target.instanceMatrix.count * 3).fill(1);
      target.instanceColor = new InstancedBufferAttribute(white, 3);
    }
    indices.forEach((tvIndex, slot) => {
      target.setMatrixAt(slot, matrices[tvIndex]);
      if (colors) target.setColorAt(slot, colors[tvIndex]);
    });
    target.count = indices.length;
    target.instanceMatrix.needsUpdate = true;
    if (target.instanceColor) target.instanceColor.needsUpdate = true;
    // 절두체 컬링과 레이캐스트가 쓰는 경계 구는 인스턴스 배치가 바뀔 때마다 다시 구해야 합니다.
    target.computeBoundingSphere();
  }, [indices, matrices, colors, mesh]);

  return (
    <instancedMesh ref={mesh} args={[geometry, undefined, TOWER_TVS.length]} {...props}>
      {children}
    </instancedMesh>
  );
}

interface ChassisProps {
  geometry: BufferGeometry;
  indices: readonly number[];
  onActivate: (tv: TvUnit) => void;
  /** 2026 화면 몸(Phase 13d): 주면 그 지오메트리·재질로 바꾸고 TV마다 은색·흑연색을 곱합니다. */
  panel?: { bodies: TowerBodies; geometry: BufferGeometry };
}

/** 섀시 묶음: 드로 콜 하나. 포인터 이벤트도 여기서 받아, 묶음 안의 순서(instanceId)로 어느 TV인지 알아냅니다. */
function Chassis({ geometry, indices, onActivate, panel }: ChassisProps) {
  const setHovered = useGridStore((state) => state.setHovered);
  const tvAt = (instanceId: number | undefined) => (instanceId === undefined ? undefined : TOWER_TVS[indices[instanceId]]);
  const mesh = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    if (!panel) return;
    applyBody(mesh.current, panel.geometry, panel.geometry === panel.bodies.block ? panel.bodies.blockMaterial : panel.bodies.material);
    // 화면을 누르면 그 TV(Phase 16a): 몸 + 그림 자리를 덮는 상자로 판정(panelBodies의 panelRaycast)
    if (mesh.current) mesh.current.raycast = panelRaycast;
  }, [panel]);
  return (
    <Batch
      meshRef={mesh}
      colors={panel ? PANEL_TINTS : undefined}
      geometry={geometry}
      indices={indices}
      onPointerOver={(event) => {
        event.stopPropagation(); // 뒤에 겹친 TV까지 함께 강조되지 않게 합니다
        const tv = tvAt(event.instanceId);
        // 고장 난 TV도 가리킨 것으로 적어 둡니다. 안내(HUD)가 고장이라고 알리는 데 쓰고, 테두리와 손 모양 커서는 켜지 않습니다.
        if (tv) setHovered(tv.id);
      }}
      onPointerOut={(event) => {
        const id = tvAt(event.instanceId)?.id ?? null;
        if (useGridStore.getState().hoveredId === id) setHovered(null);
      }}
      onClick={(event) => {
        event.stopPropagation();
        const tv = tvAt(event.instanceId);
        if (event.delta > 6 || !tv) return; // 시점 드래그 끝의 pointerup은 클릭이 아닙니다
        onActivate(tv);
      }}
    >
      <meshStandardMaterial {...CHASSIS} />
    </Batch>
  );
}

// ---------- Trend 썸네일 ----------
// 영상마다 텍스처가 달라 인스턴싱할 수 없습니다. 같은 영상은 한 번만 내려받아 함께 씁니다.
const thumbnails = {
  /** 영상 ID → 텍스처. null은 불러오지 못한 영상입니다. */
  textures: new Map<string, Texture | null>(),
  pending: new Set<string>(),
  listeners: new Set<() => void>(),
  version: 0,
  generation: 0,
};

function requestThumbnail(videoId: string): void {
  if (thumbnails.textures.has(videoId) || thumbnails.pending.has(videoId)) return;
  thumbnails.pending.add(videoId);
  const generation = thumbnails.generation;
  const settle = (texture: Texture | null) => {
    thumbnails.pending.delete(videoId);
    if (generation !== thumbnails.generation) {
      texture?.dispose(); // 타워가 사라진 뒤에 도착한 응답
      return;
    }
    thumbnails.textures.set(videoId, texture);
    thumbnails.version += 1;
    thumbnails.listeners.forEach((listener) => listener());
  };
  // i.ytimg.com은 CORS를 허용하므로(Access-Control-Allow-Origin: *) 텍스처로 올릴 수 있습니다.
  new TextureLoader().load(
    youtubePosterUrl(videoId),
    (texture) => {
      // 없는 영상이면 YouTube가 120×90 자리표시 이미지를 돌려줍니다.
      if ((texture.image as HTMLImageElement).naturalWidth <= 120) {
        texture.dispose();
        settle(null);
        return;
      }
      texture.colorSpace = SRGBColorSpace;
      settle(texture);
    },
    undefined,
    () => settle(null),
  );
}

function disposeThumbnails(): void {
  thumbnails.generation += 1;
  thumbnails.textures.forEach((texture) => texture?.dispose());
  thumbnails.textures.clear();
  thumbnails.pending.clear();
}

function subscribeThumbnails(listener: () => void): () => void {
  thumbnails.listeners.add(listener);
  return () => thumbnails.listeners.delete(listener);
}

/** 플레이어를 띄우기 전의 Trend 화면: 썸네일을 입힌 면 */
function Thumbnail({ tv, videoId }: { tv: TvUnit; videoId: string }) {
  useSyncExternalStore(subscribeThumbnails, () => thumbnails.version);
  useEffect(() => requestThumbnail(videoId), [videoId]);
  const texture = thumbnails.textures.get(videoId);
  return (
    // 지오메트리와 텍스처를 다른 화면과 함께 쓰므로, 이 메시가 사라질 때 R3F가 그것들까지 해제하지 않게 합니다.
    // 썸네일은 원본 그대로: 톤 매핑·안개·인스턴스 색 없이 그립니다.
    <mesh geometry={SCREEN_GEOMETRY} position={tv.position} rotation={tv.rotation} scale={tv.scale} dispose={null}>
      {texture ? <meshBasicMaterial map={texture} toneMapped={false} fog={false} /> : <meshStandardMaterial {...DARK_GLASS} />}
    </mesh>
  );
}

/** 화면 개구부를 두르는 강조 테두리 하나. 대상이 없으면 숨겨 둡니다. */
function Trim({ tv, opacity }: { tv: TvUnit | undefined; opacity: number }) {
  // 메시는 늘 두고 자리만 옮깁니다. 커서가 TV를 스칠 때마다 메시와 재질을 만들었다 버리지 않습니다.
  const at = tv ?? TOWER_TVS[0];
  return (
    <group position={at.position} rotation={at.rotation} scale={at.scale} visible={tv !== undefined}>
      <mesh geometry={TRIM_GEOMETRY} position={[0, 0, FRONT_Z + 0.001]}>
        <meshBasicMaterial color={at.accentColor} transparent opacity={opacity} depthWrite={false} toneMapped={false} />
      </mesh>
    </group>
  );
}

const towerTv = (id: string | null) => (id?.startsWith("tw-") ? TOWER_TVS.find((tv) => tv.id === id) : undefined);

/** 줌인한 TV는 은은하게, 커서가 올라갔거나 C로 고를 수 있는 TV는 또렷하게 테두리를 켭니다. */
function Highlights() {
  const focusedId = useGridStore((state) => state.focusedId);
  const pointedId = useGridStore((state) => {
    // 고장 난 TV는 조작할 수 없으므로 커서를 올려도 테두리를 켜지 않습니다.
    const hovered = state.hoveredId !== null && !isBroken(state.screens[state.hoveredId]) ? state.hoveredId : null;
    return hovered ?? state.nearbyId;
  });
  return (
    <>
      <Trim tv={towerTv(focusedId)} opacity={0.4} />
      <Trim tv={pointedId === focusedId ? undefined : towerTv(pointedId)} opacity={1} />
    </>
  );
}

function stop(event: ThreeEvent<PointerEvent | MouseEvent>) {
  event.stopPropagation();
}

/** TV마다 다른 모습을 그리는 데 쓰는 값(TOWER_TVS와 같은 순서) */
interface TowerLooks {
  /** 화면 면의 행렬: TV의 행렬에 좌우·상하 반전을 곱한 것 */
  matrices: Matrix4[];
  /** 화면에 곱하는 색(색조 × 밝기). gradient 화면에 씁니다. */
  colors: Color[];
  /** 색조를 뺀 밝기만(회색). 지지직 화면은 흑백 노이즈여야 하고 깨진 유리의 금도 흰색이어야 해서 이쪽을 씁니다. */
  shades: Color[];
  /** 색조 × 밝기(sRGB 기준 계수). 화면 둘레 번짐과 바닥 빛 웅덩이의 색에 씁니다. */
  tints: Rgb[];
  /** DOM 화면이 같은 모습을 내는 데 쓰는 값(tint와 shade는 CSS 색, 곱하지 않을 때는 null) */
  screens: Array<{ pick: number; flipX: boolean; flipY: boolean; tint: string | null; shade: string | null }>;
}

function buildLooks(config: LookConfig): TowerLooks {
  // 화면은 섀시 중심에서 조금 위에 있으므로, 화면 중심을 기준으로 뒤집어야 제자리에 남습니다.
  const toCenter = new Matrix4().makeTranslation(SCREEN_CENTER[0], SCREEN_CENTER[1], 0);
  const fromCenter = new Matrix4().makeTranslation(-SCREEN_CENTER[0], -SCREEN_CENTER[1], 0);
  const looks: TowerLooks = { matrices: [], colors: [], shades: [], tints: [], screens: [] };
  const cssColor = (rgb: readonly number[]) =>
    rgb.every((value) => value === 1) ? null : `rgb(${rgb.map((value) => (value * 255).toFixed(1)).join(" ")})`;
  TOWER_TVS.forEach((tv, index) => {
    const { pick, flipX, flipY, tint } = tvLook(tv.id, config);
    const flip = new Matrix4().makeScale(flipX ? -1 : 1, flipY ? -1 : 1, 1);
    looks.matrices.push(
      flipX || flipY ? TV_MATRICES[index].clone().multiply(toCenter).multiply(flip).multiply(fromCenter) : TV_MATRICES[index],
    );
    // tint는 화면에 보이는 값(sRGB) 기준의 계수입니다. 재질은 선형 색 공간에서 곱하므로 선형 값으로 바꿔 넣습니다.
    // 그러면 결과가 "보이는 값 × 계수"에 가까워져, 같은 색을 CSS로 곱하는 DOM 화면과 맞습니다.
    looks.colors.push(new Color().setRGB(tint[0], tint[1], tint[2], SRGBColorSpace));
    looks.tints.push(tint);
    // 색조는 가장 밝은 채널을 1로 둔 색이므로, 가장 큰 채널이 곧 그 TV의 밝기입니다.
    const level = Math.max(...tint);
    looks.shades.push(new Color().setRGB(level, level, level, SRGBColorSpace));
    looks.screens.push({ pick, flipX, flipY, tint: cssColor(tint), shade: cssColor([level, level, level]) });
  });
  return looks;
}

const NO_TVS: readonly number[] = [];

interface TvTowerProps {
  atlas: GradientAtlas;
  /** TV마다 다른 모습의 설정(config/tower.ts의 look, 주소의 쿼리로 덮어쓴 값) */
  look: LookConfig;
  trends: readonly TrendVideo[];
  /** 켜진 텍스처 화면에 얹는 주사선·비네트 그림. null이면 덮개를 그리지 않습니다(`?look=plain`). */
  overlay: Texture | null;
  /** 지금 시각의 색 묶음(화면 둘레 번짐과 바닥 빛 웅덩이의 세기) */
  palette: SkyPalette;
  onActivate: (tv: TvUnit) => void;
}

export function TvTower({ atlas, look, trends, overlay, palette, onActivate }: TvTowerProps) {
  const screens = useGridStore((state) => state.screens);
  const streamSince = useGridStore((state) => state.streamSince);
  const focusedId = useGridStore((state) => state.focusedId);
  // 7c 질문(과 탈출): 모든 화면이 꺼지므로 줌인·재생 중인 탑 TV의 DOM 화면(겹 판보다 위)도 띄우지 않음(Phase 13b의 남은 일)
  const quiet = useGridStore((state) => state.era.progress >= QUIET_START || state.escape !== "idle");
  // 효과가 걸리는 동안은 YouTube 화면을 우리 gradient 판으로 바꿈(Phase 14e)
  const thumbnailsShown = useThumbnailsShown();

  useEffect(() => disposeThumbnails, []);

  const looks = useMemo(() => buildLooks(look), [look]);
  // 깨진 화면의 그림은 정지 그림이라 한 번만 그립니다.
  const brokenTextures = useMemo(() => createBrokenTextures(), []);
  useEffect(() => () => brokenTextures.forEach((texture) => texture.dispose()), [brokenTextures]);

  // TV를 화면에 띄울 그림별로 나눕니다. 화면 상태가 바뀔 때만 다시 계산합니다.
  const layout = useMemo(() => {
    const off: number[] = [];
    const tiles = new Map<string, number[]>(atlas.tileIds.map((id) => [id, []]));
    const broken: number[][] = Array.from({ length: BROKEN_PATTERNS }, () => []);
    const posters: Array<{ tv: TvUnit; videoId: string }> = [];
    /** 덮개(주사선·유리 반사)를 얹는 TV: 켜진 텍스처 화면(DOM 화면과 꺼진 화면은 빼고) */
    const lit: number[] = [];
    /** 둘레가 번지는 TV: 덮개를 얹는 TV에서 깨진 화면을 뺀 것. 색(sRGB)은 그 화면 그림의 평균색 × TV의 색조입니다. */
    const glow: number[] = [];
    const glowRgb: Rgb[] = TOWER_TVS.map(() => [0, 0, 0]);
    const dom: Array<{ tv: TvUnit; look: ScreenLook | undefined }> = [];
    const gradientTiles = atlas.tileIds.filter((id) => id !== STATIC_TILE);
    TOWER_TVS.forEach((tv, index) => {
      const screen = screens[tv.id];
      const own = looks.screens[index];
      // 이 TV가 쓰는 아틀라스 그림: gradient는 종류와 TV가 고른 판, 지지직 화면은 한 장을 함께 씁니다.
      // 효과가 걸리는 동안의 YouTube 화면은 TV마다 정해진 gradient 판(우리 그림)입니다.
      const tile =
        screen?.kind === "gradient"
          ? tileId(screen.gradientId, pickVersion(own.pick, atlas.versions(screen.gradientId)))
          : screen?.kind === "static"
            ? STATIC_TILE
            : screen?.kind === "youtube" && !thumbnailsShown
              ? substituteTile(tv.id, gradientTiles)
              : undefined;
      if (screen && !quiet && (tv.id === focusedId || tv.id in streamSince)) {
        // DOM 화면도 같은 그림을 같은 반전·색조로 그려, 줌인할 때 모습이 바뀌지 않습니다.
        const tint = tile === STATIC_TILE ? own.shade : own.tint;
        dom.push({ tv, look: tile ? { tile, flipX: own.flipX, flipY: own.flipY, tint } : undefined });
      } else if (tile && tiles.has(tile)) {
        tiles.get(tile)?.push(index);
        lit.push(index);
        glow.push(index);
        // 지지직 화면은 흑백이라 색조를 빼고 밝기만 곱합니다(화면 묶음의 shades와 같음).
        const tint = looks.tints[index];
        const level = Math.max(...tint);
        const base = atlas.tileColor(tile) ?? TOWER.light.staticGlow;
        glowRgb[index] = base.map((value, k) => value * (tile === STATIC_TILE ? level : tint[k])) as Rgb;
      } else if (screen?.kind === "broken") {
        broken[screen.pattern % BROKEN_PATTERNS].push(index);
        lit.push(index);
      } else if (screen?.kind === "youtube") {
        // 썸네일 위에는 덮개(주사선·유리 반사)를 얹지 않습니다(lit에 넣지 않음). 둘레 번짐은 화면 바깥(그림의 화면 자리는 알파 0)이라 둡니다.
        posters.push({ tv, videoId: screen.videoId });
        glow.push(index);
        const level = Math.max(...looks.tints[index]);
        glowRgb[index] = TOWER.light.posterGlow.map((value) => value * level) as Rgb;
      } else off.push(index);
    });
    const glowColors = glowRgb.map(([r, g, b]) => new Color().setRGB(r, g, b, SRGBColorSpace));
    // 바닥 빛 웅덩이의 색: 맨 아래 단에서 번지는 화면의 색을 방위마다 모읍니다.
    const ground = TOWER_TIERS[0]?.yMax ?? 0;
    const poolBins = azimuthBins(
      glow
        .filter((index) => SCREEN_POINTS[index].center.y < ground)
        .map((index) => ({ angle: Math.atan2(SCREEN_POINTS[index].center.x, SCREEN_POINTS[index].center.z), color: glowRgb[index] })),
      TOWER.light.pool.bins,
    );
    return { off, tiles, broken, posters, dom, lit, glow, glowColors, poolBins };
  }, [screens, streamSince, focusedId, atlas, looks, quiet, thumbnailsShown]);

  const top = TOWER_TIERS.at(-1)?.yMax ?? 0;

  // 7b ② 필터 버블이 번지게 할 그림: TV 번호의 지금 그림(gradient 판). 꺼짐·깨짐·지지직은 없음(TowerNoise가 gradient 판으로 대신함).
  // YouTube 화면은 썸네일이 아니라 그 TV를 대신하는 gradient 판입니다(Phase 14e: 썸네일은 복제·버블·깜빡임에 쓰지 않음).
  const pictureOf = useMemo(
    () =>
      (index: number): Texture | null => {
        const screen = screens[TOWER_TVS[index].id];
        if (screen?.kind === "gradient") {
          return atlas.texture(tileId(screen.gradientId, pickVersion(looks.screens[index].pick, atlas.versions(screen.gradientId)))) ?? null;
        }
        if (screen?.kind === "youtube") {
          const tile = substituteTile(TOWER_TVS[index].id, atlas.tileIds.filter((id) => id !== STATIC_TILE));
          return tile ? (atlas.texture(tile) ?? null) : null;
        }
        return null;
      },
    [screens, atlas, looks],
  );
  const fallbackPicture = useMemo(() => atlas.texture(atlas.tileIds.find((id) => id !== STATIC_TILE) ?? STATIC_TILE) ?? null, [atlas]);

  // 유리 반사는 덮개 그림에 함께 구웠으므로 덮개가 있을 때만 켭니다(?look=plain이면 덮개도 반사도 번짐도 없음).
  const overlayMesh = useRef<InstancedMesh>(null);
  const glowMesh = useRef<InstancedMesh>(null);
  const glass = overlay !== null && look.glass > 0;
  // 7c 질문: 화면이 모두 꺼지므로 화면 빛(번짐·바닥 웅덩이)과 주사선 덮개도 끔(꺼진 화면은 TowerNoise가 덮음)
  const pool = useRef<Group>(null);
  useFrame(() => {
    // 탈출(Phase 15a): 암전 한가운데(escapeCutAt, 화면이 다 검을 때)부터는 깨진 화면의 빛도 끔. 무너지는 더미(Escape)에는 번짐·웅덩이가 없어
    // 탑이 더미로 바뀌는 순간(무너짐 시작) 둘레의 색 번짐이 한꺼번에 사라지지 않게 미리 꺼 둠
    const cut = useGridStore.getState().escape !== "idle" && escapeSignals.elapsed >= escapeCutAt();
    const quiet = noiseSignals.state.quiet || cut;
    if (glowMesh.current) glowMesh.current.visible = !quiet;
    if (overlayMesh.current) overlayMesh.current.visible = !quiet;
    if (pool.current) pool.current.visible = !quiet;
  });
  useTowerLight({
    points: SCREEN_POINTS,
    overlay: overlayMesh,
    lit: layout.lit,
    glow: glowMesh,
    glowIndices: layout.glow,
    glowColors: layout.glowColors,
    glass: glass ? look.glass : 0,
  });

  return (
    <group>
      {/* 섀시: 2026 화면 몸 셋(평면·곡면·밟는 상자), 모델이 오기 전에는 옛 CRT 섀시 넷(제자리, 디딤돌, 큰 TV 크기마다) */}
      <TowerChassis onActivate={onActivate} />

      {/* 화면: 그림별 묶음. gradient의 판들과 지지직 화면은 아틀라스가 주기적으로 다시 그리는 텍스처입니다. */}
      {atlas.tileIds.map((tile) => (
        <Batch
          key={tile}
          geometry={SCREEN_GEOMETRY}
          indices={layout.tiles.get(tile) ?? NO_TVS}
          matrices={looks.matrices}
          colors={tile === STATIC_TILE ? looks.shades : looks.colors}
        >
          <meshBasicMaterial map={atlas.texture(tile) ?? null} toneMapped={false} side={DoubleSide} />
        </Batch>
      ))}
      {/* 깨진 화면: 무늬마다 정지 그림 하나 */}
      {brokenTextures.map((texture, pattern) => (
        <Batch
          key={`broken-${pattern}`}
          geometry={SCREEN_GEOMETRY}
          indices={layout.broken[pattern]}
          matrices={looks.matrices}
          colors={looks.shades}
        >
          <meshBasicMaterial map={texture} toneMapped={false} side={DoubleSide} />
        </Batch>
      ))}
      <Batch geometry={SCREEN_GEOMETRY} indices={layout.off}>
        <meshStandardMaterial {...DARK_GLASS} />
      </Batch>
      {layout.posters.map(({ tv, videoId }) => (
        <Thumbnail key={tv.id} tv={tv} videoId={videoId} />
      ))}
      {/* 주사선·비네트 덮개: 켜진 텍스처 화면 전부를 드로 콜 하나로. 반전하지 않은 행렬이라 주사선은 언제나 가로입니다. */}
      {overlay && (
        <Batch meshRef={overlayMesh} geometry={SCREEN_GEOMETRY} indices={layout.lit} colors={glass ? NO_GLASS : undefined}>
          <CrtOverlayMaterial map={overlay} glass={glass} />
        </Batch>
      )}
      {/* 켜진 화면 둘레의 번짐: 화면보다 조금 큰 판을 가산 혼합으로 드로 콜 하나에. 포인터 판정에서 뺍니다. */}
      {look.glow > 0 && (
        <Batch meshRef={glowMesh} geometry={GLOW_GEOMETRY} indices={layout.glow} colors={layout.glowColors} raycast={NO_RAYCAST}>
          <ScreenGlowMaterial opacity={palette.screenGlow * look.glow} />
        </Batch>
      )}
      {/* 타워 밑동 둘레 바닥의 빛 웅덩이 */}
      <group ref={pool}>
        <FloorPool bins={layout.poolBins} strength={palette.floorPool} />
      </group>
      {/* 7b 노이즈: 필터 버블의 같은 그림·먼 화면의 깜빡임, 7c에 모든 화면을 끄는 겹(드로 콜 둘) */}
      <TowerNoise pictureOf={pictureOf} fallback={fallbackPicture} />
      <Highlights />

      {/* DOM 화면: 줌인했거나 스트리밍 중인 TV만 */}
      {layout.dom.map(({ tv, look: screenLook }) => {
        const screen = screens[tv.id];
        const trend = screen.kind === "youtube" ? trends.find((item) => item.videoId === screen.videoId) : undefined;
        return (
          <group key={tv.id} position={tv.position} rotation={tv.rotation} scale={tv.scale}>
            <TvScreen
              screen={screen}
              streaming={tv.id in streamSince}
              interactive={tv.id === focusedId}
              accent={tv.accentColor}
              title={`${tv.codeName} — YouTube 영상`}
              osd={{ codeName: tv.codeName, label: trend?.title ?? tv.label }}
              look={screenLook}
              thumbnails={thumbnailsShown}
              madeForKids={screen.kind === "youtube" ? madeForKidsOf(screen.videoId) : null}
              substitute={screenLook}
            />
          </group>
        );
      })}

      {/* 구조물: 단마다 TV 뒤를 막는 속 기둥과 캐릭터가 서는 턱 판, 꼭대기의 안테나.
          핸들러를 달아 두어야 포인터가 이것을 뚫고 반대편 TV를 고르지 않습니다. */}
      <group onPointerOver={stop} onClick={stop}>
        {TOWER_TIERS.map((tier) => {
          const height = tier.yMax - tier.yMin - TOWER.plate;
          const core = TOWER_CORES[tier.index];
          const plate = tier.outerRadius + PLATE_OVERHANG;
          return (
            <group key={tier.index}>
              <mesh position={[0, tier.yMin + height / 2, 0]}>
                <cylinderGeometry args={[core, core, height, 48, 1, true]} />
                <meshStandardMaterial {...STRUCTURE} />
              </mesh>
              <mesh position={[0, tier.yMax - TOWER.plate / 2, 0]}>
                <cylinderGeometry args={[plate, plate, TOWER.plate, 72]} />
                <meshStandardMaterial {...CHASSIS} />
              </mesh>
            </group>
          );
        })}
        {/* 꼭대기의 안테나(Phase 13d, 옛 첨탑과 빨간 전구를 바꿈). 비컨이 꼭대기 불입니다. */}
        <group position-y={top}>
          <AntennaMast />
        </group>
      </group>
    </group>
  );
}
