---
tags: [grid-system, report, 3d, dadaiksun]
cssclasses: my_style_width_80
---

# 업데이트 1126 · Phase 17 보고서

- 작성일: 2026-11-28
- 이 파일은 17a부터 씁니다.

## 17a. 사용자 보고 다섯: 탑 앞에 뜨는 화면 DOM, 탑 속으로 사라지는 GUIDE, C 대상, 길게 누르기 시간, 무너진 뒤의 받침

작업 트리에 있던 경사로 카메라 수정(Phase 16 뒤, 커밋 안 됨)은 그대로 두고 그 위에 고쳤습니다.

### 1. 화면 DOM이 탑 앞에 그려짐

**잰 원인**: 구멍 재질(14e)이나 필드 TV 자리(16b), 16c 오류 그림 때문이 아니었습니다. drei `<Html>`은 붙을 때(`useLayoutEffect`, 의존값 `occlude`) 캔버스의 `z-index`·`position`·`pointer-events`를 제 `occlude` 값에 맞춰 덮어쓰고, `occlude`가 없으면 셋을 **비웁니다**(`node_modules/@react-three/drei/web/Html.js` 130~139행). 15b의 GUIDE 말풍선(`Npc.tsx`)이 occlude 없는 `<Html>`이라, 말풍선이 한 번 뜨면 캔버스의 z-index(8,388,635)가 사라지고 화면 DOM(z-index 0 ~ 8,388,634)이 모두 캔버스 위, 곧 탑 앞으로 올라옵니다. 그 뒤 새 `TvScreen`이 붙을 때까지 그대로입니다. 7b에서는 GUIDE의 대사가 잦아 거의 늘 이 상태였습니다.

**확인**: 고친 빌드에서 말풍선이 뜬 뒤 캔버스의 계산된 z-index는 `8388635`(WebGPU·WebGL2 모두), 화면 DOM(`.crt-screen`) 3개. 같은 장면에서 캔버스의 z-index만 비우면(말풍선이 하던 일) 탑 아래 단 가운데에 뒤쪽 TV의 작은 화면이 탑 앞에 떠오릅니다(사용자 보고와 같은 모습).

| 고친 뒤(말풍선이 떠 있음) | 원인 재현(캔버스 z-index를 비움) |
| --- | --- |
| ![](../assets/1126-phase-17-a-occlude-fixed.jpg) | ![](../assets/1126-phase-17-a-occlude-repro.jpg) |

**고친 것**: `components/canvas/canvasLayer.ts`의 `CanvasLayerGuard`를 말풍선 `<Html>`의 바로 뒤 형제로 둡니다. 형제의 layout effect는 앞에서부터 돌아, drei가 비운 뒤에 캔버스를 다시 `blending` 자리(z-index 8,388,635, absolute, pointer-events none)로 되돌립니다. 이 값은 첫 `TvScreen`이 붙을 때 drei가 주는 값과 같습니다. 구멍 재질·YouTube 위 덮개 없음(14e)은 바꾸지 않았고, 대안(가까운 TV만 `<Html>`)은 필요 없었습니다. AGENTS.md에 "occlude 없는 `<Html>`에는 `CanvasLayerGuard`" 규칙을 적었습니다.

### 2. 마지막 단계에서 GUIDE가 "따라오세요" 뒤 탑 속으로 사라짐

**잰 원인**(`leadRoute`를 플레이어와 같은 충돌체로 0.1m마다 검사, 시작 NPC.home): 길 121m 중 1,192점이 탑 안. 가장 큰 것은 첫 마디로, 시작 자리에서 계단 어귀까지 **곧게** 가서 어귀 반대편에서 시작하면 맨 아래 단(반지름 8.62m)을 가로질렀습니다(최대 3.6m 파고듦). 그 밖에 디딤돌 위 자리(반지름 8.75m)가 같은 단 겉면 + 몸(8.86m) 안, 턱 위 원호가 위 단 겉면 + 몸 안(0.04~0.07m), 꼭대기 턱(반지름 0.40m)이 안테나 원기둥(0.6m) 안이었습니다. 16a의 0.75m 올림 자체는 높이(받침 `ground`)가 따라가 문제가 아니었습니다.

**고친 것**(`lib/guide.ts`의 `leadRoute`, 값 `GUIDE_LEAD.clearance` 0.06m):
- 땅: 맨 아래 단과 첫 구간 디딤돌 바깥 + 몸 + 여유의 원호로 탑을 돌아 어귀로 들어감(곧게 가도 닿지 않으면 곧게). 받침의 단 높이가 바뀌는 곳마다 마디를 넣음.
- 디딤돌: 그 단의 겉면 + 몸 + 여유와 디딤돌 바깥 끝 사이(디딤돌 사이 곧은 마디가 파고드는 몫 포함). 턱 위: 위 단(꼭대기는 안테나)의 겉면 밖과 이 단의 겉면 안 사이, 원호 꼭짓점은 곧은 마디가 파고들지 않게 조금 바깥.
- 다음 구간의 첫 디딤돌 앞은 디딤돌 반 폭 + 몸만큼 떨어진 각에서 오름. 꼭대기 끝은 차단기에서 `besideCut`(0.9m) 떨어진 턱 위.
- 오르내림은 디딤 턱처럼 제자리에서 먼저 오르고 옆으로(`settle`). 그런 마디에서 방향(`routeAt`의 yaw)은 옆으로 가는 다음 마디를, 자리 찾기(`routeProject`)는 높이를 씀.
- `Npc.tsx`: 길의 높이를 그대로 씀(첫 마디만 받침 높이로 덮던 것 없앰), 탑 위(땅보다 높은 곳)에서는 옆걸음(sidestep, 최대 0.7m)으로 비키지 않음(턱에서 벽 쪽으로 밀릴 수 있었음).
- 탈출 결말의 GUIDE 길(`leadPlan`/`leadPose`)은 16방위 × 0.1초 표본에서 받침 높이 아래로 내려간 곳 0(바꾸지 않음). 탈출 중 대사("나가요. 이쪽이에요.")는 말풍선이라 1의 수정을 함께 받습니다.

