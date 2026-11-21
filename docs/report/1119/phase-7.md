---
tags: [grid-system, report, 3d]
cssclasses: my_style_width_80
---

# 업데이트 1119 · Phase 7 보고서 — 불러오기 화면과 시작 연출

- 작성일: 2026-11-21
- 범위: 페이지 진입부터 장면이 그려질 때까지의 불러오기 화면, 참고 구도에서 시작 자세까지 날아오는 시작 연출(인트로)과 그동안의 입력 잠금·건너뛰기, Phase 6이 남긴 작은 결함(저녁·밤 HUD 대비, 글 제목 중복, 글 소개의 옛 설명).
- 결과: `npx tsc --noEmit`, `npx eslint .` 통과, `npm test` 168건 통과(159 → 168), `npm run build` 통과(`out/` 12항목 4.9MB, 키 문자열 0건). 미리보기(3211)에서 WebGPU·WebGL2·모바일 에뮬레이션으로 확인.

## 1. 사용자의 요청(원문)

> 페이지 진입 시 렌더링 전까지의 로딩 처리를 진행

> 그리고 시작 시 [첨부 이미지] 첨부한 스크린샷과 같은 구도로부터 사용자 시점까지 이동한 후에 시작(마치 게임시작 하듯. 시작 한 후에 컨트롤 가능하도록 수정)

참고 스크린샷의 HUD 좌표는 `X-00.5 Z+08.8 Y0.0`입니다. 캐릭터가 (−0.5, 0, 8.8)에서 타워 쪽(yaw π)을 보고 시점을 끝까지 올린(`minPitch` −0.92) 추적 카메라 자세로 보고, 그 자세를 `?intro=off`로 직접 재현해 견준 뒤 시작 구도로 썼습니다(3장 사진).

## 2. 설계

### 2.1 단계와 준비 조건

스토어에 `stage`(`boot` → `intro` → `ready`)를 두었습니다. `ready`가 되기 전에는 조작을 받지 않습니다.

"준비됨"은 `lib/boot.ts`의 다섯 단계가 모두 끝난 것입니다. 장면 쪽이 단계마다 `markBoot`로 시각(`performance.now()`)을 적고, `BootScreen`이 판정합니다.

| 단계 | 끝나는 때(코드) |
| --- | --- |
| `Scene modules` | `SceneRoot`가 붙음. three.js를 포함한 장면 청크를 다 받았다는 뜻 |
| `Renderer init` | `<Canvas onCreated>`. WebGPU는 `renderer.init()`까지 비동기 |
| `Environment map` | `StudioLighting`에서 RoomEnvironment를 PMREM으로 구운 직후 |
| `Screen atlas` | `atlas.retain()`. 처음 retain에서 아틀라스가 모든 gradient 화면을 한 번 그림(`wake → redraw`) |
| `First frame` | 환경맵과 화면 그림이 끝난 뒤 `useFrame`이 4번째로 불릴 때(그 앞 3프레임이 그려짐, `BOOT.settleFrames`). 좁은 화면에서 글 패널이 장면을 덮은 채 시작하면 바로 끝냄 |

- Trend 썸네일(외부 이미지)은 기다리지 않습니다.
- 시간 상한 15초(`BOOT.timeoutMs`): 렌더러가 떴으면 덜 된 단계가 있어도 시작하고(`timeout`), 렌더러조차 없으면 실패(`failed`)로 봅니다.
- 장면이 오류로 멈추면(`new WebGLRenderer`가 던짐, 장면 청크를 못 받음) `SceneLoader`의 오류 경계가 장면만 내리고 `failBoot`를 부릅니다. R3F의 `<Canvas>`는 렌더러 생성 실패를 렌더 중에 다시 던지므로(`configure().catch(setError)` → `throw error`), 경계가 없으면 HUD와 글 패널까지 함께 내려갑니다.

### 2.2 불러오기 화면

`components/ui/BootScreen.tsx`는 클라이언트 컴포넌트지만 빌드 때 첫 모습(0/5, `[..] Scene modules`)이 `out/index.html`에 들어갑니다. JS가 오기 전에도 보입니다.

