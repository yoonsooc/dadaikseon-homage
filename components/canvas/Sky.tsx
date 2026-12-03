import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import {
  BoxGeometry,
  DoubleSide,
  Euler,
  Matrix4,
  PlaneGeometry,
  Quaternion,
  SRGBColorSpace,
  TextureLoader,
  Vector3,
  type BufferGeometry,
  type Group,
  type InstancedMesh,
  type MeshBasicMaterial,
  type Texture,
} from "three";
import { SCREEN_CENTER } from "@/config/monitors";
import { SKY, type SkyPalette } from "@/config/sky";
import type { TrendVideo } from "@/config/trends";
import { STATIC_TILE } from "@/lib/look";
import { crtScale, skyPatternLayout, skyScreenLayout, type SkyScreen } from "@/lib/sky";
import { youtubePosterUrl } from "@/lib/youtube";
import { useThumbnailsShown } from "./youtubeGate";
import { NOISE } from "@/config/noise";
import { skyScreensShown } from "@/lib/escape";
import { hash01 } from "@/lib/noise";
import { useGridStore } from "@/lib/store";
import { CHASSIS, DARK_GLASS, createScreenGeometry, createTowerChassisGeometry } from "./crtGeometry";
import { eraLight } from "./eraSignals";
import { NOISE_LEVEL, noiseSignals, setInstances } from "./noiseSignals";
import { MOTIF_COUNT, createCyberArt, motifUv } from "./cyberPattern";
import type { GradientAtlas } from "./gradientAtlas";
import { countUpTo, errorLocal } from "@/lib/screenBots";
import { SKY_ERRORS, SKY_VARIANT } from "./errorPlan";
import { errorTextures } from "./errorScreens";

// 하늘: 탑 위의 거대 스크린과 그 뒤의 사이버 무늬. 둘 다 장식이라 포인터를 받지 않고(raycast 없음),
// 멀리 있어도 또렷하도록 안개를 받지 않습니다(fog = false). 재질은 내장 재질만 씁니다.

/** 포인터 판정에서 빠지게 하는 raycast. 탑 TV의 호버·클릭을 가리지 않습니다. */
const NO_RAYCAST = () => null;

/** 거대 스크린의 자리(config/sky.ts → lib/sky.ts). 시작할 때 한 번만 계산합니다. */
export const SKY_SCREENS = skyScreenLayout(SKY.screens);

const BOX = new BoxGeometry(1, 1, 1);
const PLANE = new PlaneGeometry(1, 1);

function quaternionOf(screen: SkyScreen): Quaternion {
  return new Quaternion().setFromEuler(new Euler(...screen.rotation, "YXZ"));
}

/** 섀시(얇은 판): 화면 뒤로 깊이의 절반만큼 물린 상자 */
function chassisMatrix(screen: SkyScreen): Matrix4 {
  const back = new Vector3(...screen.normal).multiplyScalar(-SKY.screenDepth / 2 + 0.05);
  return new Matrix4().compose(
    new Vector3(...screen.position).add(back),
    quaternionOf(screen),
    new Vector3(screen.width + SKY.screenBezel * 2, screen.height + SKY.screenBezel * 2, SKY.screenDepth),
  );
}

/** 화면 면: 섀시 앞면에서 조금 띄운 판 */
function faceMatrix(screen: SkyScreen): Matrix4 {
  const lift = new Vector3(...screen.normal).multiplyScalar(0.1);
  return new Matrix4().compose(new Vector3(...screen.position).add(lift), quaternionOf(screen), new Vector3(screen.width, screen.height, 1));
}

// 브라운관 TV: 타워 TV의 섀시(뒤로 갈수록 좁아지는 본체 + 돌출 베젤)와 화면(둥근 모서리, 가운데가 볼록) 지오메트리를
// 그대로 키워 씁니다. 지오메트리는 타워 TV 로컬 치수(화면 폭 0.96m)이고, 인스턴스 행렬이 화면 가운데를 원점으로 옮긴 뒤 키웁니다.
const CRT_CHASSIS = createTowerChassisGeometry();
const CRT_SCREEN = createScreenGeometry();

