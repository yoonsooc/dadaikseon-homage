---
tags: [grid-system, report, 3d, dadaiksun, youtube-policy]
cssclasses: my_style_width_80
---

# 업데이트 1126 · Phase 14e 보고서: YouTube API 서비스 정책 맞추기

- 작성일: 2026-11-28
- 범위: 공개 해커톤 출품(마감 2026-12-04) 전에 사이트의 YouTube 사용을 YouTube API Services 정책(Developer Policies, API Services ToS, Required Minimum Functionality, Branding Guidelines)에 맞춤. YouTube는 계속 씀(선택지 A).
- **법률 자문이 아닙니다.** 아래는 정책 문구(짧게 인용)와 그에 대한 판단을 나눠 적었습니다. 판단은 "판단" 칸에 있습니다.

## 1. 정책 → 바꾼 것

| 정책(인용은 짧게) | 바꾼 것 | 판단·남은 틈 |
| --- | --- | --- |
| RMF Overlays and frames: "must not display overlays, frames, or other visual elements in front of any part of a YouTube embedded player, including player controls" | `TvScreen`: YouTube 화면에서 주사선(`.crt-scanlines`)·비네트(`::after`)·시야각 어둡게(`.crt-dim`)·유리 반사(`.crt-glare`)·안내 글자(`.crt-osd`)를 그리지 않음. 둥근 모서리(14px) 끔. Full 모드의 나가기 버튼은 플레이어 위 3.5rem 띠로 옮기고 플레이어는 그 아래. 플레이어가 떠 있는 동안 `<html data-yt-player="on">`으로 한 줄 안내·고지·시기 표시를 숨기고, 그 밖의 HUD 묶음(`PLAYER_GUARD`)은 플레이어 사각형과 겹치면 숨김(0.25초마다). 메뉴·Feed URL·손짓 안내·개인정보처리방침 판이 열리면 플레이어를 내리고 썸네일만 둠 | 3D 섀시(베젤)는 플레이어 **옆**이라 프레임으로 보지 않음(판단). 정면 줌인에서는 베젤이 플레이어를 가리지 않음(스크린숏). 비스듬히 보면 베젤 안쪽 턱이 가장자리를 조금 가릴 수 있음(줌인은 늘 정면이라 측정하지 않음) |
| RMF: 플레이어 보이는 크기 200×200px 이상 | `lib/youtubePolicy`의 `playerFits`(여유 16px로 경계에서 깜빡이지 않게)를 `TvScreen`이 프레임마다 화면 크기 어림에 적용. 작으면 플레이어를 띄우지 않고 썸네일 | 측정은 2절. 폭 320 CSS px 휴대폰이면 높이가 약 187px로 어림되어 재생이 안 됨(측정 안 함, 비율로 어림) |
| RMF: 자동 재생 플레이어는 하나 | 플레이어는 **줌인한 TV에서만** 띄움(`playbackAllowed`의 `focused`). 줌인은 한 번에 하나 | 줌인을 풀면 "켜 둔 영상"(`streamSince`)은 남지만 iframe은 내림. HUD `Live`·부하 판정은 이제 "켜 둔 영상 TV 수"이고 실제 iframe 수가 아님(PRD 2.5에 적음) |
| RMF: Referer를 막지 않음 | `referrerPolicy="strict-origin-when-cross-origin"` 그대로 | — |
| III.I.4: "modify, interfere with, replace, or otherwise disable any functionality, data, or content" | **썸네일은 고치지 않음**: 탑 썸네일에서 주사선·유리 반사 덮개 뺌(`lit`에서 제외), 안개 끔(`fog={false}`), 인스턴스 색조·반전 없음(원래 없었음). DOM 썸네일의 `filter: saturate contrast` 지우고 `object-fit: contain`. 하늘 브라운관 스크린의 덮개도 썸네일 화면에서 뺌. **효과가 걸리는 동안은 우리 그림으로 먼저 바꿈**: `mayShowThumbnail`이 7b 시작(진행률 0.70)부터, 미래 장면(`shift`≠idle), 탈출(`escape`≠idle) 동안 false → 탑·하늘·필드·DOM의 YouTube 화면이 TV마다 정해진 gradient 판(`substituteTile`). 7b 버블·복제·넘친 TV의 그림(`pictureOf`)도 썸네일 대신 그 판 | 깨기는 7b 노이즈 중에만 되고(`Player.tsx`의 `noiseOn`) 0.70 아래로 되감으면 지워지므로 진행률 판정이 깨기·금도 덮음(코드로 확인). 13a 변형(`MorphTower`)·무너짐(`Collapse`)·탈출 더미(`Escape`)는 썸네일을 쓰지 않음(grep). 화면 둘레 번짐은 화면 자리 알파 0이라 썸네일 위에 색을 더하지 않음 |
| 같은 썸네일 여러 화면 | Trend 화면 50대와 목록 50편이 같은 수라 탑 안에서는 거의 겹치지 않음(배치 코드를 읽은 판단, 화면으로 세지 않음). 하늘 스크린 4장도 같은 목록에서 고르므로 탑 화면과 같은 썸네일이 하늘에 한 번 더 보일 수 있음 | 고치는 것은 아니라고 판단. 목록이 짧아지면(고정 목록 12편) 같은 썸네일이 여러 탑 화면에 돌아감 |
| III.F.2.a + Branding: 로고는 "next to the location where the API implementation appears", "clickable and needs to link back to YouTube content", 고치거나 가리지 않음, "Do not display any YouTube branding image as the most prominent element" | 공식 "developed with YouTube" 로고(아래 3절)를 고치지 않고 높이만 정해 씀(28·24px). 세 곳: ① 썸네일이 보이는 동안 HUD 오른쪽 위(목록 이름과 날짜 옆, YouTube로 링크) ② 줌인한 YouTube TV의 HUD 아래 띠(로고 → 그 영상의 youtube.com 주소, 제목, "YouTube에서 보기") ③ 마지막 판 크레딧(로고, 약관, 개인정보처리방침) | 안내는 "developed with YouTube"를 "applications heavily dependent on YouTube"용으로 적음. 이 사이트는 YouTube 없이도 동작하므로(gradient) **표준 YouTube 로고가 더 맞을 수 있음**(판단). 표준 로고의 공식 받는 곳(youtube.com 브랜드 자원)은 JS로만 열려 curl로 받지 못함. 브랜드 사이트의 최소 크기도 같은 이유로 확인 못 함 |
| Branding: "never use 'YouTube' … in your app's name" | 사이트 이름은 DADAIKSEON / 다다익선 오마주 그대로 | — |
| III.A.1·2: YouTube 약관 링크, 개인정보처리방침(늘 보이고, API Services를 쓴다고, Google 개인정보처리방침 링크, 플레이어가 기본 정보를 수집·공유) | 한 장 그대로: `/#privacy`로 여는 판(`PrivacyPanel`, 정적 HTML에 들어 있음). 늘 보이는 링크: HUD 오른쪽 위 "개인정보처리방침 · YouTube 약관", 마지막 판 크레딧. 처음 방문 고지 한 줄(닫으면 localStorage `grid-system:youtube-notice`, try/catch). 한국어 본문 + 영어 한 단락 | **동의 받기**: 로그인 없는 공개 페이지라 자연스러운 동의 단계가 없음. 고지 한 줄과 "이 기능을 쓰면 YouTube 약관에 동의하는 것으로 봄" 문장으로 대신함. 정책이 뜻하는 "agree"를 채우는지는 불확실(판단). HUD는 불러오기·미래 장면 동안 `inert`이고 Full(pose) 모드에서 머리말이 숨어, 그 몇 초 동안은 HUD 링크를 누를 수 없음(판은 주소로 열림) |
| III.E.4: 인증 없이 받은 데이터는 30일 안에 새로 받거나 지움 | 예약 재빌드가 날마다 새로 받음(`docs/deploy.md` 4절에 정책 근거를 적음). 목록에 `fetchedAt`을 넣고, 받은 지 30일이 넘으면 장면이 YouTube 화면을 띄우지 않음(`youtubeGate`의 `FEED_MAX_AGE_DAYS`) | HTML 안의 목록 자체는 남음. 재빌드를 오래 멈추면 키 없이 다시 빌드하거나 내려야 함(deploy.md) |
| III.E.4.f: 시간 맥락 안의 과거 데이터 | "YouTube 인기 급상승 · 2026-11-28 기준"(받은 시각의 한국 날짜, `feedCaption`) | — |
| 썸네일 복사본 저장 금지(요청의 규칙) | `i.ytimg.com`에서 바로 받음. `out/`의 jpg·jpeg·webp 파일 0개(빌드 뒤 셈) | 보고서 스크린숏에는 화면에 뜬 썸네일·영상 장면이 찍혀 있음(문서용) |
| III.E.4.j: 임베드하는 영상의 아동용 여부 조회 | 빌드 때 `videos.list`의 `status.madeForKids`를 받아 아동용이면 목록에서 뺌. 필드 TV 기본 영상과 고정 목록 14편도 빌드 때 `part=status`로 한 번 조회(할당량 1). 플레이어는 `madeForKids === false`로 확인된 영상만(`embedAllowed`) | **붙여 넣은 주소**: 정적 사이트는 키를 드러내지 않고 조회할 수 없음 → **재생하지 않음**(더 안전한 쪽). 썸네일과 "YouTube에서 보기" 링크만, 대화상자와 줌인 띠에 이유를 적음. 키 없이 빌드하면 고정 목록도 아동용 여부를 몰라 재생하지 않음 |

