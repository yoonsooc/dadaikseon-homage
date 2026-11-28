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

## 17e. 7c 버튼 자리, 시기 진행 표시와 스크롤 안내, 출처·레퍼런스 판

사용자 요청 넷: 7c 판의 ▲/▼ 버튼이 캐릭터를 가림, 스크롤이 시기를 바꾼다는 것과 지금 자리가 잘 안 보임, 레퍼런스 칸 추가, 출처·크레딧을 7c 판에서 빼 어느 시기에서든 여는 판으로.

### 1. 7c 켜기·끄기 버튼

- 캐릭터의 화면 자리부터 쟀습니다(`?debug`의 `__grid`로 발과 머리(발 + 1.05m)의 좌우 ±0.25m 네 점을 투영). 추적 카메라는 늘 캐릭터를 겨누므로 캐릭터는 **가로 가운데**에 서고, 데스크톱 기본 시점에서 세로 약 75~96%입니다. 예전 자리(아래 가운데, `--hud-bottom + 1.75rem`)는 이 안이었고, "더 아래 가운데"도 발(96% 안팎)과 겹칩니다. 그래서 아래 가운데 대신 옆 끝으로 뺐습니다.
- **데스크톱**: 오른쪽 아래(진행 표시의 열, `right: max(0.75rem, 안전 영역)`, `bottom: max(1rem, 안전 영역)`). **터치**: 왼쪽 조이스틱 바로 위(`bottom: 안전 영역 + 7.25rem + 8rem × 0.78 + 0.75rem`, `left: max(1rem, …)`). 위 가운데 자리가 비어 터치의 7c 판 위 끝은 `--hud-top + 4.25rem` → `+ 1rem`으로 올렸습니다.
- 44px 칸, `aria-controls`·`aria-expanded`·`aria-label`("질문 보기"·"질문 닫기"), 동작 줄이기(화살표 돌지 않음, 휴대폰 흉내에서 `transition-duration` 0s 확인)는 그대로입니다.

### 2. 시기 진행 표시와 스크롤 안내

- 레일: 지나온 쪽은 강조색 `#67e8f9`의 3px 선, 남은 쪽은 흐린 흰 선. **지금 자리 표식**(강조색 마름모, 흰 테두리)이 `--era-progress`를 따라 눈금 사이에서도 이어서 움직입니다. 지금 시기 글자는 강조색 판에 잉크 글자(굵게), 지나온 눈금의 점은 강조색입니다(`data-passed`). 터치의 가는 레일(16b)도 같은 규칙입니다.
- 스크롤 안내: 데스크톱은 레일 바로 아래 "스크롤 ↓ / 시기 이동"(마우스 휠 그림), 터치는 레일 바로 위 "밀어 올려 / 시기 이동"(위 화살표 그림). 처음 온 방문자에게 보이고, 진행률 0.015(화면 약 4분의 1) 넘게 스크롤하면 숨고 localStorage `grid-system:scroll-hint`(try/catch)에 적고, 스크롤 없이 20초면 다시 보입니다. 불러오기·인트로, 줌인·Full, 미래 전환·탈출, 7c, `#privacy`·`#references` 판 중에는 띄우지 않습니다. 동작 줄이기에서는 그림이 움직이지 않습니다(애니메이션 `none` 확인).
- 순수 로직은 `lib/eraRail.ts`(`railState`, `stepScrollHint`, `SCROLL_HINT`, 저장 읽기·쓰기)이고 테스트는 `lib/eraRail.test.ts` 6개입니다.
- 안내는 `.era-progress` 안이라 `PLAYER_GUARD`가 함께 숨기지만, 보일 때 `visibility: visible`이 부모의 숨김을 이깁니다. 그래서 `html[data-yt-player="on"] .era-hint`, `[data-yt-clear] .era-hint`를 따로 숨겼습니다(브라우저에서 `data-yt-player="on"`일 때 `hidden` 확인). 개인정보처리방침의 "localStorage에 남기는 것" 목록에 이 값을 더했습니다.

### 3. 출처·레퍼런스 판

- `#references`(새 주소 없음, `components/ui/ReferencesPanel`). 개인정보처리방침 판과 같은 길이고, HUD 링크 줄이 "개인정보처리방침 · YouTube 약관 · 출처·레퍼런스"가 됐습니다. 7c 판 끝에 "출처·레퍼런스 보기" 링크가 있습니다. Esc·닫기로 닫고 연 링크로 포커스가 돌아갑니다. 떠 있는 동안 YouTube 플레이어는 내립니다(`usePlayerCover`). 이 해시와 같은 id의 요소는 두지 않았습니다(브라우저가 그 자리로 스크롤하면 시기가 바뀜. 판의 id는 `refs-panel`).
- 글은 `app/page.tsx`의 정적 HTML입니다(`hidden` 섹션, `out/index.html`에 크레딧 글과 썸네일 주소가 들어 있음 확인). JS가 없으면 `<noscript>` 스타일이 문서 끝에 펼칩니다.
- 7c 판에는 질문과 원문만 남았습니다. 판 크기(17c)는 그대로이고, 넓은 화면의 두 열 대신 가운데 48rem 한 열입니다.
- 레퍼런스 값은 `config/references.ts`. 소개 글은 아래와 같고, 사실은 주어진 링크(2026-11-28)와 「다다익선 오마주 시나리오」에서 확인한 것만 썼습니다.
  - **Grid System** (Tsukasa · YouTube 영상): "걸어 다니는 이 3D 세계의 시각과 격자(그리드) 구성에 영감을 준 영상입니다. YouTube의 영상 제목은 「[Electronic] Grid System - DJMAX OST」, 올린 채널은 DJMAX Music Cafe입니다. 작곡가 이름(Tsukasa)은 영상의 공개 정보로는 확인하지 못했습니다." 썸네일(`hqdefault.jpg`, 480×360)은 고치지 않고 i.ytimg.com에서 바로 받아 영상 링크로 쓰고, 공식 YouTube 로고와 "YouTube 영상" 표기를 붙였습니다. 저장소에 복사하지 않았습니다.
  - **백남준, 〈다다익선〉(1988)** (국립현대미술관 소장품): "이 사이트가 바치는 원작입니다. 국립현대미술관 소장품 자료에 따르면 모니터 1,003대와 철 구조물로 된 영상 설치(4채널 영상, 컬러, 사운드)입니다. 이 사이트는 비공식 오마주이고, 탑과 홀은 공개 자료의 글을 읽고 다시 만든 것입니다." 그림은 이 사이트의 1988 장면(`?era=0.07`, 시점을 올려 HUD를 숨기고 찍음)을 960×600 JPEG로 줄인 `public/references/tower-1988.jpg`(109,863바이트)이고, "직접 만든 3D 렌더, 오마주. 원작 사진이 아닙니다"라고 적었습니다. MMCA의 그림·로고는 쓰지 않았습니다.
  - **디지몬 어드벤처 02: 디아블로몬의 역습** (도에이 애니메이션 · 극장판(2001년 3월 3일 개봉)): "스스로 복제하는 프로그램이 네트워크를 뒤덮는다는 발상만 7b 노이즈의 참고로 삼았습니다. 봇의 생김새·이름·색은 이 작품과 관계없이 새로 만들었습니다." 그림 없음.

### 4. 확인한 것

검사: `tsc`·`eslint` 통과, 테스트 469 → **475**(전부 통과). 빌드 뒤 `out/`·`.next/`·목록 캐시에서 키 문자열이 든 파일 **0개**(값은 셸 변수로만 읽음). `out/`에 `references/tower-1988.jpg`가 새로 들어갑니다.

브라우저(ego-browser, 이 프로필은 80% 확대라 데스크톱 1280×800 흉내의 페이지가 1600×1000 CSS px):

