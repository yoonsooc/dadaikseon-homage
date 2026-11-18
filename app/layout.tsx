import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono, Michroma } from "next/font/google";
import { SceneLoader } from "@/components/canvas/SceneLoader";
import { HudOverlay } from "@/components/ui/HudOverlay";
import { getAllPosts } from "@/lib/mdx";
import "./globals.css";

// Y2K 디스플레이 서체와 상태 배지용 모노스페이스. 빌드 때 내려받아 같은 도메인에서 제공합니다.
const display = Michroma({ weight: "400", subsets: ["latin"], variable: "--font-michroma" });
const mono = IBM_Plex_Mono({ weight: ["400", "500"], subsets: ["latin"], variable: "--font-plex-mono" });

export const metadata: Metadata = {
  title: { default: "GRID SYSTEM", template: "%s — GRID SYSTEM" },
  description:
    "비스듬히 쌓인 CRT 모니터 군집을 탐색하는 3D 인터랙티브 개발자 포트폴리오와 기술 블로그.",
};

export const viewport: Viewport = {
  themeColor: "#2c2e34",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  const posts = getAllPosts();

  return (
    <html lang="ko" className={`${display.variable} ${mono.variable} antialiased`}>
      <body>
        {/* 3D 캔버스와 HUD는 루트 레이아웃에 한 번만 마운트되어 라우트가 바뀌어도 유지됩니다. */}
        <SceneLoader posts={posts} />
        <HudOverlay posts={posts} />
        {children}
      </body>
    </html>
  );
}