## 2. 측정한 것(브라우저 ego-browser, `p14e`)

| 항목 | 결과 |
| --- | --- |
| 줌인한 플레이어 크기, 데스크톱(창 1600×1000 CSS px, 화면 배율 0.8) | 896×672 CSS px. WebGPU·WebGL2(`?renderer=webgl`) 같음 |
| 같은 것, 휴대폰 흉내(390×844, DPR 2) | 304×228 CSS px |
| 플레이어 한가운데 맨 위 요소 | `.crt-player`(데스크톱·휴대폰·WebGL2) |
| 플레이어와 겹치는 보이는 HUD 요소 | 고치기 전: 데스크톱 고지 한 줄(4개 요소), 휴대폰 한 줄 안내·시기 표시. 고친 뒤: 0개(둘 다) |
| 플레이어 DOM 안의 형제 요소 | `crt-test-pattern`(뒤), `crt-player`, `crt-exit-full`(Full 모드에서만 보이고 플레이어 위 띠) |
| YouTube 화면 위 장식 요소 수(`.crt-scanlines`·`.crt-dim`·`.crt-glare`·`.crt-osd`) | 0 |
| 7b(진행률 0.8): YouTube 상태 TV 53대, DOM 썸네일·플레이어 | 0개. 7b에서 YouTube TV를 줌인하면 DOM 화면이 `data-kind="gradient"`, 플레이어 0 |
| 붙여 넣은 주소(목록 밖 영상) 줌인 | 플레이어 0, 썸네일 1, 줌인 띠에 "아동용 여부를 확인하지 못한 영상이라 여기서는 재생하지 않습니다 · YouTube에서 보기" |
| 개인정보처리방침 판을 열면 | 플레이어 1 → 0(썸네일), 닫으면 다시 1 |
| 휴대폰 줌인 띠와 터치 버튼(Full·나가기) 겹침 | 고치기 전 겹침(버튼이 "YouTube에서 보기"를 가림, 로고는 안 가림), 고친 뒤 0 |
| 콘솔 오류 | 0 |
| 빌드 로그 | `[trends] 인기 급상승(KR) 50편 중 임베드 가능·아동용 아님 50편, 타워에 50편 사용, 고정 영상 14편 중 아동용 아님 확인 14편` |
| 키 문자열이 든 파일(`grep -rlF`, 값은 셸 변수로만) | `out/` 0, `.next/` 0 |
| `out/`의 썸네일 파일 | 0 |

