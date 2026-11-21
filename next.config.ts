import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 정적 내보내기: `next build`가 out/에 페이지마다 HTML과 JS·CSS를 씁니다. 서버 없이 정적 호스팅(Cloudflare Pages)에 올립니다.
  // Next 16의 Cache Components(`cacheComponents`, `partialPrefetching`)는 부분 사전 렌더링을 켜서 이 모드와 함께 쓸 수 없습니다.
  // 서버 배포로 되돌리는 법은 docs/deploy.md의 "서버 배포로 되돌리기"에 있습니다.
  output: "export",
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
