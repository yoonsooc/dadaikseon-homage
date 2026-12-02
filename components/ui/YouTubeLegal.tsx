"use client";

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { checkedStatusOf, madeForKidsOf, selectAnyThumbnailsShown, selectTvThumbnailsShown, usePlayerCover, useYouTubeOff } from "@/components/canvas/youtubeGate";
import { FEATURES } from "@/config/features";
import { REFERENCES_HASH, REFERENCES_TITLE } from "@/config/references";
import { FUTURE_START } from "@/lib/eraTower";
import { useGridStore } from "@/lib/store";
import { findTv } from "@/lib/tvs";
import { feedCaption, type VideoFeed } from "@/lib/videoFeed";
import {
  GOOGLE_PRIVACY_URL,
  PRIVACY_HASH,
  YOUTUBE_LOGO,
  YOUTUBE_TERMS_URL,
  embedAllowed,
  readNoticeDismissed,
  writeNoticeDismissed,
  youtubeWatchUrl,
} from "@/lib/youtubePolicy";

// YouTube API 서비스 정책을 지키는 화면 요소. 사이트는 한 장짜리라 새 주소를 만들지 않고 모두 `/` 위의 판으로 둡니다.
// - YouTubeMark: YouTube 로고(공식 "developed with YouTube", 고치지 않고 크기만 맞춤). 누르면 YouTube로 갑니다.
// - LegalLinks: 늘 보이는 "개인정보처리방침 · YouTube 약관 · 출처 및 레퍼런스" 링크(데스크톱·터치 모두)
// - FocusedYouTube: 줌인한 YouTube TV 옆(HUD 아래 띠)의 로고·제목·YouTube에서 보기
// - YouTubeNotice: 처음 온 방문자에게 한 번 보이는 한 줄 고지(닫으면 localStorage에 기억)
// - PrivacyPanel: 주소 끝이 #privacy이면 열리는 개인정보처리방침 판. 어디서든 <a href="#privacy">로 엽니다.
// - YouTubeContent: 캡처 모드(`?youtube=off`)에서는 YouTube 그림·로고 대신 fallback을 그립니다(정적 HTML의 출처 판용).
// 캡처 모드에서는 화면에 YouTube 콘텐츠가 없으므로 로고·YouTube 약관 링크·고지·줌인 띠를 그리지 않고, 개인정보처리방침과 출처 및 레퍼런스 링크는 남깁니다.

/** 캡처 모드가 아니면 children, 캡처 모드이면 fallback */
export function YouTubeContent({ children, fallback = null }: { children: ReactNode; fallback?: ReactNode }) {
  return <>{useYouTubeOff() ? fallback : children}</>;
}


export type FeedInfo = Pick<VideoFeed, "label" | "fetchedAt" | "shortLabel">;

/**
 * 공식 로고(700×250 그림, 흰 글자). 그림을 고치지 않고 높이만 정하며 비율은 그대로입니다.
 * 그림의 글자는 가운데 약 496×61px뿐이고 둘레는 투명한 여백이라, 높이 28px로는 글자가 7px 남짓으로 읽히지 않았습니다.
 * 그래서 그림은 크게(기본 64px, 글자 약 16px) 그리고, 투명한 여백만큼 음의 바깥 여백(margin)을 줘 둘레 배치가 커지지 않게 합니다.
 */
export function YouTubeMark({ href, height = 64 }: { href: string; height?: number }) {
  const k = height / YOUTUBE_LOGO.height;
  const inset = YOUTUBE_LOGO.inset;
  return (
    <a className="yt-mark pointer-events-auto" href={href} target="_blank" rel="noopener noreferrer" aria-label="YouTube에서 보기 (새 창)">
      {/* eslint-disable-next-line @next/next/no-img-element -- 공식 로고를 고치지 않고 그대로 씁니다(next/image 변환 없음) */}
      <img
        src={YOUTUBE_LOGO.src}
        alt={YOUTUBE_LOGO.alt}
        width={height * (YOUTUBE_LOGO.width / YOUTUBE_LOGO.height)}
        height={height}
        draggable={false}
        style={{ display: "block", margin: `${-inset.top * k}px ${-inset.right * k}px ${-inset.bottom * k}px ${-inset.left * k}px` }}
      />
    </a>
  );
}

