# AGENTS.md

GRID SYSTEM: 걸어 다니는 3D 세계(Next.js 16.4 + React Three Fiber + three.js) 학습 샘플의 코딩 에이전트용 규칙입니다. 지금 사양은 [PRD.md](PRD.md), 실행과 설정은 [README.md](README.md)에 있습니다. 문서와 주석은 한국어로 씁니다.

## 아키텍처와 폴더 책임

사이트는 **한 장짜리 페이지**(`/`)입니다(해커톤 규칙: 주소가 하나 늘 때마다 감점). 루트 레이아웃(`app/layout.tsx`)에 3D 캔버스와 HUD가 화면에 고정되어 놓이고, 그 위로 시기(era)마다 구획 하나를 쌓은 긴 문서(`app/page.tsx`)가 스크롤됩니다. 스크롤은 시기만 바꾸고 카메라는 움직이지 않습니다. 구간 경계와 자막 글은 `config/era.ts`, 진행률 계산은 `lib/era.ts`, 스크롤을 읽어 스토어(`era`)에 쓰는 쪽은 `components/ui/EraScroll.tsx`입니다. gradient 10종과 Trend 목록은 빌드 때 읽어 props로 내려줍니다. 새 페이지·주소를 더하지 않습니다(없는 주소는 `404.html`).

| 폴더 | 책임 |
| --- | --- |
| `app/` | 레이아웃(캔버스 + HUD + 시기 스크롤 + 하늘 부트 스크립트), 메인(시기 구획과 자막), `not-found`, `globals.css` |
| `components/canvas/` | 3D 장면: 렌더러·조명(`SceneRoot`), 시기에 따른 세계 바꾸기(`EraWorld`, `activeWorld`, `eraSignals`), 원작 홀(`Hall`)과 나선 경사로(`Ramp`, 번쩍임에서 사라짐), 2022 → 미래 장면의 변하는 탑(`MorphTower`)·무너지는 벽과 천장(`Collapse`, Rapier 물리 `CollapsePhysics`는 지연 로드)·계획(`shiftPlan`), 원작 탑(`OriginalTower`, 모델 읽기 `models.ts`, 채널 그림 `towerChannels.ts`), 복원의 비계·장막·팰릿·번호표(`Restoration`, 계획 `restorePlan`, 그림 `restoreTextures`)와 떼어 낸 TV의 물리(`RestorePhysics`, 지연 로드), 바닥(`World`), 표면 질감(`surfaces`, 홀 쪽 캔버스 그림 `surfaceCanvas`·`hallSurface`), 필드 TV(`CrtMonitor`, `MonitorCluster`), 미래 타워(`TvTower`), DOM 화면(`TvScreen`), 하늘(`Sky`, `cyberPattern`), 7b 노이즈와 7c 질문(`Noise`: 봇 무리·문과 하늘의 판·스팸 블록·버블의 구·복제와 넘친 TV·빨간 전구, 탑 화면의 겹 `TowerNoise`, Rapier `NoisePhysics`는 지연 로드, 봇 부품·자세 `botModel`, 복제 계획 `noisePlan`, 프레임 값 `noiseSignals`, 탑 TV 모양·자리 `towerParts`), 탈출 결말(`Escape`: 시간을 세는 쪽·무너진 탑 더미·갇혀 있던 사람들, 프레임 값과 깨기·점령·쓰러진 것의 충돌체 `escapeSignals`, 사람 모형 `peopleModel`과 그리기 `People`, NPC 모습 `npcModel`), 캐릭터 모습 `playerModel`(「숨은 나」)과 캐릭터·NPC가 함께 쓰는 스키닝 모형 `skinnedFigure`(Phase 15b)·대신 모형인 단단한 노드 모형 `rigidFigure`, 환경맵 반사(`envLight`), 캐릭터·NPC, 카메라(`CameraRig`), gradient 그리는 `gradientAtlas`, 후처리 없이 흉내 낸 빛(반사·번짐·바닥 웅덩이, `screenLight`) |
| `components/ui/` | 불러오기 화면과 인트로 건너뛰기(`BootScreen`), HUD(`HudOverlay`, 상태 정보·키 안내 켜고 끄기 `I`·`K`는 `lib/hudPrefs`, 한 줄 안내·길게 누르기 게이지·점령 알림·손짓 안내 `HudHelp`), 시기 스크롤·따라가기·자막 고르기와 진행 표시, 미래 장면의 시작(`EraScroll`), 장면의 레터박스와 건너뛰기(`ShiftSkip`), 터치 조작, 부하 수집(`LoadMonitor`), 낮·밤 시계, 주소 입력 대화상자 |
| `lib/` | **순수 계산**(이동·충돌, 카메라, 타워 배치·계단, 부하 판정, NPC 행동, 하늘 색, TV별 모습, 입력 상태, 불러오기 판정 `boot.ts`, 인트로 경로·입력 문지기 `intro.ts`, 스크롤 진행률과 시기 구간 `era.ts`, 빛 계산 `light.ts`, 원작 탑 배치 `originalTower.ts`, 홀·나선 경사로의 바닥·막는 면·카메라 가림 `hall.ts`, 시기별 탑·홀 모습 `eraTower.ts`, 복원의 비계·장막·LCD 교체·떼어 낸 TV·발판 충돌·카메라 가림 `restoration.ts`, 미래 장면의 상태 기계 `transition.ts`·탑 짝짓기와 자세 `morph.ts`·조각과 무너지는 차례 `collapse.ts`·카메라 경로 `cinematic.ts`, 7b 노이즈·7c의 진행률 함수와 복제·낙하·블록 쌓기 `noise.ts`, 봇 무리(번호로 하나씩 없애기, 점령 측정, 카메라 쪽 부채꼴) `crowd.ts`, 깨기·점령 잠금·탈출 결말의 시간표와 무너진 더미·사람들·카메라·쓰러진 상자의 충돌체 어림·NPC 안내 `escape.ts`, 사람들이 더미를 피해 가는 길(높이 마당·최단 경로)과 차림 `people.ts`, 사람·NPC·봇과 캐릭터의 부딪힘(움직이는 원기둥)과 걷는 사람의 옆걸음 `bump.ts`, 한 줄 안내 `hint.ts`, 스키닝 캐릭터의 걸음 섞기·위상·한 번 클립·기울기 `locomotion.ts`, GUIDE의 대사 묶음·줄 넘기기·앞장서는 길과 기다림 `guide.ts`, 작은 벡터·사원수 `quat.ts`, 표면 질감의 등급·파일·마름모 칸·상자 uv1·이음매 없는 잡음 `surface.ts`). 같은 폴더의 `*.test.ts`를 `node --test`로 돌립니다. 그래서 테스트하는 모듈은 React·three에 의존하지 않고 상대 경로에 `.ts` 확장자를 붙여 가져옵니다(`@/` 별칭을 쓰는 `trends.ts`, `tvs.ts`, `useGridNavigation.ts` 같은 모듈은 테스트하는 모듈에서 가져오지 않습니다). 브라우저·React에 묶인 것(`store.ts`, `useGridNavigation.ts`, `useSky.ts`)도 있으나 판정 로직은 순수 함수로 따로 뺍니다 |
| `config/` | 값만 있는 설정(세계·캐릭터·카메라, 타워, 필드 TV, 하늘, 부하, NPC, Trend, **시기 구간·자막·사이트 이름 `era.ts`**, 원작 홀·경사로 `hall.ts`, 원작 탑 `originalTower.ts`, 복원 `restoration.ts`, 미래 장면 `transition.ts`, 7b 노이즈·7c 질문 `noise.ts`, 깨기·점령·탈출 결말·사람들·NPC 안내 `escape.ts`, GUIDE의 대사·손짓·앞장서기·말풍선 `guide.ts`, 환경맵 반사 `hall.ts`의 `HALL_REFLECT`, 표면 질감의 주기·파일 `surface.ts`). 코드에 숫자를 박지 말고 여기에 둡니다 |
| `content/` | `gradients/gradient_<이름>.html` |
| `scripts/` | 미리보기 서버 `preview.mjs`와 테스트(Node 내장 모듈만) |
| `assets-src/` | 원작 탑·봇·미래 탑 모델의 Blender 스크립트(`crt_family.py`, `lcd.py`, `bot_human.py`, `screen2026.py`, `antenna2026.py`, `assetlib.py`, `manifest.py`)와 앱용 압축(`build-web.mjs`), 다시 만들기 `build.sh`. 원본 GLB는 `assets-src/build/`(git 무시). 표면 질감 텍스처는 `build-surfaces.mjs`(원본 `textures/polyhaven/`, CC0) |
| `public/` | `models/`(CRT·LCD·봇·2026 화면·안테나·군중·「숨은 나」, KTX2 + meshopt, `assets-src`가 만듦. 손으로 고치지 않음), `textures/`(표면 질감 KTX2, `assets-src/build-surfaces.mjs`가 만듦), `basis/`(three.js의 KTX2 전사기 복사본, 린트 제외) |
| `docs/` | 배포(`deploy.md`), Phase 보고서(`report/`), 문제 기록(`troubleshoot/`) |

