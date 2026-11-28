import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono, Michroma } from "next/font/google";
import { SceneLoader } from "@/components/canvas/SceneLoader";
import { BootScreen } from "@/components/ui/BootScreen";
import { EraScroll } from "@/components/ui/EraScroll";
import { HudOverlay } from "@/components/ui/HudOverlay";
import { ShiftSkip } from "@/components/ui/ShiftSkip";
import { LoadMonitor } from "@/components/ui/LoadMonitor";
import { SkyClock } from "@/components/ui/SkyClock";
import { SITE } from "@/config/era";
import { getGradients } from "@/lib/gradients";
import { skyBootScript } from "@/lib/sky";
import { getVideoFeed } from "@/lib/trends";
import { PrivacyPanel } from "@/components/ui/YouTubeLegal";
import "./globals.css";

// Y2K 디스플레이 서체와 상태 배지용 모노스페이스. 빌드 때 내려받아 같은 도메인에서 제공합니다.
const display = Michroma({ weight: "400", subsets: ["latin"], variable: "--font-michroma" });
const mono = IBM_Plex_Mono({ weight: ["400", "500"], subsets: ["latin"], variable: "--font-plex-mono" });

// 첫 화면 전에 방문자의 현지 시각(또는 `?time=`)으로 배경색과 HUD 톤을 <html>에 심는 스크립트. 빌드 때 한 번 만듭니다.
// 페이지는 정적 프리렌더라 서버는 방문자의 시각을 모릅니다. 이 스크립트가 없으면 기본색이 잠깐 보였다가 바뀝니다.
const SKY_BOOT = skyBootScript();

// 사이트는 한 장짜리라 제목 템플릿 없이 한 제목만 씁니다(404 화면도 같은 제목). 글은 config/era.ts의 SITE에 있습니다.
export const metadata: Metadata = {
  title: SITE.title,
  description: SITE.description,
};

export const viewport: Viewport = {
  themeColor: "#2c2e34",
  // 장면을 노치와 홈 인디케이터 아래까지 채웁니다. HUD와 터치 조작은 env(safe-area-inset-*)만큼 안으로 들입니다.
  viewportFit: "cover",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // gradient 정의는 content/gradients에서, Trend 목록은 YouTube Data API에서 빌드할 때 한 번 받습니다.
  // 사이트는 정적 내보내기라 둘 다 HTML에 고정되고, 바꾸려면 다시 빌드합니다(docs/deploy.md의 예약 재빌드).
  const gradients = getGradients();
  // 영상 목록의 출처는 lib/trends.ts 하나이고 모양은 lib/videoFeed의 계약(VideoFeed)입니다(Phase 14e).
  const feed = await getVideoFeed();

  return (
    // 인라인 스크립트가 <html>의 style(--sky-0~3)과 data-sky-tone·data-sky-phase를 바꾸므로, React가 그 차이를 오류로 보지 않게 합니다.
    <html lang="ko" className={`${display.variable} ${mono.variable} antialiased`} suppressHydrationWarning>
      <head>
        {/* 파싱 중에 동기로 돌아 첫 페인트 전에 끝납니다(Next 문서 「Preventing Flash」의 Themes 방식). */}
        <script dangerouslySetInnerHTML={{ __html: SKY_BOOT }} />
        {/* JS가 꺼져 있으면 불러오기 덮개를 걷을 코드가 돌지 않으므로 덮개를 숨겨, 정적 HTML의 시기 자막과 메시지 원문이 보이게 합니다.
            출처·레퍼런스 판(Phase 17e)도 JS 없이는 열 수 없으므로 문서 끝에 그대로 펼칩니다. */}
        <noscript>
          <style>{".boot-screen{display:none}.refs-panel[hidden]{display:block!important;position:static!important;background:none!important}"}</style>
        </noscript>
      </head>
      <body>
        {/* 불러오기 화면. 정적 HTML에 처음부터 들어 있어 장면이 준비될 때까지 덮고, 준비되면 인트로로 넘깁니다. */}
        <BootScreen />
        {/* 3D 캔버스는 화면에 고정되어 뒤에 깔리고, 그 위로 페이지(시기별 구획, app/page.tsx)가 스크롤됩니다. */}
        <SceneLoader gradients={gradients} feed={feed} />
        <HudOverlay trends={feed.videos} />
        {/* 개인정보처리방침(Phase 14e). 새 주소 없이 이 페이지의 #privacy로 여는 판이고, HUD가 잠긴 동안에도 열립니다. */}
        <PrivacyPanel feed={{ label: feed.label, shortLabel: feed.shortLabel, fetchedAt: feed.fetchedAt }} />
        {/* 스크롤 위치를 시기 진행률로 바꿔 스토어에 쓰고, 줌인·인트로 동안 스크롤을 잠그고, 오른쪽 진행 표시를 그립니다. */}
        <EraScroll />
        {/* 2022 → 미래 전환 연출 동안의 레터박스와 건너뛰기 버튼(Esc) */}
        <ShiftSkip />
        {/* 부하 신호를 모아 스토어에 반영합니다. 배경·안개·HUD가 그 값을 읽습니다. */}
        <LoadMonitor />
        {/* 1분마다 시각을 다시 읽어 배경색과 HUD 톤을 고칩니다. 장면의 안개·조명·무늬 색은 SceneRoot가 같은 값을 읽습니다. */}
        <SkyClock />
        {children}
      </body>
    </html>
  );
}