/** 지금 화면에 YouTube 썸네일이 보이는 때(2026 세계이고 효과가 없는 동안, 탈출이 끝난 뒤의 필드 TV 포함) */
function selectYouTubeOnScreen(state: Parameters<typeof selectAnyThumbnailsShown>[0]): boolean {
  return state.era.progress >= FUTURE_START && selectAnyThumbnailsShown(state);
}

/** HUD 머리말 아래의 출처 표시와 늘 보이는 링크 */
export function LegalLinks({
  linksClassName = "",
  markHeight = 64,
  extra,
}: {
  /** 링크 줄의 class. null이면 링크를 그리지 않습니다. 로고는 이 값과 상관없이 늘 그립니다. 두 기기 모두 링크를 그립니다. */
  linksClassName?: string | null;
  markHeight?: number;
  /** 링크 줄 끝에 붙일 것(터치 기기의 손짓 안내 "?" 버튼). 줄을 하나 더 만들지 않아 머리말이 길어지지 않습니다. */
  extra?: ReactNode;
}) {
  const onScreen = useGridStore(selectYouTubeOnScreen);
  const captureOff = useYouTubeOff();
  return (
    <div className="hud-legal flex flex-col items-end gap-1">
      {onScreen && (
        <div className="flex items-center gap-2">
          {/* 목록 이름(검색어)과 기준일은 HUD에 적지 않고 개인정보처리방침 판에만 적습니다(사용자 결정). 출처 로고는 정책상 그대로 둡니다. */}
          <YouTubeMark href="https://www.youtube.com/" height={markHeight} />
        </div>
      )}
      {(linksClassName !== null || extra) && (
        <div className="flex items-center gap-2">
          {linksClassName !== null && (
            <p className={`hud-legal-links pointer-events-auto ${linksClassName}`}>
              <a href={PRIVACY_HASH}>개인정보처리방침</a>
              {/* 캡처 모드에서는 화면에 YouTube 콘텐츠가 없어 YouTube 약관 링크를 뺍니다. */}
              {!captureOff && (
                <>
                  <span aria-hidden="true"> · </span>
                  <a href={YOUTUBE_TERMS_URL} target="_blank" rel="noopener noreferrer">
                    YouTube 약관
                  </a>
                </>
              )}
              {/* 출처·크레딧·레퍼런스 판. 어느 시기에서든 #references로 엽니다. */}
              <span aria-hidden="true"> · </span>
              <a href={REFERENCES_HASH}>{REFERENCES_TITLE}</a>
            </p>
          )}
          {extra}
        </div>
      )}
    </div>
  );
}

/** 줌인한 TV가 YouTube 화면이면 그 옆(HUD 아래 띠)에 로고·제목·YouTube에서 보기를 둡니다. 플레이어 위에는 아무것도 없습니다. */
export function FocusedYouTube({ titleOf }: { titleOf: (videoId: string) => string | undefined }) {
  const focusedId = useGridStore((state) => state.focusedId);
  const screen = useGridStore((state) => (state.focusedId ? state.screens[state.focusedId] : undefined));
  const kind = findTv(focusedId)?.kind;
  const shown = useGridStore((state) => kind !== undefined && selectTvThumbnailsShown(state, kind));
  if (!focusedId || !kind || screen?.kind !== "youtube" || !shown) return null;
  const href = youtubeWatchUrl(screen.videoId);
  const embeddable = embedAllowed(madeForKidsOf(screen.videoId));
  const pasted = checkedStatusOf(screen.videoId) !== undefined;
  return (
    <div className="hud-plate hud-yt-focus pointer-events-auto flex items-center gap-3 px-3 py-2 normal-case">
      <YouTubeMark href={href} height={60} />
      <span className="hud-yt-title">{titleOf(screen.videoId) ?? screen.videoId}</span>
      {/* 재생하지 않는 영상: 목록에서 아동용 여부를 모르는 영상은 원래 문구 그대로, 붙여 넣었는데 서버가 상태를 확인하지 못했거나
          임베드할 수 없다고 한 영상은 "확인할 수 없는 영상이라 YouTube에서 보기" */}
      {!embeddable &&
        (pasted ? (
          <span className="text-studio-300">확인할 수 없는 영상이라</span>
        ) : (
          <span className="text-studio-300">아동용 여부를 확인하지 못한 영상이라 여기서는 재생하지 않습니다.</span>
        ))}
      <a className="hud-yt-link" href={href} target="_blank" rel="noopener noreferrer">
        YouTube에서 보기 ↗
      </a>
    </div>
  );
}

