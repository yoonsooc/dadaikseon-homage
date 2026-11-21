---
tags: [grid-system, report, 3d]
cssclasses: my_style_width_80
---

# Phase 3 보고서 — MDX 블로그 통합 및 Y2K HUD

- 작성일: 2026-11-19
- 범위: [PRD](../../../PRD.md) 4장 Phase 3 (`HudOverlay`, `PostDrawer`, `content/posts/*.mdx`, `/posts/[slug]`)
- 결과: 빌드·타입·린트·단위 테스트 통과. 글 6편이 정적 HTML로 프리렌더되고, 글을 열고 닫는 동안 3D 캔버스가 유지됨

![HUD가 얹힌 개요 화면](../assets/phase-3-hud-overview.jpg)

## 1. 만든 것

| 파일 | 역할 |
| --- | --- |
| `lib/mdx.ts` | `content/posts/*.mdx` 로더와 frontmatter 검증(`PostFrontmatter`, `PostSummary`, `Post`) |
| `content/posts/*.mdx` | 샘플 글 6편(블로그 3, 프로젝트 2, 소개 1) |
| `app/posts/[slug]/page.tsx` | 글 라우트. 정적 생성, 메타데이터, MDX 렌더링 |
| `app/not-found.tsx` | 없는 주소용 화면 |
| `components/ui/PostDrawer.tsx` | 글을 읽는 2D 슬라이드 패널 |
| `components/ui/HudOverlay.tsx` | Y2K 제목·상태 배지·빠른 메뉴·대상 표시·초점 조작으로 확장 |
| `lib/useGridNavigation.ts` | 3D 클릭과 2D 메뉴가 공유하는 내비게이션 동작 |
| `config/layout.ts` | 패널 폭과 나란히 놓이는 최소 뷰포트 폭 |
| `components/canvas/focus.ts` | 패널을 피해 모니터를 남은 영역 가운데에 맞추는 초점 자세 |
| `components/canvas/CrtMonitor.tsx` | 화면에 그 모니터의 글 목록(블로그 미리보기) 표시 |
| `app/layout.tsx`, `app/globals.css` | 서체(`next/font`), HUD·패널·본문 스타일 |

추가한 의존성: next-mdx-remote 6.0.0, gray-matter 4.0.3, rehype-pretty-code 0.14.6, shiki 4.6.0, remark-gfm 4.0.1.

## 2. 동작 요약

### 글과 모니터의 연결
- frontmatter의 `featuredMonitorId`가 글을 모니터에 묶습니다. 그 모니터 화면에는 실린 글 목록(최대 4개)이 뜨고, 초점 상태에서는 목록의 링크를 누를 수 있습니다.
- 블로그·프로젝트·소개 모니터를 누르면 카메라가 초점을 맞추고 **대표 글**(그 모니터에 실린 가장 최근 글)의 패널이 열립니다. `youtube` 유형 모니터는 영상만 켭니다.
- 글 주소로 바로 들어와도 패널이 열리고 카메라가 해당 모니터로 갑니다.
- frontmatter가 잘못되면(필드 누락, 날짜 형식, 없는 모니터 ID) 빌드가 오류로 멈춥니다.

### 글 패널
- 주소가 곧 상태입니다. 패널을 여는 것은 `/posts/[slug]`로 이동하는 것이고, 닫는 것은 `/`로 돌아가는 것입니다.
- 패널 내용은 서버에서 렌더링된 `<main><article>…`입니다. 3D 번들 없이도 읽히고 검색 엔진에 그대로 보입니다.
- 구문 강조는 빌드 때 Shiki(`github-dark-high-contrast`)가 처리해 클라이언트 JS가 늘지 않습니다.
- 패널이 열리면 키보드 포커스를 패널로 옮기고, 글 끝에 다른 글 목록을 둡니다.

![블로그 모니터를 누른 화면: 모니터는 남은 영역 가운데로, 오른쪽에 글 패널](../assets/phase-3-post-drawer.jpg)

