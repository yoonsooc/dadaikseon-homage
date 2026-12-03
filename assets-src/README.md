# assets-src: 원작 탑의 모델 원본

원작 탑(1988~2022, TV 1,003대)에 쓰는 CRT 다섯 크기(25·20·14·10·6인치, 검정·은색, LOD 두 단계)와 복원 때 들어간 LCD 두 가지, 노이즈 장면의 봇 「방울」을 Blender 스크립트로 만들고 앱이 내려받는 압축 모델(`public/models/*.glb`)로 바꾸는 곳입니다. 스크립트는 에셋 작업에서 가져왔고(내려받은 에셋·애드온 없이 빈 장면에서 만듦), 글자와 로고는 없습니다.

## 다시 만들기

```bash
sh assets-src/build.sh          # Blender → manifest.json → public/models (약 11분)
sh assets-src/build.sh web      # public/models만 다시(assets-src/build/에 원본이 있을 때, 약 1분 30초)
node assets-src/build-web.mjs --only=screen2026,antenna2026   # 그 모델만 다시(나머지 파일·model-specs.json은 그대로)
node assets-src/add-clips.mjs && node assets-src/build-web.mjs --only=human_crowd,hero_skinned   # 사람 모형 두 개의 원본에 클립을 더하고 앱용 모델을 다시(끝난 뒤 add-clips.mjs --check로 숫자 점검)
node assets-src/build-web.mjs --webp   # 비교용: KTX2 대신 WebP 텍스처(MODELS_OUT=<폴더>로 다른 곳에 씀)
```

- Blender 원본은 `assets-src/build/`에 생기고 git이 무시합니다(CRT·LCD GLB 22개 21.4MB, 텍스처 PNG가 파일마다 들어 있음. 봇 원본 네 개와 `bot_human.json`을 저장소 밖 에셋 작업 폴더에서 복사해 넣음, 약 1.8MB).
- 필요한 것: Blender 5.3(`/opt/homebrew/bin/blender`, 다르면 `BLENDER=` 환경 변수), `npm install`(아래 개발 의존성).

| 파일 | 하는 일 |
| --- | --- |
| `assetlib.py` | 공용: 프로파일 로프트, 디테일, UV 패킹, Cycles 베이크, PNG·GLB 내보내기, LOD UV 옮기기 |
| `crt_family.py` | CRT 다섯 크기(`--sizes`, `--stage geo`로 형상만 빠르게) |
| `bot_human.py` | 노이즈 장면의 봇 「방울」(에셋 작업에서 사용자가 고른 사람형, 골반 고친 판 2). 단단한 노드 열 개(스키닝 없음), 키 0.62m, 밝은 색·검은 색 × LOD0·LOD1, 클립 `Run`(0.6초)·`Tumble`(1.0초). 출력과 함께 `bot_human.json`(관절·클립·삼각형)을 씀 |
| `lcd.py` | LCD 모듈 두 가지(10·6인치 자리). 아직 장면에 쓰지 않음(복원의 LCD 교체용) |
| `screen2026.py` | 2026 탑의 화면(Fable): 5mm 베젤 평면 네 가지·1800R 곡면 두 가지 × 흑연·은색 × LOD 둘, 사양 `screen2026.json`. 앱은 은색 `flat32`·`curved34`의 Body만 씀 |
| `antenna2026.py` | 2026 탑 꼭대기의 안테나(Fable): 10m, 4,292 삼각형, 차단기(CutBox·Lever·Signal)·CutPoint·Beacon, 사양 `antenna2026.json`. 앱은 0.8배(8m)로 세움 |
| `manifest.py` | 원본을 다시 읽어 치수·화면 사각형·삼각형·텍스처를 `build/manifest.json`에 적음 |
| `build-web.mjs` | 앱용 모델: 크기마다 GLB 하나, KTX2 텍스처 + meshopt 지오메트리. `model-specs.json`도 씀 군중(`human_crowd`)은 텍스처에 그려진 점 눈을 지우고 만듭니다(`eraseCrowdEyes`, 눈·입은 앱이 그림). |
| `add-clips.mjs` | 사람 모형 원본 GLB에 키프레임 클립을 더함(Blender 없이, 다시 돌려도 같은 파일): 군중 `human_crowd`(LOD 둘)에 `Stretch`(기지개, 2.8초, 한 번)·`LookUp`(하늘 올려다보기, 4.0초, 반복), 캐릭터 `hero_skinned`에 `Pull`(레버 당기기, 1.4초, 한 번)·`Roll`(앞구르기 착지, 0.8초, 한 번). 처음 돌릴 때 `build/<이름>.orig.glb` 사본을 남기고 늘 거기서 읽어 기존 클립은 그대로 둠(원본을 Blender로 다시 만들었으면 `.orig.glb`를 지우고 돌림). `--check`는 쓰지 않고 숫자 점검만, `--sheet=<폴더>`는 확인용 그림을 저장 |
| `face-measure.mjs` | 사람 모형 세 가지(군중·캐릭터·GUIDE)의 머리 앞면과 머리 뼈 가중치를 머리 기준 좌표로 잽니다. 결과로 `config/face.ts`의 눈·입 자리를 맞춥니다. 얼굴 높이에 섞인 가중치가 있으면 붙인 얼굴이 움직일 때 어긋날 수 있습니다 |
| `model-specs.json` | 앱이 쓰는 치수·화면 자리. `config/originalTower.ts`의 값과 같은지 `lib/originalTower.test.ts`가 확인 |

