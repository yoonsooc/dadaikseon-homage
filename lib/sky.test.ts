import assert from "node:assert/strict";
import { test } from "node:test";
import { SKY } from "../config/sky.ts";
import { FOLLOW_CAMERA, WORLD } from "../config/world.ts";
import {
  contrastRatio,
  inView,
  mixHex,
  PATTERN_TARGET_HEIGHT,
  parseTime,
  screenBounds,
  skewedNormal,
  skyAt,
  skyBootScript,
  skyPatternLayout,
  skyScreenLayout,
  skylineLayout,
  skylineSink,
  type Vec3,
} from "./sky.ts";

const anchorAt = (phase: string) => SKY.anchors.find((anchor) => anchor.phase === phase)!;

test("네 시점의 시각에서는 그 시점의 색 묶음을 그대로 씁니다", () => {
  assert.deepEqual(skyAt(6).palette.backdrop, anchorAt("dawn").palette.backdrop);
  assert.deepEqual(skyAt(14).palette.backdrop, anchorAt("day").palette.backdrop);
  assert.deepEqual(skyAt(19).palette.backdrop, anchorAt("dusk").palette.backdrop);
  assert.deepEqual(skyAt(0).palette.backdrop, anchorAt("night").palette.backdrop);
  assert.deepEqual(
    [0, 6, 14, 19].map((hour) => skyAt(hour).phase),
    ["night", "dawn", "day", "dusk"],
  );
});

test("두 시점 사이는 섞고, 자정을 넘어갈 때도 끊기지 않습니다", () => {
  const dawn = anchorAt("dawn").palette;
  const day = anchorAt("day").palette;
  assert.equal(skyAt(7).palette.backdrop[0], mixHex(dawn.backdrop[0], day.backdrop[0], 0.5));
  assert.equal(skyAt(7).palette.fog, mixHex(dawn.fog, day.fog, 0.5));
  // 1분(1/60시간)마다 다시 읽을 때 한 번에 바뀌는 양: 채널 하나가 3 이하
  const step = 1 / 60;
  let worst = 0;
  for (let hour = 0; hour < 24; hour += step) {
    const a = skyAt(hour).palette.backdrop;
    const b = skyAt((hour + step) % 24).palette.backdrop;
    a.forEach((color, index) => {
      for (let shift = 16; shift >= 0; shift -= 8) {
        const delta = Math.abs(((parseInt(color.slice(1), 16) >> shift) & 255) - ((parseInt(b[index].slice(1), 16) >> shift) & 255));
        worst = Math.max(worst, delta);
      }
    });
  }
  assert.ok(worst <= 3, `1분 사이의 가장 큰 변화 ${worst}`);
});

test("?time= 인자: 이름, 숫자, 24시를 넘는 값, 읽을 수 없는 값", () => {
  assert.equal(parseTime("night"), SKY.keywords.night);
  assert.equal(parseTime("dawn"), 6);
  assert.equal(parseTime("14"), 14);
  assert.equal(parseTime("6.5"), 6.5);
  assert.equal(parseTime("25"), 1);
  assert.equal(parseTime("-1"), 23);
  assert.equal(parseTime("noon"), null);
  assert.equal(parseTime(""), null);
  assert.equal(parseTime(null), null);
});

/** 인라인 스크립트를 가짜 document·location·Date로 돌려 <html>에 심은 값을 돌려받습니다. */
function runBoot(search: string, hours: number, minutes = 0) {
  const vars: Record<string, string> = {};
  const attributes: Record<string, string> = {};
  const documentElement = {
    style: { setProperty: (name: string, value: string) => void (vars[name] = value) },
    setAttribute: (name: string, value: string) => void (attributes[name] = value),
  };
  class FakeDate {
    getHours() {
      return hours;
    }
    getMinutes() {
      return minutes;
    }
  }
  new Function("document", "location", "Date", skyBootScript())({ documentElement }, { search }, FakeDate);
  return { vars, attributes };
}

