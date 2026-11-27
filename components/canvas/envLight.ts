import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import type { MeshStandardMaterial, Texture } from "three";

// 환경맵 반사(Phase 13c). StudioLighting(SceneRoot)이 RoomEnvironment를 PMREM으로 구운 텍스처를 studioEnv에 두고, 반사가 필요한 재질
// (홀 바닥 타일, 경사로 난간, 천창 틀, 미래 바닥)이 useEnvReflection으로 그것을 envMap에 붙여 세기를 따로 줍니다.
// 재질에 envMap을 주면 WebGPU(노드 재질의 materialEnvIntensity)와 WebGL2(WebGLMaterials) 모두 장면의 environmentIntensity 대신
// material.envMapIntensity를 쓰므로, 매 프레임 장면의 세기 × gain을 넣어 시각·시기의 밝기 변화를 그대로 따르게 합니다.

export const studioEnv: { texture: Texture | null } = { texture: null };

/** 재질에 환경맵과 세기(장면 세기 × gain)를 넣습니다(매 프레임 부름). 환경맵이 아직 없으면 장면의 환경맵을 그대로 씁니다. */
export function applyEnvReflection(target: MeshStandardMaterial | null | undefined, environmentIntensity: number, gain: number): void {
  const texture = studioEnv.texture;
  if (!target || !texture) return;
  if (target.envMap !== texture) {
    target.envMap = texture;
    target.needsUpdate = true;
  }
  target.envMapIntensity = environmentIntensity * gain;
}

/** 재질 ref에 applyEnvReflection을 매 프레임 거는 훅 */
export function useEnvReflection(gain: number) {
  const material = useRef<MeshStandardMaterial>(null);
  useFrame(({ scene }) => applyEnvReflection(material.current, scene.environmentIntensity, gain));
  return material;
}
