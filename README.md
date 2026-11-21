# GRID SYSTEM

CRT TV가 흩어진 작은 3D 세계를 캐릭터로 걸어 다니는 인터랙티브 포트폴리오·블로그 샘플입니다(Next.js 16.4 + React Three Fiber). 세계 가운데에는 백남준 〈다다익선〉을 본뜬 TV 타워(TV 901대, 밑지름 17.2m, 높이 33.6m)가 서 있고, 타워에서 밀려 나온 TV를 디딤돌 삼아 꼭대기까지 점프로 오를 수 있습니다. TV 화면에는 gradient, 인기 급상승 영상 썸네일, 지지직, 깨진 화면이 흐르고, 하늘에는 방문자의 현지 시각에 따라 낮·밤이 바뀌며 거대 스크린이 떠 있습니다. 같은 장면이 WebGPU와 WebGL2 양쪽에서 동작합니다.

사이트는 정적 내보내기(`output: "export"`)로 빌드해 Cloudflare Pages 같은 정적 호스팅에 올립니다. 실행 중인 서버가 없으므로 타워의 Trend 목록은 빌드할 때 한 번 받아 고정됩니다.

## 실행

```bash
npm install
npm run dev        # 개발 서버 (http://localhost:3000)
npm run build      # 정적 내보내기: out/ 생성(Trend 목록도 이때 한 번 받음)
npm run preview    # out/을 http://localhost:3000 에서 서빙(포트: npm run preview -- --port 3211 또는 PORT=3211)
npm test           # lib/*.test.ts 단위 테스트와 scripts/*.test.mjs(미리보기 서버의 주소 해석)
npx tsc --noEmit   # 타입 검사(npm run typecheck도 됨)
npm run lint
```

- 정적 내보내기에서는 `next start`를 쓸 수 없어 `npm run preview`로 빌드 결과를 봅니다. Cloudflare Pages처럼 `/posts/grid-system`은 `posts/grid-system.html`로, 없는 주소는 `404.html`을 상태 404로 줍니다.
- 타워의 Trend 화면에 실제 인기 급상승 영상을 띄우려면 `env.example`을 `.env.local`로 복사하고 `YOUTUBE_API_KEY`를 채웁니다. 키가 없어도 `config/trends.ts`의 고정 목록(Blender 오픈 무비 12편)으로 동작합니다. 키를 넣고 빌드하면 로그에 `[trends] 인기 급상승(KR) 50편 중 …` 줄이 한 번 나옵니다. 키는 빌드 때만 서버 쪽 코드에서 읽고 `out/`에 들어가지 않습니다.

## 조작

접속하면 캐릭터 뒤에서 수평에 가까운 시선으로 정면의 PROJECT INDEX TV와 타워 아래쪽을 봅니다. 꼭대기는 `R`이나 드래그로 올려다봐야 보입니다.

| 키 | 동작 |
| --- | --- |
| `W` `S` 또는 `↑` `↓` | 앞뒤 이동(시점 기준) |
| `A` `D` 또는 `←` `→` | 좌우 이동. 시점은 돌리지 않습니다 |
| `Q` `E` | 시점을 왼쪽 / 오른쪽으로 회전 |
| `R` `F` | 시점을 위 / 아래로. 줌인한 동안의 `F`는 Full입니다 |
| 드래그 | 시점 회전 |
| `Shift` | 달리기 |
| `Space` | 점프. 공중에서 한 번 더 누르면 더블점프 |
| `C` | 상호작용: TV 앞에서는 줌인, NPC 앞에서는 말 걸기 |
| `ESC` | 열린 것부터 한 단계씩 닫기(대화상자 → 메뉴 → Full → 글 패널 → 줌인) |