- 배경은 스튜디오 배경과 같은 하늘 그라데이션(`--sky-0~3`)이라 걷힐 때 이어집니다. `GRID SYSTEM` 글자색은 `<html data-sky-tone>`(하늘 부트 스크립트가 첫 페인트 전에 심음)에 따라 낮엔 잉크색, 밤엔 흰색입니다. 단계 목록은 HUD와 같은 검은 판(`hud-plate`)과 모노 글꼴입니다.
- 진행 막대는 `role="progressbar"`(`aria-valuenow` 0~5, `aria-valuetext` "3/5 — Environment map")이고, 단계가 바뀔 때 `aria-live="polite"` 문장으로 알립니다. 지금 단계 표시는 깜박여 멈춘 화면으로 보이지 않게 했습니다(동작 줄이기에서는 멈춤).
- 준비되면 0.6초 동안 사라지고 `hidden`이 됩니다. 덮개 안에는 포커스를 받는 요소가 없고, 걷힌 뒤 HUD의 `inert`가 풀립니다.
- z-index 15: HUD(10)보다 위, 글 패널(20)보다 아래입니다. 글 주소로 들어오면 3D를 불러오는 동안에도 글 패널을 읽을 수 있습니다.
- 실패하면 덮개는 투명해지고 가운데에 "3D SCENE UNAVAILABLE" 안내와 글 6편 링크가 나옵니다. HUD는 조작 단계(`ready`)로 두어 `≡ Menu`가 그대로 열립니다. 확인용 인자 `?renderer=none`을 더했습니다.

### 2.3 시작 연출의 경로

`lib/intro.ts`의 순수 함수와 `CameraRig`의 GSAP 진행률로 만들었습니다. 기존 줌인 비행처럼 GSAP은 `t`만 움직이고 카메라는 렌더 루프에서 놓습니다.

- 추적 카메라의 자리·겨누는 점 계산을 `lib/camera.ts`의 `followRig`로 빼서, 추적(`CameraRig`)과 인트로가 같은 함수를 씁니다.
- 시작 자세: `followRig`(캐릭터 (−0.5, 0, 8.8), yaw π, pitch −0.92). 카메라 (−0.5, 0.33, 15.3), 시선 59.8° 위.
- 끝 자세: **매 프레임의 추적 자세**를 그대로 씁니다. 연출이 끝나고 추적으로 넘어가는 순간 카메라가 튀지 않습니다(측정 차이 0m).
- 자리: 시작과 끝을 잇는 3차 베지어. 두 제어점을 9m(`INTRO.lift`) 올려 가운데에서 직선보다 6.75m 높습니다. 카메라가 타워를 따라 떠올랐다가(t≈0.45에서 높이 8m) 뒤로 물러나며 필드 TV 위를 넘어 캐릭터 뒤로 내려앉습니다. 직선으로 보간하면 시작 지점 앞의 PROJECT INDEX TV(z 30.4)를 뚫고 지나가므로 곡선으로 했습니다(`lib/intro.test.ts`가 z 27~32 구간에서 높이 3m 초과를 확인).
- 시선: 겨누는 점을 시작의 겨눈 점(타워 위쪽 (−0.5, 11.5, 8.8))에서 끝의 겨눈 점(캐릭터 앞)으로 옮기며 `lookAt`. 올려다보던 시선이 내려옵니다.
- 시간: 시작 구도에서 0.6초 머묾(`hold`, 덮개가 걷히는 동안) + 비행 4.2초(`duration`, `power2.inOut`).
- 인트로를 재생할 접속이면 불러오는 동안에도 카메라를 시작 구도에 세워 둡니다. 덮개가 걷히자마자 그 구도가 보이고, 첫 프레임들(WebGPU 파이프라인 생성 포함)도 그 구도로 그려집니다.
- 캐릭터는 시작 지점(0, 36)에 그대로 있습니다. 시작 구도에서는 화면 밖(카메라 뒤)이라 보이지 않고, 연출 끝에 카메라가 그 뒤로 내려앉습니다.

### 2.4 입력 잠금과 건너뛰기