어림한 것(측정 안 함): 작은 휴대폰(폭 320)에서 플레이어가 200px 아래로 내려가는지, 비스듬한 시선에서 베젤이 플레이어 가장자리를 가리는 정도, 동작 줄이기에서의 모습(이번 변경은 움직임을 더하지 않음).

![줌인 재생: 플레이어 위에 덮개 없음, 로고는 아래 띠](../assets/1126-phase-14e-zoom-play.jpg)
![휴대폰 줌인](../assets/1126-phase-14e-zoom-phone.jpg)
![HUD 오른쪽 위 로고와 목록 날짜](../assets/1126-phase-14e-hud-logo.jpg)
![개인정보처리방침 판(플레이어는 내려가 썸네일)](../assets/1126-phase-14e-privacy.jpg)
![7b: YouTube 화면이 우리 gradient로 바뀐 채 버블·깜빡임](../assets/1126-phase-14e-7b-substitute.jpg)
![7b에서 YouTube TV 줌인: 우리 그림](../assets/1126-phase-14e-7b-zoom.jpg)

## 3. 로고를 받은 곳

- `https://developers.google.com/youtube/terms/branding-guidelines`에 걸린 `developed-with-youtube-sentence-case-light.png`(700×250, 흰 글자·투명 배경, SHA-256 `b0a3ef70…48794`)를 curl로 `/tmp/grid-system-verify/p14e/dl/`(새 빈 폴더)에 받아 그대로 `public/brand/`에 복사. 고치지 않았고 크기는 `<img>`의 width·height로만 정함.
- 표준 YouTube 로고(브랜드 자원 페이지)는 JS로만 열려 받지 못함. 바꾸려면 같은 자리(`YOUTUBE_LOGO`, `lib/youtubePolicy.ts`)만 고치면 됨.