test("첫 화면 전의 인라인 스크립트는 skyAt과 같은 배경색·톤·시점을 심습니다", () => {
  const cases: Array<[string, number, number, number]> = [
    ["", 3, 10, 3 + 10 / 60],
    ["", 7, 15, 7.25],
    ["", 12, 0, 12],
    ["", 18, 20, 18 + 20 / 60],
    ["", 22, 45, 22.75],
    ["?time=14", 2, 0, 14],
    ["?time=night", 13, 0, SKY.keywords.night],
    ["?debug&time=19", 9, 0, 19],
    ["?time=6.5", 0, 0, 6.5],
    ["?time=zzz", 16, 30, 16.5],
  ];
  for (const [search, hours, minutes, hour] of cases) {
    const { vars, attributes } = runBoot(search, hours, minutes);
    const expected = skyAt(hour);
    assert.deepEqual(
      [0, 1, 2, 3].map((index) => vars[`--sky-${index}`]),
      [...expected.palette.backdrop],
      `${search} ${hours}:${minutes}`,
    );
    assert.equal(attributes["data-sky-tone"], expected.tone, `${search} ${hours}:${minutes}`);
    assert.equal(attributes["data-sky-phase"], expected.phase, `${search} ${hours}:${minutes}`);
  }
});

test("네 시점에서 HUD 글자색과 배경 바깥쪽의 대비가 4.5 이상입니다", () => {
  for (const hour of [0, 6, 14, 19]) {
    const sky = skyAt(hour);
    const text = sky.tone === "light" ? "#0b0b0d" : "#f4f5f7";
    for (const background of sky.palette.backdrop.slice(2)) {
      const ratio = contrastRatio(text, background);
      assert.ok(ratio >= 4.5, `${hour}시 ${sky.tone} ${text} / ${background} = ${ratio.toFixed(2)}`);
    }
  }
  assert.equal(skyAt(14).tone, "light");
  assert.equal(skyAt(0).tone, "dark");
});

const SCREENS = skyScreenLayout();
const TOWER_RADIUS = 8.6;
const TOWER_TOP = 37.6;

const BOUNDS = SCREENS.map((screen) => screenBounds(screen));
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v: Vec3): Vec3 => {
  const length = Math.hypot(...v);
  return [v[0] / length, v[1] / length, v[2] / length];
};
const degrees = (r: number) => (r * 180) / Math.PI;

test("거대 스크린은 8~16장이고, 섀시(브라운관 TV는 뒤통수까지)끼리 겹치지 않습니다", () => {
  assert.ok(SCREENS.length >= 8 && SCREENS.length <= 16, `${SCREENS.length}장`);
  for (let i = 0; i < SCREENS.length; i++) {
    for (let j = i + 1; j < SCREENS.length; j++) {
      const [a, b] = [BOUNDS[i], BOUNDS[j]];
      const gap = Math.hypot(a.center[0] - b.center[0], a.center[1] - b.center[1], a.center[2] - b.center[2]);
      assert.ok(gap > a.radius + b.radius, `${i}번과 ${j}번이 겹침(${gap.toFixed(1)}m < ${(a.radius + b.radius).toFixed(1)}m)`);
    }
  }
});

test("거대 스크린은 탑·첨탑과 부딪히지 않고, 걷는 영역 위에서는 높이 떠 있으며, 아래를 향합니다", () => {
  BOUNDS.forEach(({ center, radius }, index) => {
    const horizontal = Math.hypot(center[0], center[2]);
    assert.ok(horizontal - radius > TOWER_RADIUS + 10, `${index}번이 탑에 가까움`);
    assert.ok(center[1] - radius > 5, `${index}번의 아래쪽이 바닥에 가까움`);
    if (horizontal - radius < WORLD.radius) assert.ok(center[1] - radius > 30, `${index}번이 걷는 영역 위에서 낮음`);
    assert.ok(SCREENS[index].normal[1] < 0, `${index}번이 아래를 보지 않음`);
  });
});

