---
tags: [grid-system, report, 3d]
cssclasses: my_style_width_80
---

# Phase 1 보고서 — 프로젝트 골격 및 3D 장면 코어

- 작성일: 2026-11-19
- 범위: [PRD](../../../PRD.md) 4장 Phase 1 (Next.js 골격, `SceneRoot`·`CrtMonitor`·`MonitorCluster`, 대각선 화면 반사광)
- 결과: 빌드·타입·린트 통과, WebGPU와 WebGL2 양쪽에서 같은 장면 렌더링 확인

![WebGPU 렌더링](../assets/phase-1-overview-webgpu.jpg)

## 1. 만든 것

| 파일 | 역할 |
| --- | --- |
| `package.json`, `tsconfig.json`, `next.config.ts`, `eslint.config.mjs` | Next.js 16.4 App Router + TypeScript(strict) + Tailwind CSS 4 골격 |
| `app/layout.tsx` | 루트 레이아웃. 3D 장면(`SceneLoader`)을 한 번만 마운트하고 그 위에 페이지를 얹음 |
| `app/page.tsx` | 메인 라우트. 지금은 스크린 리더용 제목만 둠 |
| `app/globals.css` | 스튜디오 배경(방사형 그라데이션), CRT 화면용 CSS(주사선·밝기·반사광 레이어) |
| `components/canvas/SceneLoader.tsx` | three.js 번들을 지연 로딩하는 클라이언트 경계. 배경과 쌓임 맥락 담당 |
| `components/canvas/SceneRoot.tsx` | `<Canvas>` 설정, WebGPU/WebGL2 렌더러 선택, 스튜디오 조명·환경맵·안개 |
| `components/canvas/CrtMonitor.tsx` | CRT 섀시(본체·돌출 베젤·LED·버튼), 안쪽으로 들어간 HTML 화면, 시야각 반사광 |
| `components/canvas/MonitorCluster.tsx` | `config/monitors.ts`의 6대 배치를 장면에 올림 |
| `config/monitors.ts` | 기존 배치는 그대로 두고 `CRT_DIMENSIONS`, `SCREEN_CENTER`, `SCREEN_PIXELS` 상수를 추가 |
| `lib/store.ts` | zustand 스토어(현재는 렌더러 백엔드만 보관) |

설치한 버전: next 16.4.6, react 19.3.0, three 0.187.0, @react-three/fiber 9.8.2, @react-three/drei 10.7.9, gsap 3.15.1, zustand 5.1.0, tailwindcss 4.3.5, typescript 5.9.3. `gsap`은 PRD대로 이번에 설치했지만 실제 사용은 Phase 2(카메라 전환)부터입니다.

## 2. 설계 결정과 근거

### 골격
- 디렉터리에 이미 `AGENTS.md`, `PRD.md`, `config/`가 있어서, `create-next-app@16.4.6`을 임시 폴더에서 돌려 현재 템플릿을 확인한 뒤 설정 파일만 가져와 직접 구성했습니다.
- 템플릿 기본값인 `cacheComponents: true`, `partialPrefetching: true`를 그대로 채택했습니다. 다음 메이저에서 기본이 되는 방향이고, 이 설정에서는 라우트를 떠나도 이전 페이지가 언마운트되지 않고 숨겨집니다(React `<Activity>`). Phase 3의 글 패널 설계에 영향을 주는 부분입니다.
- Tailwind는 템플릿과 같이 PostCSS가 아닌 `@tailwindcss/turbopack` 로더로 연결했습니다.

### 유지되는 캔버스와 지연 로딩
- `<Canvas>`는 `app/layout.tsx` 아래에 한 번만 있으므로 라우트가 바뀌어도 GPU 컨텍스트가 재생성되지 않습니다.
- three.js 관련 코드는 `next/dynamic`(`ssr: false`)으로 분리했습니다. 배경 그라데이션은 CSS라서 3D 번들이 오기 전에도 화면이 비어 보이지 않습니다. PRD 구조에 없는 `SceneLoader.tsx`를 추가한 이유입니다(`ssr: false`는 클라이언트 컴포넌트에서만 쓸 수 있음).

