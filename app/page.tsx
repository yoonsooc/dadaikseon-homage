import type { CSSProperties } from "react";
import { ERA_CREDITS, ERA_MESSAGE, ERA_SCROLL_SCREENS, ERA_SEGMENTS, SITE } from "@/config/era";
import { eraSpans } from "@/lib/era";
import { EraFinalMinimize, EraFinalRestore } from "@/components/ui/EraFinalToggle";
import { ReferencesPanel } from "@/components/ui/ReferencesPanel";
import { AI_MODELS, AI_MODELS_NOTE, AI_MODELS_TITLE, REFERENCES, REFERENCES_HASH, REFERENCES_TITLE, type ReferenceImage } from "@/config/references";
import { YouTubeContent } from "@/components/ui/YouTubeLegal";
import { PRIVACY_HASH, YOUTUBE_LOGO, YOUTUBE_TERMS_URL } from "@/lib/youtubePolicy";

/**
 * 한 장짜리 페이지. 시기(구간)마다 구획 하나를 쌓은 긴 스크롤 문서이고, 3D 캔버스는 뒤에 고정되어 있습니다.
 * 자막은 빌드 때 정적 HTML로 들어가는 진짜 글자라 3D나 JS 없이도 읽고 고를 수 있습니다. JS가 돌면 영화 자막처럼 화면 아래
 * 가운데(터치 기기는 위 가운데) 한 자리에서 지금 자막만 보입니다(globals.css, components/ui/EraScroll).
 * 마지막 구간의 질문과 메시지 원문은 화면 가운데에 고정한 판 하나이고, 판 안의 최소화 버튼과 "질문 보기" 버튼으로 접고 펼칩니다(components/ui/EraFinalToggle).
 * 출처·크레딧과 레퍼런스는 어느 시기에서든 #references로 여는 판입니다(components/ui/ReferencesPanel). 글은 이 파일의
 * 정적 HTML에 그대로 있어 JS 없이도 문서 끝에서 읽힙니다.
 * 스크롤 위치를 진행률로 바꾸는 일은 components/ui/EraScroll이 구획(`[data-era]`)의 위치를 재서 합니다.
 */
export default function Home() {
  const spans = eraSpans();
  return (
    <>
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
                    <EraFinalMinimize />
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
                    {/* 출처·크레딧과 레퍼런스는 어느 시기에서든 여는 판으로 옮겼습니다(아래 ReferencesPanel). */}
                    <p className="era-caption era-final-refs">
                      <a href={REFERENCES_HASH}>{REFERENCES_TITLE} 보기</a>
                    </p>
                  </div>
                  <EraFinalRestore />
                </>
              ) : (
                caption
              )}
            </section>
          );
        })}
      </main>
      <ReferencesPanel>
        <ReferencesBody />
      </ReferencesPanel>
    </>
  );
}

/** 공식 YouTube 로고(고치지 않고 크기만, 투명한 여백만큼 음의 여백). 누르면 YouTube로 갑니다. */
function YouTubeLogoLink({ height }: { height: number }) {
  const k = height / YOUTUBE_LOGO.height;
  const inset = YOUTUBE_LOGO.inset;
  return (
    <a href="https://www.youtube.com/" target="_blank" rel="noopener noreferrer" aria-label="YouTube (새 창)">
      {/* eslint-disable-next-line @next/next/no-img-element -- 공식 로고를 고치지 않고 그대로 씁니다 */}
      <img
        src={YOUTUBE_LOGO.src}
        alt={YOUTUBE_LOGO.alt}
        width={height * (YOUTUBE_LOGO.width / YOUTUBE_LOGO.height)}
        height={height}
        style={{
          display: "inline-block",
          verticalAlign: "middle",
          margin: `${-inset.top * k}px ${-inset.right * k}px ${-inset.bottom * k}px ${-inset.left * k}px`,
        }}
      />
    </a>
  );
}

/** 레퍼런스 칸의 그림(YouTube 썸네일 또는 우리 렌더)과 설명 */
function ReferenceFigure({ image, title, href }: { image: ReferenceImage; title: string; href: string }) {
  return (
    <figure className="refs-figure" data-kind={image.kind}>
      {image.kind === "youtube" ? (
        <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`${title} — YouTube에서 보기 (새 창)`}>
          {/* eslint-disable-next-line @next/next/no-img-element -- YouTube 썸네일은 고치지 않고 i.ytimg.com에서 그대로 받습니다 */}
          <img src={image.src} alt={image.alt} width={image.width} height={image.height} loading="lazy" />
        </a>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- 정적 내보내기라 이미지 최적화 서버가 없습니다(미리 줄인 JPEG)
        <img src={image.src} alt={image.alt} width={image.width} height={image.height} loading="lazy" />
      )}
      <figcaption>
        {image.kind === "youtube" && <YouTubeLogoLink height={44} />} {image.caption}
      </figcaption>
    </figure>
  );
}

