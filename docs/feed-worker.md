# 영상 목록 서버 설계(초안)

출품 때 탑·하늘의 영상 화면을 "인기 급상승" 대신 검색어로 고른 영상(AI 생성 영상, 이른바 AI Slop, 쇼츠 자동 생성 관련 영상. Phase 17g 전에는 정치 관련 영상)으로 채우기 위한 설계입니다. 사이트(`out/`, Cloudflare Pages)는 지금처럼 정적으로 두고, 목록을 만드는 일만 바꿉니다. 목록의 모양은 이미 정해져 있습니다(`lib/videoFeed.ts`의 `VideoFeed`, `docs/deploy.md` 7절).

## 1. 단계: 가장 간단한 것부터

| 단계 | 하는 일 | 새로 생기는 것 | 얻는 것 | 못 하는 것 |
| --- | --- | --- | --- | --- |
| **0. 빌드 때 검색**(권장 시작점, **2026-11-28 구현**, Phase 17b) | `lib/trends.ts`의 `getVideoFeed()`가 인기 급상승 대신 검색어 몇 개로 `search.list` → `videos.list`(아동용·임베드 여부)를 부름 | 없음(코드 수십 줄). 매일 재빌드(GitHub Actions)는 어차피 필요 | 서버 없음, 키는 빌드 환경에만 | 목록은 하루 한 번만 바뀜. 붙여 넣은 주소의 아동용 확인은 여전히 못 함 |
| ~~1. Worker 하나~~ | ~~Cron으로 몇 시간마다 검색해 KV에 저장, `GET /feed`로 JSON을 줌. `GET /video?id=`로 붙여 넣은 주소의 아동용·임베드 여부를 알려 줌~~ | | | **Phase 17d에서 아래 1′로 바꿈**(사용자 결정) |
| **1′. `/video`만 하는 Worker**(**2026-11-28 코드 작성, 배포 전**, Phase 17d) | `GET /video?id=`로 붙여 넣은 주소의 상태(아동용·임베드 여부)만 알려 줌. 목록은 0단계 그대로 빌드 때 검색 | Worker 1개(`workers/video-check/`), KV 1개, 비밀 변수 1개, 사이트 빌드 설정 `NEXT_PUBLIC_VIDEO_CHECK_URL` | 붙여 넣은 주소 재생을 다시 켤 수 있음 | 목록은 하루 한 번만 바뀜(0단계와 같음) |

0단계로 시작하고, 붙여 넣은 주소 재생이 필요하거나 하루보다 자주 바꾸고 싶을 때 1단계로 옮기는 것을 권합니다. 두 단계 모두 클라이언트 쪽 계약(`VideoFeed`)이 같아 장면 코드는 바뀌지 않습니다.

**사용자 결정(Phase 17d, 2026-11-28)**: 영상 목록은 **빌드 때 검색으로 둡니다**(`/feed` 없음, Cron 없음). Worker는 **붙여 넣은 주소를 확인하는 데만** 씁니다(`GET /video?id=<11자리>`, 키는 Worker 비밀 변수). 사이트는 Worker가 상태를 확인해 준 영상만 재생합니다. **아동용 영상도 허용**합니다(17c의 선택 A): 정책(Developer Policies III.E.4.j)이 요구하는 것은 상태를 **조회하는 것**이고 사이트는 추적을 하지 않으므로, 재생 조건은 "아동용이 아님"이 아니라 "상태를 알고(아동용 여부가 true·false) 임베드할 수 있음"입니다(`lib/youtubePolicy`의 `checkedEmbedAllowed`). 구현과 배포 순서는 `workers/video-check/README.md`와 `docs/deploy.md` 8절, 과정은 `docs/report/1126/phase-17.md`의 17d. 아래 3절의 `/feed`·Cron 설계는 기록으로 남깁니다.

