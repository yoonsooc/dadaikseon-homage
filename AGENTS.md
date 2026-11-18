# AGENT.md - 코딩 지침 및 아키텍처 규칙

## 1. 프로젝트 맥락
- **목표**: Y2K 사이버네틱 미학(비스듬히 쌓인 무광 검정 CRT 큐브 모니터와 화면 유리의 반사광)을 담은 인터랙티브 3D 개발자 포트폴리오 및 MDX 블로그를 만듭니다.
- **핵심 기술**: Next.js(App Router), TypeScript, React Three Fiber(`@react-three/fiber`), Drei(`@react-three/drei`), Three.js, Tailwind CSS, GSAP 또는 Drei `CameraControls`, MDX(`next-mdx-remote` 또는 `@next/mdx`).

## 2. 렌더링 및 성능 규칙
- **WebGPU와 대체 경로**: 가능한 환경에서는 Three.js `WebGPURenderer`를 지원하고, 그렇지 않으면 WebGL2로 매끄럽게 대체합니다. 커스텀 재질은 WebGPU에서 동작하지 않는 순수 GLSL을 피하고 `meshStandardMaterial` 또는 TSL 노드를 우선합니다.
- **유지되는 3D 캔버스**: 라우트 이동 때 WebGL/WebGPU 컨텍스트가 해제·재생성되지 않도록 `app/layout.tsx` 루트에 `<Canvas>`를 둡니다.
- **무거운 계산과 메모리**: 무거운 파싱이나 백그라운드 작업을 추가하면 Web Worker로 옮깁니다. 컴포넌트 해제 시 사용하지 않는 지오메트리, 재질, 텍스처를 정리합니다. 초기 번들과 3D 에셋은 5MB 미만을 목표로 하며 60~120 FPS 성능을 고려합니다.

## 3. 3D 모니터 및 미디어 통합 규칙
- **CRT 모니터 형상**: 깊이감 있는 무광 검정 베젤(`#111113`~`#18181b`, 거칠기 `0.3`~`0.35`, 금속성 `0.7`)을 만들고 화면을 프레임 안쪽으로 넣습니다.
- **YouTube 및 인터랙티브 DOM**: 움푹 들어간 화면 안에 YouTube `<iframe>` 또는 인터랙티브 UI를 넣을 때 Drei의 `<Html transform occlude="blending">`을 사용합니다.
- **가림 처리**: 앞쪽 모니터는 `occlude="blending"`을 사용해 뒤쪽 모니터의 HTML 화면을 물리적으로 가려야 합니다.
- **포인터 이벤트 안전성**: 자유 회전 개요 모드에서는 삽입된 `<iframe>`의 `pointer-events`를 꺼서 OrbitControls/CameraControls 드래그가 막히지 않게 합니다. 특정 모니터에 초점을 맞춘 경우에만 해당 화면의 포인터 이벤트를 켭니다.
- **시야각에 따른 반사광**: `useFrame`에서 모니터의 월드 전면 벡터와 카메라 방향 벡터의 내적을 계산합니다. 시야각에 따라 화면 밝기와 CSS 대각선 그라데이션 반사광의 불투명도를 조절합니다. 정면에서는 화면을 선명하게, 비스듬한 각도에서는 반사광을 강하게, 뒤쪽에서는 화면을 어둡게 처리합니다(`dot < 0`).

## 4. 블로그 및 SEO 규칙
- **혼합 UX**: 3D 공간 탐색은 유지하되, 블로그 글은 작은 3D 면 안에서 읽게 하지 않습니다. 읽기 쉬운 2D HTML/MDX 오버레이(슬라이드 패널 또는 모달)로 제공하여 접근성과 SEO를 확보합니다.
- **접근성 대체 경로**: 3D 조작 없이도 모든 프로젝트와 블로그 글에 접근할 수 있는 2D 탐색 메뉴나 버튼을 제공합니다.

## 5. 코드 스타일 및 실행
- 엄격한 TypeScript를 사용하고 모니터 설정, 카메라 프리셋, MDX frontmatter에 명시적 인터페이스를 둡니다.
- `components/canvas/`, `components/ui/`, `lib/youtube.ts`, `content/posts/`로 책임을 나눕니다.
- 마무리 전에 `npm run build`와 `npx tsc --noEmit`으로 빌드와 타입을 확인합니다.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
