import assert from "node:assert/strict";
import { test } from "node:test";
import { extractYouTubeId, youtubeEmbedUrl } from "./youtube.ts";

const ID = "jfKfPfyJRdk";

test("표준·단축·Shorts 주소에서 ID를 추출한다", () => {
  const urls = [
    `https://www.youtube.com/watch?v=${ID}`,
    `https://youtube.com/watch?v=${ID}&t=42s&list=PLabc`,
    `https://m.youtube.com/watch?feature=share&v=${ID}`,
    `https://youtu.be/${ID}`,
    `https://youtu.be/${ID}?si=AbCdEf123&t=10`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://youtube.com/shorts/${ID}?feature=share`,
  ];
  for (const url of urls) assert.equal(extractYouTubeId(url), ID, url);
});

test("embed·live 주소, 스킴 없는 주소, ID 자체도 받는다", () => {
  const inputs = [
    `https://www.youtube.com/embed/${ID}?autoplay=1`,
    `https://www.youtube-nocookie.com/embed/${ID}`,
    `https://www.youtube.com/live/${ID}`,
    `youtu.be/${ID}`,
    `www.youtube.com/watch?v=${ID}`,
    `  ${ID}  `,
  ];
  for (const input of inputs) assert.equal(extractYouTubeId(input), ID, input);
});

test("YouTube가 아니거나 형식이 틀리면 null이다", () => {
  const inputs = [
    "",
    "hello",
    "https://vimeo.com/123456789",
    `https://evil.example/watch?v=${ID}`,
    `https://youtube.com.evil.example/watch?v=${ID}`,
    "https://www.youtube.com/watch?v=tooShort",
    "https://www.youtube.com/watch?v=waaaaaaayTooLongId",
    "https://www.youtube.com/channel/UCabcdefghijk",
    "https://youtu.be/",
    `javascript:alert("${ID}")`,
    `ftp://youtube.com/watch?v=${ID}`,
  ];
  for (const input of inputs) assert.equal(extractYouTubeId(input), null, input);
});

test("임베드 주소는 음소거 자동 재생이고 nocookie 도메인을 쓴다", () => {
  const url = new URL(youtubeEmbedUrl(ID, "http://localhost:3000"));
  assert.equal(url.origin, "https://www.youtube-nocookie.com");
  assert.equal(url.pathname, `/embed/${ID}`);
  assert.equal(url.searchParams.get("autoplay"), "1");
  assert.equal(url.searchParams.get("mute"), "1");
  assert.equal(url.searchParams.get("origin"), "http://localhost:3000");
});
