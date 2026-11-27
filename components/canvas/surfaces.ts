import { useEffect, type RefObject } from "react";
import { useThree } from "@react-three/fiber";
import { RepeatWrapping, type MeshStandardMaterial, type Texture } from "three";
import { surfaceFiles, surfaceTier } from "@/lib/surface";
import { loadKtx2Texture } from "./models";

// 표면 질감 텍스처(Phase 14b: 미래 광장의 판석, 홀 바닥·경사로의 테라초, 홀 벽·천장·무너지는 조각의 미장, 밟는 TV 상자의 몸).
// public/textures/*.ktx2(assets-src/build-surfaces.mjs)를 모델과 같은 KTX2 전사기로 한 번만 받습니다. 불러오기의 models 단계가
// 이 약속까지 기다리므로(OriginalTower) 셰이더 미리 만들기(compileAsync) 전에 재질에 붙습니다. 휴대폰(lite)은 알베도 512에 노멀 맵이 없고,
// `?surface=off`이거나 받지 못하면 재질은 이전의 캔버스 그림·고른 값 그대로입니다.

export interface SurfaceTextures {
  fieldAlbedo: Texture;
  fieldNormal: Texture | null;
  fieldRough: Texture;
  fieldMacro: Texture;
  terrazzoNormal: Texture | null;
  plasterNormal: Texture | null;
  casingNormal: Texture | null;
  casingRough: Texture;
}

let pending: Promise<SurfaceTextures | null> | null = null;

function prepare(texture: Texture): Texture {
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

/** 표면 텍스처를 한 번만 받습니다(실패하면 null, 오류는 콘솔에). */
export function loadSurfaceTextures(renderer: object): Promise<SurfaceTextures | null> {
  if (pending) return pending;
  const files = surfaceFiles(surfaceTier(window.location.search, window.matchMedia("(pointer: coarse)").matches));
  if (!files) {
    pending = Promise.resolve(null);
    return pending;
  }
  const one = (url: string) => loadKtx2Texture(renderer, url).then(prepare);
  const maybe = (url: string | null) => (url ? one(url) : Promise.resolve(null));
  pending = Promise.all([
    one(files.fieldAlbedo),
    maybe(files.fieldNormal),
    one(files.fieldRough),
    one(files.fieldMacro),
    maybe(files.terrazzoNormal),
    maybe(files.plasterNormal),
    maybe(files.casingNormal),
    one(files.casingRough),
  ])
    .then(([fieldAlbedo, fieldNormal, fieldRough, fieldMacro, terrazzoNormal, plasterNormal, casingNormal, casingRough]) => ({
      fieldAlbedo,
      fieldNormal,
      fieldRough,
      fieldMacro,
      terrazzoNormal,
      plasterNormal,
      casingNormal,
      casingRough,
    }))
    .catch((error: unknown) => {
      console.error("[surface] 표면 텍스처를 받지 못했습니다(이전 그림으로 그림)", error);
      return null;
    });
  return pending;
}

/** 같은 그림을 다른 반복(가로 rx, 세로 ry)으로 쓰는 사본. 그림 자원(source)은 원본과 함께 씁니다. */
export function tiled(texture: Texture, rx: number, ry: number = rx): Texture {
  const copy = texture.clone();
  copy.repeat.set(rx, ry);
  copy.needsUpdate = true;
  return copy;
}

/**
 * 재질 ref에 표면 맵을 붙이는 훅. 텍스처가 오면 apply가 맵·값을 넣고 needsUpdate를 겁니다(셰이더가 바뀌므로).
 * 맵은 JSX 속성으로 주지 않아 다시 그려도 덮이지 않습니다.
 */
export function useSurface(
  material: RefObject<MeshStandardMaterial | null>,
  apply: (textures: SurfaceTextures, target: MeshStandardMaterial) => void,
): void {
  const gl = useThree((state) => state.gl);
  useEffect(() => {
    let alive = true;
    void loadSurfaceTextures(gl).then((textures) => {
      const target = material.current;
      if (!alive || !textures || !target) return;
      apply(textures, target);
      target.needsUpdate = true;
    });
    return () => {
      alive = false;
    };
    // apply는 렌더마다 새 함수지만 텍스처는 한 번만 붙입니다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gl, material]);
}
