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
  type InstancedMesh,
  type Texture,
} from "three";
import { SCREEN_CENTER } from "@/config/monitors";
import { SKY, type SkyPalette } from "@/config/sky";
import type { TrendVideo } from "@/config/trends";
import { STATIC_TILE } from "@/lib/look";
import { crtScale, skyPatternLayout, skyScreenLayout, type SkyScreen } from "@/lib/sky";
import { youtubePosterUrl } from "@/lib/youtube";
import { CHASSIS, DARK_GLASS, createScreenGeometry, createTowerChassisGeometry } from "./crtGeometry";
import { MOTIF_COUNT, createCyberArt, motifUv } from "./cyberPattern";
import type { GradientAtlas } from "./gradientAtlas";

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

/** Trend 썸네일을 띄운 거대 스크린 하나. 불러오기 전과 실패하면 어두운 유리입니다. */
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

/**
 * 탑 위의 거대 스크린. 섀시는 생김새(얇은 스크린, 브라운관 TV)마다 InstancedMesh 하나, gradient 화면은 생김새 × 판(그림)마다
 * InstancedMesh 하나, 브라운관 TV의 주사선 덮개가 InstancedMesh 하나, Trend 썸네일은 영상마다 메시 하나입니다.
 * 지금 설정(16장 중 브라운관 5대, 얇은 쪽 gradient 판 3개, 브라운관 쪽 2개, 썸네일 4장)이면 드로 콜 12개입니다.
 */
export function SkyScreens({ atlas, trends, overlay }: { atlas: GradientAtlas; trends: TrendVideo[]; overlay: Texture | null }) {
  const tiles = useMemo(() => atlas.tileIds.filter((id) => id !== STATIC_TILE), [atlas]);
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
    return {
      gradient: [...gradient.entries()],
      posters,
      flatChassis: SKY_SCREENS.filter((screen) => screen.model !== "crt").map(chassisMatrix),
      crt: crts.map(crtMatrix),
    };
  }, [tiles, trends]);

  return (
    <group>
      <StaticInstances geometry={BOX} matrices={groups.flatChassis}>
        <meshStandardMaterial {...CHASSIS} fog={false} />
      </StaticInstances>
      {groups.crt.length > 0 && (
        <StaticInstances geometry={CRT_CHASSIS} matrices={groups.crt}>
          <meshStandardMaterial {...CHASSIS} fog={false} />
        </StaticInstances>
      )}
      {groups.gradient.map(([key, { tile, geometry, matrices }]) => (
        <StaticInstances key={key} geometry={geometry} matrices={matrices}>
          <meshBasicMaterial map={atlas.texture(tile) ?? null} toneMapped={false} fog={false} />
        </StaticInstances>
      ))}
      {groups.posters.map(({ screen, videoId }, index) => (
        <TrendFace key={index} screen={screen} videoId={videoId} />
      ))}
      {/* 브라운관 TV 화면 위의 주사선·비네트 덮개(타워 TV와 같은 그림). crtOverlay.tsx의 재질(유리 반사 없는 쪽)과 같고 안개만 끕니다.
          덮개 그림의 RGB에 구운 타워용 유리 반사는 검은 재질 색으로 지웁니다. */}
      {overlay && groups.crt.length > 0 && (
        <StaticInstances geometry={CRT_SCREEN} matrices={groups.crt}>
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

const PATTERNS = skyPatternLayout(SKY.patterns);
const BY_MOTIF = Array.from({ length: MOTIF_COUNT }, (_, motif) => PATTERNS.filter((pattern) => pattern.motif === motif));

const turn = new Euler(0, 0, 0, "YXZ");
const rotation = new Quaternion();
const place = new Vector3();
const scale = new Vector3();
const matrix = new Matrix4();

/**
 * 하늘의 사이버 무늬: 무늬 네 가지 × 판 여러 장. 무늬마다 InstancedMesh 하나(드로 콜 넷)이고,
 * 판은 제자리에서 천천히 돕니다(프레임마다 인스턴스 행렬 수십 개를 다시 씀). 동작 줄이기 설정에서는 멈춥니다.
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

  useFrame(({ clock }) => {
    if (placed.current && motion.matches) return;
    const time = motion.matches ? 0 : clock.elapsedTime;
    BY_MOTIF.forEach((patterns, motif) => {
      const mesh = meshes.current[motif];
      if (!mesh) return;
      patterns.forEach((pattern, index) => {
        turn.set(pattern.tilt, pattern.yaw, pattern.phase + pattern.spin * time);
        matrix.compose(place.set(...pattern.position), rotation.setFromEuler(turn), scale.set(pattern.size, pattern.size, 1));
        mesh.setMatrixAt(index, matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    });
    placed.current = true;
  });

  return (
    <group>
      {BY_MOTIF.map((patterns, motif) => (
        <instancedMesh
          key={motif}
          ref={(mesh) => {
            meshes.current[motif] = mesh;
          }}
          args={[MOTIF_GEOMETRIES[motif], undefined, patterns.length]}
          // 판이 돌면 경계 구가 바뀌므로 절두체 컬링을 끕니다(판 26장, 드로 콜 넷).
          frustumCulled={false}
          renderOrder={-1}
          raycast={NO_RAYCAST}
          dispose={null}
        >
          <meshBasicMaterial
            map={art.texture}
            transparent
            opacity={palette.patternOpacity}
            depthWrite={false}
            side={DoubleSide}
            toneMapped={false}
            fog={false}
          />
        </instancedMesh>
      ))}
    </group>
  );
}