**테스트**: 시작 자리 11곳(어귀 반대편 받침 위, 반지름 14m의 8방위, 맨 아래 단 곁 등)에서 길을 0.05m마다 몸(원기둥)으로 검사: 단의 원기둥·안테나에서 몸 + `clearance/2` 밖, 발이 어느 고체(단·디딤돌·받침) 속에도 없음, 발밑(몸 반지름) 설 면에서 1m 안. 끝은 꼭대기 턱 높이.

**브라우저(WebGPU, `?era=0.72`)**: 화면 하나를 깬 뒤 C 세 번째 줄이 "따라오세요.", 캐릭터를 GUIDE 뒤 약 1초 전 자리에 두며 따라가 67.6초 동안 267표본. 탑 원기둥 안에 든 표본 0, 몸과 단 겉면의 최소 틈 0.058m(어귀의 오름), 끝은 꼭대기(34.35m) 차단기에서 0.89m. 첫 시도는 `?era=0.8`에서 따라가는 동안 봇 점령이 걸려 앞장서기가 꺼졌습니다(점령이 앞장서기를 끄는 것은 의도된 동작, 검증 방법의 문제).

| 앞장서기 중(맨 아래 단 위 턱, 5단 높이 근처) | 꼭대기 차단기 옆에서 멈춤, 안내 `X 1.5초` |
| --- | --- |
| ![](../assets/1126-phase-17-a-lead-mid.jpg) | ![](../assets/1126-phase-17-a-lead-cut.jpg) |

### 3. GUIDE가 TV 앞에 서 있으면 C가 TV에 줌인함

**원인**: `lib/interaction`의 `pickInteractable`이 C 대상을 3차원 거리만으로 겨뤘습니다. GUIDE는 7b에서 계단 어귀 곁(탑 TV 바로 앞)에 서므로 탑 TV의 대상 지점이 더 가까우면 TV가 이겼습니다.

**고른 규칙**: "말 걸기 범위 안이면 GUIDE"(거리 비교 아님). 범위·높이(`verticalReach`)·바라봄 판정은 TV와 같고 그 판정을 통과하면 거리와 상관없이 GUIDE입니다. 까닭: GUIDE는 늘 TV 곁으로 찾아와 서는 하나뿐인 대상이라 거리로 겨루면 같은 자리에서도 몇 cm 차이로 대상이 바뀌어 예측할 수 없고, TV는 클릭·탭으로도 줌인할 수 있으며, 한두 걸음 물러나면(2.6m 밖) 다시 C로 줌인됩니다. "줌인 자리보다 가까울 때"는 TV 앞에 선 캐릭터에게 늘 TV가 이기므로 이번 보고를 고치지 못합니다.

**고친 것**: `Interactable.priority`(GUIDE의 `npcSpot`에 붙임). 안내 줄·터치 버튼은 원래 `nearbyId`를 따르고, 이름표는 커서 아래 TV가 GUIDE를 덮지 않게 `lib/hint`의 `plateTarget`(줌인 TV → GUIDE → 커서 TV → C 대상 TV → 고장 TV)으로 고릅니다. 테스트: TV가 더 가까워도 GUIDE, 목록 순서 무관, 범위 밖·등 뒤·다른 높이면 TV, 이름표의 차례.

**브라우저**: GUIDE에서 1.5m, 가장 가까운 TV 대상 지점 0.36m인 자리에서 `nearbyId` = `npc`, 안내 줄 "C · GUIDE에게 말 걸기", 이름표 "NPC // GUIDE 안내자"(WebGPU·WebGL2).

### 4. 깨기·끊기 길게 누르기 시간

`BREAK.holdSeconds`를 `{ screen: 0.9, antenna: 1.5 }`로 나누고 `lib/escape`의 `holdSecondsFor(target)`가 고릅니다. `Player`의 `stepHold`(게이지 값), 터치 버튼의 키보드·낭독기용 놓기 타이머(`초 × 1000 + 150ms`)와 버튼 아래 글(`0.9초 꾹`·`1.5초 끊기`), 안내 줄(데스크톱 키 칩 `X 0.9초`·`X 1.5초`, 터치 글 "깨기 버튼을 0.9초 꾹…")이 모두 이 값을 씁니다. 테스트(일부러 고침): 대상마다 그 시간 전에는 안 터지고 한 번만, 깨기 시간으로 끊기를 누르면 안 터짐, 안내 줄의 시간.

**브라우저(WebGPU)**: 탑 화면 0.6초 → 게이지 0.63, 안 깨짐 / 1.1초 → 깨짐. 차단기 1.0초 → 게이지 0.67, 탈출 안 함 / 1.7초 → 탈출 시작.

### 5. 탑이 무너진 뒤 받침의 충돌이 사라짐

**원인**: `activeWorld`가 탑이 무너진 뒤의 바탕을 `WORLD_COLLIDERS.slice(0, 필드 TV 수)`로 잘라, 뒤에 붙은 받침의 원기둥(16a)도 탑과 함께 빠졌습니다. Rapier 쪽(`NoisePhysics`)은 받침을 따로 두어 문제가 없었습니다.

**고친 것**: `lib/tower`의 `plinthColliders`(`towerColliders`가 같이 씀)와 `collapsedColliders(field, plinth)` = 필드 TV + 받침(디딤 턱 `step` 그대로). 테스트: 무너진 뒤에도 받침 원기둥이 전과 같고 탑의 단·안테나·디딤돌은 없음, 바깥 땅에서 점프 없이 걸어 맨 윗단(0.75m)에 오르고 단 높이만 거침.