### WebGPU → WebGL2 대체 경로
- `navigator.gpu.requestAdapter()`가 어댑터를 주면 `three/webgpu`를 동적 import해 `WebGPURenderer`를 만들고, 아니면 기존 `WebGLRenderer`(WebGL2)를 만듭니다. WebGPU 청크는 WebGPU를 쓸 수 있는 브라우저에서만 내려받습니다.
- `?renderer=webgl` 쿼리로 대체 경로를 강제할 수 있습니다. 대체 경로가 실제로 동작하는지 확인하려고 넣었습니다.
- 재질은 전부 내장 재질(`meshStandardMaterial`, `meshBasicMaterial`)이라 두 렌더러에서 같은 코드가 돕니다.

### 투명 캔버스 + `occlude="blending"`
- drei `<Html transform occlude="blending">`은 DOM 화면을 캔버스 **뒤**에 두고, 화면 자리에 알파 0인 평면을 그려 캔버스에 "구멍"을 냅니다. 앞쪽 모니터의 불투명한 픽셀이 그 구멍을 덮으면 뒤 화면이 가려집니다. 그래서 캔버스는 투명(`alpha: true`)해야 하고 배경은 CSS로 깔았습니다.
- drei의 기본 구멍 재질은 GLSL `ShaderMaterial`이라 WebGPURenderer에서 쓸 수 없습니다. `material` prop으로 `meshBasicMaterial`(`opacity 0`, `NoBlending`)을 넘겨 교체했습니다. `NoBlending`이 빠지면 three가 불투명 재질의 알파를 1로 고정해 구멍이 아니라 검은 판이 됩니다.
- 구멍 재질은 `fog={false}`, `toneMapped={false}`여야 합니다. 알파 0인 픽셀에 색이 조금이라도 남으면 화면 위에 뿌연 막이 더해집니다.

### CRT 형상
- 베젤은 화면 개구부를 뚫은 둥근 사각형을 `ExtrudeGeometry`로 앞으로 뽑았습니다. 화면(DOM)은 베젤 깊이(0.07)만큼 안쪽에 있어서 비스듬히 보면 베젤 안쪽 벽에 일부가 가려집니다.
- 모서리를 깎는 베벨(`bevelOffset: -bevelSize`)을 넣어 치수는 유지하면서 가장자리에 하이라이트가 맺히게 했습니다.
- 화면 DOM은 640×480px이고 `distanceFactor = 400 × 화면폭 / 640`으로 개구부(0.96×0.72)에 정확히 맞춥니다.
- 재질 값은 AGENTS.md 범위 안입니다(`#141416`, 거칠기 0.33, 금속성 0.7).

### 조명
- 금속성 0.7인 검정 재질은 직접광만으로는 거의 검게만 보여서, three의 `RoomEnvironment`를 런타임에 PMREM으로 구워 환경맵으로 씁니다. 외부 HDR 파일을 받지 않습니다.
- 처음에는 오른쪽 뒤 낮은 곳에 따뜻한 림 라이트를 뒀는데, 비스듬히 보이는 옆면 전체가 크림색으로 하얗게 떴습니다(스침각에서 반사율이 크게 오르는 프레넬 효과). 림 라이트를 뒤쪽 위로 옮기고 환경맵 세기를 0.55 → 0.3으로 낮춰, 둥근 모서리에만 가는 하이라이트가 남게 했습니다.

### 시야각 반사광
- `useFrame`에서 화면의 월드 전면 벡터와 "화면 → 카메라" 벡터의 내적을 구해 `.crt-dim`(밝기)과 `.crt-glare`(대각선 반사 띠)의 `opacity`를 직접 갱신합니다. 반사 띠 위치도 화면 기준 시선 방향에 따라 움직입니다. React 상태를 거치지 않고, 값이 눈에 띄게 변한 프레임에만 스타일을 씁니다.

## 3. 검증

