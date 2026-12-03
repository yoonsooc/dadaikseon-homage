# AGENTS.md

GRID SYSTEM: 걸어 다니는 3D 세계(Next.js 16.4 + React Three Fiber + three.js) 학습 샘플의 코딩 에이전트용 규칙입니다. 지금 사양은 [PRD.md](PRD.md), 실행과 설정은 [README.md](README.md)에 있습니다. 문서와 주석은 한국어로 씁니다.

이 파일은 인덱스입니다.

- 여기에는 늘 지킬 것만 둡니다: 구조 요약, 원칙, Next.js, 검증, 보안, 문서 운영.
- 영역별 규칙은 `docs/agents/`에 있습니다. 코드를 고치기 전에 아래 표에서 그 영역의 문서를 먼저 읽습니다.
- 여러 영역에 걸친 변경이면 해당 문서를 모두 읽습니다.

## 작업별로 먼저 읽을 문서

| 고치는 곳 | 문서 |
| --- | --- |
| 폴더·파일 위치, 새 모듈을 둘 곳 | [docs/agents/architecture.md](docs/agents/architecture.md) |
| 재질·드로 콜·인스턴싱, DOM 화면(`TvScreen`), 장면 위의 막, 카메라 계산, 환경맵 반사, 표면 질감, GLB·KTX2 | [docs/agents/rendering.md](docs/agents/rendering.md) |
| 키·스크롤·터치 입력, 조작 단계, 불러오기·인트로, 시기 진행 표시, 출처 판, 질문 장면의 판, 터치 HUD | [docs/agents/input-and-hud.md](docs/agents/input-and-hud.md) |
| 시기 전환(`EraWorld`·`activeWorld`), 원작 홀, 복원, 2026 전환 장면, 2026 탑의 화면·받침·안테나 | [docs/agents/era-world.md](docs/agents/era-world.md) |
| 노이즈 장면, 질문 장면, 오류 화면과 봇, 봇 점령 잠금, 깨기, 탈출 결말 | [docs/agents/noise-and-escape.md](docs/agents/noise-and-escape.md) |
| 갇혀 있던 사람들, NPC·GUIDE, 사용자 캐릭터 모형, 부딪힘 | [docs/agents/characters.md](docs/agents/characters.md) |
| YouTube 썸네일·플레이어·영상 목록·로고 | [docs/agents/youtube.md](docs/agents/youtube.md) |
| 검증·비교용 주소 인자(`?era=`·`?debug`·`?lod=` 등)와 `window.__grid` | [docs/agents/url-params.md](docs/agents/url-params.md) |

## 구조 요약

- 사이트는 **한 장짜리 페이지**(`/`)입니다. 새 페이지·주소를 더하지 않습니다(해커톤 규칙상 주소가 하나 늘 때마다 감점, 없는 주소는 `404.html`).
- 3D 캔버스와 HUD는 루트 레이아웃(`app/layout.tsx`)에 고정되고, 그 위로 시기마다 구획 하나를 쌓은 긴 문서(`app/page.tsx`)가 스크롤됩니다.
- 스크롤은 시기만 바꾸고 카메라는 움직이지 않습니다. 구간 경계와 자막은 `config/era.ts`, 진행률 계산은 `lib/era.ts`, 스크롤을 스토어에 쓰는 쪽은 `components/ui/EraScroll.tsx`입니다.
- 폴더 역할:
  - `components/canvas/`: 3D 장면
  - `components/ui/`: HUD·스크롤·터치 조작 같은 DOM
  - `lib/`: 순수 계산과 그 테스트(`*.test.ts`, `node --test`)
  - `config/`: 값만 있는 설정
  - `assets-src/`: 모델·텍스처를 만드는 스크립트
  - `public/`: 만들어진 모델·텍스처(손으로 고치지 않음)
  - 파일별 목록은 [docs/agents/architecture.md](docs/agents/architecture.md)

## 늘 지킬 원칙

각 원칙의 세부와 예외는 괄호 안 문서에 있습니다.

- **두 렌더러**: WebGPU와 WebGL2(`?renderer=webgl`)에서 같은 장면이 나와야 하고, 화면이 바뀌면 둘 다 브라우저로 확인합니다(rendering).
- **내장 재질만**: `ShaderMaterial`·`onBeforeCompile`·GLSL을 장면에 쓰지 않습니다. 예외는 `gradientAtlas.ts`의 숨긴 WebGL 캔버스 하나입니다(rendering).
- **인스턴싱 우선**: 같은 모양은 `InstancedMesh`로 묶고, 드로 콜·텍스처를 늘리면 비용을 재고 기록합니다(rendering).
- **숫자는 `config/`, 판정은 `lib/`**: 코드에 숫자를 박지 않고, 새 판정 로직은 순수 함수와 테스트로 둡니다(architecture).
- **진행률·연출 시각만의 함수**: 시기별 모습과 장면은 진행률이나 장면 시각만의 함수로 두어 되감기·큰 점프·`?era=`에서 저절로 맞게 합니다. 물리는 앞으로 나아갈 때의 정해진 사건에만 씁니다(era-world, noise-and-escape).
- **세계는 다시 만들지 않음**: 시기별 묶음은 늘 붙여 두고 보이기만 바꿉니다. 빛처럼 셰이더를 바꾸는 것은 처음부터 세기 0으로 붙여 둡니다(era-world).
- **새 조작은 `canControl`을 따름**: 불러오는 중·인트로·2026 전환 장면·탈출 결말 중에는 받지 않습니다(input-and-hud).
- **동작 줄이기**: `prefers-reduced-motion`에서 움직이는 것은 멈추거나 즉시 전환합니다(input-and-hud).
- **YouTube 그림은 고치지 않음**: 효과는 우리 그림에만 걸고, 플레이어 앞에는 아무것도 두지 않습니다(youtube).
- **키는 비밀**: `YOUTUBE_API_KEY` 값을 출력·기록·커밋하지 않습니다(아래 보안).