**브라우저**: 탈출이 끝난 뒤(충돌체 375개, 그중 디딤 턱 3) 반지름 10.6·11.4·12.0m에 떨어뜨린 캐릭터가 각각 0.75·0.5·0.25m(받침 단 윗면)에 섬.

### 6. 테스트(431 → 435)

- `lib/guide.test.ts` +1: 시작 11곳의 길이 탑 원기둥 밖·고체 밖·설 면 위. 기존 "턱 위 원호" 검사는 디딤돌 위에서 턱 높이로 오른 마디를 디딤돌 위로 치도록 고침(검사를 느슨하게 하지 않음).
- `lib/tower.test.ts` +1: `collapsedColliders`.
- `lib/interaction.test.ts` +1: GUIDE 우선.
- `lib/hint.test.ts` +1: 이름표 차례. 기존 검사의 `X 길게` → `X 0.9초`, "꾹" → "0.9초 꾹"·"1.5초 꾹".
- `lib/escape.test.ts`: 길게 누르기 검사를 대상별로 바꿈(수 그대로).

### 7. 확인한 것

- `npx tsc --noEmit`, `npx eslint .` 통과, `npm test` 435 통과.
- `npm run build` 한 번. `out/`·`.next/`에서 `YOUTUBE_API_KEY` 문자열이 든 파일 0개(값은 셸 변수로만 읽고 출력하지 않음).
- 브라우저(ego-browser, 1152×720, 미리보기 3211, `?intro=off&debug`): WebGPU 두 번(첫 번은 점령으로 앞장서기가 꺼져 2·5를 다시 잼), WebGL2 한 번. 콘솔 오류 0.

![](../assets/1126-phase-17-a-webgl.jpg)

WebGL2(`?renderer=webgl`), 말풍선이 뜬 뒤 같은 자리: 화면 DOM이 탑 앞에 없음.

### 8. 못 한 것과 약한 곳

- 휴대폰 흉내(터치)에서는 확인하지 않았습니다. 터치 버튼의 글과 놓기 타이머는 코드와 안내 줄 테스트로만 봤습니다.
- 앞장서기의 브라우저 확인은 캐릭터를 GUIDE 뒤 자리로 옮기며 따라간 것이라, 사람이 직접 디딤돌을 뛰어오르며 따라갈 때의 기다림·다시 걷기는 보지 않았습니다.
- GUIDE는 오를 때 제자리에서 곧게 떠오른 뒤 옆으로 갑니다(점프 클립 없음). 탑을 뚫지는 않지만 오르는 모습은 단순합니다.
- 땅 위 원호의 반지름(약 9.6m)은 첫 구간 디딤돌 바깥 끝으로 정해서, 받침 위 다른 물체(큰 TV 상자, 필드 TV)와는 검사하지 않았습니다. 지금 배치에서는 맨 아래 단에 큰 TV가 없고 필드 TV는 받침 밖(12.8m)입니다.

## 17b 빌드 때 검색

`docs/feed-worker.md`의 0단계를 구현했습니다(2026-11-28). 탑·하늘의 Trend 목록을 인기 급상승(KR) 대신 검색 결과로 채웁니다. 커밋은 하지 않았습니다.

### 1. 만든 것

- `lib/trends.ts`: 검색어 'AI generated video' → 'AI 영상' → '정치 뉴스'(이 차례)로 `search.list`(`part=snippet`, `type=video`, `videoEmbeddable=true`, `regionCode=KR`, `relevanceLanguage=ko`, `maxResults=50`, `safeSearch=strict`)를 부르고, 모든 결과 ID를 `videos.list?part=status,snippet`(50개씩)로 조회해 아동용·임베드 불가·비공개·조회되지 않는 영상을 뺍니다. 한 검색어의 strict 결과가 10편 아래면 그 검색어만 `moderate`로 다시 찾습니다. 고정 영상(필드 TV 기본 영상·고정 목록)의 아동용 조회, 워커 나눠 쓰기(`shareAcrossBuildWorkers`), 키가 없거나 실패할 때의 고정 목록은 그대로입니다. 검색어가 하나라도 실패하면 목록 전체를 고정 목록으로 바꿉니다(일부만 보이면 "검색어 3개의 결과"라는 표시가 틀리기 때문).
- `lib/searchFeed.ts`(새, 순수): 검색 응답 읽기, 50개씩 나누기, 아동용·임베드 거르기, 검색어 이어 붙이기와 중복 빼기, 표시 이름, 캐시 판정.
- 로컬 캐시: 받은 지 12시간이 안 된 결과를 `node_modules/.cache/grid-video-feed.json`(git 무시)에서 다시 씁니다. `CI` 환경 변수가 있으면(GitHub Actions) 캐시를 보지 않고 늘 새로 받습니다. 캐시에는 판 번호·검색어·`VideoFeed`만 쓰고, `fetchedAt`은 실제로 받은 시각 그대로입니다(30일 규칙 유지). 검색어가 바뀌거나 고정 목록이면 쓰지 않습니다.
- 표시 이름: `label`은 "검색어 'AI generated video' · 'AI 영상' · '정치 뉴스'의 결과", HUD 한 줄은 새 선택 칸 `shortLabel` "검색어 3개의 결과"(`feedCaption(feed, true)`)입니다. 개인정보처리방침 판은 전체 이름, 크레딧(`config/era.ts`)은 검색어를 그대로 적습니다. HUD 글에는 전체 이름을 `title`로 붙였습니다. `shortLabel`은 선택 칸이라 계약 판 번호(1)는 올리지 않았습니다.

### 2. 결정(판단)