| 항목 | 명령 | 결과 |
| --- | --- | --- |
| 프로덕션 빌드 | `npm run build` | 통과. `/`, `/_not-found` 모두 정적 프리렌더 |
| 타입 검사 | `npx tsc --noEmit` | 오류 0 |
| 린트 | `npx eslint` | 오류 0 |
| WebGPU 렌더링 | `http://localhost:3210/` | 캔버스 컨텍스트 `webgpu`, 모니터 6대와 DOM 화면 6개 표시 |
| WebGL2 대체 | `http://localhost:3210/?renderer=webgl` | 캔버스 컨텍스트 `webgl2`, WebGPU와 같은 화면 |
| 블렌딩 가림 | 두 렌더러의 화면 캡처 | 앞 모니터가 뒤 화면의 글자를 가림(`PROJECT INDEX` → `…NDEX`, `GITHUB & CONTACT` → `…ONTACT`) |

클라이언트 JS 합계는 원본 약 2.27MB, gzip 약 0.63MB입니다(WebGPU 전용 청크 포함). AGENTS.md의 5MB 목표 안쪽입니다.

![WebGL2 대체 경로](../assets/phase-1-overview-webgl2.jpg)

## 4. 진행 중 만난 문제

| 문제 | 원인 | 해결 |
| --- | --- | --- |
| 타입 오류 `navigator.gpu is of type unknown` | WebGPU 전역 타입이 프로그램에 없음 | 필요한 메서드만 가진 구조적 타입으로 좁힘 |
| 타입 오류: R3F가 넘기는 캔버스·옵션이 `WebGPURenderer` 인자와 불일치 | three 타입의 `OffscreenCanvas` 자리표시자, `powerPreference: 'default'` 차이 | 두 렌더러에 넘길 옵션을 직접 명시 |
| 린트 오류 `react-hooks/immutability` | 훅이 준 `scene`을 직접 변경(`scene.environment = …`) | 환경맵을 상태로 두고 `<primitive attach="environment">`로 선언적으로 연결 |
| 옆면이 하얗게 뜸 | 림 라이트 위치와 환경맵 세기 | 2장 "조명" 참고 |

## 5. 알려진 사항

- 비스듬한 각도에서 반사광이 강해지는지는 아직 눈으로 확인하지 못했습니다. Phase 1에는 카메라 조작이 없어 개요 시점(내적 약 0.97, 반사광 0.07)만 확인했습니다. Phase 2에서 OrbitControls를 붙인 뒤 확인합니다.
- 개발 서버 콘솔에 경고가 남습니다. 모두 앱 코드가 아닌 쪽에서 옵니다.
  - `THREE.Clock … deprecated`: R3F 9.8이 three r187에서 폐기 예정인 `Clock`을 사용
  - `PCFSoftShadowMap has been removed`: R3F가 그림자를 쓰지 않아도 기본 그림자 타입을 지정
  - `Attempted to synchronously unmount a root`: 개발 모드(StrictMode)의 효과 이중 실행에서 drei `<Html>`이 내는 경고
  - hydration 불일치(`cz-shortcut-listen`): 검증에 쓴 브라우저의 확장 프로그램이 `<body>`에 속성을 추가
- `next dev`가 `AGENTS.md` 끝에 `nextjs-agent-rules` 블록을 자동으로 추가했습니다(Next 16.3+의 `agentRules` 기본 동작). 기존 내용은 그대로입니다. 원치 않으면 `next.config.ts`에 `agentRules: false`를 넣으면 다음 `next dev` 때 제거됩니다.
- 검증용 브라우저가 80% 확대 상태라 캡처 뷰포트는 1440×900 CSS px입니다.

## 6. Knowledge 업데이트

> 아래 노트는 이 저장소에 포함되지 않은 별도의 학습 노트(Knowledge)에 있다.

- 새 문서: 「React Three Fiber와 Next.js로 장면 구성하기」
- 새 문서: 「3D 장면 속 DOM 화면과 가림 처리」
- 보강: 「실시간 렌더링과 그래픽스 용어」 조명 절(환경맵, 림 라이트와 스침각 반사)
- 색인: 웹 3D 배경지식에 위 문서와 예제 프로젝트 대응표 추가

## 7. 다음 단계 (Phase 2)

- `lib/youtube.ts` URL 파서와 YouTube 화면(포스터 → iframe)
- `CameraRig`: 개요 모드 OrbitControls(각도 제한) + GSAP 초점 전환, `ESC`/초점 해제
- 초점 모니터만 `pointer-events` 활성화, 실시간 YouTube URL 변경 UI
