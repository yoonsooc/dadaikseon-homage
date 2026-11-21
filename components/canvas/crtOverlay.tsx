import {
  CustomBlending,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  OneFactor,
  OneMinusSrcAlphaFactor,
  RGBAFormat,
  UnsignedByteType,
  type Texture,
} from "three";
import { OVERLAY_SIZE, overlayPixels, type OverlayLook } from "@/lib/crtScreen";

// 걷는 동안의 텍스처 화면 위에 얹는 반투명 덮개(주사선 + 비네트, 타워 TV는 유리 반사까지).
//
// 주사선과 비네트를 화면 그림마다 구워 넣지 않고, 알파가 가리는 정도인 그림 한 장을 모든 화면 위에 한 번 더 그립니다.
// - gradient·지지직·깨진 화면·Trend 썸네일 어느 것이든 같은 효과가 붙습니다(썸네일은 외부 이미지라 구워 넣을 수도 없습니다).
// - gradient 아틀라스가 초당 20번 다시 그리는 그림의 비용이 그대로입니다. 덮개 그림은 처음에 한 번만 그립니다.
// - 덮개는 InstancedMesh 하나라 드로 콜이 하나 늘 뿐입니다. 재질은 내장 meshBasicMaterial이라 WebGPU와 WebGL2에서 같습니다.
// 멀리서 주사선이 물결 무늬(무아레)로 보이지 않게 밉맵을 씁니다. 그림 2px에 주사선 하나라서 한 단계 아래의 밉맵부터는
// 줄과 틈이 섞여 고른 회색이 됩니다(lib/crtScreen.ts의 SCANLINE_COUNT). 비스듬히 볼 때 번지지 않게 비등방성 필터도 켭니다.
//
// 그림의 RGB에는 유리 반사의 대각선 하이라이트를 굽습니다(알파와 따로). 알파가 0인 곳에도 RGB가 남아야 하므로 2D 캔버스
// (알파를 미리 곱해 저장함) 대신 바이트를 그대로 올리는 DataTexture를 씁니다.
// - 타워 TV(glass): 혼합을 "결과 = 그림 RGB × 인스턴스 색 + 화면 × (1 − 알파)"로 둡니다(CustomBlending One, OneMinusSrcAlpha).
//   주사선은 전처럼 화면을 가리고, 하이라이트는 인스턴스 색(시선 각에 따른 세기, components/canvas/screenLight.tsx)만큼 더해집니다.
// - 필드 TV(glass): 같은 혼합이고, 한 대에 메시 하나라 인스턴스 색 대신 재질 색으로 세기를 줍니다(components/canvas/CrtMonitor.tsx).
// - 하늘의 브라운관(glass 아님): 재질 색을 검정으로 두어 RGB를 지우므로 전과 같은 덮개입니다.

/** 덮개 그림. 주사선·비네트·유리 반사가 모두 0이면 null이고, 그때는 덮개를 그리지 않습니다. */
export function createCrtOverlayTexture(look: OverlayLook): Texture | null {
  const pixels = overlayPixels(look);
  if (!pixels) return null;
  const texture = new DataTexture(new Uint8Array(pixels.buffer), OVERLAY_SIZE, OVERLAY_SIZE, RGBAFormat, UnsignedByteType);
  texture.generateMipmaps = true;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

/**
 * 덮개의 재질. 화면과 같은 면에 그리므로 깊이 오프셋(polygonOffset)으로 화면보다 살짝 앞에 둡니다.
 * 멀리 있는 화면에서도 깊이 정밀도 때문에 덮개가 화면 뒤로 숨었다 나타났다 하지 않습니다.
 * glass가 아니면 안개를 화면과 같이 받습니다. glass면 안개를 끕니다: 안개색이 RGB에 섞이면 알파와 상관없이 더해져
 * 먼 화면 전체가 뿌옇게 뜨기 때문입니다(하이라이트의 안개 배율은 인스턴스 색에 이미 곱해 둡니다).
 */
export function CrtOverlayMaterial({ map, glass = false }: { map: Texture; glass?: boolean }) {
  if (glass) {
    return (
      <meshBasicMaterial
        map={map}
        transparent
        depthWrite={false}
        toneMapped={false}
        fog={false}
        blending={CustomBlending}
        blendSrc={OneFactor}
        blendDst={OneMinusSrcAlphaFactor}
        polygonOffset
        polygonOffsetFactor={-1}
        polygonOffsetUnits={-4}
      />
    );
  }
  return (
    <meshBasicMaterial
      map={map}
      color="#000000"
      transparent
      depthWrite={false}
      toneMapped={false}
      polygonOffset
      polygonOffsetFactor={-1}
      polygonOffsetUnits={-4}
    />
  );
}
