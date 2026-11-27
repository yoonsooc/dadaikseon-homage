import { test } from "node:test";
import assert from "node:assert/strict";
import { HALL } from "../config/hall.ts";
import { COLLAPSE, SHIFT } from "../config/transition.ts";
import {
  azimuthGap,
  ballisticPose,
  chunkLayout,
  crackAmount,
  crackGrowth,
  crackLayout,
  debrisLayout,
  debrisPose,
  dustLook,
  hallLight,
  joltGap,
  releaseTimes,
  restPose,
  rewindPose,
  shaftAmount,
  shardLayout,
  skirtLayout,
} from "./collapse.ts";

const BREAK = 0.33;

test("조각 수: 데스크톱 150~300개(시나리오 6절), 휴대폰은 더 적음. 벽은 홀 벽 높이·둘레를 덮음", () => {
  const desktop = chunkLayout("desktop");
  const phone = chunkLayout("phone");
  assert.ok(desktop.length >= 150 && desktop.length <= 300, `데스크톱 ${desktop.length}`);
  assert.ok(phone.length < desktop.length * 0.6, `휴대폰 ${phone.length}`);
  const walls = desktop.filter((c) => c.kind === "wall");
  assert.equal(walls.length, COLLAPSE.desktop.columns * COLLAPSE.desktop.rows);
  // 줄마다 단 높이의 합이 천장 높이
  for (let c = 0; c < COLLAPSE.desktop.columns; c++) {
    const column = walls.slice(c * COLLAPSE.desktop.rows, (c + 1) * COLLAPSE.desktop.rows);
    const height = column.reduce((sum, chunk) => sum + chunk.size[1], 0);
    assert.ok(Math.abs(height - HALL.ceiling) < 1e-9);
    assert.ok(column.every((chunk) => chunk.size[1] >= 0.8));
  }
  // 둘레: 줄 폭의 합이 벽 바깥 둘레 이상(틈 없음)
  const perimeter = 2 * Math.PI * (HALL.wallRadius + HALL.wallThickness);
  assert.ok(walls[0].size[0] * COLLAPSE.desktop.columns >= perimeter);
  // 천장 조각은 천창 구멍 밖, 벽 안쪽까지
  for (const chunk of desktop.filter((c) => c.kind === "ceiling")) {
    const r = Math.hypot(chunk.center[0], chunk.center[2]);
    assert.ok(r > HALL.skylight / 2 && r < HALL.wallRadius + 1);
  }
  // 천창 유리는 조각이 아니라 얇은 파편(위로 터짐)
  const shards = shardLayout("desktop");
  assert.equal(shards.length, COLLAPSE.desktop.shards);
  assert.ok(shardLayout("phone").length < shards.length);
  for (const shard of shards) {
    assert.ok(Math.abs(shard.center[0]) < HALL.skylight / 2 && Math.abs(shard.center[2]) < HALL.skylight / 2);
    assert.ok(shard.velocity[1] >= COLLAPSE.shardSpeed.up[0]);
  }
});

const sec = (s: number) => s / SHIFT.forwardSeconds;

