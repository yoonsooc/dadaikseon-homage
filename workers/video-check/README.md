# 영상 확인 Worker(`dadaikseon-video-check`)

붙여 넣은 YouTube 주소의 상태(아동용 여부·임베드 가능 여부)를 사이트 대신 조회하는 Cloudflare Worker입니다. 사이트(`out/`, Cloudflare Pages)는 이 서버가 상태를 확인해 준 영상만 재생합니다.

영상 목록은 여기서 만들지 않습니다(사이트 빌드 때 검색, `docs/feed-worker.md`). 그래서 `/feed`가 없습니다.

| 경로 | 응답 |
| --- | --- |
| `GET /video?id=<11자리>` | `{ videoId, madeForKids, embeddable, privacyStatus, checkedAt }`(KV에 7일). ID 형식(`^[A-Za-z0-9_-]{11}$`)이 틀리면 400 |
| | 하루 상한(`DAILY_LIMIT`, UTC 날짜)을 넘으면 200 `{ videoId, madeForKids: null, embeddable: null, limited: true }` |
| | YouTube API 실패·키 없음은 502 `{ …: null, error: "upstream" }`(KV에 남기지 않음), 찾지 못한 영상은 200 `{ …: null, found: false }`(KV에 1시간) |
| `GET /health` | `{ ok: true }` |
| `OPTIONS` | 허용 출처면 204와 CORS 헤더, 아니면 403 |

- **CORS**: `ALLOWED_ORIGINS`(쉼표로 나눔)에 있는 출처만 `Access-Control-Allow-Origin`을 받습니다.
  - `https://*.…`는 하위 도메인 한 칸(Pages 미리보기 배포)입니다.
  - 모든 응답에 `Vary: Origin`.
  - 목록 밖 출처의 브라우저 요청은 API를 부르기 전에 403입니다.
- **캐시**: 상태를 받은 응답(새로 받았거나 KV에 있던 것)만 `Cache-Control: public, max-age=600`, 나머지는 `no-store`.
- **키**: `env.YOUTUBE_API_KEY`(비밀 변수)를 `X-Goog-Api-Key` 헤더로만 보냅니다.
  - 주소에 넣지 않습니다.
  - `wrangler.jsonc`·`.dev.vars`·이 폴더 어디에도 값을 쓰지 않습니다.
- **하루 상한**: KV 키 `count:YYYY-MM-DD`(UTC, 이틀 뒤 저절로 지워짐)로 셉니다. KV에는 원자적 증가가 없어 같은 순간에 몰리면 상한을 조금 넘을 수 있습니다(어림 상한).

## 파일

| 파일 | 하는 일 |
| --- | --- |
| `src/index.js` | 요청 처리(KV·fetch). `handle(request, env, { fetchImpl, now })`를 검사에서 직접 부름 |
| `src/logic.js` | 순수 계산: ID 검사, 출처 맞추기, 하루 수 키 날짜, 응답 모양, API 주소 |
| `test/worker.test.mjs` | `node --test`. fetch와 KV를 메모리 가짜로 바꿔 끝까지 검사(실제 API를 부르지 않음) |
| `wrangler.example.jsonc` | 설정 견본: 이름, 날짜, KV 바인딩 `VIDEO_CACHE`(id는 자리표시), 변수 `DAILY_LIMIT`·`ALLOWED_ORIGINS`. 실제 설정 `wrangler.jsonc`는 이것을 복사해 KV id를 넣은 것으로, 계정별 값이라 git이 무시합니다(`.gitignore`) |
| `package.json` | `"type": "module"`과 검사 스크립트뿐(의존성 없음). 이 폴더를 wrangler의 프로젝트 뿌리로 묶음 |

검사: 저장소 뿌리의 `npm test`가 `workers/*/test/*.test.mjs`도 돌립니다. 이 폴더만이면 `npm test`(= `node --test test/*.test.mjs`).
사이트의 `tsconfig.json`(`exclude`)과 `eslint.config.mjs`(`globalIgnores`)가 이 폴더를 빼므로 사이트 빌드·타입 검사·린트에 영향이 없습니다.

## 배포(사용자가 승인한 뒤에만)