## 렌더링 규칙

- **두 렌더러**: WebGPU(`WebGPURenderer`)와 WebGL2(`?renderer=webgl`로 강제)에서 같은 장면이 나와야 합니다. 화면이 바뀌는 변경은 두 렌더러 모두 브라우저로 확인합니다.
- **내장 재질만**: 장면의 재질은 `meshBasicMaterial`, `meshStandardMaterial` 같은 three 내장 재질이나 노드 재질만 씁니다. `ShaderMaterial`·`onBeforeCompile`·GLSL은 WebGPU에서 동작하지 않습니다.
  - **예외**: gradient 화면의 GLSL은 `components/canvas/gradientAtlas.ts`가 만드는 **숨긴 WebGL 캔버스 하나 안에서만** 돕니다. 그 결과를 `CanvasTexture`(타워·하늘)나 줌인 화면의 캔버스로 넘기므로 장면 쪽은 내장 재질만 남습니다. 다른 곳에 GLSL을 늘리지 않습니다.
- **인스턴싱 우선**: 같은 모양은 `InstancedMesh`로 묶고 TV마다 다른 값(반전, 색조·밝기)은 인스턴스 행렬·색으로 줍니다. 드로 콜과 텍스처를 늘리는 변경은 비용을 재고 기록합니다(측정 방법은 PRD 4.1).
  - **예외(미래 장면의 화면 판)**: `MorphTower`의 화면 1,003장은 판마다 그림 자리(UV)가 달라야 해서(2×2·3×3 묶음, 탑 전체 그림) 쿼드를 합친 동적 `BufferGeometry` 하나(내장 `MeshBasicMaterial` + `vertexColors` + 아틀라스 `CanvasTexture` 한 장)로 그립니다. 인스턴스마다 UV를 바꾸는 일은 내장 재질로 할 수 없고, WebGL2 경로가 옛 `WebGLRenderer`라 노드 재질도 쓸 수 없기 때문입니다. 자리는 매 프레임 꼭짓점에 쓰고 UV·색은 단계가 바뀐 판만 씁니다. 측정(Phase 13a 보고서 14장): 변형 구간의 드로 콜 45~93 → 29~38, 장면 중 메인 스레드 비슷함. 같은 까닭이 아니면 이 방식을 늘리지 않습니다. 아틀라스는 512×1024이고 아래 반에 먼 자리의 탑 전체 그림 셋(캔버스 2D로 그린 포스터, `drawPosters`)이 있습니다(Phase 14c). 그림 자리는 `lib/morph`의 `wholeUv`(카메라 쪽 평면 투영)입니다.
