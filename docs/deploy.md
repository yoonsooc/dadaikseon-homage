# 배포: Cloudflare Pages에 정적 내보내기로 올리기

이 사이트는 정적 내보내기(`next.config.ts`의 `output: "export"`)로 빌드합니다. `npm run build`가 `out/` 폴더에 한 장짜리 페이지(`index.html`)와 `404.html`, JS·CSS·글꼴(`_next/`), `public/`에서 복사한 모델·질감·KTX2 전사기(`models/` 약 5.3MB, `textures/` 약 1.2MB, `basis/`)를 쓰고, 그 폴더를 그대로 정적 호스팅에 올립니다. 실행 중인 서버는 없습니다(2026-11-28 빌드에서 `out/` 약 15MB).

- 빌드 때 정해지는 것: gradient 10종(`content/gradients`), 타워의 Trend 썸네일(YouTube 검색 결과, 검색어 3개 × 16편, Phase 17b), 시기 자막과 출처(`config/era.ts`). 글 주소(`/posts/…`)는 다다익선 오마주로 바꾸며 없앴습니다(사이트는 `/` 한 장). **Trend 목록은 빌드할 때 한 번 받아 HTML에 고정됩니다.** 새 목록을 띄우려면 다시 빌드합니다(아래 4절 예약 재빌드).
- 방문자의 브라우저에서 정해지는 것: 하늘의 낮·밤(현지 시각, `<head>`의 인라인 스크립트), 렌더러(WebGPU 또는 WebGL2), 장면 상태 전부.
- Cloudflare 화면의 메뉴 이름과 기본값은 바뀔 수 있습니다. 표시한 곳은 **배포 전에 Cloudflare 문서로 확인**합니다. 이 문서는 2026-11-21에 썼고, 실제로 배포해 보지는 않았습니다.

## 1. 로컬에서 먼저 확인

```bash
npm run build                    # out/ 생성. 로그에 [trends] 줄이 한 번 나옴(키가 있을 때)
npm run preview                  # http://localhost:3000 에서 out/을 서빙
npm run preview -- --port 3211   # 포트 지정(PORT=3211 npm run preview 도 됨)
```

`npm run preview`(`scripts/preview.mjs`, Node 내장 모듈만 씀)는 Cloudflare Pages처럼 주소를 파일에 맞춥니다. `/`는 `index.html`, 없는 주소는 `404.html`을 상태 404로 줍니다. `out/` 밖으로 나가는 주소(`/../`)는 막습니다. 정적 내보내기에서는 `next start`를 쓸 수 없어서 `start` 스크립트를 뺐습니다.

미리보기와 Pages가 다른 점: Pages는 `/index.html` 같은 `.html` 주소를 확장자 없는 주소로 리디렉트합니다(배포 전에 Cloudflare 문서로 확인). 미리보기는 `.html` 주소를 그대로 줍니다. 미리보기는 `.glb`를 `model/gltf-binary`, `.ktx2`를 `image/ktx2`, `.wasm`을 `application/wasm`으로 줍니다. Pages가 같은 형식으로 주는지는 배포 뒤 5절에서 확인합니다(three의 로더는 내용으로 읽으므로 형식이 달라도 보통 동작하지만, `.wasm`은 형식이 맞아야 스트리밍 컴파일이 됩니다). 미리보기는 캐시를 끕니다(`Cache-Control: no-store`).

## 2. Pages 프로젝트의 빌드 설정

| 항목 | 값 |
| --- | --- |
| Framework preset | `None`(또는 목록에 있으면 Next.js Static HTML Export). 아래 두 값만 맞으면 됩니다(배포 전에 Cloudflare 문서로 확인) |
| Build command | `npm run build` |
| Build output directory | `out` |
| Root directory | 비움. 이 폴더(`grid_system`)가 git 저장소의 루트입니다. 나중에 상위 폴더를 저장소로 삼으면 `examples/grid_system` |
| Node 버전 | 22 이상 권장(Next 16.4는 `>=20.9.0`을 요구, 로컬은 26.4로 확인). 빌드 환경 변수 `NODE_VERSION=22`로 정합니다(배포 전에 Cloudflare 문서로 확인. 저장소의 `.node-version` 파일로 정하는 방법도 있음) |