- **검색어마다 같은 몫**: 탑의 Trend 화면은 50대(`TOWER.maxTrends`)이고 `assignScreens`가 목록 앞에서부터 씁니다. 그대로 이어 붙여 자르면 첫 검색어 50편만 보이고 나머지 두 검색어는 화면에 나오지 않아 "검색어 3개의 결과"가 틀립니다. 그래서 검색어마다 앞에서 16편(50 ÷ 3, 내림)까지만 써서 48편을 이어 붙였습니다. 차례를 바꾸지 않고 뒤를 자르는 것이라 다시 줄 세우기는 아니라고 봅니다. 다만 아동용 거르기처럼 "결과 수정"(III.C.5)에 걸리는지는 판단의 영역입니다.
- **중복 빼기**: 앞 검색어에서 이미 쓴 영상은 뒤 검색어에서 건너뛰고 그 검색어의 다음 영상으로 몫을 채웁니다. 남은 영상의 상대 차례는 그대로라 다시 줄 세우기는 아니라고 판단했습니다(같은 영상이 두 번 나오지 않게 하는 것뿐).
- 제목은 `videos.list`의 snippet에서 씁니다(`search.list`의 제목은 HTML 이스케이프가 되어 옴).
- `lib/trendList`의 `parseMostPopular`는 더 부르지 않지만, 되돌릴 때를 위해 테스트와 함께 남겼습니다.

### 3. 확인한 것

| 항목 | 결과 |
| --- | --- |
| 검색 결과(safeSearch) | 'AI generated video' strict 50편, 'AI 영상' strict 47편, '정치 뉴스' strict 50편. moderate로 다시 찾은 검색어 없음 |
| 거른 뒤 | 50 · 47 · 50편 모두 임베드 가능·아동용 아님. 탑에 16 · 16 · 16 = 48편. `videos.list` 3번(중복을 뺀 ID가 100편 넘음) |
| 고정 영상 | 14편 중 아동용 아님 확인 14편(그대로) |
| 할당량 | 이번 빌드 약 304단위(search 300 + videos 3 + 고정 1) |
| 캐시 | 빌드 뒤 캐시 파일 생김, 칸은 `version`·`queries`·`feed`뿐 |
| 키 | `grep -rlF`로 키 문자열이 든 파일 수: `out/` 0, `.next/` 0, 캐시 파일 0 |
| 테스트 | 435 → 445(새 `lib/searchFeed.test.ts` 9, `lib/videoFeed.test.ts` 1). tsc·eslint 통과, 빌드 1번 |
| 브라우저 | `/?era=0.66&intro=off`. HUD 글 "검색어 3개의 결과 · 2026-11-28 기준", 개인정보처리방침 판에 전체 검색어. 썸네일 요청(`i.ytimg.com`) 51개. 휴대폰 흉내(390×844)에서 HUD 글이 한 줄(83~263px / 390px)이고 탑에 썸네일이 보임 |

### 4. 못 한 것과 약한 곳

- 데스크톱 스크린샷은 창이 가려져 캔버스가 그려지지 않은 빈 화면이었습니다. 데스크톱의 HUD 글(폭 199px)과 썸네일 요청은 DOM으로만 확인했습니다. WebGL2(`?renderer=webgl`)는 보지 않았습니다(장면 코드는 바꾸지 않음).
- 12시간 안의 두 번째 로컬 빌드가 캐시를 쓰는 것(`[trends] 로컬 캐시(…)` 줄)과 `CI=true`에서 새로 받는 것은 빌드로는 보지 않고 테스트(`mayUseCache`, `readSearchCache`)로만 봤습니다(빌드는 한 번만).
- 중복이 실제로 몇 편 빠졌는지는 로그에 남기지 않아 모릅니다(쓴 48편 안에는 중복이 없음).
- Cloudflare Pages의 Git 연결 빌드가 `CI`를 넣는지는 확인하지 않았습니다(그 빌드 환경에는 캐시 파일이 없으므로 결과는 같음).
- 붙여 넣은 주소의 아동용 확인은 여전히 못 합니다(1단계 Worker의 몫).

### 17b 뒤: 검색어를 환경 변수로

사용자 결정으로 검색어를 코드 없이 바꿀 수 있게 했습니다. 빌드 환경 변수 `VIDEO_QUERIES`("|"나 줄바꿈으로 나눔)가 있으면 그것을, 없거나 비면 `config/trends.ts`의 기본값을 씁니다(`lib/searchFeed`의 `searchQueries`: 공백 제거, 겹친 것 빼기, 최대 5개·80자, 테스트). 매일 재빌드 워크플로는 저장소의 Actions 변수 `vars.VIDEO_QUERIES`를 넘깁니다. 검색어가 바뀌면 로컬 12시간 캐시는 검색어가 달라 쓰지 않습니다. 테스트 446개.
- HUD에서 목록 이름·기준일을 빼고 개인정보처리방침 판에만 적음(사용자 결정). HUD에는 출처 로고만 남김.

## 17c. 메뉴 버튼 없애기, 7c 판 키우기, 아동용 영상 허용

사용자 요청 셋: 오른쪽 위 `≡ Menu`를 없애고, 7c의 질문·원문·크레딧 판을 크게 하고 상자 대신 가장자리가 흐려지는 어두운 면으로 바꾸고, 빌드 목록의 아동용 영상을 빼지 않고 재생합니다(안 A).

### 1. 메뉴 버튼 없애기