- 키는 글자가 아니라 자판의 위치(`event.code`)로 판정해 한글 입력 상태에서도 됩니다.
- TV를 클릭하거나 우측 상단 `≡ Menu`로도 줌인합니다. 줌인한 동안에는 `Q` `E` `R` `C`가 동작하지 않고, 좌측 하단의 조작 띠로 그 TV를 다룹니다: `⏻ 전원`, `▶ Feed URL`(YouTube 영상 지정, 줌인을 풀어도 계속 재생), `⛶ Full` 또는 `F`(브라우저 전체 화면), `나가기` 또는 `ESC`.
- 영상 플레이어(iframe)에 포커스가 가면 `F`와 `ESC`가 페이지로 오지 않습니다. 그때는 조작 띠의 버튼이나 전체 화면 위쪽의 `× Exit full`을 씁니다. 전체 화면을 지원하지 않는 브라우저에서는 Full이 카메라가 화면에 가득 차게 다가가는 방식으로 대신 동작합니다.
- **깨진 화면은 줌인할 수 없습니다.** `C`·클릭·전원·`Feed URL`을 모두 받지 않습니다(밟고 오르는 데는 지장이 없음).
- 타워의 한 단(2.8m)은 한 번에 오르지 못하고, **단마다 밀려 나온 TV 디딤돌**을 더블점프로 밟고 오릅니다. 위 단의 TV에 줌인하면 캐릭터가 그 아래 턱 위에 섭니다.
- 시점의 위아래 범위는 약 60° 올려다보는 데서 약 56° 내려다보는 데까지입니다. 끝까지 올려다보면 타워 발치에서도 첨탑 끝(37.6m)이 보입니다.

### 터치 화면

손가락이 주 입력인 기기(`pointer: coarse`)에서는 키 안내 대신 터치 조작이 나옵니다. 왼쪽 아래 조이스틱(민 만큼의 속도, 끝까지 밀면 달리기), 오른쪽 아래 `점프`(두 번 누르면 더블점프), 그 위의 상호작용 버튼(`줌인` / `말 걸기` / `잠금`), 나머지 영역 드래그로 시점 회전. 줌인한 동안에는 같은 자리에 `Full`과 `나가기`가 나옵니다. 3D 조작 없이 TV와 글에 닿는 길은 `≡ Menu`입니다. 렌더 해상도 배율은 1.5까지, 동시 재생은 3대입니다. 실제 기기에서는 아직 확인하지 못했습니다(Chromium의 모바일 에뮬레이션으로만 확인).

## 주소 인자

주소 뒤에 붙이는 검증·비교용 인자입니다. 모두 클라이언트에서만 읽습니다.

| 인자 | 동작 |
| --- | --- |
| `?renderer=webgl` | WebGPU를 쓸 수 있는 브라우저에서도 WebGL2 대체 경로로 렌더링 |
| `?full=pose` | Fullscreen API를 쓰지 않고 Full의 대체 방식(카메라가 화면에 다가감)을 강제 |
| `?debug` | `window.__grid`에 상태 스토어, 캐릭터·NPC 위치, 시점, 카메라, 렌더러(드로 콜 수는 `info.render`)를 내놓음 |
| `?look=plain` | 타워 TV마다 다른 모습(색 판, 확대, 색조·밝기, 반전)과 주사선·비네트를 모두 끔 |
| `?palettes=0` `1` `2` | gradient 색 판의 수만 바꿈 |
| `?load=over` | 부하 초과 상태를 강제(붉은 배경, `Overload — Forced`). 재생 중인 TV가 없으면 NPC는 `!`만 띄움 |
| `?load=calm` | 신호와 무관하게 초과하지 않음 |
| `?time=14` `?time=6.5` | 하늘의 낮·밤을 정한 시각(0~24, 소수 가능)으로 고정. 없으면 현지 시각을 1분마다 다시 읽음 |
| `?time=night` `dawn` `day` `dusk` | 네 시점의 이름으로 고정(0시, 6시, 13시, 19시) |
| `?sky=off` | 거대 스크린과 사이버 무늬를 끔(비용 비교용). 낮·밤 색은 그대로 바뀜 |

`?debug`와 함께라면 콘솔에서 `__grid.store.getState().forceLoad("over" | "calm" | null)`로 실행 중에 부하 강제를 바꿀 수 있습니다.

## 설정 파일

값만 있는 설정은 `config/`에 모여 있고, 고치면 다시 빌드(개발 서버는 자동)해서 반영됩니다. 테스트가 지키는 불변식이 먼저 깨질 수 있으니 값을 바꾼 뒤 `npm test`를 돌립니다.