### 빌드 환경 변수

| 이름 | 종류 | 값 |
| --- | --- | --- |
| `YOUTUBE_API_KEY` | 비밀 변수(Secret, 암호화) | YouTube Data API v3 키. Production에 넣고, 미리보기 배포에서도 실제 목록이 필요하면 Preview에도 넣습니다 |
| `NODE_VERSION` | 일반 변수 | `22` |
| `NEXT_PUBLIC_VIDEO_CHECK_URL` | 일반 변수(비밀 아님, Phase 17d) | 영상 확인 Worker의 주소(예: `https://dadaikseon-video-check.<계정>.workers.dev`). 비우면 붙여 넣기 기능이 꺼짐. 8절 |

- 키는 **저장소에 넣지 않습니다.** `.env.local`은 `.gitignore`가 막고 있고, Pages에서는 프로젝트 설정의 변수·비밀 화면에서 넣습니다(메뉴 이름은 배포 전에 Cloudflare 문서로 확인).
- 키는 빌드하는 동안 서버 쪽 코드(`lib/trends.ts`)만 읽고, 요청 헤더(`X-Goog-Api-Key`)로 보냅니다. `out/`에는 들어가지 않습니다(2026-11-21 빌드에서 `out/`과 `.next/` 전체에 키 문자열 0건).
- 키가 없거나 API 호출이 실패하면 빌드는 실패하지 않고 `config/trends.ts`의 고정 목록(Blender 오픈 무비 12편)으로 대체합니다. 빌드 로그에 `[trends] YouTube Data API를 읽지 못해 고정 목록으로 대체합니다 (…)`가 남습니다.
- 키는 Google Cloud 콘솔에서 "YouTube Data API v3만 호출"로 제한해 둡니다. 빌드 서버에서 부르므로 HTTP 리퍼러 제한은 쓸 수 없습니다.
- 할당량: 한 번 빌드에 `videos.list` 한 번(1단위)입니다. 여러 워커가 페이지를 나눠 그려도 한 워커만 받고 나머지는 그 결과를 읽습니다(`lib/trends.ts`의 `shareAcrossBuildWorkers`).

## 3. 올리는 방법

> 지금 배포(2026-11-28): 직접 업로드(B)로 https://dadaikseon-homage.pages.dev 에 올렸습니다. wrangler 4.169가 Next.js 폴더 안에서 Pages 명령을 Workers 자동 설정으로 넘기며 저장소를 고친 일이 있어, wrangler는 빈 임시 폴더에서 돌립니다(`docs/troubleshoot/1128-wrangler-pages-autoconfig.md`). 직접 업로드 프로젝트라 매일 재빌드는 GitHub Actions에서 빌드 뒤 `wrangler pages deploy`로 합니다(`.github/workflows/rebuild.yml`, GitHub에 올린 뒤 비밀 변수 `YOUTUBE_API_KEY`·`CLOUDFLARE_API_TOKEN`(Pages: Edit만)·`CLOUDFLARE_ACCOUNT_ID`를 넣으면 돕니다).

### A. Git 연결(권장)

지금 저장소에는 원격이 없습니다(2026-11-28 `git remote -v` 결과 없음. 작업 브랜치는 `update-1126`이고 `main`에 합친 뒤 올림). 그래서 먼저 원격을 만듭니다.

1. GitHub(또는 GitLab)에 빈 저장소를 만들고, 이 폴더를 커밋해 올립니다(`git remote add origin …`, `git push -u origin main`). `.env.local`이 커밋되지 않는지 `git status`로 확인합니다.
2. Cloudflare 대시보드에서 Pages 프로젝트를 만들고 "Git에 연결"로 그 저장소를 고릅니다(Workers & Pages 화면에서 Pages 쪽을 고름. 배포 전에 Cloudflare 문서로 확인).
3. 2절의 빌드 설정과 환경 변수를 넣고 저장하면 첫 빌드가 돕니다. 프로젝트 이름이 `<이름>.pages.dev` 주소가 됩니다.
4. 이후 `main`에 푸시할 때마다 다시 빌드되고, 다른 브랜치는 미리보기 주소로 배포됩니다.