- **DOM 화면**: 줌인했거나 재생 중인 TV, 영상 썸네일을 띄운 필드 TV에만 `components/canvas/TvScreen.tsx`에서 `<Html transform occlude="blending">`을 붙입니다. 640×480 DOM을 화면 구멍(개구부 폭)에 맞게 `distanceFactor`로 환산하고, 구멍 재질은 drei 기본(GLSL `ShaderMaterial`)이 아니라 `material` 속성으로 넘긴 `meshBasicMaterial`(알파 0, `NoBlending`, 안개·톤 매핑 끔)입니다. 텍스처로 충분한 TV에는 `<Html>`을 붙이지 않습니다.
- **카메라 계산**은 `lib/camera.ts`의 순수 함수(추적 시점)와 `components/canvas/focus.ts`(줌인 위치)에서 합니다. 컴포넌트는 그 값을 적용만 하고, 값이 바뀌면 `lib/camera.test.ts`가 먼저 압니다.
- 키 배치는 `lib/input.ts`(`event.code` 기준), 이동·점프 상수는 `config/world.ts`. HUD 단축키(`I`·`K`)는 `lib/hudPrefs.ts`의 `HUD_TOGGLE_KEYS`이고, 새 키를 더할 때는 이 둘과 `HudOverlay`의 `Escape`·`F`와 겹치지 않는지 봅니다(`lib/hudPrefs.test.ts`가 검사). 누르고 있는 동안 이어지는 동작 키(깨기 `X`)는 `HOLD_KEYS`(역할 `break`)이고 터치의 같은 버튼은 `setTouchBreak`, 길게 누르기 판정은 `lib/escape`의 `stepHold`입니다. 방문자별 설정은 localStorage를 try/catch로 감싸 쓰고, 막혀 있어도 기본값으로 동작해야 합니다.
- **스크롤과 입력**: 스크롤은 시기만 바꾸고 카메라를 움직이지 않습니다. 데스크톱은 휠·PageUp/PageDown·Home/End가 페이지 스크롤, 드래그가 시점, 키가 걷기입니다. 걷는 동안 방향키·스페이스의 기본 스크롤만 막습니다(`lib/input.ts`, 입력 칸에 포커스가 있으면 막지 않음). 터치는 캔버스 자리가 `touch-action: pan-y`라 세로 밀기는 브라우저의 페이지 스크롤, 가로 밀기는 시점 좌우(`CameraRig`가 터치의 세로 이동을 버림), 위아래 시점은 `TouchControls`의 버튼입니다. 조이스틱과 버튼은 `touch-action: none`입니다. 불러오는 동안·인트로 중과 줌인·Full인 동안, 미래 장면 중(스토어 `shift`)은 `<html data-scroll="locked">`로 스크롤을 잠급니다. 장면 쪽에서 시기를 쓸 때는 `useFrame` 안에서 `useGridStore.getState().era`를 읽어 React를 다시 그리지 않게 합니다. 휠은 가로채지 않습니다. `era.target`은 스크롤 위치 그대로, `era.progress`(shown)는 그것을 속도 제한 안에서 따라가는 값이라(`lib/era`의 `followProgress`, 값은 `ERA_FOLLOW`) 장면·자막·사건은 `progress`를 씁니다. 사건(물리 등)은 이전 값과 지금 값 사이의 `eraCrossings`로 경계를 차례로 받아 겁니다.
- 동작 줄이기(`prefers-reduced-motion`)를 지킵니다. 움직이는 것을 더하면 그 설정에서 멈추거나 즉시 전환되게 합니다.
- **봇 점령 잠금**(스토어 `occupied`)은 연출 잠금(`canControl`)과 따로입니다. 이동·점프·깨기를 막는 쪽은 `canWalk`(둘 다)를 보고, 시점·C·스크롤은 막지 않습니다. 잠금은 7b 앞(< 0.70)으로 되감거나 미래 전환·탈출이 시작될 때만 풀립니다(`lib/escape`의 `stepOccupation`).
- **조작 단계**: 스토어의 `stage`가 `boot`(불러오는 중) → `intro`(시작 연출) → `ready`로 갑니다. 새 조작(키·클릭·터치·메뉴)을 더하면 `ready`가 아닐 때와 미래 장면 중(`shift`가 `idle`이 아님), 탈출 결말 중(`escape`가 `running`)에 받지 않게 하고(`lib/store`의 `canControl`), 인트로 중 입력은 `components/ui/BootScreen`의 캡처 단계 문지기(`lib/intro`의 `IntroInputGate`)가 먼저 받는다는 점을 지킵니다.
- 불러오기 단계를 더하거나 빼면 `lib/boot.ts`의 `BOOT_STEPS`와 장면 쪽의 `markBoot` 호출을 함께 고칩니다.
- **시기에 따른 세계**: 원작 홀(진행률 0.62 미만)과 미래 세계, 미래 장면용 묶음(`MorphTower`, `Collapse`)은 모두 늘 붙여 두고 `EraWorld`·각 묶음이 보이기만 바꿉니다(다시 만들면 전환 때 멈춤). 이동·충돌·C 대상·카메라 가림은 `activeWorld`의 값을 씁니다. 시기별 모습은 진행률만의 함수(`lib/eraTower.ts`)로, 미래 장면은 그 진행 A(0~1)만의 함수(`lib/transition`·`morph`·`collapse`·`cinematic`)로 두어 되감기가 저절로 맞게 합니다. 복원(5a~5d)도 진행률만의 함수(`lib/restoration.ts`)이고, 물리는 5c에서 떼어 낸 TV가 팰릿에 떨어지는 순간에만 씁니다: 앞으로 작게 넘을 때만 몸을 만들고(`releaseCrossed`, 큰 점프·`?era=`·동작 줄이기는 계산식 자세), 몸이 쉬면 그 자세를 쉬는 자세로 적어 다시 달기·되감기가 거기서 이어지며, 뒤로 가거나 5c를 벗어나면 몸을 지웁니다(움직이던 중이면 계산식 자세로 짧게 섞음). Rapier 묶음은 이 물리가 0.3에 먼저 받습니다. 미래 장면에서 물리(Rapier)는 앞으로 떨어지는 조각과 TV에만 쓰고, 금·유리 파편·잔파편·먼지와 되감기·끝 상태는 물리 없이 A의 함수입니다(끝나면 물리 몸을 모두 지움). 장면 중 세계를 통째로 바꾸는 일(진짜 미래 탑으로 교체, 조각 지우기, 하늘 스크린·필드 TV 등장)은 흰 번쩍임의 꼭대기(`SHIFT.swapAt`, 불투명 1)에 둡니다. 장면은 `EraScroll`이 shown의 경계 넘기(`gateShown`)로 시작하고 `EraWorld`가 시간을 세므로, 새 사건을 경계에 걸 때도 같은 길로 겁니다. 세계를 바꾸며 캐릭터를 옮겨야 하면 암전(`eraSignals`의 `eraOverlay`)으로 가린 동안에만 옮깁니다(자라는 탑의 밀어내기는 예외, 시나리오 3절). 새 재질을 더하면 불러오는 동안의 셰이더 미리 만들기(`compileAsync`)가 함께 덮도록 그 묶음을 `eraWarmup.done` 전에 보이게 둡니다. 나중에 도착하는 텍스처는 홀 시기에 `EraWorld`가 하나씩 미리 올립니다(`initTexture`).
- **7b 노이즈와 7c 질문**(`components/canvas/Noise.tsx` 등, 값 `config/noise.ts`): 상태는 진행률만의 함수(`lib/noise`의 `noiseAt`: 봇·블록·복제 수, 번진 거리, 깜빡임 몫, 구, Load 비율, 7c의 멈춤)라 되감기·큰 점프·`?era=`에서 저절로 맞고, 물리(Rapier)는 앞으로 작게 넘어 태어난 블록·넘친 TV(`smallForwardCrossing`)와 캐릭터 가까이의 봇 몇 마리에만 얹습니다(풀의 상한은 기기 등급별, 휴대폰은 `pointer: coarse`). 봇은 스키닝·봇별 Object3D 없이 부품마다 InstancedMesh 하나이고, 무리의 번호(id)는 고정입니다. 탈출 결말의 "봇이 하나씩 사라짐"은 `noiseSignals.crowd`에 `removeBot(crowd, id)`(되살림 `restoreBots`, 차례 `liveIds`)로, "점령하면 못 움직임"은 `occupancy(crowd, x, z, r)`와 `lib/escape`의 `stepOccupation`으로 붙였습니다(Phase 13c, 스토어 `occupied`를 Player가 `canControl`과 따로 읽음). 깜빡임은 화면마다 3Hz 이하(`lib/noise`의 `flickerColor`, 테스트)이고, 동작 줄이기에서는 무리·비·낙하·깜빡임의 시간이 흐르지 않습니다(`noiseSignals.time`). 7c에서는 노이즈의 시계와 물리를 멈추고 탑·하늘·필드 TV의 화면을 덮어 끄며, 조명(`eraLight.factor`)·안개·배경(`<html data-noise="quiet">`)을 어둡게 합니다. 수가 0인 InstancedMesh는 숨깁니다(`setInstances`, WebGL2에서 드로 콜로 세어짐). 부하 계기는 `lib/load`의 `noise` 신호로 넘치고, 노이즈만의 초과는 한도 아래로 내려오는 순간 풀립니다.
- **깨기와 탈출 결말**(Phase 13c, `components/canvas/Escape.tsx` 등, 값 `config/escape.ts`): 깬 화면은 `escapeSignals`의 `breakSignals.breaks`(깬 시각)이고 금이 번진 화면은 `TowerNoise`가 0.1초마다 다시 구합니다(스토어의 화면 상태는 건드리지 않음). 탈출은 연출 시작부터의 시각 E만의 함수(`lib/escape`)이고 스토어 `escape`(`idle` → `running` → `done`)로 미래 전환처럼 스크롤·조작을 잠그며(`EraScroll`·`ShiftSkip`이 같은 레터박스·건너뛰기를 씀), 끝나면 스크롤을 7c 질문(`ESCAPE.settle`)으로 옮깁니다. 7b 앞(< 0.70)으로 되감으면 `Escape`가 깬 화면·무너진 더미·사라진 봇(`restoreBots`)·Rapier 몸을 모두 지웁니다. 캐릭터는 암전 한가운데(`escapeCutAt`)에서만 옮깁니다. Rapier는 땅의 자리 가까이 내려앉는 TV 풀(기기 등급별)에만 쓰고 쉬면 자세(mode 2)를 적으며, 건너뛰거나 끝나면 떨어지던 몸은 계산식 자세로 돌아갑니다. 무너지는 더미의 조각은 탑에 그려진 몸 그대로입니다(Phase 15a: `lib/escape`의 `rubbleInput`·`rubbleBody`가 탑과 같은 `panelPick`으로 평면·곡면 패널·밟는 상자의 상자를 정하고, 그리는 행렬은 T(자세) · R · T(−offset) · S(tv.scale)라 무너지기 전 행렬이 탑의 TV 행렬과 같음. 큰 TV의 `tv.scale`은 이미 칸 수만큼 커서 칸 수를 다시 곱하지 않음. 화면은 탑의 금 간 덮개와 같은 그림·색 `CRACK_PATTERN`·`CRACK_COLOR`에서 `rubbleGlass(E)`로 섞임). 더미의 몸·화면을 바꾸면 바뀌는 순간(`towerDownAt`)의 모습이 탑과 같은지 `lib/escape.test.ts`가 먼저 봅니다. 쓰러진 것(넘친 TV, 무너진 TV·판)은 `fallenColliders`에 쌓고 `activeWorld`의 `refreshFallen`이 캐릭터 둘레 10m 안의 것만 미래 세계의 충돌체에 붙입니다(Player가 매 프레임 부름). 탑이 무너지면(`towerDown`) 탑의 원기둥·디딤돌 충돌체와 탑 TV의 C 대상을 뺍니다. 결말의 새벽(Phase 13d-3)은 `lib/escape`의 `escapeDawn(E)`이고 `Noise`가 `eraLight.dawn`과 `<html>`의 `--dawn`에 씁니다. `SceneRoot`가 조명·환경맵 세기·안개를 그 시각의 값에서 `ESCAPE.dawn`(절대값)으로 섞고 배경은 `SceneLoader`의 `.escape-dawn` 층이라, 끊은 뒤의 정적에는 7c의 어두움(`NOISE.quiet.light`)을 곱하지 않습니다. 조명을 바꾸는 새 연출도 물체마다 빛을 더하지 말고 이 길(`eraLight`)로 겁니다. 7c에 꺼진 미래 하늘 스크린은 새벽이 `ESCAPE.dawn.skyHide`만큼 밝아지면 숨습니다(`skyScreensShown`, Phase 14a). 탈출 시간표는 Phase 14a에서 물러나는 카메라(가장 빠를 때 초속 12m 아래, 테스트)를 위해 15.5초로 늘었습니다.
- **환경맵 반사**: 재질에 `envMap`을 붙이면 두 렌더러 모두 장면의 `environmentIntensity` 대신 재질의 `envMapIntensity`를 쓰므로, 반사를 더할 재질은 `components/canvas/envLight`의 `applyEnvReflection`·`useEnvReflection`(장면 세기 × gain을 매 프레임)으로 붙입니다. 그래야 시각·시기의 밝기 변화를 따릅니다.
- **사람·NPC·캐릭터 모형**(Phase 13d-2, 14a): 갇혀 있던 사람들은 Fable의 군중 `human_crowd.glb`(관절 노드 16개 `Root > Pelvis > Torso > Head·UpperArm·Forearm·Hand, Pelvis > Thigh > Shin > Foot`, `Head` 아래 머리 장식 여섯, 클립 `Idle`·`Walk`·`Run`·`Stumble`, LOD1 `_lod1`)을 `peopleModel.ts`가 부품·클립별 자세로 뽑고 `People.tsx`가 부품마다 InstancedMesh 하나로 그립니다(스키닝·사람별 Object3D 없음, 색은 틴트 슬롯마다 인스턴스 색). 자리·클립·클립 시각은 E만의 함수(`lib/escape`의 `peoplePlans`·`personPose`)이고, 무너진 더미를 피하는 길은 `lib/people`(높이 마당 위의 최단 경로, 발 높이 ≥ 지나는 자리의 높이, 발 높이 상한 `PEOPLE.route.maxHeight` 1.2m, Phase 14a)이고 사람들과 NPC가 `lib/escape`의 `pileRouter`를 함께 씁니다(NPC는 `leadPlan`·`leadPose`). 더미의 모양(`rubblePlans`)을 바꾸면 `lib/people.test.ts`가 먼저 압니다. **사람·NPC·봇과의 부딪힘**(Phase 15a)은 걷기 충돌체(`Collider`, 밟고 설 수 있음)와 따로 `lib/bump`의 `resolveMovers`입니다: `People`·`Npc`가 그린 자리를 `escapeSignals`의 `moverSignals`에 쓰고 Player가 걸음 뒤 둘레 `BUMP.near`(6m) 안의 사람·NPC(단단함)와 봇(`noiseSignals.crowd`를 바로 읽음, 무름)을 원기둥으로 모아 풉니다. 바깥으로 걷는 움직임은 막지 않고 봇의 밀기는 합이 걷기보다 느려 갇히지 않습니다(테스트). 걷는 사람·이끄는 NPC의 옆걸음은 그리기만이고(`sidestep`, 계획·시각은 그대로), 원기둥도 그린 자리를 씁니다. **스키닝 캐릭터와 GUIDE**(Phase 15b): 캐릭터(`hero_skinned.glb`)와 GUIDE(`guide_skinned.glb`)는 뼈 22개의 SkinnedMesh 하나씩이고 `skinnedFigure.tsx`가 그립니다(한 명씩이라 인스턴싱하지 않음, 군중은 그대로 단단한 인스턴스). AnimationMixer는 섞기만 하고 시각은 `lib/locomotion`이 정합니다(모든 action의 timeScale 0, 매 프레임 `action.time`): 빠르기로 Idle·Walk·Run·Sprint 중 이웃한 둘, 걸음 클립은 하나의 정규화 위상(클립마다 timeScale = 빠르기 / 클립 빠르기), Start·Stop·Land·Jump는 짧게, 기울기는 gltf.scene을 감싼 group에(`Root` 관절은 건드리지 않음, three.js는 뼈 이름의 점을 지움: `Shoulder.L` → `ShoulderL`). 모형이 오기 전에는 Phase 14a의 단단한 모형이 대신합니다. 압축은 `--only=hero_skinned,guide_skinned`(위치 양자화 없음, `JOINTS_0`·`WEIGHTS_0` 그대로). GUIDE의 대사는 `config/guide.ts`(값만, 사용자가 다듬음), 상황·줄 번호·앞장서기는 `lib/guide`, 스토어 `guideSay`·`guideProgress`·`guideLead`입니다. 말풍선은 drei `<Html>`(transform 없음)이고 z-index를 캔버스 위·암전 막 아래(16,777,260~16,777,270)로 두며, 줌인 중에는 그리지 않고 YouTube 플레이어가 떠 있으면 숨깁니다(`PLAYER_GUARD`). **받침의 단**은 충돌체의 `step` 표시로 땅에 선 몸이 `CHARACTER.stepUp`(0.27m)까지 걸어 오르고, 탑의 단·디딤돌에는 표시를 붙이지 않습니다(단 > 더블점프 불변식). **캐릭터의 모습**(Phase 14a)은 `playerModel.tsx`(Fable의 「숨은 나」 `human_hidden.glb`, 값 `config/world.ts`의 `PLAYER_FIGURE`)이고 충돌·카메라·발밑 그림자는 `Player`가 그대로 맡습니다. NPC 모습은 `npcModel.tsx`(군중 모형의 한 변형을 고정 색으로, 값 `config/npc.ts`의 `NPC.figure.look`, 같은 GLB를 `People`도 읽으므로 복제본에 재질을 바꿈)만 고칩니다. 둘 다 `rigidFigure.tsx`(AnimationMixer로 Idle·Walk·Run, 모형이 오기 전에는 기본 도형 `Character`)를 씁니다. GLB는 `assets-src/build-web.mjs`(`--only=human_crowd,human_hidden`)로 압축하고 `models.ts`의 `loadRigidGlb`로 읽습니다.
- **시기에 따라 생기는 얇은 물체**(비계 파이프·장막·팰릿·LCD 등)는 보이기만 하고 충돌체로 넣지 않습니다. 설 수 있는 면(비계 발판)은 `hallWalkArea`의 `extra`로 경사로와 같은 규칙(처음부터 그 안이면 막지 않음)에 넣고, 바닥에서 갇히는 곳이 없는지 테스트합니다(시나리오 3절). 카메라 가림에 더할 때는 `restoreClearFraction`처럼 식으로 풀어 가볍게 둡니다.
- **불러오는 동안 새 묶음 보이기**: 처음 몇 시기에는 쓰지 않는 묶음(점검 화면, LCD, 비계·장막)은 불러오기의 첫 프레임 단계(`boot.marks.frame`) 전까지 한 대씩 보이게 두어 셰이더가 불러오기 화면 뒤에서 만들어지게 합니다(`OriginalTower`, `Restoration`).
- **7c 질문 판과 HUD**(Phase 14c): 판(`#era-final`)은 HUD 머리말·아래 묶음의 높이(`--hud-top`·`--hud-bottom`, `HudOverlay`가 잼) 사이에 서므로 데스크톱 HUD와 겹치지 않습니다. 터치 기기에서는 아래 끝이 가장 높은 터치 버튼(7b·7c의 깨기 버튼) 위라 `globals.css`의 터치용 `--final-bottom`이 그 높이를 식으로 적고 있습니다. 터치 버튼의 자리·크기를 바꾸거나 더 높은 버튼을 더하면 이 값을 함께 고칩니다. 판이 떠 있는 동안 터치의 한 줄 안내(`.hud-hint`)는 숨깁니다.
- **장면 위의 DOM 막**: drei의 `<Html occlude="blending">`이 캔버스에 큰 z-index(8,388,635)를 주므로, 장면 묶음(`.studio-backdrop`) 안에서 캔버스 위에 덮을 막(`.era-blackout`, `.era-flash`)은 z-index를 그보다 크게(16,777,272) 둡니다. 없으면 미래 세계에서 막이 캔버스 아래에 깔립니다.
- **미래 탑의 2026 화면과 안테나**(Phase 13d): 탑 TV의 그림 자리(0.96 × 0.72m)는 화면 그림·덮개·번짐·DOM·7b 겹·미래 전환의 화면 판이 함께 쓰므로 바꾸지 않고, 몸만 `panelBodies.ts`(평면·곡면·밟는 상자, 고르기는 `lib/panels`의 `panelPick`)로 바꿉니다. 모델이 오기 전에는 옛 CRT 섀시를 그립니다. 꼭대기는 `Antenna.tsx`(8m, 차단기가 마지막 계단의 방위를 봄)이고 충돌 원기둥·`CINEMA.hero.spireTop`·7c 전구 자리가 `TOWER.antenna`를 따릅니다. 2026 패널의 몸은 그림 자리가 뚫린 테두리라, 탑 TV의 포인터 판정은 몸 묶음의 `raycast`를 몸 + 그림 자리 상자(`lib/panels`의 `panelHitBox`, `panelBodies`의 `panelRaycast`)로 바꿔 합니다(Phase 16a). 화면 묶음에는 핸들러를 달지 않습니다. 탑은 둥근 계단식 받침(`TOWER.plinth`, `Plinth.tsx`) 위에 서고, 맨 아래 단 높이·서는 자리·주저앉은 판·더미의 땅은 받침에서 셉니다(`lib/tower`의 `towerPlinth`·`plinthTop`·`plinthGround`, `lib/escape`의 `groundAt`). 받침 높이를 바꾸면 `CINEMA.hero.spireTop`을 함께 고칩니다(`lib/cinematic.test.ts`가 먼저 압니다).
- **표면 질감**(Phase 14b): 바닥·벽·천장·경사로·무너지는 조각·밟는 TV 상자의 맵은 `components/canvas/surfaces.ts`(KTX2를 `models.ts`의 같은 전사기로 한 번만 받음, 등급은 `lib/surface`의 `surfaceTier`)와 `useSurface`(재질 ref에 맵을 붙이고 `needsUpdate`)로 붙입니다. 맵은 JSX 속성으로 주지 않습니다(다시 그려도 덮이지 않게). 같은 그림을 다른 반복으로 쓸 때는 `tiled`(사본, 그림 자원은 공유)를 씁니다. 받기는 불러오기의 `models` 단계(`OriginalTower`의 약속 묶음)에 들어 있어 미리 만들기가 덮고, `EraWorld`의 텍스처 미리 올리기도 노멀·거칠기·AO 맵을 훑습니다. 주기를 바꾸면 `lib/surface.test.ts`가 격자 맞춤·어긋남을 먼저 봅니다. **uv1에 노멀 맵을 줄 때는 탄젠트 속성을 함께 넣습니다**: WebGPU의 노드 재질은 탄젠트가 없으면 노멀 맵의 접평면을 늘 uv(채널 0)로 세웁니다(`TangentUtils`). 밟는 상자는 `panelBodies`의 `uv1Tangents`로 넣었습니다.
- **3D 모델**: GLB는 `assets-src/build-web.mjs`로만 만들고(KTX2 + meshopt), 앱은 `components/canvas/models.ts`의 로더(KTX2Loader + MeshoptDecoder)로 읽습니다. KTX2 전사기는 `sharedLoader`가 한 번 만들어 페이지가 끝날 때까지 둡니다(Phase 14d: 놓았다 다시 만들면 늦게 읽는 모델이 전사기를 다시 받고 컴파일함). 새 로더를 따로 만들지 않습니다. KTX2·meshopt를 바꾸면 WebGPU와 WebGL2 둘 다에서 열어 봅니다. 치수를 바꾸면 `assets-src/model-specs.json`과 `config/originalTower.ts`가 어긋나 테스트가 먼저 압니다.