const localStore = () => window.localStorage;
const noSubscribe = () => () => {};

/** 처음 온 방문자에게 한 번 보이는 한 줄 고지. 닫으면 다시 뜨지 않습니다(저장소가 막혀 있으면 방문마다 보임). */
export function YouTubeNotice() {
  const ready = useGridStore((state) => state.stage === "ready");
  // 저장소는 이 방문 동안 바뀌지 않으므로 구독할 것이 없습니다. 서버 HTML에서는 닫힌 것으로 둡니다.
  const dismissed = useSyncExternalStore(noSubscribe, () => readNoticeDismissed(localStore), () => true);
  const [closed, setClosed] = useState(false);
  const captureOff = useYouTubeOff();
  const shown = ready && !dismissed && !closed && !captureOff;
  // 보이는 동안 html[data-yt-notice]를 붙입니다. 터치 기기에서는 조작 버튼 줄이 이 고지 위로 올라서고, 닫으면 화면 아래로 내려갑니다(globals.css).
  useEffect(() => {
    if (!shown) return;
    const root = document.documentElement;
    root.dataset.ytNotice = "shown";
    return () => void delete root.dataset.ytNotice;
  }, [shown]);
  if (!shown) return null;
  return (
    <div className="hud-plate yt-notice pointer-events-auto normal-case" role="note">
      <span>
        이 사이트는 YouTube API Services를 사용합니다 ·{" "}
        <a href={YOUTUBE_TERMS_URL} target="_blank" rel="noopener noreferrer">
          YouTube 약관
        </a>{" "}
        · <a href={PRIVACY_HASH}>개인정보처리방침</a>
      </span>
      <button
        type="button"
        className="yt-notice-close"
        onClick={() => {
          writeNoticeDismissed(localStore);
          setClosed(true);
        }}
      >
        확인
      </button>
    </div>
  );
}

function subscribeHash(listener: () => void): () => void {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
}

function closePanel() {
  // 주소에서 #privacy만 지웁니다(스크롤 위치는 그대로).
  history.replaceState(null, "", window.location.pathname + window.location.search);
  window.dispatchEvent(new HashChangeEvent("hashchange"));
}

/**
 * 개인정보처리방침. 정적 HTML에 처음부터 들어 있고(검색·JS 없이도 읽힘) 주소 끝이 #privacy일 때 판으로 보입니다.
 * 문의는 저장소의 GitHub 이슈(CONTACT_URL)로 받습니다. 이슈는 공개이므로 공개되면 곤란한 내용은 적지 말아 달라고 함께 적습니다.
 */
/** 문의 창구: 공개 저장소의 GitHub 이슈(이메일을 드러내지 않음) */
const CONTACT_URL = "https://github.com/yoonsooc/dadaikseon-homage/issues";