| 파일 | 바꾸는 것 | 주요 값(지금) |
| --- | --- | --- |
| `config/world.ts` | 세계 크기, 시작 지점, 캐릭터 이동·점프, 추적 카메라, 상호작용 거리, 터치, 렌더 해상도 | 세계 반지름 44m, 시작 (0, 36), 걷기 3.2·달리기 6m/s, 점프 5.6m/s 최대 2번, 카메라 fov 42·거리 6.6m, 상호작용 거리 2.6m, 해상도 배율 2(터치 1.5) |
| `config/tower.ts` | 타워 단, 대수, 계단, 큰 TV, 화면 분포, TV별 모습 | 12단 × 3줄(밑 반지름 8.6m, 단마다 −0.65m), 첨탑 높이 4m, 시드 1119 |
| `config/monitors.ts` | 필드 TV 위치·방향·크기, 기본 영상, 강조색, 화면 치수 | 6대, 회전은 Y축만, scale 1.2 이하 |
| `config/sky.ts` | 낮·밤 네 시점의 색 묶음, 거대 스크린, 사이버 무늬 | 시점 4.5·6·8·17·19·20.5시, 거대 스크린 16개, 무늬 26장 |
| `config/load.ts` | 부하 한도와 해제 기준 | 아래 "부하 표시" |
| `config/npc.ts` | NPC의 제자리, 행동 사이 시간, 잠금·말풍선 시간, 색 | 제자리 (0, −10.2), 잠금 5초 |
| `config/trends.ts` | Trend 지역, 개수, 고정 목록 | 지역 `KR`, 50편, 응답 대기 8초 |
| `config/layout.ts` | 글 패널 폭 | 640px, 1024px 이상에서 장면 옆에 나란히 |

그 밖에 바꾸는 곳: gradient 종류는 `content/gradients/gradient_<이름>.html` 추가·삭제(지금 10종: beam, blobs, cells, conic, fluids, halo, horizon, pillars, plasma, rays), 글은 `content/posts/*.mdx`(frontmatter의 `featuredMonitorId`로 필드 TV에 연결, 지금 6편), 키 배치는 `lib/input.ts`, HUD 문구는 `components/ui/HudOverlay.tsx`, 초과 상태의 배경·안개색은 `app/globals.css`의 `.studio-backdrop::before`와 `SceneRoot.tsx`의 `FOG_OVER`.

### 타워(`config/tower.ts`)

한 줄의 칸 수는 반지름과 TV 크기에서 자동으로 정해집니다(아래부터 48/44/40/37/33/29/26/22/19/15/12/8칸 = 999칸). `big`으로 2×2칸 22대와 3×3칸 4대를 만들어 지금은 **901대**입니다. 단을 고칠 때는 아래를 지킵니다(`npm test`가 확인).

- 한 단의 높이(지금 2.80m)는 더블점프(1.3m)보다 충분히 높게.
- 디딤돌 한 칸의 높이(0.92m)는 한 번 점프(0.65m)보다 높고 더블점프에 0.3m 이상 여유가 있게.
- 이웃한 단의 반지름 차이는 0.55m 이상(지금 0.65m).
- 타워의 높이나 세계 배치를 바꾸면 `lib/camera.test.ts`와 `lib/tower.test.ts`가 먼저 알려 줍니다.

| 값 | 뜻 | 지금 |
| --- | --- | --- |
| `stairs.startAngle`, `direction` | 맨 아래 첫 디딤돌의 방향, 오르는 방향 | −30°, 1(위에서 볼 때 반시계) |
| `stairs.push`, `landing` | 밀어내는 거리(턱 폭 0.65m보다 짧게), 턱에서 다음 디딤돌까지 비우는 길이 | 0.62m, 1.3m |
| `stairs.wander` | 구간 사이를 시드 고정 난수로 불규칙하게 띄움 | `turn` 80°, `seed` 1 |
| `big` | 큰 TV: 2×2 22대·3×3 4대, 가능한 최고 단 8·4, 한 단에 4대, 앞으로 내미는 2×2 6대(0.45m), 깨진 2×2 2대, Trend 비율 0.6 | 시드 431 |
| `mix` | 화면 분포 비율 | gradient 0.72, trend 0.15, static 0.04, broken 0.03(나머지는 꺼짐) |
| `maxTrends` | 썸네일 TV 수 상한 | 50 |
| `look` | TV마다 다른 모습: 색 판 수(0~2, **비용이 드는 값은 이것뿐**), 타일 상한 30, 밝기 올림, 확대, 색조, 밝기 폭, 반전, 주사선, 비네트 | 2, 30, 0.35, 1.8, 0.25, 0.18, `true`, 0.18, 0.35 |