## Next.js와 정적 내보내기

- 사이트는 `next.config.ts`의 `output: "export"`로 빌드합니다.
  - 이 모드에서 **쓰지 않는 것**: `"use cache"`와 `cacheLife`, Cache Components(`cacheComponents`, `partialPrefetching`), 요청 시점 API(`cookies()`, `headers()`, `searchParams` 서버 읽기), 서버 액션, 프록시, `dynamicParams: true`, `next start`.
- 주소 인자(`?debug` 등)는 **클라이언트에서만**(`window.location.search`) 읽습니다.
  - 홍보용 캡처 모드 `?youtube=off`(`lib/youtubePolicy`의 `youtubeCaptureOff`·`youtubeVisible`, 읽는 곳은 `components/canvas/youtubeGate`의 `youtubeOff`·`useYouTubeOff`)도 같습니다.
  - 켜지면 모든 YouTube 화면(탑·하늘·필드 TV·줌인 재생·출처 판의 썸네일)이 효과 구간과 같은 우리 gradient 판으로 바뀝니다.
  - YouTube 로고·YouTube 약관 링크·첫 방문 고지·줌인 띠는 그리지 않고 개인정보처리방침·출처 링크는 남깁니다.
  - 정적 HTML의 YouTube 그림은 `components/ui/YouTubeLegal`의 `YouTubeContent`로 감쌉니다.
  - 홍보 자료(`docs/press/`)는 이 모드로 찍습니다.
- 페이지는 `/` 하나뿐입니다.
  - 빌드 뒤 `out/`에는 `index.html`, `404.html`(과 Next가 만드는 `_not-found.html`, `*.txt` 페이로드), `_next/` 자산, `public/`에서 복사된 `models/`·`textures/`·`basis/`·`brand/`(YouTube 공식 로고)·`references/`(출처 및 레퍼런스 판의 우리 렌더 한 장)·`press/`(README가 사이트 주소로 띄우는 홍보 사진 8장, `docs/press/`의 사본. 페이지는 불러오지 않음)만 있어야 합니다.
  - YouTube 썸네일 파일은 없어야 합니다(`i.ytimg.com`에서 바로 받음).
  - 없는 주소는 `404.html`입니다.
- 빌드 결과는 `npm run preview`(`scripts/preview.mjs`)로 봅니다. `next start`는 이 모드에서 동작하지 않습니다.
- 서버 배포로 되돌리는 법과 배포 절차는 [docs/deploy.md](docs/deploy.md)의 6절과 전체를 따릅니다. 두 모드를 코드에 함께 두지 않습니다.
- Next 16은 학습 데이터와 다를 수 있습니다. 아래 블록의 안내대로 `node_modules/next/dist/docs/`를 먼저 읽습니다.

## 검증 규칙

마무리 전에 모두 통과해야 합니다.

```bash
npx tsc --noEmit
npx eslint .
npm test          # lib/*.test.ts, scripts/*.test.mjs, workers/*/test/*.test.mjs
npm run build     # 정적 내보내기, out/ 생성
```

- 화면이나 장면이 바뀌면 `npm run build && npm run preview` 뒤 `/`와 `/?renderer=webgl` 두 곳을 브라우저로 확인하고 콘솔 오류를 봅니다. 하늘이 걸리면 `?time=night`·`?time=14`도 봅니다.
- 설정값(`config/*.ts`)을 바꾸면 테스트가 지키는 불변식이 **먼저 깨집니다**: 타워(단 높이가 더블점프보다 높음, 디딤돌 높이 여유, 이웃 단 반지름 차이 0.55m 이상, 필드 TV·시작 지점·NPC 자리), 계단(구간·겹침·높이 차·설 자리), 카메라(시작 화면, 끝까지 올려다봤을 때 첨탑 끝). 테스트를 고쳐서 통과시키지 말고 값이 사양에 맞는지 먼저 따집니다.
- 새 판정 로직은 순수 함수로 `lib/`에 두고 테스트를 함께 씁니다.
- 브라우저 검증 스크립트는 주소에 `?intro=off`를 붙여 엽니다(시작 연출 자체를 볼 때만 뺌).
  - 특정 시기에서 시작하려면 `?era=0.9`처럼 진행률을 줍니다.
  - 불러오기가 끝났는지는 `<html data-boot="ready">`와 `.boot-screen[hidden]`으로 봅니다.
