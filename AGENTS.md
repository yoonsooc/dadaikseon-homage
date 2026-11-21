# AGENTS.md

GRID SYSTEM: 걸어 다니는 3D 세계(Next.js 16.4 + React Three Fiber + three.js) 학습 샘플의 코딩 에이전트용 규칙입니다. 지금 사양은 [PRD.md](PRD.md), 실행과 설정은 [README.md](README.md)에 있습니다. 문서와 주석은 한국어로 씁니다.

## 아키텍처와 폴더 책임

루트 레이아웃(`app/layout.tsx`)에 3D 캔버스와 HUD가 한 번만 놓이고 페이지를 옮겨도 유지됩니다. 페이지(`/`, `/posts/[slug]`)는 같은 장면 위에서 글 패널만 열고 닫습니다. gradient 10종, Trend 목록, 글은 빌드 때 읽어 props로 내려줍니다.

| 폴더 | 책임 |
| --- | --- |
| `app/` | 레이아웃(캔버스 + HUD + 하늘 부트 스크립트), 메인, `/posts/[slug]`, `not-found`, `globals.css` |
| `components/canvas/` | 3D 장면: 렌더러·조명(`SceneRoot`), 바닥(`World`), 필드 TV(`CrtMonitor`, `MonitorCluster`), 타워(`TvTower`), DOM 화면(`TvScreen`), 하늘(`Sky`, `cyberPattern`), 캐릭터·NPC, 카메라(`CameraRig`), gradient 그리는 `gradientAtlas`, 후처리 없이 흉내 낸 빛(반사·번짐·바닥 웅덩이, `screenLight`) |
| `components/ui/` | 불러오기 화면과 인트로 건너뛰기(`BootScreen`), HUD(`HudOverlay`), 글 패널(`PostDrawer`), 터치 조작, 부하 수집(`LoadMonitor`), 낮·밤 시계, 주소 입력 대화상자 |
| `lib/` | **순수 계산**(이동·충돌, 카메라, 타워 배치·계단, 부하 판정, NPC 행동, 하늘 색, TV별 모습, 입력 상태, 불러오기 판정 `boot.ts`, 인트로 경로·입력 문지기 `intro.ts`, 문서 제목 `title.ts`, 빛 계산 `light.ts`). 같은 폴더의 `*.test.ts`를 `node --test`로 돌립니다. 그래서 테스트하는 모듈은 React·three에 의존하지 않고 상대 경로에 `.ts` 확장자를 붙여 가져옵니다(`@/` 별칭을 쓰는 `trends.ts`, `tvs.ts`, `useGridNavigation.ts` 같은 모듈은 테스트하는 모듈에서 가져오지 않습니다). 브라우저·React에 묶인 것(`store.ts`, `useGridNavigation.ts`, `useSky.ts`)도 있으나 판정 로직은 순수 함수로 따로 뺍니다 |
| `config/` | 값만 있는 설정(세계·캐릭터·카메라, 타워, 필드 TV, 하늘, 부하, NPC, Trend, 레이아웃). 코드에 숫자를 박지 말고 여기에 둡니다 |
| `content/` | `posts/*.mdx`(글, frontmatter의 `featuredMonitorId`로 필드 TV에 연결), `gradients/gradient_<이름>.html` |
| `scripts/` | 미리보기 서버 `preview.mjs`와 테스트(Node 내장 모듈만) |
| `docs/` | 배포(`deploy.md`), Phase 보고서(`report/`), 문제 기록(`troubleshoot/`) |

## 렌더링 규칙

- **두 렌더러**: WebGPU(`WebGPURenderer`)와 WebGL2(`?renderer=webgl`로 강제)에서 같은 장면이 나와야 합니다. 화면이 바뀌는 변경은 두 렌더러 모두 브라우저로 확인합니다.
- **내장 재질만**: 장면의 재질은 `meshBasicMaterial`, `meshStandardMaterial` 같은 three 내장 재질이나 노드 재질만 씁니다. `ShaderMaterial`·`onBeforeCompile`·GLSL은 WebGPU에서 동작하지 않습니다.
  - **예외**: gradient 화면의 GLSL은 `components/canvas/gradientAtlas.ts`가 만드는 **숨긴 WebGL 캔버스 하나 안에서만** 돕니다. 그 결과를 `CanvasTexture`(타워·하늘)나 줌인 화면의 캔버스로 넘기므로 장면 쪽은 내장 재질만 남습니다. 다른 곳에 GLSL을 늘리지 않습니다.
- **인스턴싱 우선**: 같은 모양은 `InstancedMesh`로 묶고 TV마다 다른 값(반전, 색조·밝기)은 인스턴스 행렬·색으로 줍니다. 드로 콜과 텍스처를 늘리는 변경은 비용을 재고 기록합니다(측정 방법은 PRD 4.1).
- **DOM 화면**: 줌인했거나 재생 중인 TV, 글 목록 TV에만 `components/canvas/TvScreen.tsx`에서 `<Html transform occlude="blending">`을 붙입니다. 640×480 DOM을 화면 구멍(개구부 폭)에 맞게 `distanceFactor`로 환산하고, 구멍 재질은 drei 기본(GLSL `ShaderMaterial`)이 아니라 `material` 속성으로 넘긴 `meshBasicMaterial`(알파 0, `NoBlending`, 안개·톤 매핑 끔)입니다. 텍스처로 충분한 TV에는 `<Html>`을 붙이지 않습니다.
- **카메라 계산**은 `lib/camera.ts`의 순수 함수에서 합니다(추적 시점, 줌인 위치, 글 패널을 피하는 비켜 서기). 컴포넌트는 그 값을 적용만 하고, 값이 바뀌면 `lib/camera.test.ts`가 먼저 압니다.
- 키 배치는 `lib/input.ts`(`event.code` 기준), 이동·점프 상수는 `config/world.ts`.
- 동작 줄이기(`prefers-reduced-motion`)를 지킵니다. 움직이는 것을 더하면 그 설정에서 멈추거나 즉시 전환되게 합니다.
- **조작 단계**: 스토어의 `stage`가 `boot`(불러오는 중) → `intro`(시작 연출) → `ready`로 갑니다. 새 조작(키·클릭·터치·메뉴)을 더하면 `ready`가 아닐 때 받지 않게 하고, 인트로 중 입력은 `components/ui/BootScreen`의 캡처 단계 문지기(`lib/intro`의 `IntroInputGate`)가 먼저 받는다는 점을 지킵니다.
- 불러오기 단계를 더하거나 빼면 `lib/boot.ts`의 `BOOT_STEPS`와 장면 쪽의 `markBoot` 호출을 함께 고칩니다.

## Next.js와 정적 내보내기

- 사이트는 `next.config.ts`의 `output: "export"`로 빌드합니다. 이 모드에서 **쓰지 않는 것**: `"use cache"`와 `cacheLife`, Cache Components(`cacheComponents`, `partialPrefetching`), 요청 시점 API(`cookies()`, `headers()`, `searchParams` 서버 읽기), 서버 액션, 프록시, `dynamicParams: true`, `next start`.
- 주소 인자(`?debug` 등)는 **클라이언트에서만**(`window.location.search`) 읽습니다.
- `/posts/[slug]`는 `generateStaticParams`로 빌드 때 만들고 `dynamicParams = false`입니다. 없는 주소는 `404.html`입니다.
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
- 브라우저 검증 스크립트는 주소에 `?intro=off`를 붙여 엽니다(시작 연출 자체를 볼 때만 뺌). 불러오기가 끝났는지는 `<html data-boot="ready">`와 `.boot-screen[hidden]`으로 봅니다.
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