| 항목 | 결과 |
| --- | --- |
| 데스크톱 7c 버튼 | 1544~1588 × 940~984(44×44). 캐릭터 상자: 시점 0.15에서 750~850 × 748~956, 0.6·1.05(가장 내려다봄)·−0.17에서도 가로 747~853 안. **겹침 없음**(네 시점 모두). 판(224~1376 × 129~775)·HUD와 겹침 0. WebGPU·WebGL2(`?renderer=webgl`) 같은 자리, 오류 0 |
| 휴대폰 7c 버튼(390×844, 동작 줄이기) | 입력 배율을 먼저 잼: (200, 300)을 보내 (160, 240)을 받음(0.8). 그만큼 나눈 좌표로 탭해 닫힘("질문 보기") 확인. 버튼 16~60 × 556~600, 캐릭터 171~219 × 481~634(네 시점), **겹침 없음**. 판 4~294 × 124~532(아래 24px), 조이스틱 위 끝 612(12px), HUD 겹침 0 |
| 데스크톱 레일·안내 | 처음 접속(인자 없음)에서 안내 보임("스크롤 ↓ 시기 이동", 애니메이션 `era-hint-bob`), 300px 스크롤 뒤 숨고 저장값 `learned`. `?era=0.33`에서 스크롤 없이 21초 뒤 다시 보임. 안내 1500~1588 × 688~759, 레일 아래, 자막·HUD와 겹침 0. 지금 시기 2018, 지나온 눈금 3개. 조금씩 스크롤하면 표식 top이 511.6 → 516.4로 이어서 움직임 |
| 휴대폰 레일·안내 | 처음 접속에서 보임("밀어 올려 시기 이동", 동작 줄이기라 애니메이션 `none`), 22초 뒤에도 보임. 안내 310~382 × 261~331(레일 341 위), 겹침 0, 가로 스크롤 없음. 링크 줄 "개인정보처리방침 · YouTube 약관 · 출처·레퍼런스"는 한 줄(18~322), `--hud-top` 108px 그대로 |
| 출처·레퍼런스 판 | HUD 링크를 눌러 열림, 포커스가 닫기 버튼으로, 진행률(0.36)·스크롤 위치 그대로. 그림 네 장 모두 읽힘(썸네일 480, 우리 렌더 960, 로고 둘). Esc로 닫힘, 해시 지워짐, 포커스가 링크로 돌아옴 |

그림:

![데스크톱: 레일의 지금 자리 표식과 스크롤 안내](../assets/1126-phase-17-e-desktop-rail-hint.jpg)
![휴대폰: 가는 레일 위의 스크롤 안내](../assets/1126-phase-17-e-phone-rail-hint.jpg)
![데스크톱 7c: 오른쪽 아래 버튼과 캐릭터](../assets/1126-phase-17-e-desktop-7c-toggle.jpg)
![휴대폰 7c: 조이스틱 위 버튼과 캐릭터](../assets/1126-phase-17-e-phone-7c-toggle.jpg)
![출처·레퍼런스 판](../assets/1126-phase-17-e-desktop-references.jpg)

### 5. 예산에서 벗어난 것

- **빌드 두 번**: 첫 빌드 뒤 브라우저에서 (1) 레퍼런스 그림으로 찍은 첫 장이 `?era=0`(점등 전)이라 탑이 어둡고, 숨김 스타일을 안내(`visibility: visible`)가 뚫고 나와 그림에 찍혔고, (2) 같은 까닭으로 안내가 플레이어 숨김을 이길 수 있음을 찾았습니다. CSS 숨김을 더하고 그림을 `?era=0.07`에서 다시 찍어 `public/`에 넣은 뒤 다시 빌드했습니다.
- **브라우저 실행 다섯 번**(한 TaskSpace `p17e`, 끝날 때마다 `finish({ keep: [] })`): 본 확인 1, 안내 다시 보임 확인 1(첫 실행에서 `?era=` 점프 때문에 처음 보임을 못 봄, 아래), 그림 다시 찍기 2(`?era=1`을 진행률 1로 읽어 한 번 더), 다시 빌드한 결과의 판 그림과 숨김 확인 1. 보고서 그림은 다섯 장입니다.
- 두 번째 빌드 뒤 개인정보처리방침의 localStorage 목록 문장(스크롤 안내)을 더했습니다. 글 한 줄이라 다시 빌드하지 않았으므로 지금 `out/`에는 이 문장이 없습니다. 다음 빌드에 들어갑니다.

### 6. 못 한 것과 약한 곳

- **`?era=`와 장면 뒤 정착은 스크롤로 셉니다.** 잠금이 풀린 직후의 자리 옮김을 안내가 "스크롤했다"로 보고 저장값을 적습니다. 실제 첫 방문(인자 없음)은 맞게 보였고(위 표), 장면 뒤 정착은 사용자가 이미 스크롤해 거기 간 것이라 실제 영향은 없다고 봤습니다. 검증할 때는 인자 없이 열거나 20초를 기다립니다.
- 작곡가 이름 Tsukasa는 YouTube 공개 정보(oEmbed: 제목·채널)로 확인하지 못해 그렇다고 글에 적었습니다. 영상이 "격자 구성의 영감"이라는 것은 사용자 진술입니다.
- 실제 휴대폰, iOS Safari, 스크린 리더로는 보지 않았습니다. 판의 포커스 돌려주기는 Chromium의 링크 클릭(링크가 포커스를 받음)에서만 봤고, 클릭해도 링크가 포커스를 받지 않는 Safari에서는 돌려줄 곳이 없어 그냥 닫힙니다.
- 아주 좁은 데스크톱 창(가로 약 40rem 아래)에서 레일 아래 안내와 아래 가운데 자막이 가까워지는지는 재지 않았습니다.
- 휴대폰 7c 판 위 끝을 1rem로 올린 뒤의 판 그림은 숫자로만 봤습니다(겹침 0).

### 7. 어긋남

- 작업 중에 이 작업과 상관없는 변경이 저장소에 생겼습니다: `UPDATE-1119.md` 삭제, `docs/model-use-cases.md` 수정, `docs/PIVOT-1119.md` 추가. 시작할 때(`4e886f9`)는 깨끗했고, 손대지 않았습니다.

## 17f. GUIDE는 가리키기만, 어둠 속 캐릭터의 빛, 떨어질 때 그림자

요청 세 가지: (1) "NPC가 느리고 동작이 어색해서 따라가기 힘듦. NPC는 위치를 알려주기만." (2) "불이 완전 꺼진 상태에서는 사용자 몸이 빛이 나면서 시야를 밝혀야 함." (3) "높은 곳에서 떨어질 때 그림자가 뒤늦게 따라옴."

### 1. GUIDE는 앞장서지 않고 차단기를 가리킴