**0단계 구현(2026-11-28, Phase 17b)**: 검색어 'AI generated video' · 'AI 영상' · '정치 뉴스'(이 차례), 조건은 3절 "검색어와 표시 이름" 그대로(`safeSearch=strict`, 결과가 10편 아래인 검색어만 `moderate`로 다시. 첫 빌드에서는 세 검색어 모두 strict로 50·47·50편). 값은 `config/trends.ts`의 `TRENDS.search`, 순수 계산은 `lib/searchFeed.ts`, 호출과 캐시는 `lib/trends.ts`. 표시 이름은 3절 표의 검색어별 이름을 하나로 합친 "검색어 'AI generated video' · 'AI 영상' · '정치 뉴스'의 결과"(HUD는 짧게 "검색어 3개의 결과", `VideoFeed.shortLabel`). 탑의 Trend 화면이 50대라 검색어마다 앞 16편까지 씁니다. 빌드당 약 304단위, 로컬 12시간 캐시, CI는 늘 새로 받음(`docs/deploy.md` 4절). 과정은 `docs/report/1126/phase-17.md`의 17b. Phase 17g에서 세 번째 검색어를 '쇼츠 자동 생성'으로 바꿨습니다(`config/trends.ts`, 17g 장).

검색어는 빌드 환경 변수 `VIDEO_QUERIES`("|"로 나눔)로 코드 없이 바꿀 수 있습니다(`docs/deploy.md`의 "검색어 바꾸기").

## 2. 언어: JavaScript

- Cloudflare Workers는 JavaScript(·TypeScript)가 기본입니다. 파일 하나(약 80줄)와 `wrangler.jsonc`면 되고 빌드 단계가 없습니다.
- Python Workers도 있지만 Pyodide(브라우저용 파이썬) 위에서 돌아 첫 실행이 느리고, 예제·라이브러리 호환이 JS보다 적습니다. 이 정도 크기에서는 얻는 것이 없습니다.
- 0단계는 이미 빌드 코드(TypeScript, `lib/trends.ts`) 안이라 언어를 고를 일이 없습니다.
- 더 간단한 길로 YouTube의 RSS(재생목록·채널 피드, 키 없음)도 있지만 검색이 안 되고 아동용 여부가 없어서 이 용도에는 맞지 않습니다.

## 3. 1단계 Worker 설계

> Phase 17d: 이 절 가운데 지금 쓰는 것은 `/video`뿐입니다(`/feed`·Cron·KV `feed`는 만들지 않음). 실제 모양은 "1′ 구현"을 봅니다.

### 모양

```
Cron(6시간마다) ──▶ search.list × 검색어 수 ──▶ videos.list(status, snippet) ──▶ KV "feed" 에 VideoFeed JSON
브라우저 ──GET /feed──▶ KV "feed" 그대로 (Cache-Control: max-age=600)
브라우저 ──GET /video?id=XXXXXXXXXXX──▶ KV "v:<id>" 있으면 그것, 없으면 videos.list 1번 → KV에 7일 보관
```

- **저장소는 KV 하나.** 요청이 올 때 API를 부르지 않고 Cron이 만든 결과만 줍니다. 그래야 방문자가 많아도 YouTube 할당량이 늘지 않습니다(요청마다 부르거나 지역별 캐시에 맡기면 Cloudflare 지역 수만큼 호출이 늘 수 있음).
- **CORS:** 사이트는 `dadaikseon-homage.pages.dev`, Worker는 `<이름>.<계정>.workers.dev`라 주소가 다릅니다. 응답에 `Access-Control-Allow-Origin: https://dadaikseon-homage.pages.dev`를 붙입니다(로컬 확인용으로 `http://localhost:3211`도).
- **실패하면:** Cron이 실패해도 KV의 이전 목록을 그대로 줍니다. 클라이언트는 `fetchedAt`이 30일을 넘으면 YouTube 화면을 띄우지 않으므로(이미 구현) 오래된 목록이 정책을 넘지 않습니다. `/feed`가 실패하면 빌드 때 넣은 목록을 씁니다.