- **터치 기기의 HUD**(Phase 16b): HUD 항목의 자리(화면 띠·메뉴·없음)는 `lib/touchHud`의 `hudPlacement`가 정하고, `HudOverlay`가 데스크톱·터치 두 자리를 미리 구해 `hud-fine-only`·`hud-coarse-only` class로 옮깁니다(기기는 CSS `pointer: coarse`가 고름. 정적 HTML부터 맞게). 새 HUD 항목을 더하면 여기에 자리를 정하고 테스트를 고칩니다. YouTube 로고는 어느 기기에서도 메뉴로 넣지 않습니다(`youtubeMark: "bar"`). 조작 버튼의 흐려짐·안내 숨김·세로 시야각 값은 `config/world.ts`의 `TOUCH_HUD`입니다. 터치의 장면 탭도 마우스와 같이 각 TV의 R3F `onClick`이 받습니다(따로 광선을 쏘는 길을 두지 않음). 이 머신의 ego-browser 프로필은 휴대폰 흉내에서 CDP 입력 좌표(터치·마우스 모두)를 0.8배로 넣으므로, 검증 스크립트는 보낸 좌표와 페이지가 받은 `clientX`를 먼저 맞춰 봅니다(Phase 16b 탭·클릭 수정). 켜고 끄는 기능은 `config/features.ts`(`FEATURES.pasteUrl`: Feed URL)입니다.
- **YouTube 콘텐츠**(Phase 14e, YouTube API 서비스 정책): YouTube 썸네일과 플레이어는 **고치지 않고** 보여 줍니다. 주사선·비네트·유리 반사·어둡게·색조·밝기·필터·안개·깨짐·깜빡임·덮개·복제·버블·물리 낙하를 YouTube 그림에 걸지 않습니다. 효과는 **우리 그림에만** 겁니다: 효과가 걸리는 동안은 `lib/youtubePolicy`의 `mayShowThumbnail`이 false이고 그 화면은 `substituteTile`의 gradient 판으로 먼저 바뀝니다(탑 `TvTower`, 하늘 `SkyScreens`, 필드 `CrtMonitor`, DOM `TvScreen`이 `components/canvas/youtubeGate`를 읽음). 새 효과를 더하면 그 구간이 이 판정에 들어가는지 먼저 봅니다. **플레이어 앞에는 아무것도 두지 않습니다**(HUD·덮개·버튼 포함, Full 모드의 나가기 버튼은 플레이어 위 띠). 플레이어는 `playbackAllowed`(줌인한 TV 하나, 아동용 아님 확인, 200×200px 이상)일 때만이고, 떠 있는 동안 겹치는 HUD는 `TvScreen`의 감시가 숨깁니다(목록 `PLAYER_GUARD`). 새 HUD 요소가 화면 가운데로 올 수 있으면 그 목록에 넣습니다. YouTube 로고는 `public/brand/`의 공식 그림을 고치지 않고 크기만 정해 쓰고 늘 YouTube로 가는 링크로 감쌉니다. 사이트 이름에 "YouTube"를 쓰지 않습니다. 영상 목록은 `lib/trends.ts` 한 곳에서 `lib/videoFeed`의 `VideoFeed` 계약으로만 만듭니다.