- **앞장서기를 뺌.** Phase 15b의 `leadRoute`·`routeLengths`·`routeAt`·`routeProject`·`leadStep`과 `GUIDE_LEAD`, 대사의 `lead` 표시, 스토어의 `guideLead`·`setGuideLead`, `Npc.tsx`의 앞장서는 갈래를 지웠습니다. 이 함수들은 `Npc.tsx`와 그 테스트만 썼으므로 남기지 않았습니다. 테스트 다섯 개(길의 모양·탑 겉면 여유·어디서 시작해도 뚫지 않음·길 위 자리 찾기·앞서 걷고 기다리기)를 일부러 지웠고, 대신 아래 새 테스트를 넣었습니다.
- **가리키는 줄**(`config/guide`의 `point: true`): 깬 뒤의 둘째 줄("이 신호들은 저 꼭대기 안테나에서 와요.")과 마지막 줄, 안테나 앞의 두 줄. 마지막 줄은 "차단기까지 안내할게요. 따라오세요." → **"저 꼭대기, 안테나 밑 차단기예요."**로 바꿨습니다(존댓말 초안, 사용자가 다듬을 글). 가리키는 줄의 손짓은 모두 `Point`입니다(테스트가 지킴).
- **GUIDE의 동작**(`Npc.tsx`): 가리키는 줄의 말풍선이 떠 있는 동안은 7b의 따라 서기(`guideSpot`)를 멈추고 그 자리에 서서 차단기(CutBox, `Player.tsx`의 새 `CUT_TARGET`) 쪽으로 몸을 돌립니다(말할 때 캐릭터를 마주 보는 규칙보다 먼저). 말풍선이 걷히면 13c의 자리(캐릭터와 첫 계단 어귀 사이)로 돌아갑니다. 탈출 결말에서 사람들과 걸어 나오는 GUIDE와 옆걸음·부딪힘은 그대로입니다.
- **차단기 표시**(`components/canvas/GuideMarker.tsx`, 값 `GUIDE_MARK`): 가리키는 줄을 들은 때(스토어 `guidePoint`)부터 끊기 전까지 켜집니다. 띄울지는 `lib/guide`의 `markerShown`(가리킴 ∧ 7b 이후 미래 세계 ∧ 깬 화면 있음 ∧ 탈출 전 ∧ 탑이 서 있음)이고, 7b 앞으로 되감아 깬 화면이 없어지거나 탈출이 시작되면 `guidePoint`를 지워 다시 깨도 GUIDE가 다시 가리킬 때까지 꺼져 있습니다.
  - 빛기둥: 차단기에서 위로 40m, 반지름 0.09m의 열린 원기둥 하나와 꼭대기 턱의 고리 하나(내장 `meshBasicMaterial`, 더하기 섞기, 안개·톤 매핑 끔). 밝기는 `beamLevel`: 0.55 ± 0.25의 0.8Hz 사인(3Hz 위로는 묶음), 동작 줄이기에서는 0.55 그대로. 두 메시는 처음부터 보이게(불투명도 0) 두어 셰이더가 불러오기 뒤에서 만들어집니다. 드로 콜 +2(늘 그림, 꺼져 있을 때는 0을 더함).
  - 화면 끝 화살표(`components/ui/GuideArrow.tsx`, HUD DOM): `GuideMarker`가 매 프레임 차단기를 투영해 `guideSignals`에 자리·각·거리를 쓰고(`lib/guide`의 `edgeArrow`: 카메라 뒤면 방향을 뒤집고 늘 화면 밖으로 봄, 가장자리 44px 안쪽), 화살표는 React 상태 없이 DOM만 고칩니다. 거리는 m 단위로 반올림이 바뀔 때만 글을 씁니다. 줌인 중에는 띄우지 않고 YouTube 플레이어가 떠 있으면 CSS가 숨깁니다. 깜빡이지 않습니다.

![GUIDE가 가리킨 뒤: 안테나 위의 빛기둥(WebGPU)](../assets/1126-phase-17-f-point-beam.jpg)
![차단기가 화면 밖일 때 위쪽의 화살표와 "42 m", 오른쪽 아래 GUIDE의 말풍선(WebGL2)](../assets/1126-phase-17-f-arrow.jpg)

### 2. 어둠 속 캐릭터의 빛