test("거대 스크린의 방향이 제각각입니다: 옆으로 비껴 보고, 바깥을 보고, 크게 눕거나 구르는 화면이 섞입니다", () => {
  // 탑 축을 보는 수평 방향과 화면 법선의 수평 성분 사이의 각
  const offAxis = SCREENS.map((screen) => {
    const inward = unit([-screen.position[0], 0, -screen.position[2]]);
    const flat = unit([screen.normal[0], 0, screen.normal[2]]);
    return degrees(Math.acos(Math.max(-1, Math.min(1, dot(inward, flat)))));
  });
  const sideways = offAxis.filter((angle) => angle >= 25 && angle <= 90).length;
  const outward = offAxis.filter((angle) => angle > 90).length;
  const steep = SCREENS.filter((screen) => degrees(-Math.asin(screen.normal[1])) >= 55).length;
  const rolled = SCREENS.filter((screen) => Math.abs(degrees(screen.rotation[2])) >= 15).length;
  assert.ok(sideways >= 6, `옆으로 비껴 보는 화면 ${sideways}장`);
  assert.ok(outward >= 3, `바깥을 보는 화면 ${outward}장`);
  assert.ok(steep >= 3, `55° 넘게 누운 화면 ${steep}장`);
  assert.ok(rolled >= 6, `15° 넘게 구른 화면 ${rolled}장`);
  // 탑 축을 거의 바로 보는(10° 안쪽) 화면은 소수
  assert.ok(offAxis.filter((angle) => angle < 10).length <= 3, "축을 바로 보는 화면이 많음");
});

test("브라운관 TV가 4~6대 섞이고, 얇은 스크린이 더 많습니다", () => {
  const crt = SCREENS.filter((screen) => screen.model === "crt").length;
  assert.ok(crt >= 4 && crt <= 6, `브라운관 ${crt}대`);
  assert.ok(SCREENS.length - crt > crt);
});

/** 눈에서 점까지의 선분이 탑(반지름 8.6m, 높이 37.6m의 원기둥으로 봄)을 지나는지 */
function blockedByTower(eye: Vec3, point: Vec3): boolean {
  for (let k = 1; k < 400; k++) {
    const t = k / 400;
    const x = eye[0] + (point[0] - eye[0]) * t;
    const y = eye[1] + (point[1] - eye[1]) * t;
    const z = eye[2] + (point[2] - eye[2]) * t;
    if (y < TOWER_TOP && Math.hypot(x, z) < TOWER_RADIUS) return true;
  }
  return false;
}

/**
 * 화면 안에 있고 탑에 가리지 않으며, 앞면이 눈 쪽을 향한(시선과 법선의 각 70° 안쪽) 거대 스크린의 수.
 * 뒷면만 보이거나 옆으로 너무 비낀 화면은 세지 않습니다.
 */
function visible(eye: Vec3, target: Vec3): number {
  const facesEye = (screen: (typeof SCREENS)[number]) =>
    dot(screen.normal, unit([eye[0] - screen.position[0], eye[1] - screen.position[1], eye[2] - screen.position[2]])) > Math.cos((70 * Math.PI) / 180);
  return SCREENS.filter(
    (screen) => inView(screen.position, eye, target, FOLLOW_CAMERA.fov, 1440 / 900) && !blockedByTower(eye, screen.position) && facesEye(screen),
  ).length;
}

test("시작 화면에서 탑에 가리지 않고 앞면이 보이는 거대 스크린이 3장 이상, 끝까지 올려다보면 2장 이상입니다", () => {
  const { distance, pitch, lookHeight, aimHeight, orbitMinPitch } = FOLLOW_CAMERA;
  // 시작: 캐릭터 뒤(+Z) 위에서 겨누는 높이(aimHeight)를 봅니다.
  const eye: Vec3 = [WORLD.spawn.x, lookHeight + distance * Math.sin(pitch), WORLD.spawn.z + distance * Math.cos(pitch)];
  const start = visible(eye, [WORLD.spawn.x, aimHeight, WORLD.spawn.z]);
  assert.ok(start >= 3, `시작 화면 ${start}장`);
  // 끝까지 올려다보기: 카메라는 궤도의 가장 낮은 자리에 두고 시선만 약 60° 위로 올립니다(config/world.ts).
  const low: Vec3 = [WORLD.spawn.x, lookHeight + distance * Math.sin(orbitMinPitch), WORLD.spawn.z + distance * Math.cos(orbitMinPitch)];
  const rise = Math.PI / 3;
  const up = visible(low, [low[0], low[1] + Math.sin(rise), low[2] - Math.cos(rise)]);
  assert.ok(up >= 2, `올려다본 화면 ${up}장`);
});