## Next.js와 정적 내보내기

- 사이트는 `next.config.ts`의 `output: "export"`로 빌드합니다. 이 모드에서 **쓰지 않는 것**: `"use cache"`와 `cacheLife`, Cache Components(`cacheComponents`, `partialPrefetching`), 요청 시점 API(`cookies()`, `headers()`, `searchParams` 서버 읽기), 서버 액션, 프록시, `dynamicParams: true`, `next start`.
- 주소 인자(`?debug` 등)는 **클라이언트에서만**(`window.location.search`) 읽습니다.
- 페이지는 `/` 하나뿐입니다. 빌드 뒤 `out/`에는 `index.html`, `404.html`(과 Next가 만드는 `_not-found.html`, `*.txt` 페이로드), `_next/` 자산, `public/`에서 복사된 `models/`·`textures/`·`basis/`·`brand/`(YouTube 공식 로고)만 있어야 합니다. YouTube 썸네일 파일은 없어야 합니다(`i.ytimg.com`에서 바로 받음). 없는 주소는 `404.html`입니다.
- 빌드 결과는 `npm run preview`(`scripts/preview.mjs`)로 봅니다. `next start`는 이 모드에서 동작하지 않습니다.
- 서버 배포로 되돌리는 법과 배포 절차는 [docs/deploy.md](docs/deploy.md)의 6절과 전체를 따릅니다. 두 모드를 코드에 함께 두지 않습니다.
- Next 16은 학습 데이터와 다를 수 있습니다. 아래 블록의 안내대로 `node_modules/next/dist/docs/`를 먼저 읽습니다.