### B. 직접 업로드

로컬에서 빌드한 `out/`을 올립니다. Git이 필요 없지만, 다시 빌드할 때마다 로컬(또는 CI)에서 빌드하고 올려야 합니다.

- 대시보드: Pages 프로젝트를 "직접 업로드"로 만들고 `out` 폴더를 끌어다 놓습니다.
- 명령줄: `npx wrangler pages deploy out --project-name=<이름>`. wrangler는 이 프로젝트의 의존성이 아니라 실행할 때 내려받습니다. 처음에는 `wrangler login`이 필요합니다.
- Git 연결 프로젝트와 직접 업로드 프로젝트는 나중에 서로 바꿀 수 없습니다(배포 전에 Cloudflare 문서로 확인). 예약 재빌드까지 생각하면 A가 간단합니다.

## 4. 예약 재빌드(Trend 목록 새로 받기)

정적 내보내기라 Trend 목록은 빌드한 때의 것입니다. 하루 한 번 다시 빌드하면 충분합니다(검색 결과는 하루에도 바뀌지만, 이 사이트에서는 썸네일 그림이 바뀌는 정도입니다).

**이 예약 재빌드는 정책상 필요합니다**(YouTube API Services Developer Policies III.E.4: 인증 없이 받은 API 데이터는 30일 안에 새로 받거나 지움). 목록(영상 ID·제목·아동용 여부)은 빌드한 HTML에 들어가므로, 날마다 다시 빌드해 새 목록으로 바꿉니다. 재빌드가 멈춰 목록이 30일을 넘기면 장면은 YouTube 썸네일·플레이어를 띄우지 않고 우리 gradient를 보여 줍니다(`components/canvas/youtubeGate`의 `FEED_MAX_AGE_DAYS`). 그래도 HTML 안의 목록은 남으므로, 재빌드를 오래 멈출 때는 키 없이 다시 빌드해(고정 목록) 올리거나 사이트를 내립니다. 화면에는 "검색어 3개의 결과 · YYYY-MM-DD 기준"처럼 받은 날짜를 함께 적습니다(III.E.4.f, 전체 검색어는 개인정보처리방침 판).

**할당량과 캐시**(Phase 17b): 빌드 한 번에 약 304단위를 씁니다(`search.list` 100 × 검색어 3 + `videos.list` 1 × 최대 3번 + 고정 영상 1, `strict` 결과가 10편 아래인 검색어가 있으면 그 검색어마다 100 더). 하루 기본 10,000단위라 예약 재빌드 하루 1번은 넉넉하지만, 로컬에서 여러 번 빌드하면 빨리 닳습니다. 그래서 로컬 빌드는 받은 지 12시간이 안 된 결과를 `node_modules/.cache/grid-video-feed.json`(git 무시)에서 다시 씁니다. **CI(`CI` 환경 변수가 있을 때, GitHub Actions는 `CI=true`)에서는 캐시를 보지 않고 늘 새로 받습니다.** 캐시에는 목록(`VideoFeed`)과 검색어만 들어가고 키는 들어가지 않으며, `fetchedAt`은 실제로 받은 시각 그대로라 30일 규칙이 맞습니다. 빌드 뒤 키 확인(`grep -rlF`)은 `out/`·`.next/`와 이 캐시 파일까지 봅니다. Cloudflare Pages의 Git 연결 빌드도 `CI`를 넣는지는 확인하지 않았습니다(빌드 환경은 매번 새로 받으므로 캐시 파일이 없음). 썸네일은 `i.ytimg.com`에서 바로 받고 빌드 결과에 복사하지 않습니다.

Git 연결 프로젝트(3-A)는 **deploy hook**을 씁니다.