/**
 * 출처 및 레퍼런스 판의 글. 레퍼런스(config/references.ts), 출처·알림·크레딧(config/era.ts의 ERA_CREDITS), YouTube 출처.
 * YouTube 썸네일은 고치지 않고(덮개·필터·자르기 없음) i.ytimg.com에서 바로 받아 영상으로 가는 링크로만 씁니다.
 * 〈다다익선〉 칸의 그림은 이 사이트의 1988 장면을 찍은 렌더이고, 디지몬 칸에는 그림이 없습니다.
 */
function ReferencesBody() {
  return (
    <div className="refs-body">
      <h3>레퍼런스</h3>
      <ul className="refs-list">
        {REFERENCES.map((reference) => (
          <li key={reference.id} className="refs-item" data-ref={reference.id}>
            {reference.image && reference.image.kind === "youtube" && (
              // 캡처 모드(`?youtube=off`)에서는 YouTube 썸네일 대신 우리 그림(gradient 판)과 글만 둡니다.
              <YouTubeContent
                fallback={
                  <figure className="refs-figure refs-figure-off" data-kind="capture">
                    <div className="refs-capture-tile" role="img" aria-label={`${reference.title} — 캡처 모드라 썸네일을 숨김`} />
                    <figcaption>캡처 모드: 다른 게시자의 썸네일은 띄우지 않습니다. 링크로 YouTube에서 볼 수 있습니다.</figcaption>
                  </figure>
                }
              >
                <ReferenceFigure image={reference.image} title={reference.title} href={reference.link.href} />
              </YouTubeContent>
            )}
            {reference.image && reference.image.kind !== "youtube" && (
              <ReferenceFigure image={reference.image} title={reference.title} href={reference.link.href} />
            )}
            <div className="refs-text">
              <h4>{reference.title}</h4>
              <p className="refs-byline">{reference.byline}</p>
              {reference.intro.map((line) => (
                <p key={line}>{line}</p>
              ))}
              <p>
                <a href={reference.link.href} target="_blank" rel="noopener noreferrer">
                  {reference.link.label} ↗
                </a>{" "}
                <span className="refs-url">{reference.link.href}</span>
              </p>
            </div>
          </li>
        ))}
      </ul>
      <h3>{ERA_CREDITS.sourcesTitle}</h3>
      {/* 출처마다 이름, 확인한 사실, 주소를 줄을 나눠 적습니다(한 줄로 이으면 긴 주소와 섞여 읽기 어려웠음). */}
      <ul className="refs-sources">
        {ERA_CREDITS.sources.map((source) => (
          <li key={source.name}>
            <span className="era-credit-name">{source.name}</span>
            <span className="refs-source-facts">{source.facts}</span>
            {source.url && (
              <span className="refs-source-url">
                <a href={source.url} target="_blank" rel="noopener noreferrer">
                  {source.url}
                </a>
              </span>
            )}
          </li>
        ))}
      </ul>
      {ERA_CREDITS.disclaimer.map((line) => (
        <p key={line}>{line}</p>
      ))}
      {/* YouTube 출처와 약관·개인정보처리방침. 로고는 공식 그림 그대로이고 누르면 YouTube로 갑니다. */}
      <h3>YouTube</h3>
      <p className="era-youtube">
        <YouTubeContent>
          <YouTubeLogoLink height={64} />
        </YouTubeContent>{" "}
        탑 및 하늘의 영상 화면과 줌인 재생은 YouTube API Services를 씁니다. 썸네일과 영상은 각 게시자의 것이고 고치지
        않고 보여 줍니다.{" "}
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
      {/* AI 모델 사용: docs/model-use-cases.md를 한 줄씩 줄인 것. 사용량 숫자는 적지 않습니다. */}
      <h3>{AI_MODELS_TITLE}</h3>
      <ul className="refs-ai">
        {AI_MODELS.map((item) => (
          <li key={item.model}>
            <span className="era-credit-name">{item.model}</span> — {item.use}
          </li>
        ))}
      </ul>
      <p>{AI_MODELS_NOTE}</p>
    </div>
  );
}