| 메뉴에 있던 것 | 지금 |
| --- | --- |
| Monitors · TV TOWER(빠른 TV 목록) | **키보드 전용**. `M`으로 열고 닫음(`lib/hudPrefs`의 `HUD_MENU_KEY`). 목록 `nav`("TV 빠른 목록")는 늘 DOM에 있고, Tab으로 포커스하면 오른쪽 위에 나타나는 "TV 목록으로 건너뛰기 M" 버튼(`hud-skip`, 평소에는 1px로 숨김)으로도 엽니다. 열면 첫 항목(누를 수 없으면 닫기 버튼)으로 포커스가 가고, `M`·`ESC`·닫기 버튼으로 닫으면 연 곳으로 포커스가 돌아옵니다 |
| Settings: 상태 정보 | 버튼 없이 `I`만. 데스크톱의 `Status` 버튼도 없앰. 터치 기기는 끌 버튼이 없으므로, 예전 메뉴로 켜 둔 저장값이 있어도 꺼진 채 시작합니다(저장값은 고치지 않음) |
| Settings: 개인정보처리방침 · YouTube 약관 | 두 기기 모두 YouTube 로고 아래 작은 글자로 늘 보임(정책, 14e). 터치는 글자 12px, 누르는 높이 44px |
| Settings: Feed URL | `FEATURES.pasteUrl`이 꺼져 있어 그대로 없음. 켜면 두 기기 모두 조작 띠 |
| Help: 손짓 안내 다시 보기 | 터치 기기만 있던 것이라 터치에서 링크 줄 끝의 작은 `?`(44px). 데스크톱은 키 안내(`K`)가 그 몫이고, 키 안내에 `M` TV list · `I` Status 두 줄을 더함 |

- `lib/touchHud`: 자리 종류를 `bar | menu | hidden`에서 `bar | keyboard | hidden`으로 바꾸고 `tvList`·`help` 항목을 더했습니다. 테스트는 일부러 고쳤습니다: "어느 항목도 메뉴 자리에 가지 않음", "상태 정보·TV 목록은 키로만, 약관 링크는 두 기기 모두 화면 띠".
- `M`은 걷기·시점·점프·줌인·깨기(`lib/input`의 `keyRole`이 null), `I`·`K`, `F`·`Escape`와 겹치지 않습니다(`lib/hudPrefs.test.ts`에 새 테스트). 불러오기·인트로·미래 장면·탈출 결말 중에는 받지 않습니다(HUD의 `inert`와 같은 조건).
- 쓰지 않게 된 CSS(`.hud-menu-links`, `.hud-touch-only`)는 지웠습니다.

| 데스크톱 HUD(7a, 메뉴·Status 버튼 없음, 키 안내에 M·I) | 휴대폰 HUD(7c, 판 닫힘 ▲, 로고 자리 아래 약관 링크와 ?) |
| --- | --- |
| ![](../assets/1126-phase-17-c-desktop-hud.jpg) | ![](../assets/1126-phase-17-c-phone-hud-closed.jpg) |

### 2. 7c 판 키우기

- **크기**: 데스크톱은 `top: --hud-top + 0.75rem`, `bottom: --hud-bottom + 4.75rem`(켜기·끄기 버튼 위)로 세로를 거의 다 쓰고, 좌우는 오른쪽 진행 표시(0.75rem + 6.5rem)를 비운 `8rem`씩, 폭은 최대 72rem입니다. 넓은 화면(64rem 이상, 정밀 포인터)에서는 질문·원문 | 출처·크레딧 두 열입니다. 휴대폰은 위 띠 아래(`--hud-top + 4.25rem`, 화살표 버튼 아래)부터 터치 버튼 바로 위까지이고 오른쪽은 진행 표시 폭을 비웁니다.
- **휴대폰 `--final-bottom` 재측정**: 16b에서 터치 버튼을 78%로 줄인 뒤에도 판 아래는 줄이기 전 높이에 맞춰 있어, 판 아래와 가장 높은 버튼(깨기) 사이가 64px 비어 있었습니다. 버튼 위 끝이 화면 아래로부터 291px(390×844)임을 재고 `안전 영역 + 18.5rem`으로 바꿔 21px 여유로 줄였습니다.
- **모양**: 테두리 상자를 없애고, 판 자체가 어두운 면(`rgb(6 7 11 / 0.84)`)입니다. 가로 가장자리는 배경 그라디언트(데스크톱 3rem, 휴대폰 1rem)가, 세로 가장자리는 `mask-image`(2.5rem / 1.75rem)가 투명하게 흐리므로, 판 안에서 스크롤하는 글도 위·아래 끝에서 서서히 사라집니다. 글은 늘 흐림 폭보다 안쪽에 섭니다. 안의 세 묶음은 상자(테두리·배경·`backdrop-filter`)를 벗었습니다. 흰 하늘 위에서도 면이 약 rgb(46 46 49)라 본문 대비 약 11:1(계산값)입니다. 판은 7c에서만 보이고 그때 YouTube 화면은 이미 우리 gradient라 정책의 "어둡게" 금지에 걸리지 않습니다(이전 판과 같음).
- **켜기·끄기 버튼**: 글자 대신 삼각형 하나(`▲` + U+FE0E로 그림 문자 방지)를 CSS가 돌립니다(닫힘 ▲, 열림 ▼). 이름은 `aria-label` "질문 보기"·"질문 닫기", `aria-expanded`는 그대로이고, 칸은 44×44px입니다. 동작 줄이기에서는 돌지 않고 바로 바뀝니다(`transition: none`, 측정 `0s`).
- 처음 빌드 뒤 브라우저에서 두 열의 왼쪽 묶음이 칸 높이만큼 늘어나 원문 문단 사이가 크게 벌어진 것을 보고, `align-items: start`와 `grid-template-rows: auto 1fr`로 고쳤습니다.

| 데스크톱 7c 판 | 휴대폰 7c 판 |
| --- | --- |
| ![](../assets/1126-phase-17-c-final-desktop.jpg) | ![](../assets/1126-phase-17-c-final-phone.jpg) |

### 3. 아동용 영상 허용(안 A)