계단은 TV를 따로 만들지 않고 타워의 TV를 바깥으로 밀어내 씁니다(단마다 세 대, 36대. 밀려 나온 TV에만 상자 충돌체를 덧댑니다). 설계와 사진은 `docs/report/1119/phase-5.md`에 있습니다.

## 화면 종류

타워 TV의 처음 화면은 `mix`와 시드로 정해지므로 같은 입력이면 언제나 같은 배치입니다(901대 중 gradient 649, Trend 50, 지지직 36, 깨짐 27, 꺼짐 139).

| 종류 | 모습 | 조작 |
| --- | --- | --- |
| gradient | `content/gradients`의 10종. TV마다 색 판·반전·색조가 다름 | 줌인, 전원, `Feed URL`, Full |
| Trend | 인기 급상승 영상의 썸네일. 줌인하면 재생 | 같음 |
| 지지직 | 신호 없는 CRT의 흑백 노이즈(코드로 그림, 동작 줄이기에서는 정지 그림) | 같음 |
| 깨짐 | 금 간 유리 그림 4종. 정지 그림 | 없음(고장 난 TV) |
| 꺼짐 | 검은 유리. 줌인해서 켜면 gradient | 같음 |

켜진 텍스처 화면 위에는 주사선·비네트 덮개를 한 번 더 그려 줌인한 DOM 화면과 같은 느낌을 맞춥니다. 필드 TV는 줌인하면 영상, 글 목록, 소개 화면이 됩니다.

### Trend와 API 키

- 키가 있으면 YouTube Data API v3의 인기 급상승 차트(`regionCode` `KR`)에서 임베드할 수 있는 공개 영상만 골라 씁니다. **빌드할 때 한 번만** 읽고 그 목록이 모든 페이지의 HTML에 들어갑니다. 빌드는 페이지를 여러 워커로 나눠 그리는데, 한 워커만 API를 부르고 나머지는 그 결과를 읽습니다.
- 키가 없거나 호출이 실패하면 빌드는 멈추지 않고 `FALLBACK_TRENDS`(Blender 오픈 무비 12편)를 씁니다. 개발 서버에서는 서버를 켠 뒤 처음 한 번 읽고 끌 때까지 같은 목록을 씁니다.
- 키는 요청 주소가 아니라 `X-Goog-Api-Key` 헤더로 보냅니다(주소에 넣으면 `.next/cache`에 남습니다).
- 임베드 가능 여부는 API의 `status.embeddable`로만 거릅니다.

## 부하 표시와 NPC

브라우저는 탭의 CPU·메모리를 직접 알려 주지 않으므로, 잴 수 있는 신호 네 가지를 "한도에 닿으면 1"인 비율로 바꾸고 최댓값을 점수로 씁니다(우측 상단 `Load nn%`). 값은 `config/load.ts`입니다.

| 신호 | 한도 | 잴 수 있는 곳 |
| --- | --- | --- |
| 동시에 재생 중인 TV 수 | 6대(터치 기기와 메모리 4GB 이하는 3대) | 전부 |
| 프레임 간격 p95 | 42ms 초과가 4초 지속(평소 간격이 60Hz보다 느린 기기는 같은 비율로 한도를 늘림) | 전부(숨겨진 창, Full 모드에서는 재지 않음) |
| CPU pressure | `serious` 이상이 5초 지속 | Chromium |
| JS 힙 사용량 / 한도 | 0.8 | Chromium |

- 점수가 100% 이상이면 **초과**: 배경과 안개가 붉어지고 HUD에 `▲ Load 100% Over`와 사유가 나옵니다. 75% 아래로 3초 이어져야 풀립니다.
- 초과하면 타워 뒤에 서 있던 어두운 NPC "숨은 나"가 붉어지며 나옵니다. 사용자가 줌인·Full 중이면 그 TV 옆으로 워프해 사용자를 멈추고(Full·줌인·글 패널 해제, **TV 조작 5초 잠금**), 가장 오래 재생한 TV부터 하나씩 꺼 점수가 75% 아래로 내려갈 때까지 되풀이합니다. 풀리면 제자리로 돌아갑니다.
- 잠긴 동안에는 줌인(`C`·클릭·메뉴), 전원 켜기, `Feed URL`, Full이 되지 않습니다. 이동·점프·시점·전원 끄기·나가기·말 걸기는 됩니다. 글 주소로 들어오는 줌인은 잠기지 않습니다.
- 재생 중인 TV가 없는 초과(프레임, CPU pressure, 힙, `?load=over`)에서는 꺼서 내릴 것이 없으므로 NPC는 `!`만 띄웁니다.
- NPC에는 충돌이 없고, 말을 걸면 `…`로만 답합니다. 행동은 `lib/npc.ts`의 순수 함수가 정하고 `components/canvas/Npc.tsx`가 0.1초마다 실행합니다.

