import { test } from "node:test";
import assert from "node:assert/strict";
import { SITE_NAME, postTitle } from "./title.ts";

test("글 제목에 사이트 이름이 있으면 템플릿을 건너뜀", () => {
  assert.deepEqual(postTitle(`${SITE_NAME} — 이 사이트의 구조`), { absolute: `${SITE_NAME} — 이 사이트의 구조` });
  assert.equal(postTitle("라우트가 바뀌어도 꺼지지 않는 3D 캔버스"), "라우트가 바뀌어도 꺼지지 않는 3D 캔버스");
});