## 모델 규약(앱이 기대하는 것)

- 2026 화면(`public/models/screen2026.glb`): 노드 `Body_flat`(flat32), `Body_curved`(curved34), 은색 트림 시트 한 벌(512²). Screen·Glow·Mount와 LOD1은 넣지 않습니다. 원본은 Fable의 작업 폴더에서 `assets-src/build/`로 복사(`screen2026_flat32_silver.glb`, `screen2026_curved34_silver.glb`, `screen2026.json`). 앱은 그림 자리(0.96 × 0.72m)에 베젤 안쪽을 맞춰 늘립니다(`components/canvas/panelBodies.ts`).
- 안테나(`public/models/antenna2026.glb`): 원본 노드 계층 그대로(위치 양자화 안 함), 텍스처 1024². 앱은 움직이지 않는 Body 노드를 합치고 Lever·Signal·Beacon만 따로 그립니다(`components/canvas/models.ts`의 `loadAntennaModel`). `scripts`는 Fable의 `assetlib.py`와 같은 파일(저장소의 것과 내용이 같음)을 씁니다.

- 봇(`public/models/bot.glb`): 밝은 색 하나만 넣습니다(앱이 인스턴스 색으로 짙은 회색도 만듦). 노드 `Root > Pelvis > Torso > Head·ArmL·ArmR`, `Pelvis > LegL > ShinL`, `Pelvis > LegR > ShinR`(`bot.lite.glb`는 같은 이름의 LOD1). 노드 원점이 관절이고 쉬는 자세의 회전은 모두 단위입니다. 재질 `Body`(baseColor·normal·ORM)와 `Glow`(발광, 텍스처 없음). 앱(`components/canvas/botModel.ts`)이 클립을 고르게 뽑아 부품마다의 행렬로 바꿉니다. 관절 자리를 지키려고 위치는 양자화하지 않고(노멀·UV만), 노멀 맵은 512 → 256으로 줄입니다(`build-web.mjs`).

- 미터, +Y 위, 정면 +Z, 원점은 바닥 가운데. `public/models/crt<크기>.glb`(LOD0)와 `crt<크기>.lite.glb`(LOD1)의 노드: `Body`(검정), `Body_silver`(같은 지오메트리, 은색 재질), `Screen`.
- `Screen`의 UV 0~1이 보이는 화면(u 오른쪽, v 위)입니다. 모델에 든 화면 재질은 거의 검은 유리라, 앱이 켜진 화면을 그 앞에 따로 그립니다(`components/canvas/OriginalTower.tsx`).
- 6인치만 화면 가운데가 x −19mm입니다(오른쪽 조작부). 앱은 화면 지오메트리를 그대로 써서 따로 맞출 것이 없습니다.
- meshopt의 양자화로 노드에 배율이 들어가므로 앱은 노드의 월드 행렬을 지오메트리에 구워 넣고 실수 속성으로 바꿔 씁니다(`components/canvas/models.ts`).

## 압축(build-web.mjs)

- 모델마다 정밀도 단계 두 파일을 만듭니다: `<이름>.glb`(full, 데스크톱: LOD0, 원래 텍스처)와 `<이름>.lite.glb`(lite, 터치 기기: LOD1 원본이 있는 CRT·봇·군중은 LOD1, 텍스처 가로세로 절반·최소 64). 노드 이름은 두 파일이 같고, 앱은 하나만 받습니다(`lib/modelTier`). `--only=<이름>`도 두 파일을 함께 만듭니다.
- 원본은 파일마다 텍스처를 품어 같은 PNG가 여러 번 들어 있습니다. 크기마다 한 LOD의 두 파일(검정·은색)을 한 GLB로 합치고 검정·은색이 함께 쓰는 normal은 하나로 합칩니다(`dedup`).
- 텍스처는 KTX2(Basis Universal): baseColor와 ORM은 ETC1S, normal은 UASTC + zstd. 런타임에서 렌더러가 지원하는 압축 형식(BC7·ASTC·ETC2 등)으로 바뀌어 GPU 메모리도 줄어듭니다. 전사기는 `public/basis/`(three.js의 `examples/jsm/libs/basis`에서 복사, 약 0.58MB)입니다.
- 지오메트리는 `EXT_meshopt_compression` + `KHR_mesh_quantization`. 앱은 three.js의 `MeshoptDecoder`로 풉니다.
- 인코더는 시스템 프로그램(toktx 등)이 아니라 npm 패키지입니다.

| 개발 의존성 | 쓰임 |
| --- | --- |
| `@gltf-transform/core`, `extensions`, `functions` | GLB 읽기·합치기·dedup·prune·양자화·쓰기 |
| `meshoptimizer` | meshopt 인코더(빌드)와 디코더(검사) |
| `ktx2-encoder` | Basis Universal의 WASM 빌드로 KTX2 만들기(toktx 대신) |
| `sharp` | PNG를 픽셀로 풀기(KTX2 인코더 입력), `--webp` 경로의 WebP 만들기 |

앱이 실행될 때는 이 패키지들을 쓰지 않습니다(three.js에 든 로더만 씀).