test("무너지는 차례: 천장 고리 넷이 차례로(고리마다 카메라 쪽 부채꼴이 먼저) → 벽(먼 자리 쪽 부채꼴이 먼저, 나머지는 반대쪽부터, 위쪽부터)", () => {
  const chunks = chunkLayout("desktop");
  const camera = 0;
  const times = releaseTimes(chunks, BREAK, camera);
  const entries = chunks.map((c, i) => ({ c, t: times[i] }));
  const ceiling = entries.filter((e) => e.c.kind === "ceiling");
  // 고리 차례: 고리 k의 가장 이른 조각은 그 고리의 지연(초)에 떨어짐, 고리 평균은 안쪽부터
  const ringMean = (ring: number) => {
    const list = ceiling.filter((e) => e.c.ring === ring);
    return list.reduce((s, e) => s + e.t, 0) / list.length;
  };
  for (let ring = 1; ring < COLLAPSE.ringRadii.length; ring++) assert.ok(ringMean(ring - 1) < ringMean(ring));
  for (let ring = 0; ring < COLLAPSE.ringRadii.length; ring++) {
    const list = ceiling.filter((e) => e.c.ring === ring);
    const first = Math.min(...list.map((e) => e.t));
    assert.ok(Math.abs(first - (BREAK + sec(COLLAPSE.rings.delays[ring]))) < COLLAPSE.jitter, `고리 ${ring}`);
    // 카메라 쪽 부채꼴이 나머지보다 먼저
    const inSector = list.filter((e) => azimuthGap(e.c.yaw, camera) < COLLAPSE.rings.sector);
    const rest = list.filter((e) => azimuthGap(e.c.yaw, camera) >= COLLAPSE.rings.sector);
    assert.ok(Math.max(...inSector.map((e) => e.t)) < Math.min(...rest.map((e) => e.t)), `고리 ${ring} 부채꼴`);
  }
  // 벽: 천장 다음. 먼 자리 방위의 부채꼴이 먼저 다 떨어지고(Phase 14c, 물러나는 카메라와 탑 사이), 그 밖은 반대쪽이 먼저이며
  // 부채꼴 가장자리 옆이 마지막. 같은 줄에서는 위가 먼저
  const wall = entries.filter((e) => e.c.kind === "wall");
  assert.ok(Math.min(...wall.map((e) => e.t)) > ringMean(1));
  const front = camera + COLLAPSE.frontTurn;
  const sector = COLLAPSE.wallFront.sector;
  const inFront = wall.filter((e) => azimuthGap(e.c.yaw, front) < sector);
  const outside = wall.filter((e) => azimuthGap(e.c.yaw, front) >= sector);
  const far = wall.filter((e) => azimuthGap(e.c.yaw, front) > Math.PI - 0.3);
  const flank = outside.filter((e) => azimuthGap(e.c.yaw, front) < sector + 0.3);
  assert.ok(inFront.length > 0 && flank.length > 0);
  const frontLast = Math.max(...inFront.map((e) => e.t));
  assert.ok(frontLast < Math.min(...flank.map((e) => e.t)), "부채꼴이 옆보다 늦음");
  assert.ok(frontLast - BREAK < COLLAPSE.wallDelay + COLLAPSE.wallFront.spread + COLLAPSE.wallHeightSpread + COLLAPSE.jitter + 1e-9);
  assert.ok(Math.max(...far.map((e) => e.t)) < Math.min(...flank.map((e) => e.t)), "반대쪽이 옆보다 늦음");
  const column = wall.filter((e) => e.c.yaw === wall[0].c.yaw).sort((a, b) => a.c.center[1] - b.c.center[1]);
  assert.ok(column[column.length - 1].t < column[0].t + 1e-9 + COLLAPSE.jitter, "위가 먼저");
  // 모두 번쩍임 전에 떨어짐
  assert.ok(Math.max(...times) < SHIFT.flash.start - 0.05, `마지막 ${Math.max(...times)}`);
});

test("탄도: 떨어져 바닥에 멈추고, 벽 조각은 바깥으로 나감. 덜컹임은 두 계단, 빛은 꺼졌다가 충돌에 튐", () => {
  const chunks = chunkLayout("desktop");
  for (const chunk of chunks) {
    const rest = restPose(chunk);
    const floor = Math.min(...chunk.size) / 2;
    assert.ok(rest.center[1] >= floor && rest.center[1] < floor + 0.1, `${chunk.kind} 바닥 ${rest.center[1]}`);
    assert.deepEqual(ballisticPose(chunk, 0).center, chunk.center);
    if (chunk.kind === "wall") {
      assert.ok(Math.hypot(rest.center[0], rest.center[2]) > HALL.wallRadius, "벽 조각은 바깥에 쌓임");
    }
  }
  // 덜컹임: 떨어지기 crackLead 전부터 계단 둘(0 → 3cm → 10cm), 떨어진 뒤 0
  const release = 0.5;
  assert.equal(joltGap(release, release - COLLAPSE.crackLead - 1e-6), 0);
  assert.equal(joltGap(release, release - COLLAPSE.crackLead * 0.9), COLLAPSE.jolts[0].gap);
  assert.equal(joltGap(release, release - COLLAPSE.crackLead * 0.2), COLLAPSE.jolts[1].gap);
  assert.equal(joltGap(release, release), 0);
  assert.equal(crackAmount(release, release - COLLAPSE.crackLead * 0.2), 1);
  // 빛: 처음 1, 꺼진 홀 low, 충돌 뒤 pop을 거쳐 settle
  assert.equal(hallLight(0, BREAK), 1);
  assert.equal(hallLight(sec(COLLAPSE.lightsOut + 0.1), BREAK), COLLAPSE.light.low);
  const pop = Math.max(...Array.from({ length: 50 }, (_, i) => hallLight(BREAK + sec((i / 50) * COLLAPSE.light.popSeconds), BREAK)));
  assert.ok(pop > 1.2, `튐 ${pop}`);
  assert.equal(hallLight(BREAK + sec(COLLAPSE.light.popSeconds + 0.01), BREAK), COLLAPSE.light.settle);
  assert.equal(shaftAmount(BREAK - 0.01, BREAK), 0);
  assert.ok(shaftAmount(BREAK + sec(0.1), BREAK) > 0.9);
  assert.equal(shaftAmount(BREAK + sec(COLLAPSE.light.shaftSeconds + 0.01), BREAK), 0);
});