test("배경 무늬는 정한 수만큼, 거대 스크린보다 멀리, 정한 크기 범위로 놓입니다", () => {
  const patterns = skyPatternLayout();
  assert.equal(patterns.length, SKY.patterns.count);
  assert.deepEqual(skyPatternLayout(), patterns, "시드가 같으면 같은 배치");
  const farthestScreen = Math.max(...BOUNDS.map(({ center, radius }) => Math.hypot(...center) + radius));
  for (const pattern of patterns) {
    assert.ok(Math.hypot(...pattern.position) > farthestScreen, "무늬가 거대 스크린보다 가까움");
    assert.ok(pattern.size >= SKY.patterns.size[0] && pattern.size <= SKY.patterns.size[1]);
    assert.ok(pattern.position[1] >= pattern.size * 0.3 - 1e-9);
  }
  assert.deepEqual(new Set(patterns.map((pattern) => pattern.motif)), new Set([0, 1, 2, 3]));
});

test("skewedNormal은 정한 각만큼만 비낍니다", () => {
  const d = unit([0.3, -0.2, -0.9]);
  for (const around of [0, 1, 2.5, 4, 5.9]) {
    const n = skewedNormal(d, (40 * Math.PI) / 180, around);
    assert.ok(Math.abs(Math.hypot(...n) - 1) < 1e-9);
    assert.ok(Math.abs(degrees(Math.acos(dot(n, d))) - 40) < 1e-6);
  }
});

test("무늬 판은 방향이 섞이되, 걷는 영역 어디서 봐도 선 한 줄처럼 눕지 않습니다", () => {
  const patterns = skyPatternLayout();
  const normalOf = (pattern: (typeof patterns)[number]): Vec3 => [
    Math.sin(pattern.yaw) * Math.cos(pattern.tilt),
    -Math.sin(pattern.tilt),
    Math.cos(pattern.yaw) * Math.cos(pattern.tilt),
  ];
  const angleFrom = (pattern: (typeof patterns)[number], eye: Vec3) =>
    degrees(Math.acos(Math.abs(dot(normalOf(pattern), unit([eye[0] - pattern.position[0], eye[1] - pattern.position[1], eye[2] - pattern.position[2]])))));
  // 탑 가운데에서 본 각: 설정한 범위(skew) 안이고, 3분의 1 넘게 30° 넘게 비껴 타원으로 보입니다.
  const center: Vec3 = [0, PATTERN_TARGET_HEIGHT, 0];
  const fromCenter = patterns.map((pattern) => angleFrom(pattern, center));
  fromCenter.forEach((angle) => assert.ok(angle >= SKY.patterns.skew[0] - 1e-6 && angle <= SKY.patterns.skew[1] + 1e-6, `${angle.toFixed(1)}°`));
  assert.ok(fromCenter.filter((angle) => angle > 30).length > patterns.length / 3, "비스듬한 판이 적음");
  assert.ok(fromCenter.filter((angle) => angle < 20).length >= 3, "정면을 보는 판이 거의 없음");
  // 걷는 영역의 가장자리 네 곳(눈높이 2m)과 끝까지 올라간 시선 높이(40m)에서도 시선과 법선의 각이 75° 안쪽(판이 너비의 26% 넘게 보임)
  const eyes: Vec3[] = [];
  for (const azimuth of [0, 90, 180, 270]) {
    const a = (azimuth * Math.PI) / 180;
    eyes.push([Math.sin(a) * WORLD.radius, 2, Math.cos(a) * WORLD.radius], [Math.sin(a) * WORLD.radius, 40, Math.cos(a) * WORLD.radius]);
  }
  for (const pattern of patterns) {
    for (const eye of eyes) assert.ok(angleFrom(pattern, eye) < 75, `${eye.map(Math.round)}에서 ${angleFrom(pattern, eye).toFixed(1)}°`);
  }
});