- 아동용 **조회**는 그대로입니다(정책 III.E.4.j): 검색 결과와 고정 영상 모두 `videos.list part=status`로 `madeForKids`를 받습니다.
- 빌드 목록에서 아동용을 빼지 않습니다: `lib/searchFeed`의 `playableVideos`, `lib/videoFeed`의 `parseFeed`, 고정 목록 대체(`lib/trends`의 `fallbackFeed`), 쓰지 않지만 남겨 둔 `lib/trendList`의 `parseMostPopular`. 빼는 것은 임베드 불가·비공개·조회되지 않는 영상뿐입니다.
- 재생: `lib/youtubePolicy`의 `embedAllowed`가 `madeForKids === false`에서 `typeof madeForKids === "boolean"`(조회한 영상)으로 바뀌었습니다. 조회하지 못한 영상(`null`, 붙여 넣은 주소 포함)은 여전히 재생하지 않고, Feed URL은 꺼진 채입니다(`FEATURES.pasteUrl = false`, Worker로 조회하는 일은 다음 Phase).
- 개인정보처리방침 판에 한 줄을 더했습니다: "YouTube가 아동용으로 지정한 영상도 목록에 넣어 같은 방식으로 임베드해 재생합니다. 이 사이트 자체는 추적·분석·광고를 하지 않습니다." 영어 문단에도 같은 뜻을 더했습니다.
- 로컬 캐시 판 번호 `SEARCH_CACHE_VERSION`을 1 → 2로 올려, 아동용을 뺀 채 저장된 캐시를 버리고 다시 받게 했습니다. 빌드 로그도 "임베드 가능·공개 n편(아동용 m편 포함)"으로 바꿨습니다.
- 테스트는 일부러 고쳤습니다(아동용을 남기고 `true`로 적음, `embedAllowed(true)`·`playbackAllowed({madeForKids: true})`가 true, `null`은 여전히 false). 다른 단언은 느슨하게 하지 않았습니다.
- **결과**: 새로 받은 목록에서 아동용은 **0편**입니다. 검색어 셋이 50 · 47 · 50편 모두 임베드 가능·공개였고 그중 아동용 표시가 없었습니다(탑 48편, 고정 영상 14편도 모두 아동용 아님). 17b와 목록이 같으므로 이번 변경은 지금 목록에는 드러나지 않고, 앞으로 검색어가 바뀌거나 결과에 아동용이 섞일 때 효과가 있습니다.

### 4. 확인한 것

| 항목 | 결과 |
| --- | --- |
| 테스트 | 446 → 448(`touchHud` 1 늘고 `hudPrefs`의 `M` 1). tsc·eslint 통과 |
| 빌드 | 3번. 1번째는 캐시 판이 바뀌어 API로 새로 받음(약 304단위). 2번째는 브라우저에서 찾은 두 가지(터치 기기에서 끌 수 없는 상태 정보, 링크 글자 10.9px → 12px)를 고친 뒤, 3번째는 두 열 판의 문단 벌어짐과 휴대폰 판 아래 64px 빈틈을 고친 뒤입니다. 2·3번째는 캐시를 써서 API를 부르지 않음 |
| 키 | 마지막 빌드 뒤 `grep -rlF`로 `out/` 0, `.next/` 0, 캐시 파일 0 |
| 입력 배율 | 휴대폰 흉내에서 (200, 300)을 보내면 페이지가 (160, 240)을 받아 0.8배. 화살표 버튼은 보낼 좌표를 0.8로 나눠 탭했고, 닫힘("질문 보기", `aria-expanded=false`, 화살표 돌지 않음)을 확인 |
| 데스크톱 HUD | 보이는 Menu·Status 버튼 0개. Tab 한 번에 건너뛰기 버튼이 148×44px로 오른쪽 위에 나타나고 `--hud-top`은 그대로. `M` → 목록 열림·포커스가 목록 안, 다시 `M` → 닫힘·포커스가 건너뛰기 버튼으로, `ESC`로도 닫힘, `I`로 상태 정보 켜고 끄기 |
| 데스크톱 7c(페이지 1800×1125 CSS px, 이 프로필의 80% 확대) | `--hud-top` 117px, 판 324~1476 × 129~900(1152×771, 안에서 스크롤 1322/771), 버튼 878~922 × 904~948, `--hud-bottom` 149px. 판과 겹치는 HUD(머리말·이름표·키 안내·한 줄 안내·조작 띠·진행 표시) **0개**. 판과 안 묶음의 테두리 0px |
| 휴대폰 7c(390×844) | `--hud-top` 108px, 버튼 129~173 × 124~168, 판 4~294 × 176~532(290×356), 가장 높은 터치 버튼 위 끝 553(21px 여유), 진행 표시 왼쪽 310. 겹침 **0개**, 가로 스크롤 없음 |
| 휴대폰 HUD(7a) | 로고 271~374 × 56~69 바로 아래에 약관 링크 119~322 × 73~117(두 링크 모두 높이 44px, 12px)과 `?` 44×44. 상태 정보를 켠 저장값으로 열어도 상태 정보가 보이지 않음 |
| WebGL2 | `?renderer=webgl&era=1`: 렌더러 webgl2, 판 보임, 겹침 0, 오류 없음. 기본 렌더러(WebGPU)도 오류 없음 |
| 정적 HTML | `out/index.html`에 건너뛰기 버튼과 아동용 문장이 있고, `≡ Menu`·"빠른 메뉴"는 없음 |

### 5. 못 한 것과 약한 곳

- 실제 화면 낭독기(VoiceOver 등)로 건너뛰기 버튼과 목록을 들어 보지 않았습니다. 포커스 이동과 `aria-*`만 DOM으로 봤습니다.
- 아동용 영상이 목록에 없어(0편) 아동용 영상의 실제 재생은 보지 못했습니다. 판정은 테스트로만 봤습니다.
- 터치의 `?`가 손짓 안내를 여는 것은 브라우저에서 누르지 않았습니다(그리기와 크기만 확인). 실제 휴대폰, iOS Safari의 `mask-image`와 U+FE0E 화살표 모양도 보지 않았습니다.
- 브라우저 확인은 계획(한 번, 스크린샷 3~4장)보다 늘었습니다: 1번째 확인에서 `__glide`로 7c에 간 판이 보이지 않아(옛 검증 도우미의 구간 표가 지금 구획과 맞지 않는 것으로 봄) 다시 `?era=1`로 열었고, 고친 뒤 7c 두 장을 다시 찍었습니다. 보고서에 쓴 것은 4장이고, "휴대폰 HUD와 약관 링크"와 "판 닫힘"은 한 장(휴대폰 7c, 판 닫힘)에 함께 담았습니다. 로고가 함께 보이는 휴대폰 HUD는 7a에서 DOM 수치로만 봤습니다.
- 데스크톱에서 `?`에 해당하는 손짓 안내는 없습니다(안내 세 장이 모두 손짓이라). 키 안내 `K`가 그 몫입니다.

