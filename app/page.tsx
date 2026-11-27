import type { CSSProperties } from "react";
import { ERA_CREDITS, ERA_MESSAGE, ERA_SCROLL_SCREENS, ERA_SEGMENTS, SITE } from "@/config/era";
import { eraSpans } from "@/lib/era";
import { EraFinalToggle } from "@/components/ui/EraFinalToggle";
import { PRIVACY_HASH, YOUTUBE_LOGO, YOUTUBE_TERMS_URL } from "@/lib/youtubePolicy";

/**
 * 한 장짜리 페이지. 시기(구간)마다 구획 하나를 쌓은 긴 스크롤 문서이고, 3D 캔버스는 뒤에 고정되어 있습니다.
 * 자막은 빌드 때 정적 HTML로 들어가는 진짜 글자라 3D나 JS 없이도 읽고 고를 수 있습니다. JS가 돌면 영화 자막처럼 화면 아래
 * 가운데(터치 기기는 위 가운데) 한 자리에서 지금 자막만 보입니다(globals.css, components/ui/EraScroll).
 * 마지막 구간의 질문과 메시지 원문, 출처·크레딧은 화면 가운데에 고정한 판 하나이고 버튼으로 켜고 끕니다(components/ui/EraFinalToggle).
 * 스크롤 위치를 진행률로 바꾸는 일은 components/ui/EraScroll이 구획(`[data-era]`)의 위치를 재서 합니다.
 */
export default function Home() {
  const spans = eraSpans();
  return (
    <main className="era-page" style={{ "--era-screens": ERA_SCROLL_SCREENS } as CSSProperties}>
      <h1 className="sr-only">{SITE.title}</h1>
      {ERA_SEGMENTS.map((segment, index) => {
        const { kicker, title, body, quote } = segment.caption;
        const last = index === ERA_SEGMENTS.length - 1;
        const caption = (
          <div className="era-caption">
            {/* 자막 줄 위의 작은 머리글: 연도(구간 이름)와 제목 */}
            <div className="era-head">
              <p className="era-kicker">{kicker}</p>
              <h2 id={`era-${segment.id}-title`} className="era-title">
                {title}
              </h2>
            </div>
            <p className="era-body">{body}</p>
            {quote && <blockquote className="era-quote">{quote}</blockquote>}
          </div>
        );
        return (
          <section
            key={segment.id}
            id={`era-${segment.id}`}
            className="era-section"
            data-era={segment.id}
            data-last={last ? "true" : undefined}
            aria-labelledby={`era-${segment.id}-title`}
            style={{ "--era-span": spans[index].end - spans[index].start } as CSSProperties}
          >
            {last ? (
              <>
                <div id="era-final" className="era-final">
                  {caption}
                  <article className="era-caption era-message" aria-label="메시지 원문">
                    {ERA_MESSAGE.paragraphs.map((paragraph) => (
                      <p key={paragraph}>{paragraph}</p>
                    ))}
                    <h3>{ERA_MESSAGE.listTitle}</h3>
                    <ul>
                      {ERA_MESSAGE.list.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                    <p>{ERA_MESSAGE.closing}</p>
                    <p className="era-disclaimer">{ERA_MESSAGE.disclaimer}</p>
                  </article>
                  {/* 출처·크레딧(config/era.ts의 ERA_CREDITS). 링크는 글자 그대로의 주소입니다. */}
                  <footer className="era-caption era-credits" aria-label="출처와 크레딧">
                    <h3>{ERA_CREDITS.sourcesTitle}</h3>
                    <ul>
                      {ERA_CREDITS.sources.map((source) => (
                        <li key={source.name}>
                          <span className="era-credit-name">{source.name}</span> — {source.facts}
                          {source.url && (
                            <>
                              {" "}
                              <a href={source.url} target="_blank" rel="noopener noreferrer">
                                {source.url}
                              </a>
                            </>
                          )}
                        </li>
                      ))}
                    </ul>
                    {ERA_CREDITS.disclaimer.map((line) => (
                      <p key={line}>{line}</p>
                    ))}
                    {/* YouTube 출처와 약관·개인정보처리방침(Phase 14e). 로고는 공식 그림 그대로이고 누르면 YouTube로 갑니다. */}
                    <h3>YouTube</h3>
                    <p className="era-youtube">
                      <a href="https://www.youtube.com/" target="_blank" rel="noopener noreferrer" aria-label="YouTube (새 창)">
                        {/* eslint-disable-next-line @next/next/no-img-element -- 공식 로고를 고치지 않고 그대로 씁니다 */}
                        <img
                          src={YOUTUBE_LOGO.src}
                          alt={YOUTUBE_LOGO.alt}
                          width={(64 * YOUTUBE_LOGO.width) / YOUTUBE_LOGO.height}
                          height={64}
                          style={{ display: "inline-block", verticalAlign: "middle", margin: `${(-YOUTUBE_LOGO.inset.top * 64) / YOUTUBE_LOGO.height}px ${(-YOUTUBE_LOGO.inset.right * 64) / YOUTUBE_LOGO.height}px ${(-YOUTUBE_LOGO.inset.bottom * 64) / YOUTUBE_LOGO.height}px ${(-YOUTUBE_LOGO.inset.left * 64) / YOUTUBE_LOGO.height}px` }}
                        />
                      </a>{" "}
                      탑·하늘의 영상 화면과 줌인 재생은 YouTube API Services를 씁니다. 썸네일과 영상은 각 게시자의 것이고 고치지 않고 보여 줍니다.{" "}
                      <a href={YOUTUBE_TERMS_URL} target="_blank" rel="noopener noreferrer">
                        YouTube 약관
                      </a>{" "}
                      · <a href={PRIVACY_HASH}>개인정보처리방침</a>
                    </p>
                    <h3>{ERA_CREDITS.creditsTitle}</h3>
                    <ul>
                      {ERA_CREDITS.credits.map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                  </footer>
                </div>
                <EraFinalToggle />
              </>
            ) : (
              caption
            )}
          </section>
        );
      })}
    </main>
  );
}