/** 브라운관 TV 하나의 행렬. 섀시·화면·주사선 덮개가 같은 행렬을 씁니다(앞뒤만 crtDepthScale로 줄임). */
function crtMatrix(screen: SkyScreen): Matrix4 {
  const scale = crtScale(screen);
  const local = new Matrix4().makeTranslation(-SCREEN_CENTER[0], -SCREEN_CENTER[1], -SCREEN_CENTER[2]);
  return new Matrix4()
    .compose(new Vector3(...screen.position), quaternionOf(screen), new Vector3(scale, scale, scale * SKY.crtDepthScale))
    .multiply(local);
}

/** 얇은 스크린은 판(PLANE), 브라운관 TV는 볼록한 화면(CRT_SCREEN) */
const faceOf = (screen: SkyScreen) =>
  screen.model === "crt" ? { geometry: CRT_SCREEN as BufferGeometry, matrix: crtMatrix(screen) } : { geometry: PLANE as BufferGeometry, matrix: faceMatrix(screen) };

/** 행렬이 바뀌지 않는 인스턴스 묶음(드로 콜 하나) */
function StaticInstances({ geometry, matrices, children }: { geometry: BufferGeometry; matrices: Matrix4[]; children: ReactNode }) {
  const mesh = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const target = mesh.current;
    if (!target) return;
    matrices.forEach((matrix, index) => target.setMatrixAt(index, matrix));
    target.count = matrices.length;
    target.instanceMatrix.needsUpdate = true;
    target.computeBoundingSphere();
  }, [matrices]);
  return (
    <instancedMesh ref={mesh} args={[geometry, undefined, matrices.length]} raycast={NO_RAYCAST} dispose={null}>
      {children}
    </instancedMesh>
  );
}

const NO_VIDEOS: TrendVideo[] = [];

/** 하늘 오류 겹을 그림 판 앞으로 띄우는 거리(m). 스크린 폭 12~26m에 비해 작아 옆에서 봐도 떠 보이지 않습니다 [추정] */
const SKY_ERROR_LIFT = 0.3;

/** 하늘 오류 겹의 묶음: (모양, 그림)마다 바뀌는 차례의 화면 행렬과 그 l */
const SKY_ERROR_GROUPS = (() => {
  const groups = new Map<string, { geometry: BufferGeometry; variant: number; matrices: Matrix4[]; at: number[] }>();
  for (const index of SKY_ERRORS.order) {
    const screen = SKY_SCREENS[index];
    if (!screen) continue;
    const { geometry, matrix: face } = faceOf(screen);
    // 그림 판보다 법선 쪽으로 띄움(먼 거리에서 polygonOffset만으로는 깊이가 겹쳐 가려질 수 있음)
    const matrix = new Matrix4().makeTranslation(new Vector3(...screen.normal).multiplyScalar(SKY_ERROR_LIFT)).multiply(face);
    const variant = SKY_VARIANT[index];
    const key = `${screen.model}:${variant}`;
    const group = groups.get(key) ?? { geometry, variant, matrices: [], at: [] };
    group.matrices.push(matrix);
    group.at.push(SKY_ERRORS.at[index]);
    groups.set(key, group);
  }
  return [...groups.values()];
})();

/**
 * 하늘 스크린의 오류 겹: 7b가 시작하면 거대 스크린도 하나씩 우리 오류 그림으로 바뀝니다(lib/screenBots, 차례 errorPlan).
 * 그림 판(gradient) 위에 polygonOffset으로 얹고, (모양, 그림)마다 InstancedMesh 하나(드로 콜 여덟 이하)에 앞에서부터 count만 그립니다.
 * 7c에 그림 묶음(faces)이 숨으면 함께 숨습니다.
 */
function SkyErrors() {
  const textures = useMemo(() => errorTextures(), []);
  const meshes = useRef<Array<InstancedMesh | null>>([]);
  const shown = useRef<number[]>([]);
  useLayoutEffect(() => {
    SKY_ERROR_GROUPS.forEach((group, g) => {
      const mesh = meshes.current[g];
      if (!mesh) return;
      group.matrices.forEach((matrix, slot) => mesh.setMatrixAt(slot, matrix));
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      setInstances(mesh, 0);
    });
  }, []);
  useFrame(() => {
    const store = useGridStore.getState();
    const booting = store.boot.marks.frame === undefined;
    const l = errorLocal(store.era.progress);
    SKY_ERROR_GROUPS.forEach((group, g) => {
      const count = booting ? 1 : l < 0 ? 0 : countUpTo(group.at, l);
      if (shown.current[g] === count) return;
      shown.current[g] = count;
      setInstances(meshes.current[g], count);
    });
  });
  return (
    <>
      {SKY_ERROR_GROUPS.map((group, g) => (
        <instancedMesh
          key={g}
          ref={(mesh) => {
            meshes.current[g] = mesh;
          }}
          args={[group.geometry, undefined, group.matrices.length]}
          raycast={NO_RAYCAST}
          dispose={null}
        >
          <meshBasicMaterial map={textures[group.variant] ?? null} toneMapped={false} fog={false} polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-6} />
        </instancedMesh>
      ))}
    </>
  );
}

