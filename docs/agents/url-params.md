# 주소 인자(검증·비교용)

주소 뒤에 붙이는 인자입니다(예: `/?intro=off&era=0.9&renderer=webgl`). 방문자용이 아니라 확인·비용 비교용이라 README에는 두지 않습니다.

- 모두 **클라이언트에서만** 읽습니다(`window.location.search`). 정적 내보내기라 서버에서 읽지 않습니다(AGENTS.md "Next.js와 정적 내보내기").
- 인자를 더하거나 뜻을 바꾸면 이 표를 함께 고칩니다. 읽는 곳은 오른쪽 열에 적습니다.

| 인자 | 동작 | 읽는 곳 |
| --- | --- | --- |
| `?intro=off` | 시작 연출 없이 바로 시작 자세에서 조작 가능. **검증 스크립트는 이 인자로 엶**(연출 자체를 볼 때만 뺌) | `lib/intro`의 `shouldPlayIntro` |
| `?era=0.9`, `?era=7b` | 조작 단계가 되면 그 진행률(0~1, 범위 밖은 자름)의 스크롤 위치로 옮김. 글자가 든 구간 id(`5c`, `7a`, `7b`, `7c` …)를 주면 그 구간의 시작. 미래 세계는 구간 `7a`부터(`FUTURE_START`). 바로 옮기므로 미래로 넘어가는 장면은 돌지 않고, 7b의 봇·블록은 오류 화면에서 나오지 않고 캐릭터 둘레에 바로 섬 | `lib/era`의 `eraFromQuery`, `components/ui/EraScroll` |
| `?renderer=webgl` | WebGPU를 쓸 수 있는 브라우저에서도 WebGL2 대체 경로로 렌더링. 화면이 바뀌면 이 인자와 함께 두 렌더러를 모두 봄 | `components/canvas/SceneRoot` |
| `?renderer=none` | 렌더러를 만들지 않음. WebGL·WebGPU를 못 쓰는 브라우저처럼 불러오기 화면이 3D 없는 안내로 바뀌는지 확인하는 용도 | `components/canvas/SceneRoot` |
| `?time=14`, `?time=6.5` | 하늘의 낮·밤을 정한 시각(0~24, 소수 가능)으로 고정. 없으면 현지 시각을 1분마다 다시 읽음 | `lib/sky`의 `parseTime`, `lib/useSky` |
| `?time=night` `dawn` `day` `dusk` | 네 시점의 이름으로 고정(0시, 6시, 13시, 19시, `SKY.keywords`) | 같음 |
| `?youtube=off` | 홍보용 캡처 모드(`0`·`false`·`no`도 같음). 모든 YouTube 화면을 우리 gradient 판으로 바꾸고 YouTube 로고·약관 링크·첫 방문 고지·줌인 띠를 그리지 않음. 홍보 자료(`docs/press/`)는 이 모드로 찍음. 자세한 것은 AGENTS.md | `lib/youtubePolicy`의 `youtubeCaptureOff`, `components/canvas/youtubeGate` |
| `?lod=0`, `?lod=1` | 모델 파일의 정밀도 단계를 기기와 상관없이 고정: `0`은 full(`<이름>.glb`, LOD0·원래 텍스처), `1`은 lite(`<이름>.lite.glb`, LOD1·텍스처 절반). 기본은 데스크톱 full, 터치 기기 lite. 비용 비교용 | `lib/modelTier`, `components/canvas/models`의 `MODEL_TIER` |
| `?surface=full` `lite` `off` | 표면 질감 텍스처의 등급(기본: 데스크톱 full, 터치 기기 lite = 작은 알베도·노멀 맵 없음). off는 받지 않고 이전 그림으로(비용 비교용) | `lib/surface`의 `surfaceTier` |
| `?sky=off` | 거대 스크린과 사이버 무늬를 끔(비용 비교용). 낮·밤 색은 그대로 바뀜 | `components/canvas/SceneRoot` |
| `?look=plain` | 타워 TV마다 다른 모습(색 판, 확대, 색조·밝기, 반전)과 주사선·비네트, 유리 반사·화면 둘레 번짐을 모두 끔(바닥 빛 웅덩이와 바닥 색은 그대로) | `lib/look`의 `lookFromQuery` |
| `?palettes=0` `1` `2` | gradient 색 판의 수만 바꿈 | 같음 |
| `?load=over` | 부하 초과 상태를 강제(붉은 배경, `Overload — Forced`). 재생 중인 TV가 없으면 NPC는 `!`만 띄움 | `lib/load`의 `parseLoadForce`, `components/ui/LoadMonitor` |
| `?load=calm` | 신호와 무관하게 초과하지 않음 | 같음 |
| `?full=pose` | Fullscreen API를 쓰지 않고 Full의 대체 방식(카메라가 화면에 다가감)을 강제. 시작 연출도 돌지 않음 | `lib/fullscreen`, `lib/intro` |
| `?debug` | `window.__grid`를 내놓음(아래) | `components/canvas/SceneRoot` |

## `?debug`의 `window.__grid`

- 상태와 몸: `store`(상태 스토어), `body`(캐릭터의 물리 몸, x·y·z·vx·vy·vz·yaw·grounded를 써서 옮길 수 있음), `view`(시점 yaw·pitch), `flight`, `world`(지금 세계의 충돌체·걷는 영역·C 대상), `npc`.
- three.js 객체는 ref라 `.current`로 꺼냅니다: `camera.current`, `renderer.current`(드로 콜 수는 `info.render`), `scene.current`(장면 그래프, `traverse`로 물체를 찾음).
- 장면별 신호:
  - `sky`: 거대 스크린의 자리(`screens`), 하늘 상태(`state`), 안개색(`fog`)
  - `shift`: 미래 전환 연출의 단계·지난 시간(`state`), A(`amount`), 카메라 방위(`azimuth`). `skip = true`로 건너뜀
  - `physics`: 무너지는 조각·떨어지는 TV의 물리 상태
  - `restore`: 복원 5c의 떼어 낸 TV 물리
  - `noise`: 7b 노이즈·7c 질문의 상태, 봇 무리, 물리, 계획의 수
  - `escape`: 탈출 신호(`signals`: 시각 `elapsed`·`towerDown`·건너뛰기 `skip`), 깨기(`breaks`: 게이지 `hold`·깬 화면·금 간 화면), 쓰러진 것의 충돌체(`fallen`), 검증용 시작 `start(azimuth)`, 차단기 상자의 월드 자리(`cut`). 안테나에 세우려면 `body`를 맨 위 턱(y ≈ 34.39)에 둡니다
  - `marker`: 차단기 표시의 화살표 값, `light`: 장면 조명 신호(factor·dawn·밝기 몫 level)
- 부하 강제를 실행 중에 바꾸기: `__grid.store.getState().forceLoad("over" | "calm" | null)`.