1. Pages 프로젝트 설정의 빌드 항목에서 deploy hook을 만듭니다. 이름(예: `daily-trends`)과 브랜치(`main`)를 고르면 고유 URL이 나옵니다(배포 전에 Cloudflare 문서로 확인).
2. 그 URL에 `POST`를 보내면 그 브랜치로 새 빌드가 돕니다. URL을 아는 사람은 누구나 빌드를 돌릴 수 있으므로 비밀 값으로 다룹니다.
3. 정해진 시각에 그 URL을 부르는 것을 둘 중 하나로 만듭니다.

**방법 1: Cloudflare Worker의 Cron Trigger**(권장). 같은 Cloudflare 계정 안에서 끝나고, GitHub 활동과 무관하게 돕니다.

```js
// worker.js: 정해진 시각에 Pages deploy hook을 부르는 Worker
export default {
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(
      fetch(env.DEPLOY_HOOK_URL, { method: "POST" }).then((res) => {
        if (!res.ok) throw new Error(`deploy hook ${res.status}`);
      }),
    );
  },
};
```

```jsonc
// wrangler.jsonc(이 Worker만의 별도 폴더에 둡니다. 이 저장소에 넣지 않습니다)
{
  "name": "grid-system-rebuild",
  "main": "worker.js",
  "compatibility_date": "2026-11-01",
  "triggers": { "crons": ["0 21 * * *"] } // UTC 21:00 = 한국 시각 06:00
}
```

- deploy hook URL은 Worker의 비밀 변수 `DEPLOY_HOOK_URL`로 넣습니다(`npx wrangler secret put DEPLOY_HOOK_URL` 또는 대시보드).
- 대시보드에서 Worker를 만들고 코드 편집기에 붙여 넣은 뒤 트리거 화면에서 Cron을 더해도 됩니다.
- Cron 표현식은 UTC 기준입니다. Cron Trigger의 한도와 표현식 문법은 배포 전에 Cloudflare 문서로 확인합니다.

**방법 2: GitHub Actions의 `schedule`**. 저장소가 GitHub에 있으면 파일 하나로 됩니다.

```yaml
# .github/workflows/rebuild.yml
name: Daily rebuild
on:
  schedule:
    - cron: "0 21 * * *" # UTC 21:00 = 한국 시각 06:00
  workflow_dispatch: {}
jobs:
  rebuild:
    runs-on: ubuntu-latest
    steps:
      - run: curl -fsS -X POST "$HOOK"
        env:
          HOOK: ${{ secrets.PAGES_DEPLOY_HOOK }}
```

- deploy hook URL은 저장소의 Actions 비밀 변수 `PAGES_DEPLOY_HOOK`으로 넣습니다.
- GitHub의 예약 실행은 몇 분에서 수십 분 늦을 수 있고, 공개 저장소에 오랫동안 활동이 없으면 예약 워크플로가 꺼질 수 있습니다(GitHub 문서로 확인).

직접 업로드 프로젝트(3-B)에는 deploy hook이 없습니다. 그때는 GitHub Actions에서 `npm ci && npm run build` 뒤 `npx wrangler pages deploy out --project-name=<이름>`을 돌리고, `CLOUDFLARE_API_TOKEN`·`CLOUDFLARE_ACCOUNT_ID`·`YOUTUBE_API_KEY`를 Actions 비밀 변수로 넣습니다.

빌드 횟수: 하루 한 번이면 한 달 30번 정도입니다. Pages 무료 요금제의 월 빌드 한도 안이고(배포 전에 Cloudflare 문서로 확인), YouTube API 할당량(기본 하루 10,000단위)에서는 하루 1단위입니다.

### 검색어 바꾸기(코드 없이)

빌드 환경 변수 `VIDEO_QUERIES`에 검색어를 `|`로 나눠 넣으면(예: `AI generated video|AI 영상|쇼츠 자동 생성`) 그 검색어로 검색합니다. 없거나 비어 있으면 `config/trends.ts`의 `TRENDS.search.queries` 기본값을 씁니다(`lib/searchFeed`의 `searchQueries`: 앞뒤 공백 제거, 겹친 것 빼기, 최대 5개·한 검색어 80자). 검색어 하나에 할당량 100이 들므로 5개면 빌드 한 번에 약 504단위입니다.

