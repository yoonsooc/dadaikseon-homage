# YouTube 콘텐츠

이 문서는 [AGENTS.md](../../AGENTS.md)의 영역별 규칙입니다. 늘 지킬 원칙과 검증·보안·문서 운영은 AGENTS.md에 있습니다.

- **YouTube 콘텐츠**(YouTube API 서비스 정책): YouTube 썸네일과 플레이어는 **고치지 않고** 보여 줍니다.
  - 효과
    - 주사선·비네트·유리 반사·어둡게·색조·밝기·필터·안개·깨짐·깜빡임·덮개·복제·버블·물리 낙하를 YouTube 그림에 걸지 않습니다.
    - 효과는 **우리 그림에만** 겁니다: 효과가 걸리는 동안은 `lib/youtubePolicy`의 `mayShowThumbnail`이 false입니다.
    - 그 화면은 `substituteTile`의 gradient 판으로 먼저 바뀝니다.
    - 탑 `TvTower`, 하늘 `SkyScreens`, 필드 `CrtMonitor`, DOM `TvScreen`이 모두 `components/canvas/youtubeGate`를 읽습니다.
    - 새 효과를 더하면 그 구간이 이 판정에 들어가는지 먼저 봅니다.
    - 필드 TV(`CrtMonitor`)만은 `fieldMayShowThumbnail`(게이트의 `useFieldThumbnailsShown`)을 따라 탈출 결말이 끝난 뒤 다시 YouTube를 보여 줍니다. 그 앞의 어두운 유리는 `lib/escape`의 `fieldScreensDark`로 함께 걷힙니다. 탈출 뒤 필드 TV 앞에 새 효과·물체를 두면 이 판정도 함께 고칩니다.
    - HUD의 YouTube 로고는 `selectAnyThumbnailsShown`, 줌인 띠와 화면 낭독기용 이름표는 TV 종류별 `selectTvThumbnailsShown`을 씁니다.
  - 플레이어
    - **플레이어 앞에는 아무것도 두지 않습니다**(HUD·덮개·버튼 포함, Full 모드의 나가기 버튼은 플레이어 위 띠).
    - 플레이어는 `playbackAllowed`(줌인한 TV 하나, 아동용 여부 조회됨, 200×200px 이상)일 때만 띄웁니다.
    - 줌인을 풀면 플레이어를 내립니다. 줌아웃한 3D 화면은 200px보다 작아지고, 캐릭터·사람이 앞을 지나며(RMF Overlays), 카메라를 돌리면 보이지 않는 채 소리만 남기 때문입니다(개발자 정책 III.I.9).
    - 붙여 넣은 영상은 영상 확인 Worker가 상태를 조회했고 임베드할 수 있을 때만 "조회됨"입니다.
    - `checkedEmbedAllowed`·`checkedMadeForKids`는 `youtubeGate`의 `madeForKidsOf`가 씁니다. 판정을 다른 곳에 두지 않습니다.
  - 아동용
    - 아동용도 재생합니다(추적·분석·광고가 없고 `youtube-nocookie.com`).
    - 아동용 **조회**는 정책 III.E.4.j라 빼지 않습니다.
    - 빌드 목록에서도 아동용을 빼지 않습니다. 임베드 불가·비공개만 뺍니다.
    - 거르는 규칙을 바꾸면 `SEARCH_CACHE_VERSION`을 올립니다.
  - HUD
    - 플레이어가 떠 있는 동안 겹치는 HUD는 `TvScreen`의 감시가 숨깁니다(목록 `PLAYER_GUARD`).
    - 새 HUD 요소가 화면 가운데로 올 수 있으면 그 목록에 넣습니다.
  - YouTube 로고
    - YouTube 로고는 `public/brand/`의 공식 그림을 고치지 않고 크기만 정해 씁니다.
    - 로고는 늘 YouTube로 가는 링크로 감쌉니다.
    - 사이트 이름에 "YouTube"를 쓰지 않습니다.
  - 영상 목록
    - 영상 목록은 `lib/trends.ts` 한 곳에서 `lib/videoFeed`의 `VideoFeed` 계약으로만 만듭니다.
    - 목록은 빌드 때 검색으로 만듭니다(검색어·조건은 `config/trends.ts`의 `TRENDS.search`, 순수 계산은 `lib/searchFeed`).
    - 검색 결과의 차례는 바꾸지 않습니다(검색어 차례로 이어 붙이고 검색어마다 앞에서 같은 몫, 중복은 처음 것만).
    - 화면에는 검색어를 그대로 적습니다. 영상·게시자에는 "AI Slop"·정치색 꼬리표를 달지 않습니다.
    - 영상 제목은 받은 그대로 적되, `TRENDS.titleFixes`에 적은 구절만 문장 부호를 바꿉니다(`lib/videoFeed`의 `tidyTitle`. 지금은 "대본·영상·자막·음성까지"의 "·"를 쉼표로). 뜻을 바꾸는 고침은 넣지 않습니다.
    - 검색어를 늘리면 빌드당 할당량이 100씩 늡니다.