### 검색어와 표시 이름

| 검색어(예) | `label`(화면 표시) |
| --- | --- |
| `AI generated video` | 검색어 'AI generated video'의 결과 |
| `AI 영상` | 검색어 'AI 영상'의 결과 |
| `쇼츠 자동 생성` | 검색어 '쇼츠 자동 생성'의 결과(Phase 17g에서 '정치 뉴스'를 바꿈) |

- 화면에는 **검색어를 그대로** 적습니다. 특정 게시자의 영상을 "AI Slop"이나 한쪽 정치색으로 부르는 꼬리표는 달지 않습니다(명예 문제, 정책 III.E.4.h의 파생 데이터. 판단).
- 검색 조건: `type=video`, `videoEmbeddable=true`, `safeSearch=strict`, `regionCode=KR`, `relevanceLanguage=ko`, `maxResults=50`. 받은 차례를 바꾸지 않습니다(정책 III.C.5). 여러 검색어의 결과는 검색어 차례대로 이어 붙입니다.
- `videos.list?part=status,snippet&id=…`(50개씩)로 `madeForKids`·`embeddable`을 받아, 아동용이거나 임베드할 수 없는 영상은 뺍니다.

### 할당량(기본 하루 10,000단위)

| 호출 | 단위 | 하루 |
| --- | --- | --- |
| `search.list` 검색어 3개 × 6시간마다(4회) | 100 × 3 × 4 | 1,200 |
| `videos.list` 50개씩(검색어당 1번) × 4회 | 1 × 3 × 4 | 12 |
| `/video?id=` 붙여 넣은 주소(KV에 없을 때만) | 1 × n | 하루 상한 2,000으로 막음(KV 날짜 키로 셈) |
| **합계** | | **약 3,200 이하** |

검색어를 늘리거나 주기를 줄이면 `search.list`가 가장 빨리 커집니다(검색어 1개 × 1시간마다 = 하루 2,400).

### 엔드포인트

| 경로 | 응답 |
| --- | --- |
| `GET /feed` | `VideoFeed` JSON(`version: 1`, `source: "worker:search"`, `label`, `fetchedAt`, `videos`, `fixed`) |
| `GET /video?id=<11자리>` | `{ "videoId", "madeForKids": true\|false\|null, "embeddable": true\|false\|null }`. 형식이 틀린 id는 400, 상한을 넘으면 `null`들 |

### 비밀 값과 설정

- `YOUTUBE_API_KEY`: `npx wrangler secret put YOUTUBE_API_KEY`(저장소·코드에 넣지 않음). 빌드용 키와 같은 Google Cloud 프로젝트를 씁니다(정책 III.D.1: 클라이언트 하나에 API 프로젝트 하나).
- `wrangler.jsonc`: `triggers.crons: ["0 */6 * * *"]`, KV 바인딩 `FEED`.
- **wrangler는 이 Worker의 폴더에서만 돌립니다.** Next.js 폴더 안에서 돌리면 자동 설정이 저장소를 고칩니다(`docs/troubleshoot/1128-wrangler-pages-autoconfig.md`).
- Worker 코드는 이 저장소의 별도 폴더(예: `workers/feed/`)에 두되, Next 빌드·린트에서 빼 둡니다.

### 1′ 구현(Phase 17d): `/video`만

