import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono, Michroma } from "next/font/google";
import { SceneLoader } from "@/components/canvas/SceneLoader";
import { BootScreen } from "@/components/ui/BootScreen";
import { HudOverlay } from "@/components/ui/HudOverlay";
import { LoadMonitor } from "@/components/ui/LoadMonitor";
import { SkyClock } from "@/components/ui/SkyClock";
import { getGradients } from "@/lib/gradients";
import { getAllPosts } from "@/lib/mdx";
import { skyBootScript } from "@/lib/sky";
import { SITE_NAME } from "@/lib/title";
import { getTrends } from "@/lib/trends";
import "./globals.css";

// Y2K 디스플레이 서체와 상태 배지용 모노스페이스. 빌드 때 내려받아 같은 도메인에서 제공합니다.
const display = Michroma({ weight: "400", subsets: ["latin"], variable: "--font-michroma" });
const mono = IBM_Plex_Mono({ weight: ["400", "500"], subsets: ["latin"], variable: "--font-plex-mono" });

// 첫 화면 전에 방문자의 현지 시각(또는 `?time=`)으로 배경색과 HUD 톤을 <html>에 심는 스크립트. 빌드 때 한 번 만듭니다.
// 페이지는 정적 프리렌더라 서버는 방문자의 시각을 모릅니다. 이 스크립트가 없으면 기본색이 잠깐 보였다가 바뀝니다.
const SKY_BOOT = skyBootScript();

export const metadata: Metadata = {
  title: { default: SITE_NAME, template: `%s — ${SITE_NAME}` },
  description:
    "TV 타워가 선 작은 세계를 걸어 다니며 작업과 글을 둘러보는 3D 인터랙티브 개발자 포트폴리오와 기술 블로그.",
};

export const viewport: Viewport = {
  themeColor: "#2c2e34",
  // 장면을 노치와 홈 인디케이터 아래까지 채웁니다. HUD와 터치 조작은 env(safe-area-inset-*)만큼 안으로 들입니다.
  viewportFit: "cover",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const posts = getAllPosts();
  // gradient 정의는 content/gradients에서, Trend 목록은 YouTube Data API에서 빌드할 때 한 번 받습니다.
  // 사이트는 정적 내보내기라 둘 다 HTML에 고정되고, 바꾸려면 다시 빌드합니다(docs/deploy.md의 예약 재빌드).
  const gradients = getGradients();
  const trends = await getTrends();

  return (
    // 인라인 스크립트가 <html>의 style(--sky-0~3)과 data-sky-tone·data-sky-phase를 바꾸므로, React가 그 차이를 오류로 보지 않게 합니다.
    <html lang="ko" className={`${display.variable} ${mono.variable} antialiased`} suppressHydrationWarning>
      <head>
        {/* 파싱 중에 동기로 돌아 첫 페인트 전에 끝납니다(Next 문서 「Preventing Flash」의 Themes 방식). */}
        <script dangerouslySetInnerHTML={{ __html: SKY_BOOT }} />
      </head>
      <body>
        {/* 불러오기 화면. 정적 HTML에 처음부터 들어 있어 장면이 준비될 때까지 덮고, 준비되면 인트로로 넘깁니다. */}
        <BootScreen posts={posts.map(({ slug, title }) => ({ slug, title }))} />
        {/* 3D 캔버스와 HUD는 루트 레이아웃에 한 번만 마운트되어 라우트가 바뀌어도 유지됩니다. */}
        <SceneLoader posts={posts} gradients={gradients} trends={trends} />
        <HudOverlay posts={posts} trends={trends} />
        {/* 부하 신호를 모아 스토어에 반영합니다. 배경·안개·HUD가 그 값을 읽습니다. */}
        <LoadMonitor />
        {/* 1분마다 시각을 다시 읽어 배경색과 HUD 톤을 고칩니다. 장면의 안개·조명·무늬 색은 SceneRoot가 같은 값을 읽습니다. */}
        <SkyClock />
        {children}
      </body>
    </html>
  );
}