/** Trend 썸네일을 띄운 거대 스크린 하나(원본 그대로: 톤 매핑·안개·덮개 없음). 불러오기 전과 실패하면 어두운 유리입니다. */
function TrendFace({ screen, videoId }: { screen: SkyScreen; videoId: string }) {
  const [texture, setTexture] = useState<Texture | null>(null);
  useEffect(() => {
    let alive = true;
    let loaded: Texture | null = null;
    // 탑의 Trend 화면과 같은 주소라 브라우저 캐시에서 옵니다. i.ytimg.com은 CORS를 허용합니다.
    new TextureLoader().load(youtubePosterUrl(videoId), (result) => {
      if ((result.image as HTMLImageElement).naturalWidth <= 120 || !alive) {
        result.dispose();
        return;
      }
      result.colorSpace = SRGBColorSpace;
      loaded = result;
      setTexture(result);
    });
    return () => {
      alive = false;
      loaded?.dispose();
    };
  }, [videoId]);
  const { geometry, matrix } = useMemo(() => faceOf(screen), [screen]);
  return (
    <mesh geometry={geometry} matrixAutoUpdate={false} matrix={matrix} raycast={NO_RAYCAST} dispose={null}>
      {texture ? <meshBasicMaterial map={texture} toneMapped={false} fog={false} /> : <meshStandardMaterial {...DARK_GLASS} fog={false} />}
    </mesh>
  );
}

const SKY_REPLICA_CAP = NOISE.excess.skyReplicas[NOISE_LEVEL];

/**
 * 7b ③ 과잉: 하늘 스크린이 스스로 복제되어 둘레로 번집니다. 복제 r은 스크린 r % 16의 면 안에서 고리 차례로 한 칸씩 바깥 자리에 붙고
 * (가로·세로 한 장 크기 간격, 고정 난수로 조금씩 비껴 섬), 그림은 필터 버블의 그림(없으면 gradient 판 하나)입니다. 드로 콜 둘(섀시, 화면).
 * 수는 진행률의 함수(lib/noise의 replicaCount)라 되감으면 줄고, 7c에는 화면이 어두워집니다.
 */