### 패널을 피하는 카메라
뷰포트 폭이 1024px 이상이면 패널(640px)이 장면 옆에 나란히 놓입니다. 이때 카메라는
1. 모니터 앞면이 남은 영역에 다 들어오도록 필요한 만큼 뒤로 물러나고,
2. 패널 폭의 절반에 해당하는 거리만큼 오른쪽으로 평행 이동합니다.

방향은 바꾸지 않으므로 화면은 계속 반듯한 직사각형입니다. 가림 모니터 판정도 이 자세를 기준으로 다시 계산합니다.

### HUD
- 우측 상단: `GRID SYSTEM`(Michroma), 부제와 눈금자 장식, 상태 배지(`Online`, `Render:webgpu|webgl2`, `Mon 06`, `Log 06`), 메뉴 버튼
- 빠른 메뉴: 모니터 6대(버튼)와 글 전체(링크). 닫혀 있어도 DOM에 있어 서버 HTML에 모든 글 링크가 들어갑니다.
- 좌측 하단: 대상 모니터 표시(없으면 조작 안내), "초점 해제 / 그리드로", `▶ Feed URL`
- `ESC`는 위에 열린 것부터 한 단계씩 닫습니다: 대화상자 → 메뉴 → 글 패널 → 초점
- 서체는 `next/font/google`로 빌드 때 내려받아 같은 도메인에서 제공합니다(Michroma, IBM Plex Mono). 본문 한글은 시스템 서체입니다.

![빠른 메뉴](../assets/phase-3-quick-menu.jpg)

## 3. Next.js 16 Cache Components 때문에 달라진 부분

템플릿 기본값(`cacheComponents: true`, `partialPrefetching: true`)에서 기존 방식이 통하지 않은 곳이 네 군데 있었습니다.

| 하려던 것 | 결과 | 바꾼 방식 |
| --- | --- | --- |
| 서버 컴포넌트에서 MDX 컴파일 | 빌드 오류: 프리렌더 중 `Date.now()` 사용(컴파일 파이프라인 내부) | 본문 렌더링을 `"use cache"` 컴포넌트(`PostBody`)로 분리하고 `cacheLife("max")` 지정 |
| `export const dynamicParams = false` | Cache Components와 호환되지 않음(문서 명시) | 페이지에서 글이 없으면 `notFound()` |
| 레이아웃의 HUD·카메라에서 `usePathname()`으로 패널 열림 판단 | 동적 경로의 셸을 만들 때 훅이 중단되어 빌드가 실패할 수 있음(문서 명시) | `PostDrawer`가 나타날 때 스토어에 `postOpen`을 직접 알림 |
| 라우트를 떠나면 페이지가 언마운트된다고 가정 | 이전 페이지는 `<Activity>`로 숨겨질 뿐 DOM에 남음 | 패널의 열림 알림을 effect 정리 함수로 되돌림(숨겨질 때 실행됨) |

## 4. 검증

| 항목 | 방법 | 결과 |
| --- | --- | --- |
| 프로덕션 빌드 | `npm run build` | 통과. `/posts/[slug]` 6개 경로 프리렌더 |
| 타입 검사 | `npx tsc --noEmit` | 오류 0 |
| 린트 | `npx eslint` | 오류 0 |
| 단위 테스트 | `npm test` | 4건 통과 |
| 서버 HTML (JS 없이 `curl`) | `/posts/dom-screens-in-3d` | `<title>`, `<h1>`, 본문, 코드 블록, 표, 설명·Open Graph 메타가 HTML에 있음. 글 6편 링크도 포함 |
| HUD | 개요 화면 | 제목·배지 표시, `Render:webgpu` |
| 빠른 메뉴 | 메뉴 → 글 링크 | 패널이 열리고 해당 모니터에 초점 |
| 빠른 메뉴 | 메뉴 → 영상 모니터 버튼 | 초점 이동, 플레이어 켜짐 |
| 모니터 → 글 | 블로그 모니터 클릭 | `/posts/camera-focus`로 이동, 클릭 후 146ms에 글이 DOM에 나타남(로컬 프로덕션 서버) |
| 화면 속 목록 | 초점 화면의 두 번째 글 링크 클릭 | 다른 글로 이동 |
| 캔버스 유지 | 위 이동 전후로 캔버스 요소 비교 | 모두 같은 요소(재생성 없음) |
| 직접 URL | `/posts/grid-system`으로 진입 | 패널 표시, 카메라는 `SYS_03` 모니터로 |
| 닫기 | 패널의 "← 닫기" | `/`로 이동, 초점은 유지 |
| `ESC` 단계 | 패널 열림 → `ESC` → `ESC` | 패널 닫힘 → 초점 해제. 메뉴가 열려 있으면 메뉴만 닫힘 |
| 그리드로 | "초점 해제 / 그리드로" | 패널과 초점 모두 정리 |
| 없는 주소 | `/posts/does-not-exist` | 404 화면 표시(상태 코드는 6장 참고) |