## 4. 영상 목록의 계약(나중의 서버용)

- 출처는 `lib/trends.ts`의 `getVideoFeed()` 하나, 모양은 `lib/videoFeed.ts`의 `VideoFeed`(`version`, `source`, `label`, `fetchedAt`, `videos`, `fixed`). 실행 중 JSON으로 바꿀 때는 `parseFeed`로 검사해 같은 자리에 넣음. 자세한 표는 `docs/deploy.md` 7절.
- `parseFeed`는 차례를 바꾸지 않고 형식 오류·중복·아동용만 뺌.

## 5. 나중의 서버를 위한 메모(코드에는 넣지 않음)

- `search.list`는 호출 한 번에 할당량 100이고 기본 할당량은 하루 10,000입니다(하루 100번이면 끝). `videos.list`(1)로 아동용 여부를 함께 받습니다.
- 클라이언트는 검색 결과를 고치거나 다시 줄 세우면 안 됩니다(III.C.5). 지금의 `parseFeed`는 차례를 지키지만, 아동용·임베드 불가를 빼는 것이 "고침"에 드는지는 불확실(판단: 재생할 수 없는 것을 빼는 것은 기능상 필요).
- 받은 데이터에서 만든 지표·꼬리표는 파생 데이터입니다(III.E.4.h). "AI 슬롭 점수" 같은 값을 만들면 그 규칙을 따릅니다.
- 특정 창작자의 영상을 공개적으로 "AI slop"이나 정치 성향으로 꼬리표 다는 것은 평판·법적 위험이 있습니다. "검색어 'AI generated'의 결과"처럼 **검색어로 중립적으로** 적기를 권합니다(`label` 필드).
- 30일 안에 새로 받기는 서버에도 똑같이 적용됩니다(`fetchedAt`).
- 키는 서버에만 둡니다. 붙여 넣은 주소의 아동용 여부 조회도 서버가 맡으면 그때 재생을 다시 열 수 있습니다.
- API 클라이언트 하나에 API 프로젝트 하나만 씁니다(III.D.1). 지금 빌드에서 쓰는 키의 프로젝트와 서버의 프로젝트를 같은 것으로 두거나, 빌드 쪽 키를 없앱니다.

## 6. 사용자가 채울 자리

- **`[연락처]`**: `components/ui/YouTubeLegal.tsx`의 개인정보처리방침 "문의". 배포 전에 채웁니다.
- (선택) 표준 YouTube 로고로 바꿀지(3절).