function SkyReplicas({ tiles, atlas }: { tiles: string[]; atlas: GradientAtlas }) {
  const chassis = useRef<InstancedMesh>(null);
  const face = useRef<InstancedMesh>(null);
  const material = useRef<MeshBasicMaterial>(null);
  const fallback = atlas.texture(tiles[0] ?? STATIC_TILE) ?? null;
  const layout = useMemo(() => {
    const ring = [
      [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1], [2, 0], [-2, 0], [2, 1], [-2, 1], [2, -1], [-2, -1],
    ];
    return Array.from({ length: SKY_REPLICA_CAP }, (_, r) => {
      const screen = SKY_SCREENS[r % SKY_SCREENS.length];
      const [cx, cy] = ring[Math.floor(r / SKY_SCREENS.length) % ring.length];
      const q = quaternionOf(screen);
      const right = new Vector3(1, 0, 0).applyQuaternion(q);
      const up = new Vector3(0, 1, 0).applyQuaternion(q);
      const gap = 1.04 + hash01(r * 5 + 1) * 0.08;
      const center = new Vector3(...screen.position)
        .addScaledVector(right, cx * screen.width * gap)
        .addScaledVector(up, cy * screen.height * gap)
        .addScaledVector(new Vector3(...screen.normal), (hash01(r * 7 + 3) - 0.5) * 1.5);
      const tilt = new Quaternion().setFromEuler(new Euler((hash01(r * 11) - 0.5) * 0.2, (hash01(r * 13) - 0.5) * 0.3, (hash01(r * 17) - 0.5) * 0.15));
      const rotation = q.clone().multiply(tilt);
      const back = new Vector3(0, 0, -SKY.screenDepth / 2 + 0.05).applyQuaternion(rotation);
      const lift = new Vector3(0, 0, 0.1).applyQuaternion(rotation);
      return {
        chassis: new Matrix4().compose(center.clone().add(back), rotation, new Vector3(screen.width + SKY.screenBezel * 2, screen.height + SKY.screenBezel * 2, SKY.screenDepth)),
        face: new Matrix4().compose(center.clone().add(lift), rotation, new Vector3(screen.width, screen.height, 1)),
      };
    });
  }, []);
  useLayoutEffect(() => {
    layout.forEach((item, r) => {
      chassis.current?.setMatrixAt(r, item.chassis);
      face.current?.setMatrixAt(r, item.face);
    });
    if (chassis.current) chassis.current.instanceMatrix.needsUpdate = true;
    if (face.current) face.current.instanceMatrix.needsUpdate = true;
  }, [layout]);
  useFrame(() => {
    const booting = useGridStore.getState().boot.marks.frame === undefined;
    const state = noiseSignals.state;
    const n = booting ? 1 : state.active ? state.skyReplicas : 0;
    setInstances(chassis.current, n);
    setInstances(face.current, n);
    const target = material.current;
    if (!target) return;
    const picture = noiseSignals.picture ?? fallback;
    if (picture && target.map !== picture) {
      target.map = picture;
      target.needsUpdate = true;
    }
    target.color.setScalar(state.quiet ? 0 : 1);
  });
  return (
    <>
      <instancedMesh ref={chassis} args={[BOX, undefined, SKY_REPLICA_CAP]} frustumCulled={false} raycast={NO_RAYCAST} dispose={null}>
        <meshStandardMaterial {...CHASSIS} fog={false} />
      </instancedMesh>
      <instancedMesh ref={face} args={[PLANE, undefined, SKY_REPLICA_CAP]} frustumCulled={false} raycast={NO_RAYCAST} dispose={null}>
        <meshBasicMaterial ref={material} map={fallback} toneMapped={false} fog={false} />
      </instancedMesh>
    </>
  );
}

/**
 * 탑 위의 거대 스크린. 섀시는 생김새(얇은 스크린, 브라운관 TV)마다 InstancedMesh 하나, gradient 화면은 생김새 × 판(그림)마다
 * InstancedMesh 하나, 브라운관 TV의 주사선 덮개가 InstancedMesh 하나, Trend 썸네일은 영상마다 메시 하나입니다.
 * 지금 설정(16장 중 브라운관 5대, 얇은 쪽 gradient 판 3개, 브라운관 쪽 2개, 썸네일 4장)이면 드로 콜 12개입니다.
 */