| 길 | 막는 곳 |
| --- | --- |
| 키(이동·시점·점프·`C`) | `Player`의 `attachKeyboard` 조건에 `stage === "ready"`. 잠긴 동안에는 키를 기록하지 않음. `useFrame`도 잠긴 동안 입력을 읽지 않고(몸의 물리만), `ready`가 되는 순간 `resetInput()` |
| 드래그 시점 | `CameraRig`의 `pointerdown`에서 `stage` 확인 |
| 클릭·`C`·빠른 메뉴 줌인 | `useGridNavigation.activateTv`에서 `stage` 확인(글 주소의 줌인은 이 길이 아님) |
| HUD·메뉴·터치 조작 | HUD 루트를 `inert`로, 불투명도 0(`data-stage`) |
| 건너뛰기 | `BootScreen`이 `window` **캡처 단계**에서 키·포인터를 먼저 받음(`IntroInputGate`). 인트로 중 첫 키(반복 아님)·첫 포인터는 건너뛰기이고 이벤트를 삼킴(`preventDefault`, `stopImmediatePropagation`) |

건너뛰기에 쓴 입력이 조작으로 새지 않게 하는 규칙(`IntroInputGate`, 단위 테스트 있음):

- 건너뛸 때 누른 키를 계속 누르고 있으면 오는 반복 keydown은 그 키를 뗄 때까지 삼킵니다. 불러오는 동안 누르고 있던 키도 같습니다. 불러오는 동안의 키 자체는 막지 않습니다(글 패널 스크롤 같은 페이지 동작 때문).
- 건너뛰기에 쓴 포인터의 pointerup과 그 뒤 500ms 안의 click을 삼킵니다(TV 클릭 줌인, 메뉴 버튼 방지).
- 창이 포커스를 잃으면 **포인터 기억만** 비웁니다. 처음에는 키 기억도 비웠는데, 검증 창에서 `W`를 누른 채 반복이 이동으로 새었습니다(캐릭터 36 → 33.0m). 원인은 검증 창에서 오는 blur로 기억이 지워진 것으로 **추정**합니다(직접 보지는 못함). 남은 키 기억은 같은 키를 새로 누르면 지워져 해가 없으므로 남기기로 했고, 고친 뒤에는 움직이지 않았습니다.
- `Meta`/`Ctrl`/`Alt`가 붙은 키는 건너뛰기에 쓰지 않고 그대로 보냅니다(브라우저 단축키).
- 화면 아래 가운데에 `PRESS ANY KEY TO SKIP`(터치 기기는 `TAP TO SKIP`)을 작게 띄우고, 낭독용 글자로 같은 안내를 줍니다.

### 2.5 연출을 하지 않는 경우

`shouldPlayIntro`: 메인(`/`, `/index.html`)에서만 재생합니다. 다음 경우에는 `boot`에서 바로 `ready`로 갑니다.

- `prefers-reduced-motion: reduce`: 비행 없이 시작 자세에서 시작
- 글 주소(`/posts/…`): 그 글의 TV로 바로 날아가야 함
- `?full=pose`: Full 대체 방식을 강제하는 검증용
- `?intro=off`: 검증용(새 인자)

코드에서 찾은 주소 인자(`renderer`, `full`, `debug`, `look`, `palettes`, `load`, `time`, `sky`) 가운데 처음 자세를 바꾸는 것은 없었습니다. 그래서 위 넷만 건너뜁니다.

## 3. 설정값

| 값 | 뜻 | 지금 |
| --- | --- | --- |
| `INTRO.from` | 시작 구도: 캐릭터 자리·방향·시점 | x −0.5, z 8.8, yaw π, pitch `FOLLOW_CAMERA.minPitch`(−0.92) |
| `INTRO.hold` | 시작 구도에 머무는 시간 | 0.6초 |
| `INTRO.duration` | 비행 시간 | 4.2초 |
| `INTRO.lift` | 베지어 제어점을 올리는 높이 | 9m(가운데에서 직선보다 6.75m 위) |
| `INTRO.ease` | 진행률 이징 | `power2.inOut` |
| `BOOT.timeoutMs` | 불러오기 시간 상한 | 15000ms |
| `BOOT.settleFrames` | 준비 뒤 실제로 그릴 프레임 | 3 |
| `BOOT.fadeMs` | 덮개가 사라지는 시간(CSS와 맞춤) | 600ms |

모두 `config/world.ts`에 있습니다.

## 4. 사진

참고 사진과 같은 자세의 재현, 그리고 인트로 첫 프레임입니다. 참고 사진은 가로가 더 넓은 창(약 2.05:1)이라 양옆이 더 보이지만, 타워를 발치에서 올려다보는 구도와 하늘 스크린·무늬의 배치는 같습니다. 인트로 첫 프레임은 HUD만 없습니다.