- 숨긴 창이나 가려진 창은 프레임을 느리게 줘서 부하·성능 측정이 틀립니다.
  - 측정은 화면이 보이는 창에서 합니다.
  - 검증용 인자는 [docs/agents/url-params.md](docs/agents/url-params.md)의 표를 씁니다.

## 보안

- `YOUTUBE_API_KEY` 값을 출력·기록·커밋하지 않습니다. 보고서와 문서에도 값을 적지 않습니다(`.env.local`을 열어 값을 보여 주지 않음).
- 키는 빌드 때 서버 쪽 코드(`lib/trends.ts`)에서만 읽고 **요청 헤더**(`X-Goog-Api-Key`)로만 보냅니다.
  - 주소의 쿼리에 넣으면 `.next/cache`에 남습니다.
  - 클라이언트 코드·`NEXT_PUBLIC_*`로 내보내지 않습니다.
- 빌드 뒤 `out/`과 `.next/`, 로컬 목록 캐시 `node_modules/.cache/grid-video-feed.json`에 키 문자열이 없는지 `grep -rlF`로 확인할 수 있습니다(값을 출력하지 않고 파일 수만 봅니다). 캐시에는 목록과 검색어만 씁니다.
- **영상 확인 Worker**(`workers/video-check/`): 키는 Worker 비밀 변수로만 넣습니다.
  - `wrangler.jsonc`·`.dev.vars`·Worker 폴더에 값을 쓰지 않습니다(`.dev.vars`는 만들지 않음).
  - wrangler는 **그 폴더에서만** 돌립니다. Next.js 폴더에서 돌리면 자동 설정이 저장소를 고칩니다(`docs/troubleshoot/1128-wrangler-pages-autoconfig.md`).
  - 이 폴더는 사이트의 `tsconfig.json`(`exclude`)·`eslint.config.mjs`(`globalIgnores`)에서 빠집니다.
  - 검사는 `npm test`가 `workers/*/test/*.test.mjs`를 함께 돌립니다.
  - `NEXT_PUBLIC_VIDEO_CHECK_URL`은 공개 주소라 비밀이 아니지만 키를 `NEXT_PUBLIC_*`로 내보내지 않는다는 규칙은 그대로입니다.

## 문서 운영

| 문서 | 역할 | 규칙 |
| --- | --- | --- |
| `PRD.md` | 지금 사양 | 동작이 바뀌면 같이 갱신. 이전 사양은 git 기록 |
| `README.md` | 처음 보는 사람용: 실행, 조작, 설정 | 설정값이 바뀌면 갱신. 검증용 주소 인자는 `docs/agents/url-params.md`에 둠 |
| `AGENTS.md` | 이 파일(인덱스: 원칙·검증·보안·문서 운영) | 규칙이 바뀌면 갱신 |
| `docs/agents/*.md` | 영역별 에이전트 규칙(AGENTS.md의 표가 가리킴) | 규칙이 바뀌면 그 영역 문서를 갱신. 새 영역이면 문서를 더하고 AGENTS.md 표에 줄을 더함. 늘 지킬 원칙이 바뀌면 AGENTS.md의 "늘 지킬 원칙"도 함께 |
| `docs/report/<MMDD>/PIVOT-<MMDD>.md` | **사용자의 변경 요청서**(예전 이름 `UPDATE-<MMDD>.md`, 그 날짜의 보고서 폴더에 둠) | **고치지 않습니다.** 해석과 결정은 작업 보고서에 |
| `docs/report/<MMDD>/phase-N.md` | 작업 기록(만든 것, 결정, 확인한 것과 못 한 것, 남은 일) | 작업마다 새 파일. 지난 기록은 고치지 않고 이어 쓸 때만 장을 더함 |
| `docs/report/assets/` | 보고서 이미지 | 이름은 `<MMDD>-phase-N-….jpg` |
| `docs/troubleshoot/` | 문제와 원인, 해결 기록 | 파일명 앞에 날짜(`MMDD-…`) |
| `docs/deploy.md` | 배포, 예약 재빌드, 서버 배포로 되돌리기 | 배포 방식이 바뀌면 갱신 |
| `docs/press/` | 홍보 자료(캡처 모드 스크린숏·영상, 다시 만드는 법은 그 폴더의 README) | 화면이 크게 바뀌면 다시 찍음. YouTube 콘텐츠를 담지 않음 |
| `docs/submission-intro.md` | 해커톤 제출 양식에 붙일 소개 글(사용자가 직접 씀) | 고치지 않습니다. 바꿀 일이 생기면 사용자에게 묻습니다 |

- 저장소 안 문서에는 볼트 위키링크(대괄호 두 겹으로 감싸는 링크)를 쓰지 않습니다. 볼트 노트를 가리킬 때는 노트 제목을 「제목」으로 적습니다.
- 문서에 적는 사실은 코드와 설정에서 확인한 것만 씁니다. 확인하지 못한 것은 그렇다고 적습니다.
- 코드와 문서가 어긋난 것을 찾으면 조용히 맞추지 말고 보고서에 남깁니다.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