## 검증 규칙

마무리 전에 모두 통과해야 합니다.

```bash
npx tsc --noEmit
npx eslint .
npm test          # lib/*.test.ts, scripts/*.test.mjs
npm run build     # 정적 내보내기, out/ 생성
```

- 화면이나 장면이 바뀌면 `npm run build && npm run preview` 뒤 `/`와 `/?renderer=webgl` 두 곳을 브라우저로 확인하고 콘솔 오류를 봅니다. 하늘이 걸리면 `?time=night`·`?time=14`도 봅니다.
- 설정값(`config/*.ts`)을 바꾸면 테스트가 지키는 불변식이 **먼저 깨집니다**: 타워(단 높이가 더블점프보다 높음, 디딤돌 높이 여유, 이웃 단 반지름 차이 0.55m 이상, 필드 TV·시작 지점·NPC 자리), 계단(구간·겹침·높이 차·설 자리), 카메라(시작 화면, 끝까지 올려다봤을 때 첨탑 끝). 테스트를 고쳐서 통과시키지 말고 값이 사양에 맞는지 먼저 따집니다.
- 새 판정 로직은 순수 함수로 `lib/`에 두고 테스트를 함께 씁니다.
- 브라우저 검증 스크립트는 주소에 `?intro=off`를 붙여 엽니다(시작 연출 자체를 볼 때만 뺌). 특정 시기에서 시작하려면 `?era=0.9`처럼 진행률을 줍니다. 불러오기가 끝났는지는 `<html data-boot="ready">`와 `.boot-screen[hidden]`으로 봅니다.
- 숨긴 창이나 가려진 창은 프레임을 느리게 줘서 부하·성능 측정이 틀립니다. 측정은 화면이 보이는 창에서 합니다. 검증용 인자는 README의 "주소 인자" 표를 씁니다.