| 항목 | 값 |
| --- | --- |
| 폴더 | `workers/video-check/`(`src/index.js` 처리, `src/logic.js` 순수 계산, `test/worker.test.mjs`, `wrangler.jsonc`, `README.md`, `package.json`은 `type: module`과 검사 스크립트뿐). 사이트의 tsc·eslint·Next 빌드에서 빠짐 |
| 이름 | `dadaikseon-video-check` |
| `GET /video?id=` | 형식(`^[A-Za-z0-9_-]{11}$`)이 틀리면 400 → KV `v:<id>`(7일)에 있으면 그것 → 하루 수 `count:<UTC 날짜>`가 `DAILY_LIMIT`(2,000) 이상이면 200 `{…: null, limited: true}` → `videos.list?part=status&id=`(1단위, 키는 `X-Goog-Api-Key` 헤더) → `{videoId, madeForKids, embeddable, privacyStatus, checkedAt}`를 KV에 7일 두고 응답. API 실패는 502 null들(보관 안 함), 찾지 못함은 200 `found:false`(KV 1시간) |
| `GET /health` | `{ok:true}` |
| CORS | `ALLOWED_ORIGINS`: `https://dadaikseon-homage.pages.dev`, `https://*.dadaikseon-homage.pages.dev`(하위 도메인 한 칸), `http://localhost:3211`. OPTIONS에 답하고 `Vary: Origin`. 목록 밖 출처의 브라우저 요청은 API를 부르기 전에 403 |
| 캐시 | 상태를 받은 응답만 `Cache-Control: public, max-age=600`, 나머지 `no-store` |
| 사이트 쪽 | `NEXT_PUBLIC_VIDEO_CHECK_URL`이 있으면 `FEATURES.pasteUrl`이 켜지고 줌인한 TV의 조작 띠에 `▶ 영상 주소로 화면 바꾸기`. 붙여 넣으면 `lib/videoCheck`의 `fetchVideoStatus`(ID만, 쿠키·리퍼러 없음, 5초) → `youtubeGate`의 `registerCheckedVideo` → `checkedMadeForKids`가 boolean일 때만 `playbackAllowed`가 14e 규칙(앞에 아무것도 없음, 200×200, 플레이어 하나)으로 재생. 아니면 썸네일과 "확인할 수 없는 영상이라 YouTube에서 보기" |
| 개인정보처리방침 | 설정이 있을 때만: "붙여 넣은 영상의 ID는 그 영상의 상태(아동용·임베드 가능 여부)를 조회하려고 이 사이트의 영상 확인 서버(Cloudflare Worker)로 보냅니다. 그 밖의 것은 보내지 않습니다." |

### 클라이언트 쪽 바꿀 것(1단계로 옮길 때, 기록)

1. 불러오는 동안 `/feed`를 받아 `parseFeed`로 검사하고, 통과하면 빌드 때 목록 대신 씁니다. 실패하면 빌드 때 목록.
2. 붙여 넣은 주소: `/video?id=`가 `madeForKids: false`·`embeddable: true`를 줄 때만 재생, 아니면 지금처럼 썸네일과 YouTube 링크. → **17d에서 바뀜**: 아동용 여부가 조회되고(true·false) `embeddable: true`일 때 재생(구현됨).
3. 개인정보처리방침에 "영상 목록 서버(Cloudflare Worker)에 영상 ID를 보냄"을 한 줄 더합니다. → **17d에서 구현**("영상 확인 서버").

## 4. 정책 점검표(출품 전)

- [ ] 키는 서버(빌드 환경·Worker 비밀 변수)에만(Worker는 `wrangler secret put`, 17d)
- [ ] 붙여 넣은 영상은 상태를 조회한 뒤에만 재생(17d: Worker 배포와 `NEXT_PUBLIC_VIDEO_CHECK_URL` 설정 뒤 실제 영상으로 확인)
- [ ] 검색 결과의 차례를 바꾸지 않음, 표시는 검색어 그대로
- [ ] 아동용·임베드 불가 영상 제외(이 제외가 III.C.5의 "결과 수정"에 걸리는지는 판단의 영역, Phase 14e 보고서)
- [ ] 30일 안에 새로 받음(Cron 6시간), 화면에 기준일 표시
- [ ] 썸네일·플레이어는 고치지 않음, 효과 구간은 자체 화면(Phase 14e 규칙 그대로)
- [x] YouTube 로고·약관·개인정보처리방침(문의는 GitHub 이슈)