클라이언트 JS 합계는 원본 약 2.38MB, gzip 약 0.67MB입니다. CSS 21KB, 서체 woff2 8개 합계 약 56KB입니다.

![주소로 바로 들어온 글: 해당 모니터에 초점이 맞춰짐](../assets/phase-3-direct-url.jpg)

![글 본문의 코드 블록과 소제목](../assets/phase-3-post-code.jpg)

## 5. 진행 중 만난 문제

| 문제 | 원인 | 해결 |
| --- | --- | --- |
| 빌드 오류 `blocking-prerender-current-time` | MDX 컴파일 중 현재 시각 조회 | 3장 첫 줄 |
| 패널이 열리는 순간 약 1초간 화면이 멈춤 | 패널을 화면 밖(`translateX(100%)`)에서 끌어오는 CSS 애니메이션. 측정해 보니 블러가 아니라 이 애니메이션이 있을 때만 250ms당 프레임 수가 `3 0 0 0`으로 떨어짐 | 48px 이동 + 페이드로 변경. 같은 측정에서 `12 13 15 15`로 멈춤 없음 |
| 패널 스크롤바가 흰색 | 브라우저 기본 밝은 테마 | `html { color-scheme: dark }` |
| 패널이 열리면 초점 모니터가 패널에 가려짐 | 카메라가 뷰포트 전체의 가운데를 기준으로 정렬 | 2장 "패널을 피하는 카메라" |

## 6. 알려진 제한

- **없는 글 주소는 HTTP 404가 아닌 200으로 응답합니다.** Cache Components에서는 동적 경로의 셸이 먼저 200으로 나간 뒤 `notFound()`가 실행됩니다. 화면에는 404 UI가 뜨고, Next.js가 `<meta name="robots" content="noindex">`를 넣어 검색 색인에서는 빠집니다. 실제 404 상태 코드가 필요하면 `proxy.ts`에서 슬러그 목록을 확인해 직접 404를 돌려주는 방법이 있습니다(미구현).
- 데스크톱에서 패널이 열려 있는 동안 우측 상단의 제목과 메뉴 버튼은 패널에 가려집니다. 이때 다른 글로 가려면 패널 끝의 "Other logs", 모니터 화면의 목록, 또는 닫은 뒤 메뉴를 씁니다.
- 좁은 화면에서의 HUD 배치와 카메라 거리는 아직 다듬지 않았습니다(Phase 4).
- 플레이어가 켜지는 순간 프레임이 잠깐 떨어집니다. 카메라 비행과 겹치지 않게 하는 조정은 Phase 4에서 합니다.
- 샘플 글의 "소개" 내용은 자리 표시용 문구입니다.

## 7. Knowledge 업데이트

> 아래 노트는 이 저장소에 포함되지 않은 별도의 학습 노트(Knowledge)에 있다.

- 새 문서: 「3D 사이트의 콘텐츠와 SEO·접근성」
- 보강: 「React Three Fiber와 Next.js로 장면 구성하기」에 "Cache Components에서 달라지는 것" 절 추가
- 색인: 웹 3D 배경지식 갱신

## 8. 다음 단계 (Phase 4)

- 모바일·세로 화면에서 개요/초점 카메라 거리와 HUD 배치 조정
- 겹친 모니터에서 `occlude="blending"` 동작 재확인(WebGPU·WebGL2)
- 플레이어 마운트 시점을 카메라 도착 이후로 옮겨 비행을 매끄럽게
- 최종 타입 검사와 프로덕션 빌드