## 17d. 붙여 넣은 주소를 확인하는 Worker(`/video`만)와 사이트 연결

### 결정(사용자)

- 영상 목록은 **빌드 때 검색**으로 둡니다. `/feed`도 Cron도 만들지 않습니다.
- Worker는 **붙여 넣은 주소를 확인하는 데만** 씁니다: `GET /video?id=<11자리>`. YouTube 키는 Worker 비밀 변수에만 둡니다.
- 사이트는 Worker가 상태를 확인해 준 영상만 재생합니다.
- **아동용 영상도 허용**합니다(17c의 선택 A). 정책 III.E.4.j가 요구하는 것은 상태를 **조회하는 것**이고 사이트는 추적을 하지 않으므로, 재생 조건은 "아동용 아님"이 아니라 "상태를 알고(true·false) 임베드할 수 있음"입니다.

### 만든 것

**Worker**(`workers/video-check/`, 이름 `dadaikseon-video-check`, 의존성 없음)

| 파일 | 내용 |
| --- | --- |
| `src/index.js` | `handle(request, env, { fetchImpl, now })`와 `export default { fetch }`. `/video`, `/health`, OPTIONS, 그 밖 404, GET 말고 405 |
| `src/logic.js` | 순수 계산: ID 검사, 출처 맞추기(`*.`는 하위 도메인 한 칸), 하루 수 키 `count:YYYY-MM-DD`(UTC), `DAILY_LIMIT` 읽기, 응답 모양(boolean이 아니면 null), API 주소(키 없음) |
| `test/worker.test.mjs` | 15개. KV와 fetch를 메모리 가짜로 바꿔 끝까지 검사(실제 API 호출 없음) |
| `wrangler.jsonc` | `compatibility_date` 2026-11-28, KV `VIDEO_CACHE`의 id는 `REPLACE_WITH_VIDEO_CACHE_KV_NAMESPACE_ID`(배포 때 채움), vars `DAILY_LIMIT` "2000"·`ALLOWED_ORIGINS`. 비밀 값 없음 |
| `package.json` | `"type": "module"`과 `test` 스크립트뿐. 이 폴더를 wrangler의 프로젝트 뿌리로 묶음 |
| `README.md` | 엔드포인트, 배포 순서, 비용·할당량 |
| `.gitignore` | `.wrangler/`, `.dev.vars*` |

`/video?id=`의 흐름: 형식이 틀리면 400 → KV `v:<id>`(7일)에 있으면 그것 → 하루 수가 상한 이상이면 200 `{madeForKids:null, embeddable:null, limited:true}` → `videos.list?part=status`(1단위, `X-Goog-Api-Key` 헤더) → KV에 7일 두고 응답. API 실패·키 없음은 502 null들(보관 안 함), 찾지 못한 영상은 200 `found:false`(KV 1시간, 같은 ID로 할당량을 거듭 쓰지 않게). 상태를 받은 응답만 `Cache-Control: public, max-age=600`. 목록 밖 출처의 브라우저 요청은 API를 부르기 전에 403이고, Origin이 없는 요청(curl)은 하루 상한이 막습니다. KV에는 원자적 증가가 없어 상한은 어림입니다(README에 적음).

**사이트**

- `config/features.ts`: `VIDEO_CHECK_URL = normalizeCheckUrl(process.env.NEXT_PUBLIC_VIDEO_CHECK_URL)`, `FEATURES.pasteUrl = VIDEO_CHECK_URL !== null`. https만, 로컬 확인용 `http://localhost`·`127.0.0.1`만 예외.
- `lib/videoCheck.ts`(새로): 주소 정리, 묻는 주소, 응답 읽기(다른 ID의 답·boolean 아닌 값은 모름), `fetchVideoStatus`(ID만, `credentials: "omit"`, `referrerPolicy: "no-referrer"`, 5초, 실패는 모두 모름).
- `lib/youtubePolicy.ts`: `VideoStatus`, `checkedEmbedAllowed`(embeddable === true이고 `embedAllowed(madeForKids)`), `checkedMadeForKids`. 14e의 `playbackAllowed`·`embedAllowed`는 그대로이고, 붙여 넣은 영상은 `youtubeGate`의 `madeForKidsOf`가 `checkedMadeForKids`를 거쳐 그 판정에 들어갑니다. 판정 자리는 여전히 `lib/youtubePolicy` 하나입니다.
- `components/canvas/youtubeGate.ts`: `registerCheckedVideo`·`checkedStatusOf`(이 방문 동안 메모리에만). 목록 값이 boolean이면 그것, 아니면 확인 결과.
- `components/ui/HudOverlay.tsx`: 16b까지 늘 보이던 `▶ Feed URL`을 **줌인한 TV의 조작 띠, 전원 옆**의 `▶ 영상 주소로 화면 바꾸기`로 옮김(`<button>`이라 키보드로 닿음, `aria-haspopup="dialog"`). 설정이 없으면 그리지 않음.
- `components/ui/UrlInputModal.tsx`: 적용하면 "영상 상태를 확인하는 중…" → 결과를 넣고 → `assignVideo`(결과를 먼저 넣어야 다시 그리는 TV가 읽음). 확인하는 동안 적용 버튼을 막음. 안내 문구를 바꿈.
- `components/ui/YouTubeLegal.tsx`: 붙여 넣은 영상이 재생되지 않으면 "확인할 수 없는 영상이라 YouTube에서 보기 ↗". 목록에서 아동용 여부를 모르는 영상(고정 목록의 null)은 14e 문구 그대로(설정이 없을 때 지금과 같게). 개인정보처리방침 판에 설정이 있을 때만 "붙여 넣은 영상의 ID는 … 영상 확인 서버(Cloudflare Worker)로 보냅니다. 그 밖의 것은 보내지 않습니다."
- 빼 두기: `tsconfig.json`의 `exclude`에 `workers`, `eslint.config.mjs`의 `globalIgnores`에 `workers/**`. `package.json`의 `test`에 `"workers/*/test/*.test.mjs"`.
- 배포 설정: `.github/workflows/rebuild.yml`의 빌드 단계에 `NEXT_PUBLIC_VIDEO_CHECK_URL: ${{ vars.VIDEO_CHECK_URL }}`. `env.example`에 빈 줄.
- 문서: `docs/feed-worker.md`(1단계를 1′ `/video`만으로 바꾸고 사용자 결정), `docs/deploy.md`(환경 변수 표, 새 8절), `README.md`, `PRD.md`, `AGENTS.md`.