test("하늘 무늬의 먼 겹은 가까운 겹보다 멀고 옅으며, 걷는 영역 끝의 카메라에서도 far(400m) 안이고 선처럼 눕지 않습니다", () => {
  const near = skyPatternLayout();
  const far = skyPatternLayout(SKY.farPatterns);
  assert.equal(far.length, SKY.farPatterns.count);
  const farthestNear = Math.max(...near.map((p) => Math.hypot(...p.position)));
  for (const pattern of far) assert.ok(Math.hypot(...pattern.position) > farthestNear, "먼 겹이 가까운 겹과 겹침");
  assert.ok(SKY.farPatterns.opacity < SKY.patterns.opacity);
  assert.deepEqual(new Set(far.map((pattern) => pattern.motif)), new Set([0, 1, 2, 3]));
  // 카메라가 걷는 영역 끝에서 9m 더 물러난 자리(높이 2m·40m)에서 판의 가장 먼 끝까지
  const reach = WORLD.radius + 9;
  for (const pattern of [...near, ...far]) {
    for (const azimuth of [0, 45, 90, 135, 180, 225, 270, 315]) {
      const a = (azimuth * Math.PI) / 180;
      for (const height of [2, 40]) {
        const eye: Vec3 = [Math.sin(a) * reach, height, Math.cos(a) * reach];
        const d = Math.hypot(pattern.position[0] - eye[0], pattern.position[1] - eye[1], pattern.position[2] - eye[2]);
        assert.ok(d + pattern.size / 2 < 400, `판 끝까지 ${(d + pattern.size / 2).toFixed(0)}m`);
      }
    }
  }
});

test("먼 배경 기둥은 안개가 묻는 거리에서 무리와 틈을 이루고, 새벽에 차례로 다 묻힙니다", () => {
  const boxes = skylineLayout();
  assert.deepEqual(skylineLayout(), boxes, "시드가 같으면 같은 배치");
  assert.ok(boxes.length >= 200 && boxes.length <= 420, `${boxes.length}개`);
  for (const box of boxes) {
    const distance = Math.hypot(box.x, box.z);
    // 걷는 영역 끝(44m) + 카메라 물러남보다 훨씬 멀고, 안개 띠 원통(240m)보다 가까움
    assert.ok(distance > 100 && distance + Math.hypot(box.width, box.depth) / 2 < SKY.haze.radius, `${distance.toFixed(0)}m`);
    assert.ok(box.base + box.height <= box.top + 1e-9);
  }
  // 방위 30° 칸마다 센 기둥 수가 고르지 않음(무리와 틈)
  const bins = Array.from({ length: 12 }, () => 0);
  for (const box of boxes) if (box.base === 0) bins[Math.floor(((Math.atan2(box.x, box.z) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI / 6))]++;
  assert.ok(Math.max(...bins) > Math.min(...bins) * 2, `칸별 ${bins.join(",")}`);
  // 새벽: 0에서는 모두 그대로, 끝(sink.span[1])에서는 모두 묻힘, 가운데에서는 일부만
  const { span } = SKY.skyline.sink;
  assert.ok(boxes.every((box) => skylineSink(0, box.sinkAt) === 0));
  assert.ok(boxes.every((box) => skylineSink(span[1], box.sinkAt) === 1));
  const mid = boxes.filter((box) => skylineSink((span[0] + span[1]) / 2, box.sinkAt) >= 1).length;
  assert.ok(mid > 0 && mid < boxes.length);
});
