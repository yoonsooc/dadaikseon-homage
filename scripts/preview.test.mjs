import assert from "node:assert/strict";
import { test } from "node:test";
import { readPort, resolveRequest } from "./preview.mjs";

// out/의 생김새를 흉내 낸 파일 목록. 실제 파일 시스템은 건드리지 않습니다.
const FILES = new Set([
  "index.html",
  "404.html",
  "index.txt",
  "posts/grid-system.html",
  "posts/grid-system.txt",
  "_next/static/chunks/main.js",
  "docs/index.html",
]);
const isFile = async (rel) => FILES.has(rel);
const resolve = (pathname) => resolveRequest(pathname, isFile);

test("루트와 폴더 주소는 index.html", async () => {
  assert.deepEqual(await resolve("/"), { file: "index.html", status: 200 });
  assert.deepEqual(await resolve("/docs/"), { file: "docs/index.html", status: 200 });
  assert.deepEqual(await resolve("/docs"), { file: "docs/index.html", status: 200 });
});

test("확장자 없는 주소는 같은 이름의 .html", async () => {
  assert.deepEqual(await resolve("/posts/grid-system"), { file: "posts/grid-system.html", status: 200 });
  assert.deepEqual(await resolve("/posts/grid-system.html"), { file: "posts/grid-system.html", status: 200 });
  assert.deepEqual(await resolve("/posts/grid-system.txt"), { file: "posts/grid-system.txt", status: 200 });
  assert.deepEqual(await resolve("/_next/static/chunks/main.js"), { file: "_next/static/chunks/main.js", status: 200 });
});

test("없는 주소는 404.html을 404로", async () => {
  assert.deepEqual(await resolve("/posts/nope"), { file: "404.html", status: 404 });
  assert.deepEqual(await resolve("/posts/grid-system/"), { file: "404.html", status: 404 });
  assert.deepEqual(await resolveRequest("/nope", async () => false), { file: null, status: 404 });
});

test("상위 폴더로 벗어나는 주소는 out/ 안에서 멈춘다", async () => {
  const seen = [];
  const spy = async (rel) => {
    seen.push(rel);
    return FILES.has(rel);
  };
  assert.deepEqual(await resolveRequest("/../package.json", spy), { file: "404.html", status: 404 });
  assert.deepEqual(await resolveRequest("/posts/../../../etc/passwd", spy), { file: "404.html", status: 404 });
  assert.deepEqual(await resolveRequest("/%2e%2e/%2e%2e/.env.local", spy), { file: "404.html", status: 404 });
  assert.deepEqual(await resolveRequest("/..%5c..%5cpackage.json", spy), { file: "404.html", status: 404 });
  assert.deepEqual(await resolveRequest("/posts/../index.html", spy), { file: "index.html", status: 200 });
  for (const rel of seen) {
    assert.ok(!rel.startsWith("/") && !rel.split("/").includes(".."), `out/ 밖을 봄: ${rel}`);
  }
});

test("잘못된 인코딩과 널 문자는 400", async () => {
  assert.deepEqual(await resolve("/%E0%A4%A"), { file: null, status: 400 });
  assert.deepEqual(await resolve("/index.html%00.png"), { file: null, status: 400 });
});

test("포트는 인자, 환경 변수, 기본값 순", () => {
  assert.equal(readPort(["--port", "3211"], {}), 3211);
  assert.equal(readPort(["-p", "4000"], { PORT: "5000" }), 4000);
  assert.equal(readPort(["--port=4100"], {}), 4100);
  assert.equal(readPort([], { PORT: "5000" }), 5000);
  assert.equal(readPort([], {}), 3000);
});
