// 모델 파일의 정밀도 단계(assets-src/build-web.mjs가 모델마다 두 파일을 만듦). 앱은 기기에 맞는 하나만 받습니다.
// - full(<이름>.glb): LOD0 지오메트리, 원래 해상도 텍스처. 데스크톱
// - lite(<이름>.lite.glb): LOD1 지오메트리(있는 모델만), 텍스처 가로세로 절반. 터치 기기
// 검증용 ?lod=0(full) · ?lod=1(lite)이 기기 판정보다 앞섭니다.

export type ModelTier = "full" | "lite";

/** 주소 인자(search)와 터치 기기 여부(coarse, (pointer: coarse))로 단계를 정함 */
export function modelTier(search: string, coarse: boolean): ModelTier {
  const query = new URLSearchParams(search).get("lod");
  if (query === "0") return "full";
  if (query === "1") return "lite";
  return coarse ? "lite" : "full";
}

/** 모델 주소(/models/<이름>.glb)를 그 단계의 파일 주소로 */
export function tieredModelUrl(url: string, tier: ModelTier): string {
  return tier === "lite" ? url.replace(/\.glb$/, ".lite.glb") : url;
}