## 7. 바꾼 파일

| 파일 | 바꾼 것 |
| --- | --- |
| `lib/youtubePolicy.ts`(새) + 테스트 | `mayShowThumbnail`, `embedAllowed`, `playbackAllowed`, `playerFits`, `renderedScreenSize`, `substituteTile`, `youtubeWatchUrl`, 고지 기억, 링크·로고 상수 |
| `lib/videoFeed.ts`(새) + 테스트 | 계약 `VideoFeed`, `parseFeed`, `feedDate`·`feedCaption`, `feedAgeDays`, `madeForKidsIndex` |
| `lib/trendList.ts` + 테스트 | `madeForKids` 기록·아동용 제외, `parseMadeForKids` |
| `lib/trends.ts` | `getVideoFeed()`(계약 모양, `fetchedAt`, 고정 영상의 아동용 조회) |
| `config/trends.ts` | `TrendVideo.madeForKids`, 출처 이름 |
| `lib/store.ts` | `GridState` 타입 내보내기만 |
| `components/canvas/youtubeGate.ts`(새) | 아동용 찾기, 30일 판정, `useThumbnailsShown`, 플레이어를 덮는 판 수 |
| `components/canvas/TvScreen.tsx` | 장식 없는 YouTube 화면, 플레이어 판정·크기, HUD 겹침 감시, 효과 중 대체 그림 |
| `components/canvas/TvTower.tsx`, `Sky.tsx`, `CrtMonitor.tsx` | 덮개·안개 빼기, 효과 중 gradient로 바꾸기, 버블 그림 |
| `components/canvas/SceneLoader.tsx`, `app/layout.tsx` | 목록 계약을 받아 넣기, 개인정보처리방침 판 |
| `components/ui/YouTubeLegal.tsx`(새) | 로고, 늘 보이는 링크, 줌인 띠, 처음 방문 고지, 개인정보처리방침 판 |
| `components/ui/HudOverlay.tsx`, `UrlInputModal.tsx` | 위 요소 배치, 메뉴·대화상자가 열리면 플레이어 내림, 붙여 넣은 주소 안내 |
| `app/page.tsx`, `config/era.ts` | 마지막 판 크레딧의 YouTube 줄 |
| `app/globals.css` | YouTube 화면 장식 끔, Full 띠, 로고·고지·판 스타일, 플레이어 중 HUD 숨김 |
| `public/brand/developed-with-youtube-sentence-case-light.png`(새) | 공식 로고 원본 |
| `README.md`, `PRD.md`, `AGENTS.md`, `docs/deploy.md` | YouTube 절·규칙·30일·계약 |

테스트: 348 → 365(새 17: 정책 9, 계약 5, 목록 3). `tsc`, `eslint` 통과. 빌드는 세 번(처음, HUD 겹침 고친 뒤, 판 덮개 고친 뒤).

## 8. 코드와 문서가 어긋났던 것

- PRD 2.5의 "줌인을 풀어도 재생 중인 영상은 이어집니다"는 이번에 바뀜(줌인한 TV만 재생). PRD를 고쳤습니다.
- README의 화면 종류 절이 썸네일에도 덮개를 얹는다고 읽혔음 → "YouTube 썸네일은 빼고"로 고침.

## 14e 뒤: 로고 크기

공식 로고 그림(700×250)은 글자가 가운데 약 496×61px뿐이고 둘레는 투명한 여백이라, 높이 24~28px로 그리면 글자가 7px 남짓이어서 읽히지 않았습니다. 그림은 고치지 않고 높이를 60~64px로 키워(글자 약 15~16px) 투명한 여백만큼 음의 바깥 여백을 줬습니다(`YOUTUBE_LOGO.inset`, `YouTubeMark`). HUD 오른쪽 위, 줌인 화면 아래 줄, 7c 크레딧 모두 같은 방식입니다. 처리방침의 `[연락처]`는 사용자 결정으로 비워 두고 GitHub에 올린 뒤 채웁니다.

![로고 크기](../assets/1126-phase-14e-logo-size.jpg)
