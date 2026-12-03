# 렌더링: 재질·드로 콜·DOM 화면·카메라·텍스처·모델

이 문서는 [AGENTS.md](../../AGENTS.md)의 영역별 규칙입니다. 늘 지킬 원칙과 검증·보안·문서 운영은 AGENTS.md에 있습니다.

## 재질과 렌더러

- **두 렌더러**: WebGPU(`WebGPURenderer`)와 WebGL2(`?renderer=webgl`로 강제)에서 같은 장면이 나와야 합니다. 화면이 바뀌는 변경은 두 렌더러 모두 브라우저로 확인합니다.
- **내장 재질만**: 장면의 재질은 `meshBasicMaterial`, `meshStandardMaterial` 같은 three 내장 재질이나 노드 재질만 씁니다. `ShaderMaterial`·`onBeforeCompile`·GLSL은 WebGPU에서 동작하지 않습니다.
  - **예외**: gradient 화면의 GLSL은 `components/canvas/gradientAtlas.ts`가 만드는 **숨긴 WebGL 캔버스 하나 안에서만** 돕니다.
    - 그 결과를 `CanvasTexture`(타워·하늘)나 줌인 화면의 캔버스로 넘기므로 장면 쪽은 내장 재질만 남습니다.
    - 다른 곳에 GLSL을 늘리지 않습니다.
- **인스턴싱 우선**: 같은 모양은 `InstancedMesh`로 묶고 TV마다 다른 값(반전, 색조·밝기)은 인스턴스 행렬·색으로 줍니다. 드로 콜과 텍스처를 늘리는 변경은 비용을 재고 기록합니다(측정 방법은 PRD 4.1).
  - **예외(2026 전환 장면의 화면 판)**: `MorphTower`의 화면 1,003장은 판마다 그림 자리(UV)가 달라야 합니다(2×2·3×3 묶음, 탑 전체 그림).
    - 그래서 쿼드를 합친 동적 `BufferGeometry` 하나(내장 `MeshBasicMaterial` + `vertexColors` + 아틀라스 `CanvasTexture` 한 장)로 그립니다. 인스턴스마다 UV를 바꾸는 일은 내장 재질로 할 수 없고, WebGL2 경로가 옛 `WebGLRenderer`라 노드 재질도 쓸 수 없기 때문입니다.
    - 자리는 매 프레임 꼭짓점에 쓰고 UV·색은 단계가 바뀐 판만 씁니다.
    - 작업 보고서의 측정으로는 변형 구간의 드로 콜이 45~93 → 29~38로 줄었고 장면 중 메인 스레드는 비슷했습니다.
    - 같은 까닭이 아니면 이 방식을 늘리지 않습니다.
    - 아틀라스는 512×1024입니다. 아래 반에는 먼 자리의 탑 전체 그림 셋(캔버스 2D로 그린 포스터, `drawPosters`)이 있습니다.
    - 그림 자리는 `lib/morph`의 `wholeUv`(카메라 쪽 평면 투영)입니다.
- **안개가 덮는 먼 판**: 지평선 안개 띠(`components/canvas/Horizon`의 `HorizonHaze`)처럼 안개 끝(최대 195m)보다 먼 판은 재질의 안개를 켜 두면 색이 늘 그때의 안개색과 같고 두 렌더러의 안개 계산을 그대로 따릅니다. 색을 CPU에서 안개색에 맞추지 말고 이 길을 씁니다(가산 혼합 판은 안개를 끄는 것과 반대).
  - 캔버스가 투명이라 하늘은 CSS입니다. 직접 렌더해 `toDataURL`로 뽑은 그림에서는 투명한 곳이 검게 보이므로 하늘·안개 띠는 CDP 스크린숏(`Page.captureScreenshot`)이나 `readPixels`의 알파로 봅니다.