- GitHub Actions(매일 재빌드): 저장소 설정의 Actions **Variables**(비밀이 아니므로 Secrets가 아님)에 `VIDEO_QUERIES`를 넣습니다. 워크플로가 `vars.VIDEO_QUERIES`로 넘깁니다. 바꾼 뒤 다음 예약 실행이나 수동 실행(workflow_dispatch)부터 반영됩니다.
- 로컬: `VIDEO_QUERIES="딥페이크|AI 뉴스" npm run build`. 검색어가 바뀌면 12시간 캐시는 쓰지 않고 새로 받습니다(캐시가 검색어 목록을 기억함).
- 화면에는 검색어를 그대로 적습니다(HUD는 "검색어 N개의 결과", 처리방침에 전체). 특정 게시자를 낙인찍는 말("AI Slop" 등)이나 한쪽 정치색을 검색어 이름으로 쓰지 않습니다.

## 5. 배포한 뒤 확인할 것

| 확인 | 방법 | 기대 |
| --- | --- | --- |
| 첫 화면 | `https://<이름>.pages.dev/` | 장면과 타워, HUD. 우측 상단 렌더러 표시가 WebGPU(지원 브라우저) |
| WebGL2 대체 경로 | `/?renderer=webgl` | 같은 장면이 WebGL2로 |
| 낮·밤 | `/?time=14`, `/?time=night` | 배경과 HUD 톤이 첫 화면부터 바뀜(서버 없이 인라인 스크립트가 칠함) |
| Trend 썸네일 | 타워를 봄. 빌드 로그 | 빌드 로그에 검색어마다 `[trends] 검색어 '…'(KR, safeSearch strict) 50편 중 …` 한 줄과 `[trends] 탑에 모두 48편 …` 한 줄. 썸네일 50대(48편, 둘은 겹침) |
| 모델·질감 | 개발자 도구 네트워크에서 `models/*.glb`, `textures/*.ktx2`, `basis/basis_transcoder.wasm` | 모두 200. 불러오기 화면이 끝나고 원작 탑이 보임 |
| 휴대폰 | 실제 휴대폰에서 `/` | 터치 조작이 뜨고 불러오기가 끝남(휴대폰 등급: 해상도 배율 상한, LOD1, 작은 질감) |
| 없는 주소 | `curl -sI https://<이름>.pages.dev/nope` | 상태 404, 본문은 404 페이지(`out/404.html`) |
| 키 | 브라우저 개발자 도구에서 키 문자열 검색 | 없음 |
| YouTube 정책 | 2026 시기에서 HUD 오른쪽 위, 줌인 재생, `/#privacy` | HUD에는 로고만(검색어·기준일은 개인정보처리방침 판에만), 플레이어 위에 아무것도 없음, 개인정보처리방침 판(문의: GitHub 이슈 링크) |
| 썸네일 복사본 | `find out -name '*.jpg'` | 없음 |

Pages는 `404.html`이 있으면 없는 주소에 그 파일을 404로 주고, 없으면 사이트 전체를 단일 페이지 앱으로 보고 `index.html`을 200으로 줍니다(배포 전에 Cloudflare 문서로 확인). 이 사이트는 `out/404.html`이 있으므로 앞의 경우입니다.

## 6. 서버 배포로 되돌리기

요청 시점의 처리(한 시간 단위로 바뀌는 Trend, 요청마다의 응답 헤더, 프록시, 서버 액션)가 필요해지면 서버 배포로 돌아갑니다. 코드에 두 모드를 함께 두지 않았으므로 아래를 손으로 바꿉니다.