export function SkyScreens({ atlas, trends: allTrends, overlay }: { atlas: GradientAtlas; trends: TrendVideo[]; overlay: Texture | null }) {
  const tiles = useMemo(() => atlas.tileIds.filter((id) => id !== STATIC_TILE), [atlas]);
  // 효과가 걸리는 동안(7b 노이즈의 복제·7c 꺼짐·탈출·미래 장면)은 Trend 스크린을 영상이 없을 때처럼 같은 번호의 gradient 판으로 그립니다.
  const shown = useThumbnailsShown();
  const trends = shown ? allTrends : NO_VIDEOS;
  const groups = useMemo(() => {
    const gradient = new Map<string, { tile: string; geometry: BufferGeometry; matrices: Matrix4[] }>();
    const posters: Array<{ screen: SkyScreen; videoId: string }> = [];
    SKY_SCREENS.forEach((screen) => {
      const video = screen.content.kind === "trend" ? trends[screen.content.index % Math.max(trends.length, 1)] : undefined;
      if (video) {
        posters.push({ screen, videoId: video.videoId });
        return;
      }
      // 영상이 없으면 같은 번호의 gradient 판으로 대신합니다.
      const tile = tiles[screen.content.index % Math.max(tiles.length, 1)];
      if (!tile) return;
      const { geometry, matrix } = faceOf(screen);
      const key = `${screen.model}:${tile}`;
      const group = gradient.get(key) ?? { tile, geometry, matrices: [] };
      group.matrices.push(matrix);
      gradient.set(key, group);
    });
    const crts = SKY_SCREENS.filter((screen) => screen.model === "crt");
    const posterScreens = new Set(posters.map((poster) => poster.screen));
    return {
      // 주사선 덮개는 우리 그림(gradient)의 브라운관 화면에만. YouTube 썸네일 위에는 얹지 않습니다.
      crtCover: crts.filter((screen) => !posterScreens.has(screen)).map(crtMatrix),
      gradient: [...gradient.entries()],
      posters,
      flatChassis: SKY_SCREENS.filter((screen) => screen.model !== "crt").map(chassisMatrix),
      crt: crts.map(crtMatrix),
    };
  }, [tiles, trends]);

  // 7c 질문: 화면을 모두 끔(그림 묶음을 숨기고 어두운 유리 판을 얹음)
  const faces = useRef<Group>(null);
  const dark = useRef<Group>(null);
  const darkFaces = useMemo(
    () => ({
      flat: SKY_SCREENS.filter((screen) => screen.model !== "crt").map(faceMatrix),
      crt: SKY_SCREENS.filter((screen) => screen.model === "crt").map(crtMatrix),
    }),
    [],
  );
  // 탈출 결말의 새벽: 꺼진 스크린·복제는 새벽이 밝아지기 전에 숨김(lib/escape의 skyScreensShown, 되감으면 다시 보임)
  const root = useRef<Group>(null);
  useFrame(() => {
    const quiet = noiseSignals.state.quiet;
    const booting = useGridStore.getState().boot.marks.frame === undefined;
    if (faces.current) faces.current.visible = !quiet || booting;
    if (dark.current) dark.current.visible = quiet || booting;
    if (root.current) root.current.visible = booting || skyScreensShown(eraLight.dawn);
  });

  return (
    <group ref={root}>
      <SkyReplicas tiles={tiles} atlas={atlas} />
      <group ref={dark} visible={false}>
        <StaticInstances geometry={PLANE} matrices={darkFaces.flat}>
          <meshStandardMaterial {...DARK_GLASS} fog={false} />
        </StaticInstances>
        {darkFaces.crt.length > 0 && (
          <StaticInstances geometry={CRT_SCREEN} matrices={darkFaces.crt}>
            <meshStandardMaterial {...DARK_GLASS} fog={false} />
          </StaticInstances>
        )}
      </group>
      <StaticInstances geometry={BOX} matrices={groups.flatChassis}>
        <meshStandardMaterial {...CHASSIS} fog={false} />
      </StaticInstances>
      {groups.crt.length > 0 && (
        <StaticInstances geometry={CRT_CHASSIS} matrices={groups.crt}>
          <meshStandardMaterial {...CHASSIS} fog={false} />
        </StaticInstances>
      )}
      <group ref={faces}>
      {groups.gradient.map(([key, { tile, geometry, matrices }]) => (
        <StaticInstances key={key} geometry={geometry} matrices={matrices}>
          <meshBasicMaterial map={atlas.texture(tile) ?? null} toneMapped={false} fog={false} />
        </StaticInstances>
      ))}
      {groups.posters.map(({ screen, videoId }, index) => (
        <TrendFace key={index} screen={screen} videoId={videoId} />
      ))}
      <SkyErrors />
      </group>
      {/* 브라운관 TV 화면 위의 주사선·비네트 덮개(타워 TV와 같은 그림). crtOverlay.tsx의 재질(유리 반사 없는 쪽)과 같고 안개만 끕니다.
          덮개 그림의 RGB에 구운 타워용 유리 반사는 검은 재질 색으로 지웁니다. */}
      {overlay && groups.crtCover.length > 0 && (
        <StaticInstances key={groups.crtCover.length} geometry={CRT_SCREEN} matrices={groups.crtCover}>
          <meshBasicMaterial
            map={overlay}
            color="#000000"
            transparent
            depthWrite={false}
            toneMapped={false}
            polygonOffset
            polygonOffsetFactor={-1}
            polygonOffsetUnits={-4}
            fog={false}
          />
        </StaticInstances>
      )}
    </group>
  );
}

/** 무늬마다 자기 칸의 UV만 쓰는 판 */
const MOTIF_GEOMETRIES = Array.from({ length: MOTIF_COUNT }, (_, motif) => {
  const geometry = new PlaneGeometry(1, 1);
  const [u0, v0, u1, v1] = motifUv(motif);
  const uv = geometry.attributes.uv;
  for (let index = 0; index < uv.count; index++) {
    uv.setXY(index, u0 + uv.getX(index) * (u1 - u0), v0 + uv.getY(index) * (v1 - v0));
  }
  return geometry;
});