![참고 사진, 같은 자세 재현, 인트로 첫 프레임](../assets/1119-phase-7-intro-reference.jpg)

인트로 중간 프레임과 끝(WebGPU). 끝 화면은 `?intro=off`의 시작 화면과 같습니다(카메라 위치 차이 0m).

![인트로 프레임 WebGPU](../assets/1119-phase-7-intro-frames-webgpu.jpg)

![인트로 프레임 WebGL2](../assets/1119-phase-7-intro-frames-webgl2.jpg)

불러오기 화면. 왼쪽 둘은 JS 청크(`*.js`)를 막고 HTML·CSS만으로 그린 첫 화면(낮·밤)이고, 오른쪽은 보통 불러오기에서 페이지를 연 직후입니다.

![불러오기 화면 낮·밤](../assets/1119-phase-7-loading.jpg)

`?renderer=none`의 안내와 글 주소 직접 진입:

![3D 없는 안내, 글 주소](../assets/1119-phase-7-fallback-post.jpg)

모바일(390×844): 불러오기, 인트로 시작, 탭으로 건너뜀:

![모바일](../assets/1119-phase-7-mobile.jpg)

HUD 대비(왼쪽 아래 키 안내, 오른쪽 위 부제). 위에서부터 19시, 0시, 14시:

![HUD 대비](../assets/1119-phase-7-hud-contrast.jpg)

## 5. 작은 결함 정리

| 결함 | 원인 | 한 일 |
| --- | --- | --- |
| 저녁·밤의 키 안내 글자와 부제 대비 2.9~4.4 | 판 없이 바닥(중간 밝기) 위에 밝은 글자만 놓임 | `.hud-keys span`에 `rgb(11 11 13 / 0.72)`, `.hud-rule`에 `rgb(11 11 13 / 0.62)` 바탕. 밝은 하늘에서는 기존 흰 바탕 규칙이 덮어씀 |
| 글 제목 "GRID SYSTEM — 이 사이트의 구조 — GRID SYSTEM" | 글 제목 자체에 사이트 이름이 들어 있는데 레이아웃 템플릿이 `%s — GRID SYSTEM`으로 한 번 더 붙임 | `lib/title.ts`의 `postTitle`: 제목에 사이트 이름이 있으면 `title.absolute`로 템플릿을 건너뜀(Next 문서 `generate-metadata.md`의 `absolute`). 다른 5편은 그대로 |
| `grid-system.mdx`의 "CRT 모니터 여섯 대" | 모니터 군집 시절 문장 | frontmatter `summary`와 첫 문단만 걷는 세계·TV 타워에 맞게 고침 |

HUD 부제 `Ver 0.3`은 고치지 않았습니다(사용자에게 물을 일).

## 6. 검증

### 6.1 정적 검사와 빌드

| 항목 | 결과 |
| --- | --- |
| `npx tsc --noEmit` | 통과 |
| `npx eslint .` | 통과 |
| `npm test` | 168건 통과(새로 `lib/intro.test.ts` 6, `lib/boot.test.ts` 2, `lib/title.test.ts` 1) |
| `npm run build` | 통과. `out/index.html`에 `class="boot-screen" data-state="loading"`, `role="progressbar" … aria-valuetext="0/5 — Scene modules"`, HUD `data-stage="boot"`가 들어 있음(`curl`) |
| 키 문자열 | `out/`·`.next/` 0건(값을 출력하지 않고 파일 수만 셈) |
| 글 제목 | `out/posts/grid-system.html`이 `GRID SYSTEM — 이 사이트의 구조`. 나머지 5편은 `… — GRID SYSTEM` |

### 6.2 브라우저(미리보기 3211, 1440×900)