1. `next.config.ts`: `output: "export"`를 지우고 `cacheComponents: true`, `partialPrefetching: true`를 다시 넣습니다.
2. `lib/trends.ts`: `getTrends`를 `async function`으로 되돌리고 첫 줄에 `"use cache";`와 `cacheLife("hours");`(`import { cacheLife } from "next/cache"`)를 넣습니다. 프로세스 메모와 `shareAcrossBuildWorkers`는 지웁니다(`"use cache"`가 빌드 중의 중복 호출도 막습니다).
3. (예전의 글 주소 `app/posts/[slug]`는 한 장짜리 페이지로 바꾸며 없앴으므로 이 단계는 지금 할 일이 없습니다. 글 주소를 되살린다면 `dynamicParams = false`를 빼고 `PostBody`에 `"use cache"`·`cacheLife("max")`를 넣습니다.)
4. `app/layout.tsx`의 Trend 주석을 "한 시간 단위로 갱신"으로 고칩니다.
5. `package.json`: `"start": "next start"`를 다시 넣습니다. `preview` 스크립트와 `scripts/preview.mjs`는 지워도 됩니다.
6. 호스팅: Node 서버가 필요합니다. Cloudflare에서는 Workers와 OpenNext 어댑터(`@opennextjs/cloudflare`)를 쓰는 방법이 있습니다(새 의존성. 배포 전에 Cloudflare·OpenNext 문서로 확인). 주소가 `*.workers.dev`나 연결한 도메인으로 바뀝니다.

바꾸기 전의 모습은 `docs/report/1119/phase-5.md` 18장에 있습니다.

## 7. 영상 목록의 계약(나중에 실행 중 JSON으로 바꿀 때)

지금 목록은 `lib/trends.ts`의 `getVideoFeed()` 한 곳에서 빌드 때 만들고, 모양은 `lib/videoFeed.ts`의 `VideoFeed`입니다. 별도 서버가 실행 중에 목록을 내려줄 때도 **같은 모양의 JSON**이면 되고, 클라이언트는 `parseFeed(json, limit)`으로 검사한 결과만 씁니다(틀리면 null → 고정 목록).

```json
{
  "version": 1,
  "source": "server:query",
  "label": "검색어 'AI generated video' · 'AI 영상' · '쇼츠 자동 생성'의 결과",
  "shortLabel": "검색어 3개의 결과",
  "fetchedAt": "2026-11-28T03:00:00Z",
  "videos": [{ "videoId": "11자리ID", "title": "제목", "madeForKids": false }],
  "fixed": [{ "videoId": "11자리ID", "title": "제목", "madeForKids": false }]
}
```

| 필드 | 뜻과 규칙 |
| --- | --- |
| `version` | 계약 판 번호(지금 1). 다르면 읽지 않음 |
| `source` | 출처 꼬리표(로그용) |
| `label` | 출처 이름. 날짜와 함께 "label · YYYY-MM-DD 기준"으로 개인정보처리방침 판에 보임 |
| `shortLabel` | (선택, Phase 17b) 짧은 이름. 지금은 HUD에 목록 이름을 적지 않으므로 쓰지 않음(검색어·기준일은 개인정보처리방침 판의 `label`). 선택 칸이라 판 번호는 그대로 1 |
| `fetchedAt` | API에서 받은 시각(ISO 8601). 30일이 지나면 장면이 YouTube 화면을 띄우지 않음 |
| `videos` | 탑·하늘 Trend 화면의 영상. **서버가 받은 차례 그대로**(클라이언트는 다시 줄 세우지 않음). `madeForKids`가 조회된(true·false) 영상은 모두 재생(Phase 17c부터 아동용도 재생), null이면 재생하지 않음 |
| `fixed` | 목록 밖 고정 영상(필드 TV 기본 영상 등)의 아동용 여부 |

서버가 지킬 것(정책, 판단은 Phase 14e 보고서 참고): 키는 서버에만 두고, `videos.list`로 `status.madeForKids`를 함께 받고, 30일 안에 새로 받고, 클라이언트(API 프로젝트) 하나에 API 프로젝트 하나만 씁니다. 붙여 넣은 주소의 상태 조회는 Phase 17d부터 따로 된 작은 Worker(`workers/video-check`, 8절)가 맡습니다(그 전에는 정적 사이트라 조회하지 못해 재생하지 않음).

## 8. 영상 확인 Worker(붙여 넣은 주소, Phase 17d)

영상 목록은 그대로 **빌드 때 검색**이고(`/feed` 없음), Worker는 붙여 넣은 주소의 상태만 봅니다: `GET /video?id=<11자리>` → `{ videoId, madeForKids, embeddable, privacyStatus, checkedAt }`. 코드·검사·자세한 설명은 [workers/video-check/README.md](../workers/video-check/README.md), 설계 배경은 [feed-worker.md](feed-worker.md).