**wrangler는 이 폴더에서만 돌립니다.** 저장소 뿌리(Next.js 폴더)에서 돌리면 wrangler의 자동 설정이 저장소를 고칩니다(`docs/troubleshoot/1128-wrangler-pages-autoconfig.md`). 이 폴더에는 `wrangler.jsonc`와 `main`이 있어 자동 설정이 돌 까닭이 없지만 혹시 "autoconfig"·OpenNext 이야기가 나오면 멈추고 `git status`를 봅니다.

```bash
cd examples/grid_system/workers/video-check

# 0. 로그인(처음 한 번, 브라우저가 열림)
npx wrangler@4 login

# 0. 견본을 복사합니다(처음 한 번): cp wrangler.example.jsonc wrangler.jsonc
# 1. KV 이름 공간을 만들고, 나온 id를 wrangler.jsonc의 REPLACE_WITH_VIDEO_CACHE_KV_NAMESPACE_ID 자리에 넣습니다
npx wrangler@4 kv namespace create VIDEO_CACHE

# 2. 올리기(키를 넣기 전까지 /video는 502)
npx wrangler@4 deploy

# 3. 비밀 변수: 값을 화면·기록에 남기지 않고 표준 입력으로 넣습니다(로컬 환경 변수에서 읽음)
#    YOUTUBE_API_KEY가 셸에 없으면, 사이트 쪽 .env.local에서 값을 출력하지 않고 읽어 옵니다.
( set +x; K="$(grep -E '^YOUTUBE_API_KEY=' ../../.env.local | cut -d= -f2-)"; printf '%s' "$K" | npx wrangler@4 secret put YOUTUBE_API_KEY )
#    셸에 이미 있으면: printf '%s' "$YOUTUBE_API_KEY" | npx wrangler@4 secret put YOUTUBE_API_KEY

# 4. 확인(주소는 deploy가 알려 준 https://dadaikseon-video-check.<계정>.workers.dev)
curl -s https://dadaikseon-video-check.<계정>.workers.dev/health
curl -s -H 'Origin: https://dadaikseon-homage.pages.dev' -D - 'https://dadaikseon-video-check.<계정>.workers.dev/video?id=aqz-KE-bpKQ' -o /dev/null
```

`deploy`를 먼저 하는 까닭은 `wrangler secret put`이 Worker가 없으면 새로 만들지 묻기 때문입니다. 키를 넣은 뒤에는 다시 올릴 필요가 없습니다. 그다음 사이트를 `NEXT_PUBLIC_VIDEO_CHECK_URL=<Worker 주소>`로 다시 빌드하면 붙여 넣기가 켜집니다(`docs/deploy.md`의 8절).

로컬에서 돌려 보려면 `npx wrangler@4 dev`(이 폴더에서)도 되지만 그러려면 `.dev.vars`에 키를 써야 하므로 이 저장소에서는 하지 않습니다. 동작은 `test/worker.test.mjs`가 덮습니다.

## 비용과 할당량

- **Cloudflare 무료 플랜**으로 충분합니다(Workers 요청 하루 10만, KV 읽기 하루 10만·쓰기 하루 1,000. 배포 전에 Cloudflare 문서로 다시 확인).
  - 무료 플랜에서는 한도를 넘으면 **요금이 붙지 않고 오류가 납니다**(요청이 실패할 뿐).
  - 사이트는 오류를 "확인할 수 없는 영상"으로 다루므로 썸네일과 YouTube 링크만 보입니다.
- KV 쓰기는 새로 조회할 때마다 2번(수 세기 1, 결과 1)이라, 무료 플랜의 쓰기 한도가 하루 상한 2,000보다 먼저 닿을 수 있습니다(약 500건). 그때도 오류일 뿐 요금은 없습니다.
- **YouTube 할당량**: KV에 없는 영상을 조회할 때만 `videos.list`(part=status) 1단위입니다.
  - 하루 최대 `DAILY_LIMIT` = 2,000단위로, 사이트 빌드(하루 약 304단위)와 합쳐도 기본 하루 10,000단위 안입니다.
  - 같은 영상은 7일 동안 다시 부르지 않습니다.