- **옅은 가산 빛은 렌더러마다 세기가 다름**: `WebGLRenderer`(`?renderer=webgl`)는 sRGB 화면에 바로 섞어 옅은 가산(`AdditiveBlending`) 빛도 또렷한데, `WebGPURenderer`는 선형 공간에서 섞은 뒤 sRGB로 바꿔 같은 값이 훨씬 옅습니다(18b의 천창 빛기둥은 WebGL2에서 보이고 WebGPU에서 거의 안 보였음. 흰색으로 꽉 찬 판은 두 렌더러가 같았음).
  - 옅은 가산 판을 더하면 두 렌더러로 같은 장면을 보고, 필요하면 WebGPU 렌더러에서만 색에 배율을 곱합니다(`HallLight`의 `HALL_SHAFT.webgpuGain`, 렌더러는 `"isWebGPURenderer" in gl`로 가림). 투명도는 1을 넘길 수 없으니 색(톤 매핑 끔)에 곱합니다.
  - 스러지는 모양은 캔버스 텍스처 대신 격자로 나눈 판의 정점 색으로 낼 수 있습니다(`HallLight`). 18a의 새벽 해 빛무리가 WebGPU에서 조금 옅은 것도 같은 까닭으로 보입니다(고치지 않음).
- **흐르는 발광 점선**: 탑으로 모이는 케이블(`Cables`)은 불투명 MeshStandardMaterial 하나에 캔버스 점선 텍스처를 `emissiveMap`으로 걸고 `offset.x`만 움직입니다(관의 u를 길이 / 점선 주기로 바꿔 두어 점선 간격이 어디서나 같음). 가산 혼합이 아니라 두 렌더러에서 같게 보입니다. 맵의 offset은 `useMemo`로 만든 텍스처가 아니라 재질의 `emissiveMap`을 거쳐 바꿉니다(React 훅 규칙의 lint가 막음).
- **먼 배경 층**: 지평선의 기둥(`Horizon`의 `Skyline`)은 상자 하나를 InstancedMesh로 수백 번 그리고 재질의 안개를 켜 둡니다. 색은 매 프레임 그때의 안개색 × tint로 맞추고, 행렬은 새벽 값이 바뀔 때만 다시 씁니다. 반투명(`SKY.skyline.opacity`)이고 깊이를 쓰지 않으므로, 지평선 안개 띠(renderOrder −3)와 하늘 무늬(−1.5·−1)보다 나중(0)에 그려지게 둡니다. 순서가 바뀌면 안개 띠가 기둥을 덮습니다.
- **환경맵 반사**: 재질에 `envMap`을 붙이면 두 렌더러 모두 장면의 `environmentIntensity` 대신 재질의 `envMapIntensity`를 씁니다.
  - 반사를 더할 재질은 `components/canvas/envLight`의 `applyEnvReflection`·`useEnvReflection`(장면 세기 × gain을 매 프레임)으로 붙입니다. 그래야 시각·시기의 밝기 변화를 따릅니다.

## DOM 화면과 장면 위의 막

- **DOM 화면**: 줌인했거나 재생 중인 TV, 영상 썸네일을 띄운 필드 TV에만 `components/canvas/TvScreen.tsx`에서 `<Html transform occlude="blending">`을 붙입니다.
  - 640×480 DOM은 화면 구멍(개구부 폭)에 맞게 `distanceFactor`로 환산합니다.
  - 구멍 재질은 drei 기본(GLSL `ShaderMaterial`)이 아니라 `material` 속성으로 넘긴 `meshBasicMaterial`(알파 0, `NoBlending`, 안개·톤 매핑 끔)입니다.
  - 텍스처로 충분한 TV에는 `<Html>`을 붙이지 않습니다.
  - 가림은 캔버스가 화면 DOM보다 위(z-index 8,388,635)에 있어야만 됩니다.
  - drei `<Html>`은 붙을 때 캔버스의 z-index·position·pointer-events를 제 `occlude` 값으로 덮어쓰고 occlude가 없으면 비웁니다.
  - 그래서 **occlude 없는 `<Html>`(GUIDE 말풍선)을 붙이면 바로 뒤 형제로 `canvasLayer`의 `CanvasLayerGuard`를 둡니다**(말풍선이 뜬 뒤 화면 DOM이 탑 앞으로 올라온 일이 있었음).