### Worker 올리기(사용자 승인 뒤)

wrangler는 **`workers/video-check/` 안에서만** 돌립니다(뿌리에서 돌리면 자동 설정이 저장소를 고침, `docs/troubleshoot/1128-wrangler-pages-autoconfig.md`).

```bash
cd examples/grid_system/workers/video-check
npx wrangler@4 login                                  # 처음 한 번
cp wrangler.example.jsonc wrangler.jsonc               # 처음 한 번. wrangler.jsonc는 git이 무시(계정별 KV id)
npx wrangler@4 kv namespace create VIDEO_CACHE        # 나온 id를 wrangler.jsonc의 REPLACE_WITH_VIDEO_CACHE_KV_NAMESPACE_ID 자리에
npx wrangler@4 deploy                                 # 주소 https://dadaikseon-video-check.<계정>.workers.dev 가 나옴
( set +x; K="$(grep -E '^YOUTUBE_API_KEY=' ../../.env.local | cut -d= -f2-)"; printf '%s' "$K" | npx wrangler@4 secret put YOUTUBE_API_KEY )
curl -s https://dadaikseon-video-check.<계정>.workers.dev/health   # {"ok":true}
```

키는 화면·기록에 내지 않고 표준 입력으로만 넣습니다. 빌드용 키와 같은 Google Cloud 프로젝트의 키를 씁니다(정책 III.D.1). 무료 플랜은 한도를 넘으면 요금 대신 오류이고, 사이트는 오류를 "확인할 수 없는 영상"으로 다룹니다. YouTube 할당량은 KV에 없는 영상 하나당 1단위, 하루 최대 2,000단위(`DAILY_LIMIT`)입니다.

### 사이트에 주소 넣기

`NEXT_PUBLIC_VIDEO_CHECK_URL`은 **빌드 때** 코드에 박히는 공개 설정입니다(비밀 아님). 바꾸면 다시 빌드해야 합니다.

- **Pages(Git 연결)**: 프로젝트 설정의 빌드 환경 변수에 `NEXT_PUBLIC_VIDEO_CHECK_URL` = Worker 주소(일반 변수). 미리보기 배포에서도 쓰려면 Preview에도. Worker의 `ALLOWED_ORIGINS`가 `https://*.dadaikseon-homage.pages.dev`를 받으므로 미리보기 주소도 CORS가 열립니다.
- **GitHub Actions(예약 재빌드, 4절)**: 저장소의 Actions **변수**(vars, 비밀 아님) `VIDEO_CHECK_URL`에 Worker 주소를 넣습니다. `.github/workflows/rebuild.yml`이 빌드 단계에서 `NEXT_PUBLIC_VIDEO_CHECK_URL: ${{ vars.VIDEO_CHECK_URL }}`로 넘깁니다. 변수가 없으면 빈 값이라 기능이 꺼진 채 빌드됩니다.
- **로컬**: `NEXT_PUBLIC_VIDEO_CHECK_URL=https://… npm run build`. `http://`는 `localhost`·`127.0.0.1`만 받습니다(`lib/videoCheck`의 `normalizeCheckUrl`).

빌드 뒤 확인: 줌인한 TV의 조작 띠에 `▶ 영상 주소로 화면 바꾸기`가 있고, 개인정보처리방침 판에 "붙여 넣은 영상의 ID는 … 영상 확인 서버(Cloudflare Worker)로 보냅니다"가 있습니다. 설정이 없으면 둘 다 없습니다.

## 대안: Workers Static Assets

Cloudflare는 새 프로젝트에 Pages보다 Workers를 권합니다. 같은 `out/`을 Workers의 정적 자산으로 올릴 수도 있습니다(`wrangler.jsonc`에 `"assets": { "directory": "./out", "not_found_handling": "404-page" }`, 주소는 `*.workers.dev`). 지금은 `*.pages.dev` 주소를 쓰려는 것이라 Pages를 기본으로 둡니다(설정 키 이름은 배포 전에 Cloudflare 문서로 확인).