export function PrivacyPanel({ feed }: { feed: FeedInfo }) {
  const open = useSyncExternalStore(
    subscribeHash,
    () => window.location.hash === PRIVACY_HASH,
    () => false,
  );
  usePlayerCover(open);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closePanel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  return (
    <section className="privacy-panel" role="dialog" aria-modal="false" aria-labelledby="privacy-title" hidden={!open} data-open={open}>
      <div className="privacy-sheet">
        <header className="privacy-head">
          <h2 id="privacy-title">개인정보처리방침</h2>
          <button type="button" className="privacy-close" onClick={closePanel} aria-label="개인정보처리방침 닫기">
            닫기 ✕
          </button>
        </header>
        <p>
          이 사이트는 <strong>YouTube API Services</strong>를 사용합니다. 화면의 영상 목록({feedCaption(feed)})은 YouTube Data API로 사이트를
          만들 때 받아 오고, 줌인한 TV의 영상은 YouTube 임베드 플레이어로 재생합니다. 이 기능을 쓰면{" "}
          <a href={YOUTUBE_TERMS_URL} target="_blank" rel="noopener noreferrer">
            YouTube 서비스 약관
          </a>
          에 동의하는 것으로 봅니다.
        </p>
        <h3>YouTube와 Google이 받는 정보</h3>
        <ul>
          <li>
            TV를 줌인해 영상을 켜면 YouTube 임베드 플레이어가 열리고, 플레이어가 열릴 때 YouTube(Google)가 기본 사용자 정보(IP 주소, 브라우저 정보,
            본 영상, 쿠키 등)를 수집하고 공유합니다. 플레이어는 개인정보 보호 강화 모드(youtube-nocookie.com)로 엽니다.
          </li>
          {/* 아동용 여부는 계속 조회하되(정책 III.E.4.j), 아동용으로 지정된 영상도 목록에 두고 재생합니다. */}
          <li>
            YouTube가 아동용으로 지정한 영상도 목록에 넣어 같은 방식으로 임베드해 재생합니다. 이 사이트 자체는 추적, 분석, 광고를 하지 않습니다.
          </li>
          <li>화면의 썸네일 그림은 YouTube 서버(i.ytimg.com)에서 바로 받아 오므로, 그 요청도 YouTube에 전달됩니다.</li>
          <li>
            Google이 정보를 다루는 방식은{" "}
            <a href={GOOGLE_PRIVACY_URL} target="_blank" rel="noopener noreferrer">
              Google 개인정보처리방침
            </a>
            을 따릅니다.
          </li>
        </ul>
        <h3>이 사이트가 저장하는 것</h3>
        <ul>
          <li>계정, 로그인, 분석 도구, 광고 추적이 없고, 방문자 정보를 서버에 보내거나 모으지 않습니다.</li>
          <li>
            이 브라우저의 localStorage에만 화면 설정을 남깁니다: HUD 상태 정보 및 키 안내 켜고 끄기, 손짓 안내를 봤는지, 이 고지를 닫았는지, 스크롤로 시기를 바꿔 봤는지(스크롤 안내). 브라우저의 사이트
            데이터 지우기로 언제든 지울 수 있습니다.
          </li>
          {FEATURES.pasteUrl && <li>붙여 넣은 YouTube 주소(Feed URL)는 이 페이지 안에서만 쓰고 저장하지 않습니다.</li>}
          {FEATURES.pasteUrl && (
            <li>
              붙여 넣은 영상의 ID는 그 영상의 상태(아동용 여부, 임베드 가능 여부)를 조회하려고 이 사이트의 영상 확인 서버(Cloudflare Worker)로
              보냅니다. 그 밖의 것은 보내지 않습니다.
            </li>
          )}
        </ul>
        <h3>목록과 갱신</h3>
        <p>YouTube에서 받은 목록은 날마다 다시 받고, 30일이 넘은 목록은 쓰지 않습니다. 화면의 날짜는 목록을 받은 날입니다.</p>
        <h3>문의</h3>
        <p>
          연락처:{" "}
          <a href={CONTACT_URL} target="_blank" rel="noopener noreferrer">
            GitHub 이슈
          </a>{" "}
          ({CONTACT_URL})
        </p>
        <p>GitHub 이슈는 누구나 볼 수 있으므로 공개되면 곤란한 내용(개인정보 등)은 적지 말아 주세요.</p>
        <p lang="en" className="privacy-en">
          This site uses YouTube API Services. By using its YouTube features you agree to the{" "}
          <a href={YOUTUBE_TERMS_URL} target="_blank" rel="noopener noreferrer">
            YouTube Terms of Service
          </a>
          . The embedded YouTube player collects and shares basic user data with YouTube when it loads; see the{" "}
          <a href={GOOGLE_PRIVACY_URL} target="_blank" rel="noopener noreferrer">
            Google Privacy Policy
          </a>
          . Videos designated as made for kids are also embedded and played the same way. This site itself does no tracking, analytics or
          advertising; it keeps only display preferences in your browser&apos;s localStorage and has no accounts.
        </p>
      </div>
    </section>
  );
}
