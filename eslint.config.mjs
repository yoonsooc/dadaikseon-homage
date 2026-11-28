import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // three.js에서 복사해 둔 KTX2 전사기(빌드된 라이브러리, assets-src/README.md)
    "public/basis/**",
    // Cloudflare Worker(Phase 17d): 사이트 빌드·린트와 따로. 검사는 npm test가 workers/*/test를 node --test로 돌림
    "workers/**",
  ]),
]);

export default eslintConfig;