- **장면 위의 DOM 막**: drei의 `<Html occlude="blending">`이 캔버스에 큰 z-index(8,388,635)를 줍니다.
  - 그래서 장면 묶음(`.studio-backdrop`) 안에서 캔버스 위에 덮을 막(`.era-blackout`, `.era-flash`)은 z-index를 그보다 크게(16,777,272) 둡니다.
  - 그러지 않으면 2026 세계에서 막이 캔버스 아래에 깔립니다.

## 카메라

- **카메라 계산**은 `lib/camera.ts`의 순수 함수(추적 시점)와 `components/canvas/focus.ts`(줌인 위치)에서 합니다. 컴포넌트는 그 값을 적용만 하고, 값이 바뀌면 `lib/camera.test.ts`가 먼저 압니다.

## 표면 질감과 3D 모델

- **표면 질감**: 바닥·벽·천장·경사로·무너지는 조각·밟는 TV 상자의 맵은 `components/canvas/surfaces.ts`와 `useSurface`(재질 ref에 맵을 붙이고 `needsUpdate`)로 붙입니다.
  - `surfaces.ts`는 KTX2를 `models.ts`의 같은 전사기로 한 번만 받고 등급은 `lib/surface`의 `surfaceTier`가 정합니다.
  - 맵은 JSX 속성으로 주지 않습니다. 그래야 다시 그려도 덮이지 않습니다.
  - 같은 그림을 다른 반복으로 쓸 때는 `tiled`(사본, 그림 자원은 공유)를 씁니다.
  - 받기는 불러오기의 `models` 단계(`OriginalTower`의 약속 묶음)에 들어 있어 미리 만들기가 덮습니다. `EraWorld`의 텍스처 미리 올리기도 노멀·거칠기·AO 맵을 훑습니다.
  - 주기를 바꾸면 격자 맞춤과 어긋남을 `lib/surface.test.ts`가 먼저 잡아냅니다.
  - **uv1에 노멀 맵을 줄 때는 탄젠트 속성을 함께 넣습니다**: WebGPU의 노드 재질은 탄젠트가 없으면 노멀 맵의 접평면을 늘 uv(채널 0)로 세웁니다(`TangentUtils`). 밟는 상자는 `panelBodies`의 `uv1Tangents`로 넣었습니다.
- **3D 모델**: GLB는 `assets-src/build-web.mjs`로만 만들고(KTX2 + meshopt), 앱은 `components/canvas/models.ts`의 로더(KTX2Loader + MeshoptDecoder)로 읽습니다.
  - KTX2 전사기는 `sharedLoader`가 한 번 만들어 페이지가 끝날 때까지 둡니다. 놓았다 다시 만들면 늦게 읽는 모델이 전사기를 다시 받고 컴파일하기 때문입니다.
  - 새 로더를 따로 만들지 않습니다.
  - 모델마다 정밀도 단계 두 파일(`<이름>.glb` full, `<이름>.lite.glb` lite)이 있고, 앱은 `models.ts`의 `MODEL_TIER`(`lib/modelTier`, 터치 기기 또는 `?lod=1`이면 lite)에 맞는 하나만 받습니다. 모델 주소는 늘 `/models/<이름>.glb`로 적고 `models.ts`의 로더(`loadRigidGlb` 포함)가 단계 파일로 바꿉니다. 로더를 거치지 않고 주소를 직접 받지 않습니다.
  - 두 파일의 노드 이름은 같습니다(lite에 LOD1을 넣을 때도 `_lod1`을 붙이지 않음). 새 모델을 더하면 `build-web.mjs`의 `both`로 두 단계를 함께 만듭니다.
  - 대신 모형 GLB(단단한 캐릭터·GUIDE)는 `SkinnedFigure`의 `failed`에 두어 본 모형을 못 읽었을 때만 받습니다. `fallback`에 두면 늘 함께 받습니다.
  - KTX2·meshopt를 바꾸면 WebGPU와 WebGL2 둘 다에서 열어 봅니다.
  - 치수를 바꾸면 `assets-src/model-specs.json`과 `config/originalTower.ts`가 어긋나 테스트가 먼저 깨집니다.