/**
 * 무늬 두 겹: 가까운 겹(SKY.patterns, 165~205m)과 먼 겹(SKY.farPatterns, 225~275m, 더 옅고 느림). 걸을 때 두 겹이 다르게 밀려 깊이가 읽힙니다.
 * 겹마다 무늬별로 나눈 판 목록(InstancedMesh 하나씩)과 불투명도 배율, 그리는 차례(먼 겹 먼저).
 */
const LAYERS = [
  { config: SKY.farPatterns, renderOrder: -1.5 },
  { config: SKY.patterns, renderOrder: -1 },
].map(({ config, renderOrder }) => {
  const patterns = skyPatternLayout(config);
  return {
    opacity: config.opacity,
    renderOrder,
    byMotif: Array.from({ length: MOTIF_COUNT }, (_, motif) => patterns.filter((pattern) => pattern.motif === motif)),
  };
});

const turn = new Euler(0, 0, 0, "YXZ");
const rotation = new Quaternion();
const place = new Vector3();
const scale = new Vector3();
const matrix = new Matrix4();

/**
 * 하늘의 사이버 무늬: 무늬 네 가지 × 판 여러 장 × 두 겹. 겹·무늬마다 InstancedMesh 하나(드로 콜 여덟)이고,
 * 판은 제자리에서 천천히 돕니다(프레임마다 인스턴스 행렬 마흔여섯 개를 다시 씀). 동작 줄이기 설정에서는 멈춥니다.
 */
export function CyberSky({ palette }: { palette: SkyPalette }) {
  const art = useMemo(() => createCyberArt(), []);
  useEffect(() => () => art.dispose(), [art]);
  // 색이 눈에 띄게 바뀔 때만 다시 그립니다(paint가 비교합니다).
  const { lineA, lineB, lineC, glow } = palette;
  useEffect(() => art.paint({ lineA, lineB, lineC, glow }), [art, lineA, lineB, lineC, glow]);

  const meshes = useRef<Array<InstancedMesh | null>>([]);
  const placed = useRef(false);
  const motion = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)"), []);

  const root = useRef<Group>(null);
  useFrame(({ clock }) => {
    // 7c 질문: 무늬도 끔(화면이 모두 꺼지고 빨간 전구만 남음)
    if (root.current) root.current.visible = !noiseSignals.state.quiet || useGridStore.getState().boot.marks.frame === undefined;
    if (placed.current && motion.matches) return;
    const time = motion.matches ? 0 : clock.elapsedTime;
    LAYERS.forEach((layer, l) =>
      layer.byMotif.forEach((patterns, motif) => {
        const mesh = meshes.current[l * MOTIF_COUNT + motif];
        if (!mesh) return;
        patterns.forEach((pattern, index) => {
          turn.set(pattern.tilt, pattern.yaw, pattern.phase + pattern.spin * time);
          matrix.compose(place.set(...pattern.position), rotation.setFromEuler(turn), scale.set(pattern.size, pattern.size, 1));
          mesh.setMatrixAt(index, matrix);
        });
        mesh.instanceMatrix.needsUpdate = true;
      }),
    );
    placed.current = true;
  });

  return (
    <group ref={root}>
      {LAYERS.flatMap((layer, l) =>
        layer.byMotif.map((patterns, motif) => (
          <instancedMesh
            key={`${l}-${motif}`}
            ref={(mesh) => {
              meshes.current[l * MOTIF_COUNT + motif] = mesh;
            }}
            args={[MOTIF_GEOMETRIES[motif], undefined, patterns.length]}
            // 판이 돌면 경계 구가 바뀌므로 절두체 컬링을 끕니다(판 46장, 드로 콜 여덟).
            frustumCulled={false}
            renderOrder={layer.renderOrder}
            raycast={NO_RAYCAST}
            dispose={null}
          >
            <meshBasicMaterial
              map={art.texture}
              transparent
              opacity={palette.patternOpacity * layer.opacity}
              depthWrite={false}
              side={DoubleSide}
              toneMapped={false}
              fog={false}
            />
          </instancedMesh>
        )),
      )}
    </group>
  );
}
