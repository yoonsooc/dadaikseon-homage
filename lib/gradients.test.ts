import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { bundleGradients, getGradients, parseGradientHtml } from "./gradients.ts";

const DIR = path.join(process.cwd(), "content", "gradients");
const sample = () => fs.readFileSync(path.join(DIR, "gradient_blobs.html"), "utf8");

test("content/gradients의 모든 파일을 읽고 같은 셰이더는 하나로 합친다", () => {
  const set = getGradients();
  const files = fs.readdirSync(DIR).filter((file) => file.endsWith(".html"));
  assert.equal(set.gradients.length, files.length);
  assert.ok(set.gradients.length >= 4);
  // 지금 있는 파일은 유니폼과 색 램프만 다르고 셰이더가 같습니다.
  assert.equal(set.shaders.length, 1);
  assert.deepEqual(
    set.gradients.map((gradient) => gradient.id),
    [...set.gradients.map((gradient) => gradient.id)].sort(),
  );
  for (const gradient of set.gradients) {
    assert.equal(gradient.shader, 0);
    assert.equal(Buffer.from(gradient.ramp, "base64").length, gradient.rampWidth * gradient.rampHeight * 4);
    assert.ok(gradient.speed > 0);
    assert.equal(gradient.uniforms.u_look.t, "1i");
  }
  assert.equal(new Set(set.gradients.map((gradient) => gradient.id)).size, set.gradients.length);
});

test("유니폼 값을 타입에 맞는 모양으로 읽는다", () => {
  const parsed = parseGradientHtml("gradient_blobs.html", sample());
  assert.equal(parsed.id, "blobs");
  assert.equal(parseGradientHtml("gradients_blobs.html", sample()).id, "blobs"); // 복수형 접두어로 저장한 파일도 같은 id
  assert.equal(parsed.uniforms.u_seed.v, 12); // 1f는 숫자 하나
  assert.equal((parsed.uniforms.u_p.v as number[]).length, 4); // 4f
  assert.equal((parsed.uniforms["u_pc[0]"].v as number[]).length, 24); // 3fv × 8
  assert.match(parsed.source.fragment, /^precision highp float;/);
  assert.ok(!parsed.source.fragment.includes("\\n"), "이스케이프가 풀린 소스여야 한다");
});

test("셰이더가 다르면 따로 묶는다", () => {
  const a = parseGradientHtml("gradient_a.html", sample());
  const b = parseGradientHtml("gradient_b.html", sample());
  const changed = { ...b, source: { ...b.source, fragment: `${b.source.fragment}\n// v2` } };
  const set = bundleGradients([a, b, changed]);
  assert.equal(set.shaders.length, 2);
  assert.deepEqual(
    set.gradients.map((gradient) => gradient.shader),
    [0, 0, 1],
  );
});

test("형식이 다른 파일은 오류로 빌드를 멈춘다", () => {
  const html = sample();
  const cases: Array<[string, string]> = [
    ["유니폼", html.replace("const U = {", "const UNIFORMS = {")],
    ["타입", html.replace('"u_seed": { "t": "1f"', '"u_seed": { "t": "mat3"')],
    ["값 개수", html.replace('"u_p": { "t": "4f", "v": [', '"u_p": { "t": "4f", "v": [9, ')],
    ["속도", html.replace("const SPEED = ", "const VELOCITY = ")],
    ["셰이더", html.replace("gl.FRAGMENT_SHADER", "gl.FRAG")],
    ["런타임 유니폼", html.replaceAll("u_time", "u_clock")],
    ["램프", html.replace("gl.RGBA, 256, 1, 0", "gl.RGBA, 128, 1, 0")],
  ];
  for (const [what, broken] of cases) {
    assert.notEqual(broken, html, `${what}: 치환이 적용되지 않았다`);
    assert.throws(() => parseGradientHtml("gradient_broken.html", broken), /content\/gradients\/gradient_broken\.html/, what);
  }
  assert.throws(() => parseGradientHtml("Gradient Bad Name.html", html), /파일 이름/);
});