| 항목 | WebGPU | WebGL2 |
| --- | --- | --- |
| 첫 페인트(JS 막음) | 낮: 덮개 보임, 배경 `#fbfcfd`→`#c6cdd6`, 글자 잉크색, `[..] Scene modules` 0/5. 밤: 배경 `#5b6070`→`#0d0e12`, 글자 흰색 | (WebGPU에서만 봄. HTML·CSS만의 화면이라 렌더러와 무관) |
| 단계 시각(ms, 페이지 시작 기준) | 장면 코드·화면 321, 렌더러 763, 환경맵 807, 첫 프레임 2703 | 322, 810, 856, 2723 |
| 단계 전환 | boot 104 → intro 2708 → ready 7520(인트로 4.81초, 설계 4.8초) | 첫 실행에서 intro 2817 → 약 7566 |
| 인트로 시작 자세 | 카메라 (−0.5, 0.333, 15.305), 시선 59.79° 위. 참고 자세 재현 (−0.502, 0.333, 15.348), 59.79° | 같음 |
| 중간(진행률 0.47/0.72/0.91) | 높이 8.0/7.5/4.5m, z 27.5/37.3/42.0, 시선 −7/−16/−10° | 0.42/0.69/0.90에서 7.7/7.7/4.8m |
| 끝 자세 | (0, 2.436, 42.526), 시선 −1.2°. `?intro=off`와 차이 0m | 같음, 차이 0m |
| 인트로 중 HUD | 불투명도 0, `inert`. 끝나면 1, 풀림. 건너뛰기 안내 보임 | 같음 |
| `?intro=off` | boot → ready, 인트로 없음 | 같음 |
| 동작 줄이기 | boot → ready, 인트로 없음, 시작 자세 차이 0m | 같음 |
| `/posts/grid-system` 직접 | boot → ready, 인트로 없음, `mon-projects` 줌인, 글 패널 보임, 제목 한 번 | 같음 |
| 콘솔 오류 | 0(경고 `THREE.Clock` 폐기 예고, `PCFSoftShadowMap`은 전부터 있던 것) | 0 |

입력 잠금과 건너뛰기(WebGPU):

| 시험 | 결과 |
| --- | --- |
| 인트로 중 `W` 누르고 8번 반복 | 첫 keydown에서 ready(건너뜀). 누르고 있는 동안 캐릭터 z 36 그대로. 떼고 새로 누르니 2.1m 이동(바로 조작됨). 고치기 전에는 반복으로 3.0m 움직임(2.4절) |
| 인트로 중 `Space` | 건너뜀. 최고 높이 0(점프 안 함). 건너뛴 직후 카메라가 끝 자세와 0m |
| 인트로 중 TV 앞(`mon-projects`가 nearby)에서 `C` | 건너뜀, `focusedId` null. 끝난 뒤 `C`를 다시 누르니 `mon-projects` 줌인 |
| 인트로 중 화면 클릭 | 건너뜀, `focusedId` null, 메뉴 닫힘 |
| 인트로 중 `≡ Menu` 자리 클릭 | 건너뜀, 메뉴 열리지 않음. 끝난 뒤 클릭하니 열림 |
| `?renderer=none` | 397ms에 failed, 안내와 글 링크 6개, HUD `inert` 아님, 메뉴 열림. 콘솔의 오류 한 줄은 일부러 던진 "렌더러를 끈 상태입니다" |
| 스크립트가 보내지 않은 키 | 0개 |

모바일(390×844, WebGPU 에뮬레이션): 불러오기(단계 시각 316/712/736/2742) → 인트로 시작 카메라 (−0.5, 0.31, 18.56)(세로 화면이라 물러남), 시선 54.6° → 진행 중 탭(좌표 ×1.25) → ready, 캐릭터 그대로, `focusedId` null, HUD 나타남, 카메라 (0, 2.93, 45.79).

### 6.3 대비(WebGPU, 사진의 배경 화소와 글자색, `T/p5g/analyze.py`와 같은 방법)

| 시각 | 바꾸기 전(Phase 5 기록) | 바꾼 뒤: 4.5 미만 / 최저 / 중앙 |
| --- | --- | --- |
| 19시 | 2.9~4.4 | 0개 / 5.17(`GRID SYSTEM` 큰 글자, 나머지는 7.80 이상) / 9.72 |
| 0시(night) | 2.9~4.4 | 0개 / 8.05 / 10.15 |
| 14시 | 4.5 이상 | 0개 / 14.77 / 14.87 |

### 6.4 회귀