## 보안

- `YOUTUBE_API_KEY` 값을 출력·기록·커밋하지 않습니다. 보고서와 문서에도 값을 적지 않습니다(`.env.local`을 열어 값을 보여 주지 않음).
- 키는 빌드 때 서버 쪽 코드(`lib/trends.ts`)에서만 읽고 **요청 헤더**(`X-Goog-Api-Key`)로만 보냅니다. 주소의 쿼리에 넣으면 `.next/cache`에 남습니다. 클라이언트 코드·`NEXT_PUBLIC_*`로 내보내지 않습니다.
- 빌드 뒤 `out/`과 `.next/`에 키 문자열이 없는지 `grep -rlF`로 확인할 수 있습니다(값을 출력하지 않고 파일 수만 봅니다).

## 문서 운영

| 문서 | 역할 | 규칙 |
| --- | --- | --- |
| `PRD.md` | 지금 사양 | 동작이 바뀌면 같이 갱신. 이전 사양은 git 기록 |
| `README.md` | 처음 보는 사람용: 실행, 조작, 인자, 설정 | 설정값이나 인자가 바뀌면 갱신 |
| `AGENTS.md` | 이 파일 | 규칙이 바뀌면 갱신 |
| `UPDATE-<MMDD>.md` | **사용자의 변경 요청서** | **고치지 않습니다.** 해석과 결정은 Phase 보고서에 |
| `docs/report/<MMDD>/phase-N.md` | Phase 기록(만든 것, 결정, 확인한 것과 못 한 것, 남은 일) | 새 Phase마다 새 파일. 지난 Phase는 고치지 않고 이어 쓸 때만 장을 더함 |
| `docs/report/assets/` | 보고서 이미지 | 이름은 `<MMDD>-phase-N-….jpg` |
| `docs/troubleshoot/` | 문제와 원인, 해결 기록 | 파일명 앞에 날짜(`MMDD-…`) |
| `docs/deploy.md` | 배포, 예약 재빌드, 서버 배포로 되돌리기 | 배포 방식이 바뀌면 갱신 |

- 저장소 안 문서에는 볼트 위키링크(대괄호 두 겹으로 감싸는 링크)를 쓰지 않습니다. 볼트 노트를 가리킬 때는 노트 제목을 「제목」으로 적습니다.
- 문서에 적는 사실은 코드와 설정에서 확인한 것만 씁니다. 확인하지 못한 것은 그렇다고 적습니다.
- 코드와 문서가 어긋난 것을 찾으면 조용히 맞추지 말고 보고서에 남깁니다.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