### 확인한 것

- `npx tsc --noEmit`, `npx eslint .` 통과. `npm test` **469개 통과**(17c까지 448 + Worker 15 + `lib/videoCheck` 5 + `lib/youtubePolicy` 1). 기존 테스트는 고치지 않았습니다.
- `npm run build` 한 번(설정 없음, 목록은 로컬 캐시 48편, API 호출 없음). 키 문자열이 든 파일 수(`grep -rlF`, 값은 셸 변수로만): `out/` 0, `.next/` 0, `workers/` 0.
- wrangler는 한 번도 돌리지 않았습니다(배포·KV·Worker 만들기 없음).
- 브라우저(ego-browser) 한 번:
  - **설정 없음**(빌드 결과, 3211): 줌인한 TV의 조작 띠가 `⏻ 전원 끄기`·`⛶ Full`·`나가기` 셋뿐이고 붙여 넣기 버튼이 없음, 개인정보처리방침에 Worker 문장이 없음.
  - **설정 있음**(`NEXT_PUBLIC_VIDEO_CHECK_URL=http://localhost:8799`로 `next dev -p 3212`, 빌드를 한 번만 하기 위해 개발 서버. 8799에는 저장소의 Worker `handle`을 Node `http`로 띄우고 KV는 메모리, YouTube API는 가짜): 필드 TV `mon-left`에 줌인하자 조작 띠에 `▶ 영상 주소로 화면 바꾸기`가 전원 옆에 나옴. 임베드 가능 영상(가짜 API가 `embeddable: true`)을 붙여 넣으면 Worker에 GET 한 번(Origin `http://localhost:3212`), 화면이 그 영상이 되고 "확인할 수 없는" 문구가 없음(= 재생 허용 판정). 임베드 불가 영상을 붙여 넣으면 HUD에 "확인할 수 없는 영상이라 YouTube에서 보기 ↗". 개인정보처리방침 판에 Worker 문장이 있음. 브라우저 밖 curl로 CORS(`Access-Control-Allow-Origin`, `Vary: Origin`, `Cache-Control: public, max-age=600`)도 봄. 이 확인용 Worker에만 출처 `http://localhost:3212`를 더했습니다(`wrangler.jsonc`는 3211 그대로).

![설정 없음: 줌인한 TV의 조작 띠에 붙여 넣기 버튼이 없음](../assets/1126-phase-17-d-unset-zoomed.jpg)

### 확인하지 못한 것

- **붙여 넣은 영상의 플레이어(iframe)가 실제로 뜨는 것은 브라우저에서 보지 못했습니다.** 자동화 창에서 카메라 비행(`__grid.flight.active`)이 끝나지 않아 줌인 화면 DOM이 생기지 않았고, 개발 서버 쪽 스크린샷 두 장은 빈 화면이라 버렸습니다(가려진 창의 프레임 스로틀로 봄). 허용 판정은 DOM 문구와 `lib/youtubePolicy.test.ts`의 `playbackAllowed(… checkedMadeForKids(…))`로만 봤습니다.
- 실제 Cloudflare Workers 런타임, 실제 KV, 실제 YouTube 응답(`status.madeForKids`가 늘 오는지)은 배포 전이라 보지 못했습니다. Worker는 Node 26의 `Request`·`Response`로만 돌렸습니다.
- wrangler 4가 이 폴더에서 자동 설정 없이 `deploy`하는지는 돌려 보지 않았습니다(`wrangler.jsonc`에 `main`이 있어 돌 까닭은 없다고 봄).
- Cloudflare 무료 플랜 한도 숫자(README)는 지금 문서로 다시 보지 않았습니다. 배포 전에 확인할 것으로 적었습니다.

### 어긋남과 남은 일

- `docs/deploy.md` 7절의 `videos` 설명이 "`madeForKids`가 true인 영상은 빠지고, false인 영상만 재생"으로 17c(아동용도 재생)와 어긋나 있어 고쳤습니다.
- 작업하는 동안 `config/era.ts`(크레딧 문장 다듬기)가 이 작업과 상관없이 바뀌었습니다(15:01). 손대지 않고 그대로 두었습니다.
- 배포는 사용자 승인 뒤: `workers/video-check/README.md`의 순서(KV 만들기 → id 넣기 → `deploy` → `secret put` → `/health`) 다음, Pages·Actions 변수 `VIDEO_CHECK_URL`에 Worker 주소를 넣고 다시 빌드. 그 뒤 실제 영상으로 붙여 넣기 재생을 한 번 봅니다.