| 스크립트 | 결과 |
| --- | --- |
| `p5e main-webgpu` | 통과. `F` 단계(3210 비교 서버와 DOM 화면 자리 비교)는 첫 실행에서 시간 초과였습니다. 도우미의 준비 조건에 `data-boot`를 넣었는데 옛 빌드(3210)에는 없어서였고, 옛 빌드도 받도록 고친 뒤 다시 돌려 통과(정지 시 평균 0.83px, 최대 1.82px으로 전과 같음) |
| `p5e reg-stairs-webgpu` | 12구간 모두 올라 꼭대기 33.6m, 키 120건 모두 스크립트가 보낸 것 |
| `p5e main-webgl2` | `F`(3210 비교) 시간 초과는 위와 같은 이유. **고친 뒤 WebGL2는 다시 돌리지 않았습니다**. 나머지 점검은 통과 |

## 7. 미확인과 알려진 문제

- **인트로 시간은 창 상태에 따라 늘어납니다.** 검증 창의 프레임이 드물면 GSAP의 지연 보정 때문에 벽시계로 더 걸립니다(첫 실행 5.8초, 다시 돌린 실행 4.81초). 실제 60fps 창에서의 느낌은 보지 못했습니다.
- `First frame`이 환경맵 뒤 약 1.9초 걸렸습니다(두 렌더러 비슷). 파이프라인·셰이더 준비 때문인지, 검증 창의 프레임 간격 때문인지는 나누어 보지 못했습니다(**추정**: 둘 다).
- `W` 반복이 새던 원인을 blur로 본 것은 추정입니다(2.4절).
- 실제 WebGL을 못 쓰는 브라우저에서는 보지 못했습니다. `?renderer=none`으로 렌더러 생성 실패를 흉내 냈습니다.
- 실기기 터치, 화면 낭독기(VoiceOver 등)로 `aria-live` 낭독은 확인하지 못했습니다.
- 불러오기 화면의 `GRID SYSTEM` 글자가 데스크톱에서 두 줄(`GRID` / `SYSTEM`)로 꺾입니다(카드 폭 25rem). 사진대로 두었습니다.
- `app/layout.tsx`의 사이트 설명(`description`)이 아직 "비스듬히 쌓인 CRT 모니터 군집"입니다. 이번 범위가 아니라 고치지 않았습니다.
- 인트로 중 커서가 장면 위에 있으면 호버 판정은 그대로 돕니다(HUD가 숨어 있어 보이지 않음). 커서 모양만 바뀔 수 있습니다.

## 8. 사용자가 정할 것

| 질문 | 지금 | 권장 |
| --- | --- | --- |
| 인트로 길이 | 머묾 0.6초 + 비행 4.2초 | 그대로. 매번 보면 길다고 느끼면 첫 방문에만 재생(브라우저 저장소에 기억)하는 안 |
| HUD를 인트로 동안 숨김 vs 흐리게 | 완전히 숨겼다가 0.6초 동안 나타남 | 숨김 유지. 게임 시작처럼 장면만 보이는 편이 요청에 가깝다고 판단 |
| 건너뛰기 키 | 아무 키(수정 키 조합 제외), 클릭, 탭 | 그대로 |
| 불러오기 화면 `GRID SYSTEM` 두 줄 | 데스크톱에서 두 줄 | 한 줄로 하려면 `white-space: nowrap` 한 줄 |
| HUD 부제 `Ver 0.3` | 그대로 | 사용자가 버전 표기를 정함 |
| 사이트 설명(`description`)의 옛 문장 | 그대로 | 글 요약과 같은 문장으로 고치기 |

## 9. 검증 스크립트

임시 폴더 `/tmp/grid-system-verify`(저장소 밖)에 있습니다.

- `p7/p7.tpl.mjs`, `p7/run-p7.sh`: `npm run build` 뒤 `npm run preview -- --port 3211`을 띄워 두고 `zsh run-p7.sh`(단계: `main-webgpu main-webgl2 mobile contrast finish reg`). 인트로를 보는 스크립트라 `?intro=off` 없이 엽니다.
- `p7/analyze.py`: 대비 계산, `sheets`를 붙이면 이 보고서의 사진을 씁니다.
- `verify/h.mjs`, `verify/h4.mjs`: `open`/`openMobile`이 주소에 `intro=off`를 붙이고(`introOff`), 준비 조건에 불러오기 끝(`data-boot="ready"`, 덮개 `hidden`)을 더했습니다. `data-boot`가 없는 옛 빌드(3210)도 받습니다.
