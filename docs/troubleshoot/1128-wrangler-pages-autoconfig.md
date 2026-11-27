# 1128 · wrangler가 Pages 명령을 Workers로 넘기며 저장소를 고침

## 증상

wrangler 4.169에서 이 폴더(Next.js 프로젝트) 안에서 `npx wrangler pages project create …`를 돌리자, Pages 프로젝트를 만드는 대신 "Cloudflare Pages, now part of Cloudflare Workers"로 넘기는 자동 설정(autoconfig)이 돌았습니다. 그 자동 설정이 묻지 않고 다음을 바꿨습니다.

- `package.json`(`deploy`·`preview` 스크립트를 OpenNext 것으로 덮어씀), `package-lock.json`(`@opennextjs/cloudflare` 설치)
- `next.config.ts`(OpenNext 개발용 import 한 줄), `.gitignore`
- 새 파일: `wrangler.jsonc`, `open-next.config.ts`, `public/_headers`, `.dev.vars`, `.open-next/`, `.wrangler/`

그다음 `npx opennextjs-cloudflare build`가 실패해 아무것도 배포되지 않았습니다(Workers·Pages 모두 만들어지지 않음).

## 해결

1. 바뀐 파일을 `git checkout`으로 되돌리고 새 파일을 지운 뒤 `npm ci`로 `node_modules`를 잠금 파일에 맞췄습니다. `npm run build`로 `out/`을 다시 만들었습니다.
2. wrangler는 **빈 임시 폴더에서** 돌립니다(지금 폴더를 프로젝트로 알아보지 않게). 그래도 `pages project create`는 Workers로 넘기려다 "정적 파일 폴더를 찾지 못함"으로 실패하므로, 처음 한 번만 `--force`로 예전 Pages에 만들었습니다.

```bash
cd "$(mktemp -d)"
npx wrangler pages project create dadaikseon-homage --production-branch=main --force   # 처음 한 번만
npx wrangler pages deploy "<저장소>/examples/grid_system/out" --project-name=dadaikseon-homage --branch=main
```

프로젝트가 생긴 뒤의 `pages deploy`는 넘기지 않고 Pages로 바로 갑니다(`--force` 불필요).

## 배포 기록

- 2026-11-28, 커밋 `46f0c3c`의 빌드(`out/` 82개 파일)를 직접 업로드로 올림. 주소 https://dadaikseon-homage.pages.dev
- 배포 뒤 확인: `/` 200, GLB `model/gltf-binary`, KTX2 `image/ktx2`, wasm `application/wasm`, 없는 주소 404. 브라우저(WebGPU)에서 불러오기·줌인 재생·YouTube 로고 정상, 콘솔 오류 없음.