- **세기**(`lib/glow`): `lightLevel` = SceneRoot가 하늘빛·키 라이트에 거는 식과 같은 (하늘빛 + 키 라이트) × `eraLight.factor`를 새벽(`eraLight.dawn`)이면 `ESCAPE.dawn`의 세기로 섞은 합 ÷ 낮의 합 3.5. 낮 7a 약 0.97, 밤 7a 0.61, 7c 0.06~0.10입니다. `glowTarget`은 0.12 이하에서 1, 0.3 이상에서 0(그 사이 smoothstep), `stepGlow`는 1/s 2.2의 빠르기로 다가가 튀지 않습니다. SceneRoot의 조명이 이 몫을 `eraLight.level`에 쓰고 `Player`가 읽습니다(한 프레임 늦을 수 있으나 부드럽게 섞으므로 보이지 않음).
- **그리기**(`Player.tsx`, 값 `PLAYER_GLOW`): 머리 위 1.15m·앞 0.25m의 `PointLight`(#ffe6c7, 세기 3.2, 거리 7m, decay 1.3, 그림자 없음)와 스키닝 몸 재질의 emissive(같은 색, 0.32까지, `PlayerFigure`의 새 `onMaterials`). 빛은 **처음부터 붙여 두고 세기만 0 ↔ 3.2**로 바꿉니다. 두 렌더러 모두 조명의 수가 셰이더를 가르므로, 늦게 붙이면 그 순간 장면의 재질이 모두 다시 컴파일되어 멈춥니다. 원작 홀 시기의 어두운 홀(프롤로그 등)에서는 켜지 않습니다(미래 세계만, 결정). 줌인 중에도 끕니다.
- 장면의 모든 `MeshStandardMaterial`에 점 조명 하나만큼의 조각 셰이더 비용이 늘었습니다. 성능은 재지 않았습니다(아래).

![7c: 꺼진 조명 속에서 빛나는 캐릭터와 발밑의 밝아진 바닥(WebGPU)](../assets/1126-phase-17-f-7c-glow.jpg)

### 3. 떨어질 때 그림자

- **원인**: `Player.tsx`가 그림자를 `footing`(땅에 닿아 있던 마지막 높이)에 두었습니다. 턱에서 걸어 나가거나 뛰어내리면 내려앉을 때까지 `footing`이 그대로라, 그림자가 떠나온 턱 높이의 허공에 떠 있다가 착지하는 프레임에 아래로 뛰었습니다. 크기만 높이에 따라 줄었습니다.
- **고침**(`lib/shadow`): `groundBelow`가 매 프레임 캐릭터 바로 아래의 가장 높은 설 면을 구합니다. 캐릭터 이동(`lib/character`의 `stepCharacter`)과 같은 규칙(윗면이 발 + 0.02m 아래인 충돌체 중 몸 발자국(반지름 0.24m)과 겹치는 것, 걷는 영역의 해석식 바닥)이고, 충돌체는 `activeWorld.colliders`라 받침의 단·탑의 턱·디딤돌·쓰러진 TV·무너진 더미가 그대로 들어옵니다. `shadowBlob`은 떠 있는 높이 h로 크기 1/(1 + 0.9h)(0.3 아래로는 안 줄임), 짙기 0.32 × (1 − h/7)입니다(`SHADOW_BLOB`).

![탑 셋째 단에서 떨어지는 중(WebGPU). 그림자는 아래 단 윗면(6.36m)에 크기 0.7·짙기 0.30](../assets/1126-phase-17-f-shadow-fall.jpg)

### 4. 확인한 것

- `npx tsc --noEmit`, `npx eslint .` 통과. `npm test` **480개 통과**(475 − 앞장서기 5 + 새 10: `lib/guide.test.ts` 3, `lib/glow.test.ts` 3, `lib/shadow.test.ts` 4).
- `npm run build` 한 번. 키 문자열을 담은 파일 수: `out/` 0, `.next/` 0, 목록 캐시 0(값은 셸 변수로만 읽음).
- 브라우저 한 번(ego-browser, TaskSpace `p17f`, `finish({ keep: [] })`), 1280×800, 그림 네 장. 콘솔 오류 0(두 렌더러).

| 확인 | 결과 |
| --- | --- |
| 가리키기(`?era=0.8`, 깬 것으로 두고 깬 뒤 마지막 줄) | WebGPU·WebGL2 모두 말풍선 "저 꼭대기, 안테나 밑 차단기예요.", `guidePoint` 켜짐. 말하는 동안 캐릭터를 2.5m 옮겨도 GUIDE 자리 변화 **0m** |
| 빛기둥·화살표 | 차단기가 화면 안이면 화살표 숨김, 시점을 135° 돌리면 화면 위 끝(1058, 44)에 "42 m"(두 렌더러 같은 값). `broke`를 끄면(7b 앞 되감기와 같음) `guidePoint`·표시 모두 꺼짐 |
| 어둠 속 빛 | 7c(`?era=0.97`): 밝기 몫 0.097, 빛 세기 3.005(0.3초) → 3.2(2.8초), 부드럽게 오름. 7a 밤(`?time=night`): 몫 0.614, 세기 0 |
| 탑 단에서 떨어짐 | 둘째 단(윗면 6.35m) 밖으로: 첫 프레임부터 그림자가 아래 단 윗면(3.56m)에 있고 몸이 내려오며 크기 0.30 → 1.00, 짙기 0.19 → 0.32 |
| 받침에서 떨어짐 | 받침 맨 위 단(0.25m) 밖으로: 첫 프레임부터 땅(0.012m), 크기 0.82 → 1 |

### 5. 확인하지 못한 것과 약한 곳

- **GUIDE가 실제로 차단기 쪽을 보고 손을 드는지**는 그림으로 확인하지 못했습니다. 빛기둥 그림은 올려다본 시점이라 GUIDE가 화면 밖이고, 화살표 그림의 GUIDE는 작게 보입니다. 몸의 방위 값도 재지 않았습니다(목표 각은 코드에서 `atan2(차단기 − GUIDE)`).
- **안테나 앞 대사**(`antenna` 묶음)는 이제 거의 들을 수 없습니다. GUIDE가 땅(첫 계단 어귀)에 남으므로 꼭대기의 캐릭터가 C 범위(2.6m) 안에 GUIDE를 둘 수 없습니다. 묶음은 지우지 않고 `point`만 붙였습니다. 사용자가 대사를 다듬을 때 정할 일입니다.
- 떨어지는 그림자 그림은 캡션 판과 탑에 가려 그림자가 잘 보이지 않습니다. 예산(브라우저 한 번) 때문에 다시 찍지 않았고, 값은 위 표의 프레임별 숫자로 확인했습니다.
- 점 조명 하나가 늘어난 비용(프레임 시간)과 빛기둥의 드로 콜 +2는 재지 않았습니다. 이 기기의 창은 가려지면 프레임이 느려져 숫자가 무효라 이번에는 재지 않았습니다.
- 동작 줄이기 설정에서 빛기둥이 멈추는지는 테스트(`beamLevel`)로만 봤고, 브라우저로는 보지 않았습니다. 휴대폰 크기에서 화살표가 HUD 머리말·레일과 겹치는지도 보지 않았습니다.
- 탈출의 새벽에 빛이 사라지는 것은 테스트로만 봤습니다(브라우저로 끝까지 돌리지 않음).

### 6. 어긋남과 결정

- AGENTS.md는 "새 HUD 항목을 더하면 `lib/touchHud`의 `hudPlacement`에 자리를 정함"이라고 하지만, 화면 끝 화살표는 띠(`bar`)·키보드 자리가 아니라 장면을 따라 움직이는 표시라 넣지 않았습니다. `PLAYER_GUARD`에도 넣지 않았습니다(뿌리가 크기 0이라 그 겹침 재기에 걸리지 않음). YouTube 플레이어가 떠 있을 때는 `globals.css`가 숨깁니다.
- `docs/guide-lines-draft.md`(대사 초안)에는 아직 "따라오세요. → 앞장서서 안내"가 있습니다. 사용자의 초안이라 고치지 않았습니다.
- 작업 전 남아 있던 17e의 변경과 사용자의 변경(README, `docs/PIVOT-1119.md`, `docs/model-use-cases.md` 등)은 손대지 않았습니다.

## 17g. 제출 전 권리 정리: 캡처 모드, 홍보 자료, 검색어, 제출 글

2026-11-28. 해커톤 규칙(직접 만든 것·권리가 있는 것만 제출, 라이선스 확인과 외부 자료 표기, 운영진이 이름·링크·스크린숏·영상을 홍보에 씀, 책임은 출품자)에 맞추려고 한 정리입니다.

### 1. 캡처 모드 `?youtube=off`

- 판정은 순수 함수 `lib/youtubePolicy`의 `youtubeCaptureOff(search)`(값 `off`·`0`·`false`·`no`)와 `youtubeVisible({ captureOff, fresh, effects })`(캡처 모드가 아니고, 목록이 30일 안이고, `mayShowThumbnail`일 때만 true)입니다. 테스트 2개를 더했습니다(480 → 482).
- `components/canvas/youtubeGate`의 `selectThumbnailsShown`이 `youtubeVisible`을 쓰므로, 14e의 대체 길 그대로 탑·하늘·필드 TV·DOM 화면이 `substituteTile`의 gradient 판으로 바뀌고 `playbackAllowed`도 false라 줌인 재생도 없습니다. 주소 인자는 `youtubeOff()`가 클라이언트에서 처음 물을 때 한 번 읽고(서버 HTML은 false), React 쪽은 `useYouTubeOff()`(`useSyncExternalStore`, 서버 값 false)입니다.
- 꺼지는 것: HUD의 YouTube 로고(이미 `selectThumbnailsShown`을 따름), 줌인 띠, 첫 방문 고지(`YouTubeNotice`), HUD 링크 줄의 "YouTube 약관". 남는 것: 개인정보처리방침과 출처·레퍼런스 링크.
- 출처 판(정적 HTML)의 YouTube 썸네일과 로고는 `components/ui/YouTubeLegal`의 `YouTubeContent`(캡처 모드면 fallback)로 감쌌습니다. 썸네일 자리에는 우리 그림(CSS gradient 판 `.refs-capture-tile`)과 "캡처 모드" 글을 둡니다. 레퍼런스 칸의 그림 부분은 `app/page.tsx`의 `ReferenceFigure`로 뺐습니다.
- 확인(브라우저, WebGPU 1600×1000): 1988·미래·7c·출처 판·휴대폰·WebGL2 모두 `.yt-mark` 0, 로고 그림 0, `i.ytimg.com` 그림 0, iframe 0, 고지 0, HUD 링크는 "개인정보처리방침 · 출처·레퍼런스", 리소스 목록의 ytimg 요청 0. 캡처 모드가 아닌 `?era=0.66`에서는 로고 1, YouTube 약관 링크 있음, ytimg 요청 51로 그대로였습니다. 콘솔 오류 0.

### 2. 홍보 자료 `docs/press/`

| 파일 | 크기 |
| --- | --- |
| `01-1988-hall.jpg` | 169KB |
| `02-restoration.jpg` | 323KB |
| `03-future-transition.jpg` | 134KB |
| `04-future-tower.jpg` | 245KB |
| `05-noise.jpg` | 280KB |
| `06-escape-dawn.jpg` | 141KB |
| `07-question.jpg` | 205KB |
| `08-phone.jpg` | 207KB |
| `scroll-eras.mp4` | 12.9MB, 1280×800, 35.8초, H.264 |

- 모두 `?youtube=off&intro=off`로 찍었고, 안내 줄·키 안내·상태·게이지는 촬영 스크립트가 넣은 CSS로만 숨겼습니다(앱은 그대로). 설명과 다시 만드는 법은 `docs/press/README.md`.
- **영상은 CDP `Page.startScreencast`가 아닙니다.** ego-browser의 `page.events()`가 이벤트 구독이 아니라 이미 쌓인 이벤트 배열을 돌려줘 화면 프레임을 받을 길이 없었고, `Page.captureScreenshot` 되풀이는 2초에 한 장꼴이었습니다(93초에 46장). 그래서 페이지 안의 `canvas.captureStream(30)` + MediaRecorder(VP9)로 3D 캔버스만 녹화하고(약 60초) ffmpeg로 0.6배 길이·H.264로 줄였습니다. 자막·HUD 글자는 영상에 없습니다.
- 브라우저 패스는 계획한 한 번이 아니라 **세 번**이었습니다. 첫 패스에서 차단기 끊기가 걸리지 않았고(누른 시간 0.9초, 지금 끊기는 1.5초) 영상 프레임이 모자랐기 때문입니다. 둘째 패스는 영상, 셋째 패스는 `?era=0.8`에서 탈출·7c 두 장만 찍었습니다. 빌드는 한 번입니다.
- 이 머신의 ego-browser는 1600×1000 흉내에서도 레이아웃 좌표가 0.8배 크게 나옵니다(`getBoundingClientRect`가 2000 폭 기준). 레일 잘라 찍기의 `clip`이 빗나가 빈 그림이 나와, 전체 사진에서 잘랐습니다.

### 3. 검색어 '정치 뉴스' → '쇼츠 자동 생성'

- `config/trends.ts`의 `TRENDS.search.queries` 세 번째 값. 이 값을 적은 곳(`config/era.ts` 크레딧, `lib/videoFeed.ts` 주석, `lib/searchFeed.test.ts`의 표시 이름 기대값, README, PRD, `docs/deploy.md`, `docs/feed-worker.md`)을 함께 바꿨습니다. 개인정보처리방침 판은 목록의 `label`을 그대로 적으므로 코드 변경은 없습니다. `docs/feed-worker.md`의 17b 기록 문단은 기록이라 그대로 두고 한 줄을 덧붙였습니다. AGENTS.md·`docs/deploy.md`의 "정치색 꼬리표를 달지 않음"은 규칙이라 그대로입니다.
- 빌드(검색어 목록이 바뀌어 12시간 캐시를 쓰지 않고 새로 받음): 'AI generated video' 50편, 'AI 영상' 47편, **'쇼츠 자동 생성' 50편**(모두 strict, 임베드 가능·공개, 아동용 0편), 탑에 16편씩 48편. 고정 영상 14편의 아동용 여부 확인 14편.

### 4. 제출 글 `docs/submission.md`

제목, 한 줄·짧은 소개, 주소, 체험 방법, 기술 요약, 외부 자료와 라이선스 표, AI 모델 목록, 레퍼런스, 홍보에 `docs/press/`를 써 달라는 부탁. 확인하지 못한 것은 표에 그렇게 적었습니다: Blender 오픈 무비 12편의 작품별 CC BY 버전(Blender Studio 사이트가 자동 확인을 403으로 막음), `@react-three/rapier`(`package.json`에 license 칸 없음), `public/basis/`의 Basis Universal 전사기(파일에 라이선스 머리글 없음). 글꼴 두 가지는 google/fonts 저장소의 `OFL.txt`에서 OFL 1.1을 확인했습니다.

### 5. 출처·레퍼런스 판(사용자 추가 요청)

- 방문자용 글에서 내부 이름을 뺐습니다: 디지몬 칸의 "7b 노이즈" → "노이즈 장면", 크레딧의 "(Phase 14b)" 삭제. 판의 글에 `7b`·`7c`·`Phase N`이 없는지 브라우저에서 확인(0건).
- 디지몬 칸: 봇 무리의 발상과 미래(2026) 세계의 배경 두 곳의 참고라고 적고, 봇의 생김새·이름·색은 관계없이 새로 만들었으며 그 작품의 그림은 쓰지 않았다고 적었습니다. 그림은 여전히 없습니다.
- 묶음 제목(레퍼런스·출처·YouTube·만든 것과 쓴 것·AI 모델 사용)은 데스크톱 1.2rem(19.2px, 칸 제목 h4 15.2px), 휴대폰 1.08rem이고 위 여백과 밑줄을 줬습니다. 판 제목(h2)은 1.35rem.
- 판 맨 아래에 "AI 모델 사용"(값 `config/references.ts`의 `AI_MODELS`, 모델마다 한 줄, 사용량 숫자 없음)을 더했습니다. 같은 목록을 `docs/submission.md`에도 적었습니다.

![출처·레퍼런스 판의 묶음 제목과 AI 모델 사용](../assets/1126-phase-17-g-references.jpg)

### 6. 시기 표시의 지금 자리 표식(사용자 추가 요청)

- 민트 마름모를 막대 왼쪽에서 막대를 가리키는 빨간 삼각 화살표(`#ff3b30`, 테두리로 그린 삼각형, 짙은 `drop-shadow` 두 겹)로 바꿨습니다. 자리는 그대로 `--era-progress`를 따라 이어서 움직입니다. 데스크톱·터치가 같은 규칙이라 둘 다 바뀌었습니다(휴대폰에서 화살표 12×14px, 색 rgb(255, 59, 48) 확인). 지나온 쪽 강조색과 지금 시기 글자 판은 그대로 두었습니다. 화살표에는 전환(transition)이 없어 동작 줄이기에서 달라질 것이 없습니다.

![빨간 화살표 표식(복원 구간, 데스크톱)](../assets/1126-phase-17-g-rail.jpg)

### 7. 문서 정리와 Actions

- 요청서 위치: AGENTS.md 문서 표의 `UPDATE-<MMDD>.md` → `docs/PIVOT-<MMDD>.md`(고치지 않는 규칙 그대로). PRD의 요청서 링크도 `docs/PIVOT-1119.md`로 고쳤습니다. 이 폴더와 상위 폴더의 `CLAUDE.md`에는 `UPDATE-`를 가리키는 곳이 없었습니다. `docs/PIVOT-1119.md`는 손대지 않았습니다.
- AGENTS.md: 주소 인자 규칙에 캡처 모드, 문서 표에 `docs/press/`·`docs/submission.md`, 출처 판 규칙에 "방문자용 글에 내부 이름을 쓰지 않음"과 `AI_MODELS`. README에 캡처 모드 한 줄, PRD에 캡처 모드·출처 판 두 줄과 화살표 표식.
- `.github/workflows/rebuild.yml`: `actions/checkout@v4` → `@v5`, `actions/setup-node@v4` → `@v5`. 다른 변경은 없습니다. 실제 Actions 실행으로는 확인하지 않았습니다.

### 8. 검사

- `npx tsc --noEmit`, `npx eslint .` 통과, `npm test` 482개 통과, `npm run build` 한 번.
- 키 문자열이 든 파일 수(값은 셸 변수로만 읽음): `out/` 0, `.next/` 0, `node_modules/.cache/grid-video-feed.json` 0, `docs/press/` 0.

### 9. 확인하지 못한 것과 남은 일

- 캡처 모드는 아직 배포되지 않았습니다. 제출 글의 `https://dadaikseon-homage.pages.dev/?youtube=off` 안내는 다음 배포부터 맞습니다.
- 위 4절의 라이선스 세 가지.
- 영상에는 자막·HUD가 없습니다(캔버스만 녹화). DOM까지 담으려면 화면 녹화가 따로 필요합니다.
- 1988 사진은 기본 카메라 그대로라 탑 아래쪽만 보입니다. 더 넓은 구도가 필요하면 다시 찍어야 합니다.

## 17h. 무너진 뒤 떠 있는 블록, 꺼진 화면의 Overload, 「사용자」로 이름 바꾸기, 7c 판 최소화, 출처 판 간격

### 1. 탑이 무너진 뒤 공중에 떠 있던 블록

- **잰 원인**(고치기 전 빌드, 첫 단 턱(r 8.3m, 높이 3.55m)에 서서 7b를 9초에 걸쳐 지나간 뒤 `escape.start`): 탈출이 끝난 뒤(E 18.4) 떠 있던 것은 모두 **스팸 블록, mode 2**(몸으로 떨어져 쉰 뒤 고정 자세)였습니다. 블록 3·16·39·41은 y ≈ 12.0(9번째 단 턱 11.95, r 5.1~6.4m)으로 아래 받침보다 9.2~9.5m, 블록 31은 y 3.49(맨 아래 단 턱, r 7.96m)로 1.5m 떠 있었습니다. 블록은 캐릭터 둘레에 `restY + dropHeight(12m)`에서 떨어지므로 탑 가까이에서는 단의 턱에 쉬고, 그 자세가 `phys.pose`에 남아 단 충돌체가 꺼진 뒤에도 그대로 그려졌습니다(고정 충돌체도 그 높이에 남음). 넘친 TV는 이 경로에서 몸으로 떨어진 것이 없어(낙하 구간 앞에서 멈춤) 떠 있는 것을 재지 못했지만 같은 길(mode 2 자세)이라 함께 고쳤습니다. 계산식 더미 조각은 순수 테스트에서 떠 있는 것이 없었습니다(브라우저의 7개는 조각 가운데 점 아래만 보는 어림의 착오로, 같은 칸의 이웃 조각 위에 얹힌 것).
- **고침**: `lib/escape`에 `perchDrops`(축에서 맨 아래 단 반지름 + 0.6m 안이고 밑면이 그 자리의 주저앉은 판 `plateHeightAt`보다 0.05m 넘게 높은 것만, 밑면이 낮은 차례로 바로 아래 판 위에, 같은 칸 `ESCAPE.cell`이면 앞의 것 위에 쌓음), `perchFall(from, to, E)`(무너지는 순간 `towerDownAt`부터 자유 낙하해 `to`에서 멈춤), `verticalHalf`(기운 상자의 세로 반 높이). `Noise`의 블록·넘친 TV는 탈출이 시작된 첫 프레임의 자세에서 한 번 구해 두고 E만으로 그립니다(되감기로 idle이면 비움). 몸으로 아직 움직이는 블록(mode 1)은 물리가 받치므로 뺍니다. 넘친 TV의 걷기 충돌체는 떨어진 높이를 따르고, `NoisePhysics`는 무너지는 순간 그 블록들의 고정 충돌체를 내려앉을 높이로 옮깁니다(더미의 몸이 빈 공중에 얹히지 않게).
- **테스트**(`lib/escape.test.ts`): 단마다 턱 위의 블록·그 위의 블록·턱의 넘친 TV와 땅의 블록 더미·받침 위의 TV를 넣고, 무너짐이 끝난 뒤 어느 것도 바로 아래 받침(판·땅·같은 칸의 아래 물체)보다 0.06m 넘게 떠 있지 않고, 아래로만 움직이며, 땅·받침 위의 것은 그대로인지 봅니다. 더미 조각 913개의 쉬는 자세도 같은 조건으로 봅니다.
- **브라우저(고친 뒤)**: 같은 경로에서 얹혀 있던 블록 8개가 내려앉음(예: 12.12 → 2.21m, 11.87 → 2.81m, 3.41 → 1.85m), 받침보다 0.3m 넘게 뜬 블록·넘친 TV 0개, 오류 0.

### 2. 불 꺼진 화면에서 Overload와 GUIDE의 "화면을 끌게요"

- **잰 원인**(고치기 전 빌드, `?era=0.95`의 7c에 방문자가 앞에서 켜 둔 영상 7개를 스토어에 넣음): 화면은 모두 덮여 꺼져 있는데 Load가 Streams 6/6(1.0)으로 `over: true, reasons: ["streams"]`, GUIDE `alert: true`로 덮인 탑 TV(`tw-0-0-01`, `tw-0-0-02`)로 워프해 차례로 껐습니다. Phase 14e부터 HUD Live와 부하가 스토어의 `streamSince`(켠 TV)를 그대로 셌고, 7c는 화면을 덮기만 하고 스토어를 건드리지 않기 때문입니다. 또 GUIDE의 대사 묶음은 `npc.alert`만 보았으므로, 스트림이 없는 초과(프레임·pressure·힙)에서도 "화면을 너무 많이 켰어요. 몇 개는 끌게요."를 말할 수 있었습니다(이 창에서는 포커스가 없어 프레임 신호를 재지 못해 이 경로는 재현하지 못함). 7c의 `noise` 신호는 `noiseAt`이 이미 0이라 원인이 아니었습니다.
- **고침**: `lib/load`에 `liveStreamCount`(영상이 실제로 보이거나 재생되는 화면만: YouTube 화면을 그대로 띄우는 동안(`selectThumbnailsShown`)이고 꺼진 장면이 아닐 때만, 아니면 0), `loadMuted`(7c 질문·탈출 중·뒤), `sceneLoadForce`(꺼진 장면이면 늘 calm, `?load=over`보다 앞). `LoadMonitor`·HUD Live·GUIDE가 이 값을 씁니다. `lib/npc`의 `sentinelLoad`는 사유에 streams가 있는 초과에서만 GUIDE가 나서게 하고(사유는 히스테리시스 동안 남아 한 대 끈 뒤에도 해제 기준까지 이어 끔), GUIDE가 끌 화면도 보이는 화면만입니다. 대사 묶음의 sentinel도 `npc.alert && sentinelLoad(load).over`입니다.
- **테스트**: `lib/load.test.ts`(7c·탈출·효과 구간·캡처 모드에서 0, 7c에서 켠 화면 7개 + 느린 프레임 + pressure critical + 노이즈 1.4라도 8초 동안 초과 없음, 홀에서는 같은 수로 streams 초과), `lib/npc.test.ts`(프레임·pressure·힙·강제·노이즈만의 초과에서는 나서지 않음, 7c에서 GUIDE가 10초 동안 아무것도 끄지 않음).
- **브라우저(고친 뒤)**: 탈출이 끝난 7c에서 스토어에 켠 영상 7개를 넣고 8초: Load streams 0, `over` false, GUIDE `alert` false, HUD Overload 없음, GUIDE 대사 없음.

### 3. 「숨은 나」 → 사용자 캐릭터

방문자에게 보이는 글(README, 출처 판의 만든 것 `config/era.ts`, `docs/submission.md`, `docs/model-use-cases.md`, `docs/press/README.md`)과 PRD·AGENTS, 코드 주석(`config/npc.ts`, `config/world.ts`, `playerModel`, `skinnedFigure`, `rigidFigure`, `npcModel`, `Npc`, `lib/locomotion`, `assets-src/build-web.mjs`)을 "사용자 캐릭터"로 바꿨습니다. 모델 파일 이름(`human_hidden.glb`, `hero_skinned.glb`)과 코드 이름은 그대로입니다. 지난 보고서(`docs/report/`)는 기록이라 고치지 않았습니다. 보고서 밖의 남은 「숨은 나」는 0개(`grep -rn`, node_modules·.next·out·.git 제외)이고, 빌드한 페이지의 출처 판에도 없습니다(브라우저에서 확인: "…2026 화면과 안테나, 사용자 캐릭터, 군중, GUIDE가 포함됩니다"). 배포된 사이트는 다음 배포 때 바뀝니다.

### 4. 7c 판의 최소화(사용자 추가 요청)

- 찾기 어려웠던 화살표 하나(17c·17e)를 둘로 바꿨습니다: 판 안 오른쪽 위의 "— 최소화"(`EraFinalMinimize`, sticky라 글을 내려도 남음)와 접은 동안만 보이는 "질문 보기 ▲" 알약(`EraFinalRestore`, 노란 테두리와 은은한 빛, 17e에서 잰 자리: 데스크톱 오른쪽 아래, 터치는 조이스틱 바로 위).
- 최소화하면 판이 0.36초에 줄어들며 알약 자리로 날아가 사라지고(Web Animations, 계산은 `lib/eraFinal`의 `minimizeMotion`: 판 가운데를 알약 가운데로, 크기는 알약의 가로·세로 몫 가운데 큰 쪽, 값 `config/era.ts`의 `ERA_FINAL_MOTION`), 알약을 누르면 거꾸로 커지며 돌아옵니다. 움직이는 동안은 판의 CSS 전환을 끕니다(`data-era-final-anim`). 창이 가려져 문서 시계가 느려져도 어중간하게 남지 않도록 정한 시간 + 0.2초가 지나면 움직임을 끝으로 보냅니다(검증 중 가려진 창에서 0.7초 뒤에도 끝나지 않는 것을 보고 더한 것이라 두 번째 빌드를 했습니다).
- 동작 줄이기: 움직이지 않고 바로 숨기며, 알약을 1.2초 밝힙니다(`data-flash`). 이름은 "질문 최소화"·"질문 보기", 둘 다 `aria-expanded`·`aria-controls`, 누르는 칸 높이 44px. 키보드로 누르면 포커스가 최소화 뒤 알약으로, 되살린 뒤 판 안의 최소화 버튼으로 갑니다. 마우스·터치로 누르면 17c처럼 포커스를 풀어 다음 스페이스(점프)가 버튼을 누르지 않게 했습니다(그래서 포커스 이동은 키보드로 누를 때만).
- **브라우저**: 데스크톱(WebGPU) 최소화 버튼 77×44px, 누른 뒤 0.17초에 판이 줄어드는 중(scale 0.88), 끝나면 `data-era-final="off"`·판 숨김·알약 보임, 키보드 Enter로 되살리면 포커스가 최소화 버튼. 동작 줄이기에서 바로 off + 알약 밝힘, 움직임 0개. WebGL2에서도 최소화 동작·오류 0. 휴대폰(390×844 흉내)에서 알약 117×44px가 왼쪽 위 끝(16, 556)이라 화면 가운데(캐릭터)와 떨어져 있음. 7c에는 YouTube 플레이어가 뜨지 않으므로(썸네일이 우리 그림) 플레이어 위에 놓이는 일은 없습니다.
- **테스트**: `lib/eraFinal.test.ts`(데스크톱·휴대폰 크기에서 판 가운데가 알약 가운데에 닿음, 크기가 [minScale, 1] 안, 크기 0인 판에서도 숫자가 깨지지 않음, 시간 300~400ms).

### 5. 출처 판의 제목 아래 간격(사용자 추가 요청)

`.refs-body h3`의 밑줄과 아래 글 사이에 `margin-bottom: 1rem`을 더했습니다(데스크톱·휴대폰 같음). 브라우저에서 다섯 제목 모두 16px(본문 13.6px의 약 1.18em).

### 검증

- `npx tsc --noEmit`, `npx eslint .` 통과, `npm test` 486개 통과(482 + 4).
- 빌드 두 번(위 4절의 까닭). 빌드 뒤 `out/`·`.next/`에서 키 문자열을 담은 파일 0개(값은 출력하지 않음).
- 브라우저 확인 스크립트: `/tmp/grid-system-verify/p17h/diag.js`(고치기 전), `verify2.js`(고친 뒤).

### 확인하지 못한 것

- **스크린숏 넉 장이 모두 무효**입니다(`/tmp/grid-system-verify/p17h/shots/1-after-collapse.jpg`·`2-7c-panel.jpg`·`3-minimized-pill.jpg`·`4-references.jpg`, 전체가 한 색 rgb(26)). 창이 가려져 캔버스·페이지를 캡처하지 못했습니다. 그래서 위의 결과는 모두 페이지 상태·DOM 측정값이고, 더미 위로 떨어지는 모습, 판이 줄어드는 움직임, 알약의 빛, 출처 판 간격의 모습은 눈으로 보지 못했습니다.
- 가려진 창이라 알약이 나타나는 opacity 전환(0.45초)이 측정 시점에 0으로 남아 있었습니다. 실제 보이는 창에서 다시 보아야 합니다.
- 넘친 TV가 탑 턱에 쉬는 경로는 브라우저에서 만들지 못했습니다(고침은 같은 함수로 했고 순수 테스트만).
- 프레임·pressure로 7c에서 초과가 나는 경로는 이 창에서 재현하지 못했습니다(고침은 강제 calm이라 신호와 상관없음, 순수 테스트로 확인).
- 휴대폰에서 알약과 조이스틱의 실제 겹침은 조이스틱 요소를 찾지 못해 재지 못했습니다(자리 식은 17e 그대로).
- 개인정보처리방침의 문의를 `[연락처]`에서 GitHub 이슈(https://github.com/yoonsooc/dadaikseon-homage/issues)로 바꾸고, "이슈는 공개이니 곤란한 내용은 적지 말아 달라"는 문장을 더함(사용자 결정).

## 17 뒤: 모바일 가로 밀기 시점 튐

사용자 보고(실제 휴대폰): "모바일에서 탑 쪽을 바라보도록 초점을 가로 이동하면 탑이 스킵되고 바로 탑을 지나친 초점으로 이동해 버림."

### 잰 원인

ego-browser 휴대폰 흉내(390×844, DPR 2, 터치, 입력 좌표 0.8배를 먼저 재서 나눔)로 `?era=0.66&intro=off&debug`에서 8px씩 20번(160px) 천천히 밀며 매 움직임의 `__grid.view.yaw`와 탑 축(0, 6, 0)의 화면 x를 적었습니다(`/tmp/grid-system-verify/pswipe/swipe.js`).

- **가설 1(지난 손짓의 자리)·2(조이스틱 손가락 섞임)는 아님**: 누른 순간의 yaw 변화 0, 첫 움직임 0.04rad(= 8px × 0.005), 다른 x에서 시작한 둘째 손짓도 같음. 조이스틱을 다른 손가락으로 누른 채 밀어도 yaw 변화가 혼자 밀 때와 같음(0.800rad). 기존 코드도 `pointerdown`마다 기준점을 새로 두고 `pointerId`로 걸렀습니다.
- **가설 4(경사로 자동 회전)는 아님**: 서 있는 동안 yaw 변화는 미는 양에만 비례. 드래그 중에는 `followTravelYaw`의 `sinceTurn`이 0이라 돌지 않습니다.
- **가설 3(감도)이 원인**: 터치도 마우스와 같은 고정값 0.005rad/px였습니다. 세로 휴대폰의 추적 시야각은 세로 50°(`followFov`), 가로 약 24°(0.424rad)라 화면 가운데 물체가 손가락보다 약 4.6배 빨리 움직이고, 탑이 화면 폭을 85px 남짓의 밀기에 다 가로지릅니다. 160px 밀기 한 번에 0.80rad(46°, 가로 시야의 약 1.9배)가 돌아 탑이 화면 밖 426px에서 883px까지 건너뛰었습니다. DPR(1.25 상한)은 CSS 픽셀 기준이라 관계없었습니다.
- 가설 5(카메라 가림)는 이번 측정에서 탑이 건너뛰는 양을 감도만으로 다 설명해 따로 보지 않았습니다.

### 고친 것

- `lib/touchLook.ts`(새 파일): 한 손가락의 끌기 상태(`startDrag`·`moveDrag`·`endDrag`, 포인터 id별, 누를 때 기준점·빠르기를 새로 둠, 다른 손가락은 null)와 터치 1px당 회전량 `touchYawPerPixel` = 배율 × 가로 시야각 ÷ 화면 폭. 배율은 고른 가로 빠르기에 따라 천천히(300px/s 이하) 1.3에서 빠르게(1500px/s 이상) 3.5까지 부드럽게 늘어납니다(`touchGain`). 천천히 밀면 장면이 손가락을 거의 따라와 탑에서 멈추기 쉽고, 빠르게 튕기면 크게 돕니다.
- `config/world.ts`의 `TOUCH_LOOK`(값만).
- `components/canvas/CameraRig.tsx`: 드래그 처리가 이 끌기 상태를 쓰고, `pointerType === "touch"`일 때만 새 회전량으로 yaw를 돌립니다. 마우스·펜은 전과 같이 `dragView`(0.005rad/px, 두 축)입니다.
- `lib/touchLook.test.ts` 9개: 새 손짓의 첫 움직임은 누른 자리에서, 다른 손가락은 섞이지 않음, 가로 시야각, 배율 단조, 세로 휴대폰의 느린 밀기는 손가락의 1.5배 이하(전에는 4배 넘음), 160px 느린 밀기가 화면 폭을 다 지나가지 않음, 이벤트를 나누든 합치든 같은 회전, 빠른 튕김이 더 크게 돎.

### 전·후 측정(같은 스크립트, 160px 천천히)

| | 고치기 전 | 고친 뒤 |
| --- | --- | --- |
| 1px당 yaw | 0.00500rad | 0.00141rad |
| 160px 밀기의 회전 | 0.800rad(46°) | 0.226rad(13°) |
| 탑 축의 화면 x | 고치기 전 측정은 스크립트의 방향 실수로 탑에서 멀어지는 쪽으로 밀어 화면 밖 426 → 883, −36 → −493. 같은 회전량이면 탑 쪽으로 약 85px 밀 때 탑이 화면 폭(390px)을 다 지남(계산) | 탑 쪽으로 밀어 화면 밖 426 → 320(화면 안에 들어와 멈춤), 반대쪽 −36 → 70 |
| 누른 순간의 yaw 변화 | 0 | 0 |
| 조이스틱을 누른 채 밀기 | 혼자 밀 때와 같음 | 혼자 밀 때와 같음 |
| 40px 짧은 밀기 | 0.200rad | 0.057rad |

이벤트가 프레임마다 묶여 와서 움직임별 변화가 0 또는 두 배로 보이는 것(전·후 같음)은 CDP 입력의 묶음이고 합은 그대로입니다.

### 검증

- `npx tsc --noEmit`, `npx eslint .` 통과, `npm test` 495개 통과(486 + 9).
- 빌드 한 번. 빌드 뒤 `out/`·`.next/`에서 키 문자열을 담은 파일 0개(값은 출력하지 않음).
- 휴대폰 흉내 스크린숏 한 장(`/tmp/grid-system-verify/pswipe/after-after-short.png`), 장면·HUD 정상, 페이지 오류 없음.

### 확인하지 못한 것

- 실제 휴대폰의 손맛(특히 빠르게 튕길 때의 배율 3.5가 너무 큰지·작은지)은 보지 못했습니다. 흉내의 밀기는 CDP로 보낸 고른 빠르기라, 사람 손의 빠르기 변화와 브라우저의 터치 문턱(touch slop)을 지난 첫 움직임의 크기는 재지 못했습니다.
- 입력만 바뀌고 장면은 바뀌지 않아 WebGL2(`?renderer=webgl`)로는 열어 보지 않았습니다.
- 첫 측정에서 자막 글 자리(y = 330, 글 상자 안)에서 시작한 가로 밀기는 yaw가 돌지 않았고 두세 번 움직인 뒤 `pointercancel`이 왔습니다(고치기 전 빌드). 글 상자가 캔버스 위에 있어서로 보이나 까닭은 확인하지 않았고 이번에는 그대로 두었습니다. 측정은 빈 자리(y = 420)에서 했습니다.
- 가로 밀기 방향은 데스크톱 드래그와 같이 "미는 쪽을 봄"(장면은 반대로 움직임) 그대로입니다.

### 17 뒤: GUIDE가 꼭대기 차단기를 끊어 달라고 부탁

GUIDE가 꼭대기까지 함께 가지 않게 된 뒤(17f), 사용자 결정으로 봇이 나오기 시작할 때(7b, 깨기 전 묶음)와 불이 꺼졌을 때(7c 묶음)에도 차단기를 가리키며 꼭대기로 올라가 신호를 끊어 달라고 부탁하게 했습니다(`config/guide.ts`). 차단기 표시(빛기둥·화살표)는 이제 깨기 전에도 가리키는 줄을 들으면 켜지고, 7b 앞으로 되감거나 끊으면 꺼집니다(`lib/guide`의 `markerShown`에서 깬 화면 조건을 뺌, `GuideMarker`). 테스트 495개.

## 17 뒤: 무너진 뒤 공중의 말풍선 상자

사용자 보고: "왜 아직도 탑이 무너진 후 말풍선 박스들이 공중에 떠 있죠." (녹화 중이라 빌드·브라우저 없이 코드와 순수 테스트로만 봄)

### 찾은 원인(코드를 읽어서)

- **떨어지던 계산식 비가 멈춘 채 남음(주 원인)**: 노이즈 시계(`noiseSignals.time`)는 탈출이 시작되면(`escape !== "idle"`)과 7c(quiet)에서 멈춥니다. 몸(Rapier) 자리가 모자라거나 큰 점프가 아닌 블록은 `restY + dropHeight − ½gt²`로 떨어지는데, 7b 끝은 비가 가장 촘촘해 탈출을 여는 순간 1.6초짜리 낙하 도중인 블록이 여럿 있고 그 높이에서 굳었습니다. 17h의 `perchDrops`는 축에서 맨 아래 단 반지름 + 0.6m 안의 것만 보아서 **탑 밖(캐릭터 둘레 3.4m 반경이 탑 밖으로 나간 쪽)에서 떨어지던 블록은 그대로 공중**이었습니다.
- **몸으로 아직 떨어지던 블록(mode 1)**: 17h는 이것을 "물리가 받친다"며 뺐지만, `NoisePhysics`는 탈출 중 `run`이 거짓이라 쉼 판정(→ mode 2)을 하지 않고, 탈출이 끝나면(`done`, 7c 질문) 물리가 멈춰 그때의 자세로 굳습니다. 탑 단 위에서 잠든 몸은 단 충돌체가 꺼져도 깨어난다는 보장이 없습니다.
- 계산식 쌓기(`stackHeights`, 큰 점프)는 탑 충돌체가 아니라 땅(0)에서 쌓으므로 뜨지 않습니다(탑 안이면 판 아래에 묻힘). 넘친 TV 가운데 내려앉지 않은 것은 깨짐 시각에 크기 0으로 사라지고, 더미 조각은 17h 테스트 그대로입니다.

### 고친 것

- `lib/escape.ts` `perchDrops`: 탑 근처 것만이 아니라 **모든 물체**를 밑면이 낮은 차례로 놓고, 받침(주저앉은 판·받침·땅과, 앞에서 놓인 같은 칸이거나 가운데가 0.45m 안인 물체의 윗면)보다 0.05m 넘게 높으면 받침 위로 내립니다. 위로는 올리지 않습니다.
- `perchStart`(새): 탑이 받치던 자리는 무너지는 순간(`towerDownAt`)부터, 탑 밖은 탈출 시작(E 0)부터 떨어짐. `perchFall`에 시작 E를 받는 인자를 더함(기본값은 전과 같음).
- `components/canvas/Noise.tsx` 스팸 블록: 탈출 첫 프레임에 **모든 블록**(mode 0·1·2)의 자세(위치·사원수)와 내려앉을 높이·시작 E를 한 번 남기고, 그 뒤로는 몸의 자세 대신 그 값과 E만으로 그립니다(되감기로 idle이면 비움, 전과 같음). 동작 줄이기에서는 블록이 모두 쉰 자세라 바뀌는 것이 없습니다.
- 테스트(`lib/escape.test.ts`): 큰 점프로 쌓인 블록(탑 옆 땅·첫 단 턱 둘레), 0~12m 어디서든 멈춘 떨어지던 비 60개(탑 위·밖), 단마다 턱에 쉰 것·그 위의 것·기운 것·턱 위 공중의 몸 블록을 넣고, 무너짐 끝·탈출 끝·그 60초 뒤(7c)에 어느 것도 가장 높은 받침보다 0.06m 넘게 떠 있지 않고, 아래로만, E에 대해 늘지 않고, 같은 입력이면 같은 답인지 봅니다. 17h 테스트는 그대로 통과합니다.

### 검증

- `npx tsc --noEmit` 통과, 고친 파일 `eslint` 통과, `npm test` 496개 통과(495 + 1).
- 빌드·브라우저 확인은 하지 않았습니다(녹화 중).

### 확인하지 못한 것

- 몸으로 떨어지던 블록(mode 1)의 Rapier 몸은 탈출 중에도 보이지 않게 계속 움직여 무너지는 TV 몸과 부딪힐 수 있습니다(작고 가벼워 영향은 작을 것으로 봄). 그 블록의 고정 충돌체는 만들지 않아 더미의 몸이 그 위에 얹히지는 않습니다.
- 내려앉는 블록은 판·땅 위로 가므로 더미 조각 속에 묻힐 수 있습니다(뜨지는 않음).

### 17 뒤: 캡처 모드 이름표의 영상 제목

캡처 모드(`?youtube=off`)와 홀 시기·효과 구간에서도 왼쪽 위 이름표에 YouTube 영상 제목이 보이던 것을 고쳤습니다. YouTube 썸네일이 실제로 보일 때만 제목을 적고, 아니면 `[Gradient]`로 적습니다(`lib/tvs`의 `describeScreen`에 `youtubeShown`, `HudOverlay`). 브라우저 확인: 캡처 모드 미래·홀 모두 `[Gradient]`, 일반 모드 미래는 영상 제목.