test("금: 조각 경계 약 500개, 충돌 전에 천창에서 출발해 천장 → 벽 윗단 → 벽 아랫단 순으로 자람", () => {
  const chunks = chunkLayout("desktop");
  const cracks = crackLayout(chunks, "desktop");
  assert.ok(cracks.length > 400 && cracks.length < 650, `금 ${cracks.length}개`);
  assert.ok(crackLayout(chunkLayout("phone"), "phone").length < cracks.length * 0.6);
  for (const crack of cracks) {
    assert.ok(crack.chunks.every((i) => i >= 0 && i < chunks.length));
    assert.ok(crack.width >= COLLAPSE.crack.width[0] && crack.width <= COLLAPSE.crack.width[1]);
  }
  const lead = sec(COLLAPSE.crack.lead);
  // 충돌 lead 전에는 없음, 천창 가장자리의 금은 그때 자라기 시작
  assert.ok(cracks.every((c) => crackGrowth(c, BREAK - lead - 1e-6, BREAK) === 0));
  const innerMost = cracks.reduce((p, q) => (q.distance < p.distance ? q : p));
  assert.ok(crackGrowth(innerMost, BREAK - lead + sec(0.2), BREAK) > 0);
  // 천장 금이 벽 금보다 먼저 시작하고, 벽 위가 아래보다 먼저
  const startOf = (c: (typeof cracks)[number]) => c.distance;
  const ceiling = cracks.filter((c) => c.normal[1] < -0.5);
  const walls = cracks.filter((c) => c.normal[1] === 0);
  assert.ok(Math.max(...ceiling.map(startOf)) <= Math.min(...walls.map(startOf)) + 1e-9);
  const high = walls.filter((c) => c.start[1] > 18);
  const low = walls.filter((c) => c.start[1] < 6);
  assert.ok(Math.max(...high.map(startOf)) < Math.min(...low.map(startOf)));
});

test("잔파편·먼지: 상한을 지키고, 잔파편은 조각이 떨어질 때 나와 debris.life초 뒤 사라짐. 먼지는 줄지 않고 옅어짐", () => {
  const chunks = chunkLayout("desktop");
  const debris = debrisLayout(chunks, "desktop");
  assert.ok(debris.length <= COLLAPSE.desktop.debris && debris.length >= chunks.length * 2 * 0.9, `잔파편 ${debris.length}`);
  assert.ok(debrisLayout(chunkLayout("phone"), "phone").length <= COLLAPSE.phone.debris);
  const piece = debris[10];
  const chunk = chunks[piece.chunk];
  assert.equal(debrisPose(piece, chunk, 0.5, 0.49).scale, 0);
  assert.equal(debrisPose(piece, chunk, 0.5, 0.5 + sec(0.5)).scale, 1);
  assert.equal(debrisPose(piece, chunk, 0.5, 0.5 + sec(COLLAPSE.debris.life + 0.01)).scale, 0);
  for (const p of debris) {
    const v = Math.hypot(...p.velocity);
    assert.ok(v >= COLLAPSE.debris.speed[0] - 1e-9 && v <= COLLAPSE.debris.speed[1] + 1e-9);
  }
  let prev = { grow: 0, level: 0 };
  for (let k = 0; k <= 1; k += 0.05) {
    const look = dustLook(k);
    assert.ok(look.grow >= prev.grow && look.level >= prev.level, "먼지는 줄지 않고 옅어지기만");
    prev = look;
  }
  assert.equal(dustLook(1).level, COLLAPSE.dust.levels.length - 1);
  const skirt = skirtLayout();
  assert.equal(skirt.length, COLLAPSE.skirt.count);
  assert.ok(skirt.every((s) => s.radius >= COLLAPSE.skirt.radius[0] && s.radius <= COLLAPSE.skirt.radius[1]));
});

test("되감기: 조각은 A만의 함수로 쌓인 자리에서 원래 자리로 돌아옴(떨어진 A에서 정확히 제자리)", () => {
  const chunks = chunkLayout("phone");
  const times = releaseTimes(chunks, BREAK, 1.2);
  chunks.forEach((chunk, i) => {
    const home = rewindPose(chunk, times[i], times[i]);
    assert.deepEqual(home.center, chunk.center);
    assert.equal(home.visible, true);
    const gone = rewindPose(chunk, times[i], 1);
    assert.equal(gone.visible, false);
    // 같은 A면 같은 자리(경로와 상관없음)
    assert.deepEqual(rewindPose(chunk, times[i], times[i] + 0.05), rewindPose(chunk, times[i], times[i] + 0.05));
  });
});
