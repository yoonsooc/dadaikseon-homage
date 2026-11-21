import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, type Texture } from "three";
import { OVERLAY_SIZE, overlayPixels, type OverlayLook } from "@/lib/crtScreen";

// 걷는 동안의 텍스처 화면 위에 얹는 반투명 덮개(주사선 + 비네트).
//
// 주사선과 비네트를 화면 그림마다 구워 넣지 않고, 검은색에 알파만 있는 그림 한 장을 모든 화면 위에 한 번 더 그립니다.
// - gradient·지지직·깨진 화면·Trend 썸네일 어느 것이든 같은 효과가 붙습니다(썸네일은 외부 이미지라 구워 넣을 수도 없습니다).
// - gradient 아틀라스가 초당 20번 다시 그리는 그림의 비용이 그대로입니다. 덮개 그림은 처음에 한 번만 그립니다.
// - 덮개는 InstancedMesh 하나라 드로 콜이 하나 늘 뿐입니다. 재질은 내장 meshBasicMaterial이라 WebGPU와 WebGL2에서 같습니다.
// 멀리서 주사선이 물결 무늬(무아레)로 보이지 않게 밉맵을 씁니다. 그림 2px에 주사선 하나라서 한 단계 아래의 밉맵부터는
// 줄과 틈이 섞여 고른 회색이 됩니다(lib/crtScreen.ts의 SCANLINE_COUNT). 비스듬히 볼 때 번지지 않게 비등방성 필터도 켭니다.

/** 덮개 그림. 주사선과 비네트가 둘 다 0이면 null이고, 그때는 덮개를 그리지 않습니다. */
export function createCrtOverlayTexture(look: OverlayLook): Texture | null {
  const pixels = overlayPixels(look);
  if (!pixels) return null;
  const canvas = document.createElement("canvas");
  canvas.width = OVERLAY_SIZE;
  canvas.height = OVERLAY_SIZE;
  canvas.getContext("2d")?.putImageData(new ImageData(new Uint8ClampedArray(pixels), OVERLAY_SIZE, OVERLAY_SIZE), 0, 0);
  const texture = new CanvasTexture(canvas);
  texture.generateMipmaps = true;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = 8;
  return texture;
}

/**
 * 덮개의 재질. 화면과 같은 면에 그리므로 깊이 오프셋(polygonOffset)으로 화면보다 살짝 앞에 둡니다.
 * 멀리 있는 화면에서도 깊이 정밀도 때문에 덮개가 화면 뒤로 숨었다 나타났다 하지 않습니다. 안개는 화면과 같이 받습니다.
 */
export function CrtOverlayMaterial({ map }: { map: Texture }) {
  return (
    <meshBasicMaterial
      map={map}
      transparent
      depthWrite={false}
      toneMapped={false}
      polygonOffset
      polygonOffsetFactor={-1}
      polygonOffsetUnits={-4}
    />
  );
}
