import { test } from "node:test";
import assert from "node:assert/strict";
import { keyRole } from "./input.ts";
import { readOnboardingSeen, writeOnboardingSeen } from "./hudPrefs.ts";
import {
  HUD_DEFAULTS,
  HUD_MENU_KEY,
  HUD_STORAGE_KEY,
  HUD_TOGGLE_KEYS,
  parseHudPrefs,
  readHudPrefs,
  writeHudPrefs,
} from "./hudPrefs.ts";

/** 메모리 저장소(브라우저 localStorage 흉내) */
function memory() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

test("기본값: 상태 정보는 끔, 키 안내는 켬", () => {
  assert.deepEqual(HUD_DEFAULTS, { status: false, keys: true });
  assert.deepEqual(parseHudPrefs(null), HUD_DEFAULTS);
  assert.deepEqual(parseHudPrefs(""), HUD_DEFAULTS);
});

test("저장한 값을 다시 읽음(새로 고침 뒤에도 같은 선택)", () => {
  const store = memory();
  assert.equal(writeHudPrefs(() => store, { status: true, keys: false }), true);
  assert.deepEqual(readHudPrefs(() => store), { status: true, keys: false });
  assert.ok(store.data.has(HUD_STORAGE_KEY));
});

test("깨진 값·모르는 값은 기본값으로 채움", () => {
  assert.deepEqual(parseHudPrefs("{"), HUD_DEFAULTS);
  assert.deepEqual(parseHudPrefs("null"), HUD_DEFAULTS);
  assert.deepEqual(parseHudPrefs("[1]"), HUD_DEFAULTS);
  assert.deepEqual(parseHudPrefs('{"status":"yes","keys":false}'), { status: false, keys: false });
  assert.deepEqual(parseHudPrefs('{"status":true}'), { status: true, keys: true });
});

test("저장소가 오류를 내도(접근, 읽기, 쓰기) 기본값으로 동작하고 예외가 밖으로 나오지 않음", () => {
  const throwsOnAccess = () => {
    throw new Error("SecurityError");
  };
  const throwsOnUse = () => ({
    getItem: () => {
      throw new Error("blocked");
    },
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
  });
  assert.deepEqual(readHudPrefs(throwsOnAccess), HUD_DEFAULTS);
  assert.deepEqual(readHudPrefs(throwsOnUse), HUD_DEFAULTS);
  assert.deepEqual(readHudPrefs(() => null), HUD_DEFAULTS);
  assert.equal(writeHudPrefs(throwsOnAccess, HUD_DEFAULTS), false);
  assert.equal(writeHudPrefs(throwsOnUse, HUD_DEFAULTS), false);
  assert.equal(writeHudPrefs(() => undefined, HUD_DEFAULTS), false);
});

test("단축키 I·K는 걷기·시점·점프·줌인 키와 겹치지 않음", () => {
  assert.deepEqual(Object.values(HUD_TOGGLE_KEYS).sort(), ["keys", "status"]);
  for (const code of Object.keys(HUD_TOGGLE_KEYS)) {
    assert.equal(keyRole(code), null, code);
    // HudOverlay가 따로 쓰는 키(F: Full, Escape)도 아님
    assert.ok(!["KeyF", "Escape"].includes(code));
  }
});

test("TV 목록 M은 I·K·F·Escape·X와 걷기·시점·점프·줌인 키와 겹치지 않음(Phase 17c)", () => {
  assert.equal(HUD_MENU_KEY, "KeyM");
  assert.equal(keyRole(HUD_MENU_KEY), null);
  assert.ok(!Object.hasOwn(HUD_TOGGLE_KEYS, HUD_MENU_KEY));
  assert.ok(!["KeyF", "Escape", "KeyX"].includes(HUD_MENU_KEY));
});

test("깨기 X는 길게 누르는 키이고 HUD 단축키(I·K·F·Escape)와 겹치지 않음", () => {
  assert.equal(keyRole("KeyX"), "break");
  assert.ok(!Object.hasOwn(HUD_TOGGLE_KEYS, "KeyX"));
  assert.ok(!["KeyF", "Escape"].includes("KeyX"));
  // 걷기·시점·점프·줌인 키와도 다름
  for (const code of ["KeyW", "KeyA", "KeyS", "KeyD", "KeyQ", "KeyE", "KeyR", "KeyF", "Space", "KeyC"]) assert.notEqual(keyRole(code), "break", code);
});

test("손짓 안내는 한 번 보면 다시 뜨지 않고, 저장소가 막혀도 예외가 나오지 않음", () => {
  const store = memory();
  assert.equal(readOnboardingSeen(() => store), false);
  assert.equal(writeOnboardingSeen(() => store), true);
  assert.equal(readOnboardingSeen(() => store), true);
  const broken = () => {
    throw new Error("blocked");
  };
  assert.equal(readOnboardingSeen(broken), false);
  assert.equal(writeOnboardingSeen(broken), false);
});