## 하늘

`config/sky.ts`에서 조절합니다. 설계와 사진은 `docs/report/1119/phase-5.md` 16장에 있습니다.

- **낮·밤**: 브라우저의 현지 시각(위치 권한은 쓰지 않음)을 1분마다 읽어 네 시점(밤 4.5시·20.5시, 새벽 6시, 낮 8~17시, 저녁 19시) 사이를 섞습니다. 부하 초과의 붉은 배경은 그 위에 섞입니다.
- **첫 화면**: 페이지가 정적 HTML이라 `app/layout.tsx`의 `<head>` 인라인 스크립트(`lib/sky.ts`의 `skyBootScript`)가 그리기 전에 배경색과 HUD 글자 톤을 심습니다. 스크립트와 `skyAt`이 같은 값을 내는지는 `npm test`가 확인합니다.
- **거대 스크린**: 탑을 둘러싸고 떠 있는 16개(얇은 `flat`, 브라운관 `crt`). 방위·거리·높이·폭·기울기와 내용(gradient 또는 Trend)이 `screens`에 있습니다.
- **사이버 무늬**: 동심원·톱니 바퀴·구슬 고리·굵은 호를 2D 캔버스에 그린 판 26장을 하늘에 흩어 천천히 돌립니다(동작 줄이기에서는 멈춤).

## 구조

```text
app/                    레이아웃(유지되는 캔버스 + HUD, 하늘 부트 스크립트), 메인, /posts/[slug], not-found
components/canvas/      3D 장면
  SceneRoot, World        렌더러(WebGPU/WebGL2)·조명, 바닥
  CrtMonitor, MonitorCluster  필드 TV
  TvTower                 타워: 섀시와 화면을 InstancedMesh로, Trend 썸네일, 구조물
  TvScreen                화면의 DOM 버전(<Html transform occlude="blending">). 줌인·재생 중인 TV와 글 목록 TV에만 붙음
  gradientAtlas           gradient와 지지직 화면을 그리는 단일 숨은 WebGL 렌더러 → 텍스처
  Sky, cyberPattern       하늘의 거대 스크린과 사이버 무늬
  Player, Character, Npc, CameraRig, SceneLoader, field.ts, focus.ts …
components/ui/          HudOverlay, PostDrawer, TouchControls, LoadMonitor, SkyClock, UrlInputModal
lib/                    순수 계산과 그 테스트(*.test.ts): camera, tower, character, input, interaction, load, npc, sky, look, gradients, trends, youtube …
config/                 값만 있는 설정(위 "설정 파일")
content/                posts/*.mdx, gradients/*.html
scripts/                preview.mjs(out/ 미리보기 서버)와 테스트
docs/                   deploy.md, report/, troubleshoot/
```

## 배포

Cloudflare Pages에 정적 내보내기로 올립니다. 빌드 설정, 환경 변수, 하루 한 번 예약 재빌드(Trend 새로 받기), 서버 배포로 되돌리는 법은 [docs/deploy.md](docs/deploy.md)에 있습니다. 실제 배포는 아직 하지 않았습니다.

## 문서 안내

| 문서 | 내용 |
| --- | --- |
| [PRD.md](PRD.md) | 지금 사이트의 사양과 요구, 범위 밖 |
| [AGENTS.md](AGENTS.md) | 코딩 에이전트용 규칙: 아키텍처, 렌더링·정적 내보내기 제약, 검증, 문서 운영 |
| [UPDATE-1119.md](UPDATE-1119.md) | 사용자의 변경 요청서(고치지 않음) |
| [docs/report/](docs/report/) | `<MMDD>/phase-N.md` Phase별 작업 기록. 업데이트 1119는 `1119/phase-1.md`~`phase-6.md`(6이 요약과 남은 일), 이미지는 `assets/` |
| [docs/troubleshoot/](docs/troubleshoot/) | 문제와 해결 기록 |
| [docs/deploy.md](docs/deploy.md) | 배포 |
