import assert from "node:assert/strict";
import { test } from "node:test";
import { CHASSIS_SIZE, CRT_DIMENSIONS, FIELD_CLUSTERS, FIELD_STAND, INITIAL_MONITORS, SCREEN_CENTER, clusterViewPoint } from "../config/monitors.ts";
import { NPC } from "../config/npc.ts";
import { TOWER } from "../config/tower.ts";
import { CHARACTER, INTERACTION, WORLD } from "../config/world.ts";
import { separation, stepCharacter, type CharacterInput, type CharacterState } from "./character.ts";
import { pickInteractable } from "./interaction.ts";
import {
  assignScreens,
  bigColliders,
  bigTvFrame,
  buildTower,
  flightEntrance,
  nearestRow,
  pickEntrance,
  placeBigTvs,
  stairColliders,
  tierCoreRadius,
  towerColliders,
  collapsedColliders,
  towerPlinth,
  plinthTop,
  plinthGround,
  towerSidePoint,
  towerStairs,
  towerStandPoint,
  towerTvId,
} from "./tower.ts";

const CHASSIS = { width: CHASSIS_SIZE[0], height: CHASSIS_SIZE[1], depth: CHASSIS_SIZE[2] };
const SCREEN = { width: CRT_DIMENSIONS.screenWidth, height: CRT_DIMENSIONS.screenHeight, centerY: SCREEN_CENTER[1] };
const { tiers, tvs, flights, blocks } = buildTower(TOWER, CHASSIS, SCREEN);
/** 타워의 칸 수(큰 TV로 바꾸기 전의 대수) */
const CELLS = tiers.reduce((sum, tier) => sum + tier.rows * tier.columns, 0);
// 단의 원기둥과 디딤돌, 그리고 앞으로 내민 큰 TV의 상자. 아래의 걷기·오르기 시뮬레이션이 모두 이것을 씁니다.
const BIG_BOXES = bigColliders(tvs, tiers, CHASSIS);
const PLINTH = towerPlinth(TOWER, tiers);
const PLINTH_TOP = plinthTop(TOWER);
const colliders = [...towerColliders(tiers, TOWER.antenna, flights, PLINTH), ...BIG_BOXES];
const STAIRS = TOWER.stairs;
const DT = 1 / 60;
const SINGLE_JUMP = CHARACTER.jumpSpeed ** 2 / (2 * CHARACTER.gravity);
const DOUBLE_JUMP = SINGLE_JUMP * 2;

/** 축에서 본 방향(요)과 거리로 바닥 평면의 점을 냅니다. */
const at = (angle: number, radius: number) => ({ x: Math.sin(angle) * radius, z: Math.cos(angle) * radius });
/** 그 단의 계단에서 가장 먼 방향(타워의 반대편). 계단이 없는 곳의 동작을 볼 때 씁니다. */
const awayFromStairs = (tier: number) => flights[tier].steps[0].yaw + Math.PI;
/** 구간의 n번째 디딤돌의 충돌체 */
const stepBox = (flight: number, step: number) => stairColliders([flights[flight]])[step];

test("타워의 칸은 999개이고, 큰 TV로 바꾼 뒤 901대이며 id가 겹치지 않는다", () => {
  assert.equal(CELLS, 999);
  // 2×2 한 대가 4칸, 3×3 한 대가 9칸을 씁니다.
  assert.equal(tvs.length, CELLS - TOWER.big.double * 3 - TOWER.big.triple * 8);
  assert.equal(tvs.length, 901);
  assert.ok(tvs.every((tv) => (tv.size === 1 ? tv.scale === 1 : tv.scale > 1)), "보통 TV는 scale 1");
  assert.equal(new Set(tvs.map((tv) => tv.id)).size, tvs.length);
  assert.deepEqual(buildTower(TOWER, CHASSIS, SCREEN).tvs, tvs); // 같은 설정이면 같은 배치
  // 큰 TV 설정이 없으면 전처럼 칸마다 한 대이고, 화면 치수 없이도 만들어집니다.
  const plain = buildTower({ ...TOWER, big: undefined }, CHASSIS).tvs;
  assert.equal(plain.length, CELLS);
  assert.ok(plain.every((tv) => tv.size === 1 && tv.scale === 1));
  assert.throws(() => buildTower(TOWER, CHASSIS), /화면 개구부/);
});

test("이웃한 TV의 앞면이 겹치지 않고 단 안에 들어 있다", () => {
  for (const tier of tiers) {
    const width = CHASSIS.width * tier.scale;
    const height = CHASSIS.height * tier.scale;
    // 앞면 중심 사이의 각도가, 앞면 폭과 간격이 차지하는 각도보다 넓어야 합니다.
    const step = (Math.PI * 2) / tier.columns;
    assert.ok(step >= 2 * Math.atan((width + TOWER.gap) / (2 * tier.radius)) - 1e-9, `단 ${tier.index}`);
    for (const tv of tvs.filter((item) => item.tier === tier.index && item.size === 1)) {
      // 앞면은 단의 반지름 위에 있습니다. 계단의 디딤돌로 쓰는 TV만 밀어낸 만큼 바깥입니다.
      const front = Math.hypot(tv.position[0], tv.position[2]) + (CHASSIS.depth * tier.scale) / 2;
      assert.ok(Math.abs(front - tier.radius - tv.pushed) < 1e-9);
      // 줄마다 섀시 높이만큼씩 올라갑니다.
      assert.ok(Math.abs(tv.position[1] - (tier.yMin + (tv.row + 0.5) * height)) < 1e-9);
      assert.ok(tv.position[1] + height / 2 <= tier.yMax - TOWER.plate + 1e-9);
      // 열마다 같은 각도씩 돌아가고, 화면은 축 바깥을 봅니다.
      assert.ok(Math.abs(tv.rotation[1] - tv.column * step) < 1e-9);
      const outward = Math.sin(tv.rotation[1]) * tv.position[0] + Math.cos(tv.rotation[1]) * tv.position[2];
      assert.ok(outward > 0);
    }
  }
});

test("큰 TV: 2×2 스물두 대와 3×3 네 대가 한 단 안에, 계단과 정면을 피해, 서로 붙지 않게 놓인다", () => {
  assert.equal(blocks.filter((block) => block.size === 2).length, TOWER.big.double);
  assert.equal(blocks.filter((block) => block.size === 3).length, TOWER.big.triple);
  assert.equal(tvs.filter((tv) => tv.size > 1).length, blocks.length);
  assert.deepEqual(placeBigTvs(TOWER, tiers, flights), blocks); // 같은 시드면 같은 자리
  assert.notDeepEqual(placeBigTvs({ ...TOWER, big: { ...TOWER.big, seed: TOWER.big.seed + 1 } }, tiers, flights), blocks);

  const stairColumns = new Set(flights.flatMap((flight) => flight.steps.map((step) => `${flight.tier}:${step.column}`)));
  const used = new Set<string>();
  for (const block of blocks) {
    const tier = tiers[block.tier];
    assert.ok(block.tier <= (block.size === 3 ? TOWER.big.tripleMaxTier : TOWER.big.doubleMaxTier), `단 ${block.tier}`);
    assert.ok(block.row + block.size <= tier.rows, "한 단 안");
    for (let dc = 0; dc < block.size; dc++) {
      const column = (block.column + dc) % tier.columns;
      assert.notEqual(column, 0, "정면 열은 비워 둔다");
      assert.ok(!stairColumns.has(`${block.tier}:${column}`), "계단의 열은 비워 둔다");
      for (let dr = 0; dr < block.size; dr++) {
        const id = towerTvId(block.tier, block.row + dr, column);
        assert.ok(!used.has(id), `${id}가 두 번 덮임`);
        used.add(id);
        // 덮인 칸에는 TV가 없고, 맨 아랫줄·첫 열의 칸만 큰 TV로 남습니다.
        const tv = tvs.find((item) => item.id === id);
        if (dr === 0 && dc === 0) assert.equal(tv?.size, block.size);
        else assert.equal(tv, undefined);
      }
    }
  }
  assert.equal(used.size, TOWER.big.double * 4 + TOWER.big.triple * 9);
  // 계단으로 밀려 나온 TV는 한 대도 줄지 않습니다.
  assert.equal(tvs.filter((tv) => tv.pushed > 0 && tv.size === 1).length, 36);
  // 같은 단에서 줄이 겹치는 큰 TV끼리는 옆으로 한 칸 이상 떨어져 있고, 한 단에 perTier대를 넘지 않습니다.
  for (const tier of tiers) {
    const inTier = blocks.filter((block) => block.tier === tier.index);
    assert.ok(inTier.length <= TOWER.big.perTier);
    for (const a of inTier) {
      for (const b of inTier) {
        if (a === b || a.row + a.size <= b.row || b.row + b.size <= a.row) continue;
        const gap = (b.column - (a.column + a.size) + tier.columns) % tier.columns;
        const back = (a.column - (b.column + b.size) + tier.columns) % tier.columns;
        assert.ok(Math.min(gap, back) >= 1, `단 ${tier.index}: ${a.column}열과 ${b.column}열`);
      }
    }
  }
});

test("큰 TV의 치수: 옆·위 베젤은 보통 TV와 같고 화면 구멍은 4:3이며, 앞면은 단 밖으로 나오지 않는다", () => {
  const bezelDepth = CRT_DIMENSIONS.bezelDepth;
  for (const size of [2, 3]) {
    const frame = bigTvFrame(size, CHASSIS, SCREEN);
    assert.ok(Math.abs(frame.bezel - CRT_DIMENSIONS.bezelSide) < 1e-9);
    assert.ok(Math.abs(frame.width - (SCREEN.width * frame.scale + frame.bezel * 2)) < 1e-9);
    assert.ok(Math.abs(frame.height - (SCREEN.height * frame.scale + frame.bezel + frame.chin)) < 1e-9);
    assert.ok(frame.chin > CRT_DIMENSIONS.bezelChin, "아래 턱이 보통 TV보다 두껍다");
    assert.ok(frame.scale > size && frame.scale < size * 1.12, `화면은 ${size}배보다 조금 크다: ${frame.scale}`);
    // 키우기 전의 섀시(local)에서 구멍 위쪽 베젤과 옆 베젤이 같고, 구멍은 보통 TV와 같은 자리·크기입니다.
    const top = frame.local.centerY + frame.local.height / 2 - (SCREEN.centerY + SCREEN.height / 2);
    const side = (frame.local.width - SCREEN.width) / 2;
    assert.ok(Math.abs(top - side) < 1e-9 && Math.abs(side * frame.scale - frame.bezel) < 1e-9);
  }
  for (const tv of tvs.filter((item) => item.size > 1)) {
    const tier = tiers[tv.tier];
    const frame = bigTvFrame(tv.size, CHASSIS, SCREEN);
    assert.ok(Math.abs(tv.scale - frame.scale) < 1e-9);
    // 평평한 앞면의 양 끝이 보통 TV의 모서리(바깥 반지름)에 닿고, 가운데는 그보다 안쪽입니다.
    const front = Math.hypot(tv.position[0], tv.position[2]) + (CHASSIS.depth * tv.scale) / 2;
    if (tv.pushed > 0) {
      // 앞으로 내민 큰 TV: 벽의 앞면에서 push만큼 나오고, 모서리까지도 아래 단의 앞면(턱의 바깥 끝)을 넘지 않습니다.
      assert.ok(Math.abs(front - tier.radius - TOWER.big.push) < 1e-9, tv.id);
      assert.ok(tv.tier >= 1 && tv.size === 2, `${tv.id}: 맨 아래 단이 아닌 2×2만 내민다`);
      assert.ok(Math.hypot(front, frame.width / 2) < tiers[tv.tier - 1].radius, `${tv.id}: 턱 안`);
    } else {
      assert.ok(Math.abs(Math.hypot(front, frame.width / 2) - tier.outerRadius) < 1e-9, tv.id);
      assert.ok(front < tier.radius && tier.radius - front < 0.3, `${tv.id}: 들어간 깊이 ${(tier.radius - front).toFixed(3)}m`);
    }
    // 위아래로는 덮은 칸을 꼭 채웁니다.
    const bottom = tv.position[1] - frame.originY - frame.height / 2;
    assert.ok(Math.abs(bottom - (tier.yMin + tv.row * CHASSIS.height)) < 1e-9, tv.id);
    assert.ok(bottom + frame.height <= tier.yMax - TOWER.plate + 1e-9);
    // 가운데 열들의 방향을 봅니다.
    const step = (Math.PI * 2) / tier.columns;
    assert.ok(Math.abs(tv.rotation[1] - (tv.column + (tv.size - 1) / 2) * step) < 1e-9);
    // 속 기둥은 화면 면보다 안쪽이라 화면을 가리지 않습니다.
    const core = tierCoreRadius(tier, tvs, CHASSIS, bezelDepth);
    const screenPlane = Math.hypot(tv.position[0], tv.position[2]) + (CHASSIS.depth / 2 - bezelDepth) * tv.scale;
    assert.ok(core > 0 && core <= screenPlane - 0.05 + 1e-9, `${tv.id}: 속 기둥 ${core.toFixed(3)} 화면 ${screenPlane.toFixed(3)}`);
  }
  // 큰 TV가 없는 단의 속 기둥은 전과 같은 값입니다.
  const plain = tiers.find((tier) => !tvs.some((tv) => tv.tier === tier.index && tv.size > 1))!;
  assert.ok(Math.abs(tierCoreRadius(plain, tvs, CHASSIS, bezelDepth) - (plain.radius - bezelDepth - 0.05)) < 1e-9);
});

test("큰 TV 앞의 어느 칸에 서도 C 키의 대상은 그 큰 TV다", () => {
  // components/canvas/field.ts와 같은 방식으로 맨 아래 단의 대상 지점을 만듭니다.
  const targets = tvs
    .filter((tv) => tv.tier === 0)
    .flatMap((tv) => {
      const normal = { normalX: Math.sin(tv.rotation[1]), normalZ: Math.cos(tv.rotation[1]) };
      if (tv.targets) return tv.targets.map(([x, y, z]) => ({ id: tv.id, x, y, z, ...normal }));
      const reach = (CHASSIS.depth * tv.scale) / 2;
      return [{ id: tv.id, x: tv.position[0] + normal.normalX * reach, y: tv.position[1], z: tv.position[2] + normal.normalZ * reach, ...normal }];
    });
  const ground = tvs.filter((tv) => tv.size > 1 && tv.tier === 0 && tv.row === 0);
  assert.ok(ground.length > 0, "맨 아래 단의 맨 아랫줄에 큰 TV가 있어야 이 테스트가 뜻이 있다");
  for (const tv of ground) {
    assert.equal(tv.targets?.length, tv.size);
    for (let offset = 0; offset < tv.size; offset++) {
      // 덮은 열마다, 그 열의 방향으로 벽에서 1.4m 떨어져 벽을 보고 섭니다(받침의 맨 위 단, Phase 16a).
      const yaw = ((tv.column + offset) / tiers[0].columns) * Math.PI * 2;
      const stand = { ...at(yaw, tiers[0].outerRadius + TOWER.standOff), yaw: yaw + Math.PI, y: PLINTH_TOP };
      assert.equal(pickInteractable(stand, targets, INTERACTION), tv.id, `${tv.id}의 ${offset}번째 열 앞`);
    }
    // 줌인하면 그 가운데 앞에 섭니다.
    const spot = towerStandPoint(tv, tiers, CHARACTER, TOWER.standOff, flights, BIG_BOXES, PLINTH);
    assert.equal(spot.y, PLINTH_TOP);
    assert.equal(pickInteractable({ ...spot }, targets, INTERACTION), tv.id);
  }
});

test("단은 위로 갈수록 좁아지고, 턱은 설 수 있는 폭이며, 한 단은 디딤돌 없이는 더블점프로 오를 수 없는 높이다", () => {
  tiers.forEach((tier, index) => {
    const height = tier.yMax - tier.yMin;
    assert.ok(height > DOUBLE_JUMP + 0.5, `단 ${index}: 높이 ${height}m가 더블점프 ${DOUBLE_JUMP.toFixed(2)}m보다 충분히 높아야 한다`);
    const above = tiers[index + 1];
    if (!above) return;
    assert.equal(above.yMin, tier.yMax);
    assert.ok(above.columns < tier.columns, `단 ${index + 1}의 대수`);
    const ledge = tier.outerRadius - above.outerRadius;
    assert.ok(ledge >= 0.55, `단 ${index}의 턱 폭 ${ledge.toFixed(3)}m`);
    assert.ok(ledge >= CHARACTER.radius * 2 + 0.05, `단 ${index}의 턱 폭`);
  });
});

test("필드 TV는 타워 밖, 세계 안에 있고 서로 떨어져 있다", () => {
  /** 위에서 본 섀시의 대각선 절반: 어느 쪽으로 돌려 세워도 이 원 안에 들어옵니다. */
  const reach = (scale: number) => (Math.hypot(CHASSIS.width, CHASSIS.depth) * scale) / 2;
  for (const monitor of INITIAL_MONITORS) {
    const [x, , z] = monitor.position;
    const distance = Math.hypot(x, z);
    assert.ok(distance - reach(monitor.scale) > tiers[0].outerRadius + 2, `${monitor.id}: 타워와의 사이`);
    // 화면 앞에 서는 자리까지 세계 안에 있습니다.
    assert.ok(distance + reach(monitor.scale) + INTERACTION.standOff + CHARACTER.radius < WORLD.radius, `${monitor.id}: 세계 안`);
    for (const other of INITIAL_MONITORS) {
      if (other === monitor) continue;
      const apart = Math.hypot(x - other.position[0], z - other.position[2]);
      assert.ok(apart > reach(monitor.scale) + reach(other.scale) + CHARACTER.radius * 2, `${monitor.id} ↔ ${other.id}`);
    }
  }
  assert.ok(Math.hypot(WORLD.spawn.x, WORLD.spawn.z) + CHARACTER.radius < WORLD.radius);
  assert.ok(Math.hypot(WORLD.spawn.x, WORLD.spawn.z) > tiers[0].outerRadius + CHARACTER.radius);
});

// ---------- 필드 TV 묶음(Phase 16b) ----------
/** 필드 TV의 충돌 상자(components/canvas/field.ts와 같은 식) */
const FIELD_BOXES = INITIAL_MONITORS.map((monitor) => ({
  kind: "box" as const,
  x: monitor.position[0],
  z: monitor.position[2],
  halfX: (CHASSIS.width * monitor.scale) / 2,
  halfZ: (CHASSIS.depth * monitor.scale) / 2,
  yaw: monitor.rotation[1],
  yMin: monitor.position[1] - (CHASSIS.height * monitor.scale) / 2,
  yMax: monitor.position[1] + (CHASSIS.height * monitor.scale) / 2,
}));
const facing = (yaw: number) => ({ x: Math.sin(yaw), z: Math.cos(yaw) });

test("필드 TV는 묶음 셋~넷으로 서고, 묶음마다 둘~넷이며 묶음끼리 8m 넘게 떨어져 있다", () => {
  assert.ok(FIELD_CLUSTERS.length >= 3 && FIELD_CLUSTERS.length <= 4);
  assert.equal(new Set(INITIAL_MONITORS.map((monitor) => monitor.id)).size, INITIAL_MONITORS.length);
  for (const cluster of FIELD_CLUSTERS) {
    const members = INITIAL_MONITORS.filter((monitor) => monitor.cluster === cluster.id);
    assert.ok(members.length >= 2 && members.length <= 4, cluster.id);
    // YouTube 화면이 하나 이상(묶음 앞에 서면 C로 영상을 볼 수 있음)
    assert.ok(members.some((monitor) => monitor.screen === "youtube"), `${cluster.id}의 YouTube 화면`);
  }
  assert.ok(INITIAL_MONITORS.every((monitor) => FIELD_CLUSTERS.some((cluster) => cluster.id === monitor.cluster)));
  for (const a of FIELD_CLUSTERS)
    for (const b of FIELD_CLUSTERS) {
      if (a === b) continue;
      const pa = { x: Math.sin(a.azimuth) * a.radius, z: Math.cos(a.azimuth) * a.radius };
      const pb = { x: Math.sin(b.azimuth) * b.radius, z: Math.cos(b.azimuth) * b.radius };
      assert.ok(Math.hypot(pa.x - pb.x, pa.z - pb.z) > 8, `${a.id} ↔ ${b.id}`);
    }
  // NPC가 평소 서는 자리와 4m 넘게 떨어져 있다
  for (const monitor of INITIAL_MONITORS) assert.ok(Math.hypot(monitor.position[0] - NPC.home.x, monitor.position[2] - NPC.home.z) > 4, monitor.id);
});

test("묶음의 TV는 모두 받침 둘레의 걷는 길 위 한 자리를 보고, 그 자리는 막힌 데가 없다", () => {
  const edge = PLINTH[0].radius;
  for (const cluster of FIELD_CLUSTERS) {
    const view = clusterViewPoint(cluster);
    const fromAxis = Math.hypot(view.x, view.z);
    assert.ok(fromAxis > edge + CHARACTER.radius && fromAxis < cluster.radius - 3, `${cluster.id}: 바라보는 자리 ${fromAxis}m`);
    for (const box of [...colliders, ...FIELD_BOXES]) assert.equal(separation(box, view.x, view.z, CHARACTER.radius), null, `${cluster.id}의 바라보는 자리`);
    for (const monitor of INITIAL_MONITORS.filter((m) => m.cluster === cluster.id)) {
      const normal = facing(monitor.rotation[1]);
      const toView = { x: view.x - monitor.position[0], z: view.z - monitor.position[2] };
      const length = Math.hypot(toView.x, toView.z);
      assert.ok((normal.x * toView.x + normal.z * toView.z) / length > 0.999, `${monitor.id}가 바라보는 자리를 봄`);
    }
  }
});

test("받침 둘레를 한 바퀴 걸어도 필드 TV에 막히지 않고, 묶음 앞에는 걸을 폭이 2.5m 넘게 남는다", () => {
  const edge = PLINTH[0].radius;
  const reach = (scale: number) => (Math.hypot(CHASSIS.width, CHASSIS.depth) * scale) / 2;
  const inner = Math.min(...INITIAL_MONITORS.map((monitor) => Math.hypot(monitor.position[0], monitor.position[2]) - reach(monitor.scale)));
  assert.ok(inner - edge > 2.5, `걷는 폭 ${(inner - edge).toFixed(2)}m`);
  for (const ring of [edge + 0.6, (edge + inner) / 2, inner - CHARACTER.radius - 0.1])
    for (let k = 0; k < 360; k++) {
      const a = (k / 360) * Math.PI * 2;
      for (const box of FIELD_BOXES) assert.equal(separation(box, Math.sin(a) * ring, Math.cos(a) * ring, CHARACTER.radius), null, `반지름 ${ring.toFixed(1)}m, ${k}°`);
    }
  // 받침을 더한 윗면도 더블점프 높이(약 1.3m) 안
  for (const monitor of INITIAL_MONITORS) {
    assert.ok(monitor.scale <= 1.2);
    assert.ok(FIELD_STAND.height + CHASSIS.height * monitor.scale <= 1.3, monitor.id);
  }
});

test("묶음의 TV마다 그 앞에 서서 화면을 보면 C가 그 TV를 고른다", () => {
  const targets = INITIAL_MONITORS.map((monitor) => {
    const normal = facing(monitor.rotation[1]);
    const front = SCREEN_CENTER[2] * monitor.scale;
    return {
      id: monitor.id,
      x: monitor.position[0] + normal.x * front,
      z: monitor.position[2] + normal.z * front,
      y: monitor.position[1] + SCREEN_CENTER[1] * monitor.scale,
      normalX: normal.x,
      normalZ: normal.z,
    };
  });
  for (const target of targets) {
    const stand = { x: target.x + target.normalX * INTERACTION.standOff, z: target.z + target.normalZ * INTERACTION.standOff, yaw: Math.atan2(-target.normalX, -target.normalZ) };
    assert.equal(pickInteractable(stand, targets, INTERACTION), target.id);
    for (const box of FIELD_BOXES) assert.equal(separation(box, stand.x, stand.z, CHARACTER.radius), null, `${target.id} 앞에 설 자리`);
  }
});

test("NPC가 평소 서 있는 자리는 타워 밖이고, 시작 지점에서 보면 타워에 가려진다", () => {
  const { spawn } = WORLD;
  const { home } = NPC;
  const fromAxis = Math.hypot(home.x, home.z);
  assert.ok(fromAxis > tiers[0].outerRadius + CHARACTER.radius + 0.5 && fromAxis < WORLD.radius);
  // 맨 아래 구간의 디딤돌(바닥에 서 있는 상자)에 박히지 않습니다.
  for (const box of stairColliders([flights[0]])) assert.equal(separation(box, home.x, home.z, CHARACTER.radius + 0.5), null);
  // 시작 지점에서 NPC로 가는 직선이 타워 축 가까이(맨 아래 단의 안쪽)를 지납니다. 좌우로 3m 비켜서도 마찬가지입니다.
  for (const side of [-3, 0, 3]) {
    const from = { x: spawn.x + side, z: spawn.z };
    const dx = home.x - from.x;
    const dz = home.z - from.z;
    const t = -(from.x * dx + from.z * dz) / (dx * dx + dz * dz);
    assert.ok(t > 0 && t < 1, "타워가 그 사이에 있다");
    const nearest = Math.hypot(from.x + dx * t, from.z + dz * t);
    assert.ok(nearest < tiers[0].radius - 1, `옆으로 ${side}m: 축에서 ${nearest.toFixed(2)}m`);
  }
});

function standing(x: number, z: number, y = 0): CharacterState {
  return { x, y, z, vx: 0, vy: 0, vz: 0, yaw: Math.PI, grounded: true, jumpsUsed: 0 };
}

/** 몸통 높이에 걸친 충돌체(단의 원기둥, 디딤돌 상자) 안으로 파고들지 않았는지 */
function assertOutside(state: CharacterState, label: string) {
  for (const collider of colliders) {
    if (collider.yMax <= state.y + CHARACTER.stepHeight || collider.yMin >= state.y + CHARACTER.height) continue;
    assert.equal(separation(collider, state.x, state.z, CHARACTER.radius - 0.01), null, label);
  }
}

function simulate(start: CharacterState, seconds: number, inputAt: (frame: number, state: CharacterState) => Partial<CharacterInput>) {
  let state = start;
  for (let frame = 0; frame < Math.round(seconds / DT); frame++) {
    const input = { moveX: 0, moveZ: 0, run: false, jump: false, ...inputAt(frame, state) };
    state = stepCharacter(state, input, colliders, CHARACTER, WORLD.radius, DT);
    assertOutside(state, `frame ${frame}`);
  }
  return state;
}

test("계단이 없는 곳에서는 타워를 통과하지 못하고 더블점프로도 한 단을 오르지 못한다", () => {
  const angle = awayFromStairs(0);
  const foot = tiers[0].outerRadius;
  const inward = { moveX: -Math.sin(angle), moveZ: -Math.cos(angle) };
  // 맨 아래 단 둘레의 바닥은 받침의 맨 위 단(Phase 16a)입니다. 그 디딤면 바깥쪽에서 출발합니다.
  const far = at(angle, PLINTH.at(-1)!.radius - CHARACTER.radius - 0.1);
  const blocked = simulate(standing(far.x, far.z, PLINTH_TOP), 4, () => ({ ...inward, run: true }));
  assert.ok(Math.abs(Math.hypot(blocked.x, blocked.z) - (foot + CHARACTER.radius)) < 0.01, `축에서 ${Math.hypot(blocked.x, blocked.z)}`);
  assert.equal(blocked.y, PLINTH_TOP);
  // 벽에 붙어 더블점프: 가장 높이 떠도 턱(받침 위 2.8m)에 못 미치고 받침 위로 돌아옵니다.
  let peak = 0;
  const near = at(angle, foot + 0.4);
  const jumped = simulate(standing(near.x, near.z, PLINTH_TOP), 3, (frame, current) => {
    peak = Math.max(peak, current.y);
    return { ...inward, jump: frame === 30 || frame === 36 };
  });
  assert.ok(peak - PLINTH_TOP > 1 && peak < tiers[0].yMax - 1, `최고 높이 ${peak.toFixed(2)}m`);
  assert.equal(jumped.y, PLINTH_TOP);
  assert.ok(jumped.grounded);
});

test("턱 위에서는 걸을 수 있고, 디딤돌이 없는 곳에서는 다음 단으로 못 오르며, 바깥으로 나가면 아래로 내려온다", () => {
  // 3번째 단의 TV에 줌인했을 때 서는 자리: 2번째 단의 턱 위. 그 단의 계단에서 가장 먼 열을 고릅니다.
  const tier = tiers[2];
  const pitch = (Math.PI * 2) / tier.columns;
  const column = ((Math.round(awayFromStairs(2) / pitch) % tier.columns) + tier.columns) % tier.columns;
  const tv = tvs.find((item) => item.tier === 2 && item.row === 0 && item.column === column)!;
  const stand = towerStandPoint(tv, tiers, CHARACTER, TOWER.standOff, flights, BIG_BOXES, PLINTH);
  const ledge = tiers[1].yMax;
  const start = { ...standing(stand.x, stand.z, stand.y), yaw: stand.yaw };
  assert.equal(start.y, ledge);
  // 화면이 보는 쪽이 바깥, 그 반대가 벽, 직각이 턱을 따라가는 방향입니다.
  const facing = tv.rotation[1];
  const outward = { moveX: Math.sin(facing), moveZ: Math.cos(facing) };
  const toWall = { moveX: -outward.moveX, moveZ: -outward.moveZ };
  const along = { moveX: Math.cos(facing), moveZ: -Math.sin(facing) };

  const rested = simulate(start, 1, () => ({}));
  assert.equal(rested.y, ledge);
  assert.ok(rested.grounded);

  const walked = simulate(start, 0.3, () => along);
  assert.equal(walked.y, ledge, "턱을 따라 옆으로 걷는다");
  assert.ok(Math.hypot(walked.x - start.x, walked.z - start.z) > 0.5);

  const jumped = simulate(start, 3, (frame) => ({ ...toWall, jump: frame === 30 || frame === 36 }));
  assert.equal(jumped.y, ledge, "다음 단으로 오르지 못한다");

  const stepped = simulate(start, 3, () => outward);
  assert.ok(stepped.y < ledge && stepped.grounded, `걸어 나간 뒤 높이 ${stepped.y}`);
  const ranOff = simulate(start, 4, () => ({ ...outward, run: true }));
  assert.equal(ranOff.y, 0, "달려 나가면 바닥까지 내려온다");
  assert.ok(ranOff.grounded);
});

test("계단은 단마다 한 구간씩 12구간이고, 구간마다 TV 세 대를 밀어 디딤돌 둘을 만든다", () => {
  assert.equal(flights.length, 12);
  assert.deepEqual(flights.map((flight) => flight.tier), tiers.map((tier) => tier.index));
  assert.deepEqual(towerStairs(TOWER, CHASSIS), flights); // 같은 설정이면 같은 계단
  const ids = flights.flatMap((flight) => flight.steps.flatMap((step) => step.tvIds));
  assert.equal(ids.length, 36);
  assert.equal(new Set(ids).size, ids.length, "겹치는 TV 없음");

  for (const flight of flights) {
    const tier = tiers[flight.tier];
    const pitch = (Math.PI * 2) / tier.columns;
    // 첫 디딤돌은 맨 아랫줄 한 대, 둘째는 아래 두 줄입니다.
    assert.deepEqual(flight.steps.map((step) => step.rows), [1, 2]);
    assert.equal(flight.steps.flatMap((step) => step.tvIds).length, 3);
    // 둘째 디딤돌은 오르는 방향으로 바로 옆 열입니다.
    const [first, second] = flight.steps;
    assert.equal(second.column, (first.column + STAIRS.direction + tier.columns) % tier.columns);
    assert.ok(Math.abs(second.yaw - first.yaw - STAIRS.direction * pitch) < 1e-9);
    for (const step of flight.steps) {
      step.tvIds.forEach((id, row) => {
        const tv = tvs.find((item) => item.id === id);
        assert.ok(tv, id);
        assert.deepEqual([tv.tier, tv.row, tv.column], [flight.tier, row, step.column]);
        assert.equal(tv.pushed, STAIRS.push);
        // 밀려 나온 섀시의 중심이 디딤돌 상자의 중심선 위에 있고, 방향은 그 열 그대로입니다.
        const spot = at(step.yaw, step.radius);
        assert.ok(Math.hypot(tv.position[0] - spot.x, tv.position[2] - spot.z) < 1e-9, id);
        assert.ok(Math.abs(Math.sin(tv.rotation[1] - step.yaw)) < 1e-9 && Math.cos(tv.rotation[1] - step.yaw) > 0, id);
      });
    }
  }

  // 나머지 보통 TV는 제자리입니다(앞으로 내민 큰 TV는 따로 셉니다).
  const small = tvs.filter((tv) => tv.size === 1);
  assert.equal(small.filter((tv) => tv.pushed > 0).length, 36);
  assert.ok(small.every((tv) => (tv.pushed > 0) === ids.includes(tv.id)));
  // 빠른 메뉴가 타워 입구로 쓰는 정면 맨 아랫줄의 TV는 밀지 않습니다.
  assert.ok(!ids.includes("tw-0-0-00"));
  assert.equal(tvs.find((tv) => tv.id === "tw-0-0-00")!.pushed, 0);
  // 맨 아래 구간은 시작 지점에서 보이는 앞쪽(정면에서 60° 안)에 있습니다.
  const spawnAngle = Math.atan2(WORLD.spawn.x, WORLD.spawn.z);
  for (const step of flights[0].steps) assert.ok(Math.cos(step.yaw - spawnAngle) > 0.5, `방향 ${step.yaw}`);
});

test("디딤돌 사이의 높이 차는 한 번 점프보다 높고 더블점프에는 여유가 있으며, 윗면과 올라선 자리에 설 폭이 있다", () => {
  flights.forEach((flight, index) => {
    const tier = tiers[flight.tier];
    const below = tiers[flight.tier - 1];
    assert.equal(flight.base, tier.yMin);
    assert.equal(flight.top, tier.yMax);
    const levels = [flight.base, ...flight.steps.map((step) => step.yMax), flight.top];
    for (let level = 1; level < levels.length; level++) {
      const rise = levels[level] - levels[level - 1];
      assert.ok(rise > SINGLE_JUMP + 0.1, `구간 ${index}: ${rise.toFixed(2)}m는 한 번 점프로 못 오른다`);
      assert.ok(rise < DOUBLE_JUMP - 0.3, `구간 ${index}: ${rise.toFixed(2)}m에 더블점프 여유 0.3m 이상`);
    }
    for (const step of flight.steps) {
      const front = step.radius + step.halfDepth;
      // 윗면 가운데 단의 벽(원기둥) 밖으로 나온 깊이가 캐릭터의 지름보다 넓습니다.
      assert.ok(front - tier.outerRadius >= CHARACTER.radius * 2, `구간 ${index}: 디딤돌 깊이 ${(front - tier.outerRadius).toFixed(3)}m`);
      // 아래 단의 앞면보다 안쪽, 곧 턱 위에 놓입니다.
      if (below) {
        assert.ok(front < below.radius, `구간 ${index}: 아래 단의 앞면 안쪽`);
        assert.ok(Math.hypot(front, step.halfWidth) <= below.outerRadius + 1e-9, `구간 ${index}: 모서리가 턱 안`);
      }
    }

    const next = flights[index + 1];
    if (!next) return;
    const last = flight.steps[flight.steps.length - 1];
    const nextTier = tiers[next.tier];
    // 다음 구간은 오르는 방향으로 landing만큼은 떨어져 있고, 거기서 "흩어 놓는 각(wander.turn) + 한 열"을 넘게 더 가지 않습니다.
    const gap = STAIRS.direction * (next.steps[0].yaw - last.yaw);
    assert.ok(gap * nextTier.radius >= STAIRS.landing - 1e-9, `구간 ${index} → ${index + 1}: ${(gap * nextTier.radius).toFixed(2)}m`);
    assert.ok(
      gap <= STAIRS.landing / nextTier.radius + STAIRS.wander.turn + (Math.PI * 2) / nextTier.columns + 1e-9,
      `구간 ${index} → ${index + 1}`,
    );
    // 올라선 자리(마지막 디딤돌 방향의 턱 위, 벽 쪽 끝과 바깥 끝)는 다음 구간의 디딤돌에서 몸통 하나만큼 넘게 떨어져 있습니다.
    for (const radius of [nextTier.outerRadius + CHARACTER.radius, tier.outerRadius]) {
      const landing = at(last.yaw, radius);
      for (const box of stairColliders([next])) {
        assert.equal(separation(box, landing.x, landing.z, CHARACTER.radius * 3), null, `구간 ${index}의 착지 자리`);
      }
    }
  });
  // 계단은 한 방향으로만 감기고, 바닥에서 꼭대기까지 한 바퀴 넘게 돕니다(구간 사이를 흩어 놓아 세 바퀴쯤).
  const turnOf = (list: typeof flights) => STAIRS.direction * (list[list.length - 1].steps[1].yaw - list[0].steps[0].yaw);
  const turned = turnOf(flights);
  assert.ok(turned > Math.PI * 2 && turned < Math.PI * 8, `계단이 도는 각 ${((turned * 180) / Math.PI).toFixed(1)}°`);
});

test("계단은 구간 사이가 제각각이라 가지런한 나선이 아니고, 시드가 같으면 같은 자리다", () => {
  const gaps = (list: typeof flights) =>
    list.slice(1).map((flight, index) => STAIRS.direction * (flight.steps[0].yaw - list[index].steps[1].yaw));
  const now = gaps(flights);
  // 가장 좁은 사이와 가장 넓은 사이가 30° 넘게 다릅니다.
  assert.ok(Math.max(...now) - Math.min(...now) > Math.PI / 6, `구간 사이 ${now.map((gap) => Math.round((gap * 180) / Math.PI))}`);
  assert.deepEqual(towerStairs(TOWER, CHASSIS), flights);
  const other = towerStairs({ ...TOWER, stairs: { ...STAIRS, wander: { ...STAIRS.wander, seed: STAIRS.wander.seed + 1 } } }, CHASSIS);
  assert.notDeepEqual(other.map((flight) => flight.steps[0].column), flights.map((flight) => flight.steps[0].column));
  // 흩어 놓지 않으면(turn 0 또는 설정 없음) 전처럼 구간이 한 열쯤씩만 떨어져 이어지고, 맨 아래 구간은 어느 쪽이든 같은 자리입니다.
  const regular = towerStairs({ ...TOWER, stairs: { ...STAIRS, wander: undefined } }, CHASSIS);
  regular.slice(1).forEach((flight, index) => {
    const gap = STAIRS.direction * (flight.steps[0].yaw - regular[index].steps[1].yaw);
    const tier = tiers[flight.tier];
    assert.ok(gap <= STAIRS.landing / tier.radius + (Math.PI * 2) / tier.columns + 1e-9, `구간 ${index + 1}`);
  });
  assert.deepEqual(regular[0], flights[0]);
  assert.deepEqual(towerStairs({ ...TOWER, stairs: { ...STAIRS, wander: { turn: 0, seed: 5 } } }, CHASSIS), regular);
});

test("앞으로 내민 2×2: 맨 아래 단이 아니고, 계단을 오르며 걷는 길을 막지 않으며, 상자 충돌체가 있고 줌인하면 그 옆에 선다", () => {
  const pushed = tvs.filter((tv) => tv.size > 1 && tv.pushed > 0);
  assert.equal(pushed.length, TOWER.big.pushedDouble);
  const boxes = bigColliders(tvs, tiers, CHASSIS);
  assert.equal(boxes.length, pushed.length);
  pushed.forEach((tv, index) => {
    const tier = tiers[tv.tier];
    const below = tiers[tv.tier - 1];
    const box = boxes[index];
    assert.equal(tv.size, 2);
    assert.ok(below, `${tv.id}: 맨 아래 단이 아니다`);
    // 상자는 덮은 두 줄의 높이이고, 앞면까지 나와 있습니다.
    assert.ok(Math.abs(box.yMin - (tier.yMin + tv.row * CHASSIS.height)) < 1e-9 && Math.abs(box.yMax - box.yMin - 2 * CHASSIS.height) < 1e-9);
    assert.ok(box.kind === "box" && Math.abs(Math.hypot(box.x, box.z) + box.halfZ - (tier.radius + TOWER.big.push)) < 1e-9);
    // 화면 정면의 턱은 막혀 있고(그 자리에 서면 상자에 박힘), 줌인하면 같은 턱의 옆자리에 섭니다.
    const front = at(tv.rotation[1], tier.outerRadius + CHARACTER.radius + 0.06);
    if (tv.row === 0) assert.notEqual(separation(box, front.x, front.z, CHARACTER.radius), null, `${tv.id}: 정면의 턱`);
    const stand = towerStandPoint(tv, tiers, CHARACTER, TOWER.standOff, flights, BIG_BOXES, PLINTH);
    assert.equal(stand.y, below.yMax);
    assert.equal(separation(box, stand.x, stand.z, CHARACTER.radius), null, `${tv.id}: 서는 자리`);
    // 계단을 오르며 걷는 길: 앞 구간에서 올라선 자리부터 이 단의 어귀까지, 턱 위를 0.1m씩 걸어 보며 상자에 닿지 않는지 봅니다.
    const from = flights[tv.tier - 1].steps[1].yaw;
    const to = flights[tv.tier].steps[0].yaw;
    const radius = tier.outerRadius + CHARACTER.radius + 0.06;
    for (let angle = from; STAIRS.direction * (to - angle) >= 0; angle += (STAIRS.direction * 0.1) / radius) {
      const spot = at(angle, radius);
      assert.equal(separation(box, spot.x, spot.z, CHARACTER.radius), null, `${tv.id}: 걷는 길을 막음`);
    }
  });
});

test("줌인할 때 서는 자리는 바닥이나 아래 단의 턱 위이고, 디딤돌이 있는 열에서는 계단 어귀다", () => {
  for (const tv of tvs) {
    const stand = towerStandPoint(tv, tiers, CHARACTER, TOWER.standOff, flights, BIG_BOXES, PLINTH);
    const radius = Math.hypot(stand.x, stand.z);
    const below = tiers[tv.tier - 1];
    // 맨 아래 단은 받침의 맨 위 단(Phase 16a) 위입니다.
    assert.equal(stand.y, below ? below.yMax : PLINTH_TOP, tv.id);
    // 서 있는 높이에서 어떤 단이나 디딤돌에도 박히지 않고, 발밑에는 그 단(또는 바닥)이 있습니다.
    for (const collider of colliders) {
      if (collider.yMax <= stand.y + CHARACTER.stepHeight || collider.yMin >= stand.y + CHARACTER.height) continue;
      assert.equal(separation(collider, stand.x, stand.z, CHARACTER.radius), null, tv.id);
    }
    if (below) assert.ok(radius <= below.outerRadius - CHARACTER.radius + 1e-9, tv.id);
    const flight = flights[tv.tier];
    if (below && flight.steps.some((step) => step.column === tv.column)) {
      // 화면 앞의 턱은 디딤돌이 차지하고 있습니다. 같은 턱의 계단 어귀에 섭니다.
      assert.deepEqual(stand, flightEntrance(flight, tiers, CHARACTER), tv.id);
    } else if (
      below &&
      BIG_BOXES.some((box) => {
        const front = at(tv.rotation[1], tiers[tv.tier].outerRadius + CHARACTER.radius + 0.06);
        return box.yMax > stand.y && box.yMin < stand.y + CHARACTER.height && separation(box, front.x, front.z, CHARACTER.radius) !== null;
      })
    ) {
      // 화면 앞의 턱을 앞으로 내민 큰 TV가 차지하고 있습니다(그 TV 자신이거나 그 위아래·바로 옆의 TV).
      // 같은 턱에서 그 옆에 서고(박히지 않는 것은 위에서 확인), 턱을 따라가는 방향을 봅니다.
      const inward = (Math.sin(stand.yaw) * stand.x + Math.cos(stand.yaw) * stand.z) / radius;
      assert.ok(Math.abs(inward) < 0.2, `${tv.id}: 턱을 따라가는 방향을 본다`);
    } else {
      // 화면의 정면에서 화면 쪽(축 방향)을 보고 섭니다.
      const front = at(tv.rotation[1], radius);
      assert.ok(Math.hypot(stand.x - front.x, stand.z - front.z) < 1e-9, tv.id);
      assert.ok(Math.sin(stand.yaw) * stand.x + Math.cos(stand.yaw) * stand.z < 0, tv.id);
    }
  }
});

test("계단 어귀는 첫 디딤돌 바로 옆의 같은 바닥이고, 거기서 디딤돌 쪽을 본다", () => {
  flights.forEach((flight, index) => {
    const entrance = flightEntrance(flight, tiers, CHARACTER);
    const first = stepBox(index, 0);
    assert.equal(entrance.y, flight.base);
    // 디딤돌 옆면에 닿지 않되, 한 걸음(0.2m) 안에 있습니다.
    assert.equal(separation(first, entrance.x, entrance.z, CHARACTER.radius), null, `구간 ${index}`);
    assert.notEqual(separation(first, entrance.x, entrance.z, CHARACTER.radius + 0.2), null, `구간 ${index}`);
    // 보는 방향으로 0.5m 나아간 곳은 디딤돌의 윗면 위입니다.
    const ahead = { x: entrance.x + Math.sin(entrance.yaw) * 0.5, z: entrance.z + Math.cos(entrance.yaw) * 0.5 };
    assert.notEqual(separation(first, ahead.x, ahead.z, 0.01), null, `구간 ${index}`);
    // 발밑에 바닥(턱)이 있어 가만히 있어도 그대로입니다.
    const rested = simulate({ ...standing(entrance.x, entrance.z, entrance.y), yaw: entrance.yaw }, 0.5, () => ({}));
    assert.equal(rested.y, entrance.y, `구간 ${index}`);
    assert.ok(rested.grounded);
  });
});

test("밀려 나온 TV에 줌인해도 떨어지지 않고, NPC가 옆에 서는 자리는 디딤돌 밖의 같은 바닥이다", () => {
  for (const tv of tvs.filter((item) => item.pushed > 0)) {
    const stand = towerStandPoint(tv, tiers, CHARACTER, TOWER.standOff, flights, BIG_BOXES, PLINTH);
    // 그 TV가 서 있는 바닥과 같은 높이: 맨 아래 단은 받침의 맨 위 단(Phase 16a), 그 위는 아래 단의 턱입니다.
    assert.equal(stand.y, tiers[tv.tier].yMin, tv.id);
    if (tv.tier === 0) {
      // 화면 정면의 바닥. 밀려 나온 만큼 더 물러나 화면까지의 거리가 다른 TV와 같습니다.
      const fromScreen = Math.hypot(stand.x, stand.z) - (tiers[0].radius + tv.pushed);
      assert.ok(Math.abs(fromScreen - (tiers[0].outerRadius - tiers[0].radius + TOWER.standOff)) < 1e-9, tv.id);
    }
    const rested = simulate({ ...standing(stand.x, stand.z, stand.y), yaw: stand.yaw }, 0.5, () => ({}));
    assert.equal(rested.y, stand.y, tv.id);
    assert.ok(Math.hypot(rested.x - stand.x, rested.z - stand.z) < 1e-6, tv.id);
  }

  let flipped = 0;
  for (const tv of tvs) {
    const stand = towerStandPoint(tv, tiers, CHARACTER, TOWER.standOff, flights, BIG_BOXES, PLINTH);
    const side = towerSidePoint(tv, tiers, CHARACTER, TOWER.standOff, NPC.sideStep, flights, BIG_BOXES, PLINTH);
    assert.equal(side.y, stand.y, tv.id);
    for (const collider of colliders) {
      if (collider.yMax <= side.y + CHARACTER.stepHeight || collider.yMin >= side.y + CHARACTER.height) continue;
      assert.equal(separation(collider, side.x, side.z, CHARACTER.radius), null, tv.id);
    }
    // 같은 반지름(같은 턱) 위에서 옆으로 비킨 자리이고, 축을 봅니다.
    assert.ok(Math.abs(Math.hypot(side.x, side.z) - Math.hypot(stand.x, stand.z)) < 1e-9, tv.id);
    assert.ok(Math.hypot(side.x - stand.x, side.z - stand.z) > CHARACTER.radius * 2, tv.id);
    assert.ok(Math.sin(side.yaw) * side.x + Math.cos(side.yaw) * side.z < 0, tv.id);
    // 열 번호가 커지는 쪽에 서는 것이 기본이고, 그 자리가 디딤돌에 걸릴 때만 반대쪽입니다.
    const around = Math.atan2(side.x, side.z) - Math.atan2(stand.x, stand.z);
    if (Math.sin(around) < 0) flipped++;
  }
  // 반대쪽에 서는 것은 구간마다 많아야 세 열(디딤돌이 있는 두 열과 그 바로 앞 열)이고, 바닥에 서는 맨 아래 단에는 없습니다.
  // 앞으로 내민 큰 TV 둘레에서도 그 상자를 피해 반대쪽에 섭니다(한 대에 많아야 네 열).
  const byStairs = (flights.length - 1) * 3 * tiers[0].rows;
  const byBigTvs = BIG_BOXES.length * 4 * tiers[0].rows;
  assert.ok(flipped > 0 && flipped <= byStairs + byBigTvs, `반대쪽에 서는 TV ${flipped}대`);
});

interface Leg {
  x: number;
  z: number;
  /** 도착했을 때 딛고 있어야 하는 높이 */
  y: number;
  /** 턱을 따라 돌아가는 구간이면 그 반지름 */
  arc?: number;
}

/**
 * 계단을 오르는 조종. 프레임마다 지금 상태만 보고 입력(이동 방향과 점프)을 정하고, 위치는 stepCharacter만 바꿉니다.
 * 목표가 지금보다 높으면 다가가며 더블점프(첫 점프 0.1초 뒤에 한 번 더)하고, 같거나 낮으면 걸어갑니다.
 */
function drive(start: CharacterState, legs: readonly Leg[], seconds: number) {
  let state = start;
  let reached = 0;
  let jumpedAt = -Infinity;
  let frames = 0;
  /** 딛고 선 높이가 바뀔 때마다 적습니다. */
  const landings = [start.y];
  for (; frames < Math.round(seconds / DT) && reached < legs.length; frames++) {
    const leg = legs[reached];
    const distance = Math.hypot(leg.x - state.x, leg.z - state.z);
    if (state.grounded && Math.abs(state.y - leg.y) < 1e-6 && distance < 0.06) {
      reached++;
      continue;
    }
    let aim = { x: leg.x, z: leg.z };
    if (leg.arc !== undefined) {
      // 직선으로 가면 벽에 비비거나 턱 밖으로 나가므로, 같은 반지름의 호 위에서 0.35m 앞을 겨눕니다.
      const here = Math.atan2(state.x, state.z);
      const there = Math.atan2(leg.x, leg.z);
      const remaining = Math.atan2(Math.sin(there - here), Math.cos(there - here));
      const reach = 0.35 / leg.arc;
      aim = at(here + Math.max(-reach, Math.min(reach, remaining)), leg.arc);
    }
    const length = Math.hypot(aim.x - state.x, aim.z - state.z) || 1;
    const pace = Math.min(1, distance / 0.3); // 가까워지면 늦춥니다
    let jump = false;
    if (state.y < leg.y - 1e-6) {
      if (state.grounded) {
        jump = true;
        jumpedAt = frames;
      } else if (frames === jumpedAt + 6) {
        jump = true;
      }
    }
    const input = { moveX: ((aim.x - state.x) / length) * pace, moveZ: ((aim.z - state.z) / length) * pace, run: false, jump };
    state = stepCharacter(state, input, colliders, CHARACTER, WORLD.radius, DT);
    assertOutside(state, `frame ${frames}`);
    if (state.grounded && state.y !== landings[landings.length - 1]) landings.push(state.y);
  }
  return { state, reached, landings, seconds: frames * DT };
}

/** 한 구간을 오르는 길: 어귀 → 디딤돌 윗면들 → 턱 위 */
function flightLegs(index: number, arrive: "straight" | "arc"): Leg[] {
  const flight = flights[index];
  const tier = tiers[flight.tier];
  const entrance = flightEntrance(flight, tiers, CHARACTER);
  const radius = Math.hypot(entrance.x, entrance.z);
  const last = flight.steps[flight.steps.length - 1];
  return [
    { x: entrance.x, z: entrance.z, y: flight.base, arc: arrive === "arc" ? radius : undefined },
    // 디딤돌 윗면 가운데 벽 밖으로 나온 부분, 어귀와 같은 반지름
    ...flight.steps.map((step) => ({ ...at(step.yaw, radius), y: step.yMax })),
    // 마지막 디딤돌에서 벽 쪽으로 뛰어 턱 위로
    { ...at(last.yaw, tier.outerRadius - 0.3), y: flight.top },
  ];
}

test("밀려 나온 TV를 밟아 바닥에서 맨 위 턱까지 더블점프로 오른다", (t) => {
  // 맨 아래 구간의 어귀에서 바깥으로 2m 떨어진 받침의 맨 위 단(Phase 16a)에서 걸어 들어옵니다. 받침을 오르는 것은 다음 테스트가 봅니다.
  const entrance = flightEntrance(flights[0], tiers, CHARACTER);
  const out = Math.hypot(entrance.x, entrance.z);
  const start = standing((entrance.x / out) * (out + 2), (entrance.z / out) * (out + 2), PLINTH_TOP);
  const legs = flights.flatMap((_, index) => flightLegs(index, index === 0 ? "straight" : "arc"));
  const climbed = drive(start, legs, 180);

  assert.equal(climbed.reached, legs.length, `도착한 구간 ${climbed.reached}/${legs.length}, 높이 ${climbed.state.y}`);
  const top = tiers[tiers.length - 1].yMax;
  assert.equal(climbed.state.y, top);
  assert.ok(climbed.state.grounded);
  // 디딘 높이는 바닥 → 디딤돌 → 디딤돌 → 턱의 되풀이입니다. 한 번도 아래로 떨어지지 않았습니다.
  assert.deepEqual(
    climbed.landings,
    [PLINTH_TOP, ...flights.flatMap((flight) => [...flight.steps.map((step) => step.yMax), flight.top])],
  );
  // 꼭대기에서는 첨탑 둘레에 섭니다.
  assert.ok(Math.hypot(climbed.state.x, climbed.state.z) < tiers[tiers.length - 1].outerRadius);
  assert.ok(climbed.seconds < 120, `오르는 데 ${climbed.seconds.toFixed(1)}초`);
  t.diagnostic(`바닥에서 ${top.toFixed(1)}m까지 ${climbed.seconds.toFixed(1)}초(걷는 속도, 디딘 면 ${climbed.landings.length - 1}곳)`);
});

test("턱을 따라 걷다가 디딤돌을 만나면 걸어서는 못 지나가고, 밟고 넘어가면 같은 턱으로 내려온다", () => {
  const index = 2; // 3번째 단의 디딤돌: 2번째 단의 턱 위에 서 있습니다.
  const flight = flights[index];
  const entrance = flightEntrance(flight, tiers, CHARACTER);
  const radius = Math.hypot(entrance.x, entrance.z);
  const entranceAngle = Math.atan2(entrance.x, entrance.z);
  const [first, second] = flight.steps;
  // 어귀보다 1m 앞선 턱 위에서 출발해, 둘째 디딤돌을 지난 건너편(어귀를 거울처럼 옮긴 자리)까지 갑니다.
  const from = at(entranceAngle - flight.direction * (1 / radius), radius);
  const aside = flight.direction * (first.yaw - entranceAngle);
  const beyond = { ...at(second.yaw + flight.direction * aside, radius), y: flight.base };
  const start = standing(from.x, from.z, flight.base);

  const walked = drive(start, [{ ...beyond, arc: radius }], 3);
  assert.equal(walked.reached, 0, "걸어서는 지나가지 못한다");
  assert.equal(walked.state.y, flight.base);
  assert.notEqual(separation(stepBox(index, 0), walked.state.x, walked.state.z, CHARACTER.radius + 0.02), null, "첫 디딤돌 옆면에서 멈춘다");

  const legs = [...flightLegs(index, "arc").slice(0, -1), beyond];
  const crossed = drive(start, legs, 20);
  assert.equal(crossed.reached, legs.length, `도착한 구간 ${crossed.reached}/${legs.length}`);
  assert.deepEqual(crossed.landings, [flight.base, first.yMax, second.yMax, flight.base]);
  assert.ok(crossed.state.grounded);
});

test("처음 화면은 gradient 72% · Trend는 상한(50대) · 지지직 4% · 깨짐 3% · 꺼짐 약 15%이고 종류별로 고르다", () => {
  const ids = tvs.map((tv) => tv.id);
  const gradients = ["beam", "blobs", "cells", "conic", "fluids", "halo", "horizon", "pillars", "plasma", "rays"];
  const trends = Array.from({ length: 60 }, (_, index) => `video${String(index).padStart(6, "0")}`);
  const { initial, wake } = assignScreens(ids, gradients, trends, TOWER);
  const states = ids.map((id) => initial[id]);
  const count = (kind: string) => states.filter((state) => state.kind === kind).length;
  // 901대: gradient 649, Trend 50, 지지직 36, 깨짐 27, 꺼짐 139
  assert.equal(ids.length, 901);
  assert.equal(count("gradient"), 649);
  // Trend는 15%(약 135대)를 달라고 해도 상한에서 잘립니다. 그 몫이 꺼진 화면으로 가지 않게 gradient 비율을 올려 두었습니다.
  assert.ok(Math.round(ids.length * TOWER.mix.trend) > TOWER.maxTrends);
  assert.equal(count("youtube"), TOWER.maxTrends);
  assert.equal(count("youtube"), 50);
  assert.equal(count("static"), Math.round(ids.length * TOWER.mix.static));
  assert.equal(count("static"), 36);
  assert.equal(count("broken"), Math.round(ids.length * TOWER.mix.broken));
  assert.equal(count("broken"), 27);
  assert.equal(count("off"), 139);
  assert.equal(count("gradient") + count("youtube") + count("static") + count("broken") + count("off"), ids.length);

  const perGradient = gradients.map(
    (id) => states.filter((state) => state.kind === "gradient" && state.gradientId === id).length,
  );
  assert.ok(Math.max(...perGradient) - Math.min(...perGradient) <= 1, `종류별 ${perGradient}`);
  // 깨진 화면의 무늬 네 가지도 같은 수(차이 1 이하)입니다.
  const perPattern = [0, 1, 2, 3].map(
    (pattern) => states.filter((state) => state.kind === "broken" && state.pattern === pattern).length,
  );
  assert.equal(perPattern.reduce((sum, value) => sum + value, 0), 27);
  assert.ok(Math.max(...perPattern) - Math.min(...perPattern) <= 1, `무늬별 ${perPattern}`);

  // 한쪽에 몰리지 않습니다: 타워를 앞뒤 반으로 갈라도 gradient 비율이 비슷하고, 지지직과 깨짐이 양쪽에 다 있습니다.
  const front = tvs.filter((tv) => tv.position[2] > 0);
  const frontCount = (kind: string) => front.filter((tv) => initial[tv.id].kind === kind).length;
  assert.ok(Math.abs(frontCount("gradient") / front.length - 0.72) < 0.08, `정면 쪽 gradient ${frontCount("gradient")}`);
  for (const kind of ["static", "broken"]) {
    assert.ok(frontCount(kind) >= count(kind) * 0.3 && frontCount(kind) <= count(kind) * 0.7, `정면 쪽 ${kind} ${frontCount(kind)}`);
  }

  // 처음에 꺼진 TV는 켜면 gradient가 됩니다. 지지직·깨진 화면에는 따로 배정하지 않습니다.
  for (const id of ids) assert.equal(wake[id]?.kind, initial[id].kind === "off" ? "gradient" : undefined);
});

test("지지직과 깨짐은 꺼진 화면의 몫에서 덜어 낸다: 비율을 바꿔도 gradient와 Trend의 자리는 그대로다", () => {
  const ids = tvs.map((tv) => tv.id);
  const run = (mix: { static?: number; broken?: number }) =>
    assignScreens(ids, ["a", "b", "c"], ["aaaaaaaaaaa", "bbbbbbbbbbb"], { ...TOWER, mix: { ...TOWER.mix, ...mix } }).initial;
  const now = run({});
  const without = run({ static: 0, broken: 0 });
  const more = run({ static: 0.1, broken: 0.08 });
  for (const id of ids) {
    const lit = (state: (typeof now)[string]) => state.kind === "gradient" || state.kind === "youtube";
    assert.equal(lit(now[id]), lit(without[id]), id);
    if (lit(now[id])) {
      assert.deepEqual(now[id], without[id]);
      assert.deepEqual(now[id], more[id]);
    } else {
      // 지지직·깨짐을 없애면 그 자리는 꺼진 화면입니다.
      assert.equal(without[id].kind, "off");
    }
  }
  const kinds = (screens: typeof now) => new Set(Object.values(screens).map((state) => state.kind));
  assert.equal(kinds(without).has("static") || kinds(without).has("broken"), false);
  // 비율을 아무리 올려도 전체 대수를 넘지 않습니다.
  const flood = Object.values(run({ static: 0.9, broken: 0.9 }));
  assert.equal(flood.length, ids.length);
  assert.equal(flood.filter((state) => state.kind === "off").length, 0);
});

test("빠른 메뉴의 타워 입구는 정면에서 가장 가까운, 켜져 있고 고장 나지 않은 화면이다", () => {
  const row = Array.from({ length: 8 }, (_, column) => ({ id: `tv${column}`, column }));
  const on = { kind: "gradient", gradientId: "a" } as const;
  const all = (overrides: Record<string, object>) =>
    Object.fromEntries(row.map((tv) => [tv.id, overrides[tv.id] ?? on])) as Parameters<typeof pickEntrance>[1];
  assert.equal(pickEntrance(row, all({}))?.id, "tv0");
  // 정면이 깨졌으면 옆 칸(1번 열과 7번 열은 정면에서 같은 거리라 먼저 나온 쪽), 지지직 화면은 입구가 됩니다.
  assert.equal(pickEntrance(row, all({ tv0: { kind: "broken", pattern: 0 } }))?.id, "tv1");
  assert.equal(pickEntrance(row, all({ tv0: { kind: "broken", pattern: 0 }, tv1: { kind: "off" } }))?.id, "tv7");
  assert.equal(pickEntrance(row, all({ tv0: { kind: "static" } }))?.id, "tv0");
  // 켜진 화면이 하나도 없으면 가장 가까운 "고장 나지 않은" TV입니다(줌인해서 켤 수 있음).
  const dark = Object.fromEntries(row.map((tv) => [tv.id, { kind: "off" }])) as Parameters<typeof pickEntrance>[1];
  assert.equal(pickEntrance(row, { ...dark, tv0: { kind: "broken", pattern: 1 } })?.id, "tv1");
  // 그 줄이 전부 고장이면 입구가 없습니다.
  const dead = Object.fromEntries(row.map((tv) => [tv.id, { kind: "broken", pattern: 0 }])) as Parameters<typeof pickEntrance>[1];
  assert.equal(pickEntrance(row, dead), undefined);

  // 실제 타워: 지금 분포에서 입구는 고장 난 TV가 아니고 켜져 있습니다.
  const ids = tvs.map((tv) => tv.id);
  const gradients = ["beam", "blobs", "cells", "conic", "fluids", "halo", "horizon", "pillars", "plasma", "rays"];
  const { initial } = assignScreens(ids, gradients, ["aaaaaaaaaaa"], TOWER);
  const eyeRow = tvs.filter((tv) => tv.tier === 0 && tv.row === nearestRow(tiers[0], CHASSIS, INTERACTION.eyeHeight));
  const entrance = pickEntrance(eyeRow, initial, tiers[0].columns);
  assert.ok(entrance && !["off", "broken"].includes(initial[entrance.id].kind), `입구 ${entrance?.id}`);
  // 큰 TV가 칸을 덮어 그 줄의 TV 수가 칸 수보다 적어도, 정면에서의 거리는 칸 수로 셉니다.
  assert.ok(eyeRow.length < tiers[0].columns, "맨 아랫줄에 큰 TV가 있다");
  const lit = Object.fromEntries(eyeRow.map((tv) => [tv.id, on])) as Parameters<typeof pickEntrance>[1];
  assert.equal(pickEntrance(eyeRow, lit, tiers[0].columns)?.id, "tw-0-0-00");
  const gap = row.filter((tv) => tv.column !== 3 && tv.column !== 4);
  assert.equal(pickEntrance(gap, all({}), row.length)?.id, "tv0");
  assert.equal(pickEntrance(gap, all({ tv0: { kind: "off" } }), row.length)?.id, "tv1");
});

test("눈높이에 가장 가까운 줄은 C 키가 고르는 줄과 같다: 3줄짜리 단에서는 맨 아랫줄", () => {
  // 높이는 세계 좌표입니다. 맨 아래 단은 받침(Phase 16a) 위에 있으므로 받침 위에 선 눈높이로 봅니다.
  assert.equal(nearestRow(tiers[0], CHASSIS, tiers[0].yMin + INTERACTION.eyeHeight), 0);
  assert.equal(nearestRow(tiers[0], CHASSIS, tiers[0].yMin + CHASSIS.height * 1.5), 1);
  assert.equal(nearestRow(tiers[0], CHASSIS, 100), tiers[0].rows - 1);
  assert.equal(nearestRow(tiers[0], CHASSIS, -1), 0);
  // 턱 위에 서면 그 위 단의 맨 아랫줄입니다.
  assert.equal(nearestRow(tiers[1], CHASSIS, tiers[0].yMax + INTERACTION.eyeHeight), 0);

  // 정면(0번 열)의 세 줄 앞에 섰을 때 C 키의 대상
  const column = tvs.filter((tv) => tv.tier === 0 && tv.column === 0);
  const targets = column.map((tv) => ({
    id: tv.id,
    x: 0,
    y: tv.position[1],
    z: tv.position[2] + (CHASSIS.depth * tv.scale) / 2,
    normalX: 0,
    normalZ: 1,
  }));
  const stand = towerStandPoint(column[0], tiers, CHARACTER, TOWER.standOff, flights, BIG_BOXES, PLINTH);
  const eyeRow = nearestRow(tiers[0], CHASSIS, tiers[0].yMin + INTERACTION.eyeHeight);
  assert.equal(pickInteractable(stand, targets, INTERACTION), column.find((tv) => tv.row === eyeRow)!.id);
});

test("맨 아래 단의 밀려 나온 TV도 그 앞에 서면 C 키의 대상이 된다", () => {
  // 대상 지점(앞면 중심)이 밀려 나온 자리를 따라갑니다. 그 열의 세 줄 가운데 눈높이의 맨 아랫줄이 골라집니다.
  const step = flights[0].steps[0];
  const column = tvs.filter((tv) => tv.tier === 0 && tv.column === step.column);
  const targets = column.map((tv) => {
    const reach = (CHASSIS.depth * tv.scale) / 2;
    const normal = { x: Math.sin(tv.rotation[1]), z: Math.cos(tv.rotation[1]) };
    return { id: tv.id, x: tv.position[0] + normal.x * reach, y: tv.position[1], z: tv.position[2] + normal.z * reach, normalX: normal.x, normalZ: normal.z };
  });
  const pushed = column.find((tv) => tv.row === 0)!;
  assert.equal(pushed.id, step.tvIds[0]);
  const stand = towerStandPoint(pushed, tiers, CHARACTER, TOWER.standOff, flights, BIG_BOXES, PLINTH);
  assert.equal(pickInteractable(stand, targets, INTERACTION), pushed.id);
});

test("분포는 시드가 같으면 같고 다르면 다르다", () => {
  const ids = tvs.map((tv) => tv.id);
  const run = (seed: number) => assignScreens(ids, ["a", "b"], ["aaaaaaaaaaa"], { ...TOWER, seed }).initial;
  assert.deepEqual(run(7), run(7));
  assert.notDeepEqual(run(7), run(8));
});

test("영상 목록이나 gradient가 없으면 그 몫은 꺼진 화면이 된다", () => {
  const ids = tvs.map((tv) => tv.id);
  const noTrend = Object.values(assignScreens(ids, ["a"], [], TOWER).initial);
  assert.equal(noTrend.filter((state) => state.kind === "youtube").length, 0);
  // gradient도 영상도 없으면 지지직·깨짐을 뺀 나머지가 전부 꺼진 화면입니다.
  const nothing = Object.values(assignScreens(ids, [], [], TOWER).initial);
  assert.ok(nothing.every((state) => state.kind !== "gradient" && state.kind !== "youtube"));
  assert.equal(nothing.filter((state) => state.kind === "off").length, ids.length - 36 - 27);
  const bare = Object.values(assignScreens(ids, [], [], { ...TOWER, mix: { gradient: 0.72, trend: 0.15 } }).initial);
  assert.ok(bare.every((state) => state.kind === "off"));
});

test("큰 TV의 화면: 3×3은 전부 Trend, 2×2는 두 대가 깨짐이고 나머지는 Trend와 gradient이며, 종류별 대수는 그대로다", () => {
  const ids = tvs.map((tv) => tv.id);
  const gradients = ["beam", "blobs", "cells", "conic", "fluids", "halo", "horizon", "pillars", "plasma", "rays"];
  const trends = Array.from({ length: 50 }, (_, index) => `video${String(index).padStart(6, "0")}`);
  const big = {
    sizes: Object.fromEntries(tvs.filter((tv) => tv.size > 1).map((tv) => [tv.id, tv.size])),
    brokenDouble: TOWER.big.brokenDouble,
    trendShare: TOWER.big.trendShare,
  };
  const base = assignScreens(ids, gradients, trends, TOWER).initial;
  const { initial, wake } = assignScreens(ids, gradients, trends, TOWER, big);
  const tally = (screens: typeof initial, only: (id: string) => boolean = () => true) => {
    const counts: Record<string, number> = {};
    for (const id of ids) if (only(id)) counts[screens[id].kind] = (counts[screens[id].kind] ?? 0) + 1;
    return counts;
  };
  // 보통 TV와 화면을 맞바꾸는 것이라 종류별 대수는 그대로입니다.
  assert.deepEqual(tally(initial), tally(base));
  assert.deepEqual(tally(initial, (id) => big.sizes[id] === 3), { youtube: TOWER.big.triple });
  // 2×2 스물두 대: 깨짐 2, 나머지 스무 대의 60%인 12대가 Trend, 8대가 gradient
  assert.deepEqual(tally(initial, (id) => big.sizes[id] === 2), { broken: 2, youtube: 12, gradient: 8 });
  // 큰 TV에 꺼진 화면과 지지직 화면은 없고, 3×3은 깨지지 않습니다. 켰을 때의 화면은 꺼진 TV에만 있습니다.
  for (const id of Object.keys(big.sizes)) {
    assert.ok(!["off", "static"].includes(initial[id].kind), id);
    assert.equal(wake[id], undefined);
  }
  // 같은 입력이면 같은 결과
  assert.deepEqual(assignScreens(ids, gradients, trends, TOWER, big).initial, initial);
  // 영상 목록이 없으면 Trend 자리는 gradient로 대신합니다.
  const noTrend = assignScreens(ids, gradients, [], TOWER, big).initial;
  assert.deepEqual(tally(noTrend, (id) => big.sizes[id] === 3), { gradient: TOWER.big.triple });
  assert.deepEqual(tally(noTrend, (id) => big.sizes[id] === 2), { broken: 2, gradient: 20 });
});

// ---------- 받침(Phase 16a) ----------

test("받침은 둥근 계단 2~3단이고, 맨 아래 단 TV를 0.6~0.9m 올리며, 단마다 한 번 점프로 오르고 설 수 있다", () => {
  assert.ok(PLINTH.length >= 2 && PLINTH.length <= 3, `단 수 ${PLINTH.length}`);
  assert.ok(PLINTH_TOP >= 0.6 && PLINTH_TOP <= 0.9, `받침 높이 ${PLINTH_TOP}`);
  assert.equal(tiers[0].yMin, PLINTH_TOP);
  PLINTH.forEach((step, index) => {
    const below = index === 0 ? 0 : PLINTH[index - 1].yMax;
    const rise = step.yMax - below;
    // 걸어 넘는 턱보다 높고(밟고 올라서야 하는 계단), 한 번 점프로 넉넉히 오릅니다.
    assert.ok(rise > CHARACTER.stepHeight && rise < SINGLE_JUMP * 0.6, `${index}단 높이 ${rise}`);
    // 디딤면(이 단의 반지름 − 한 단 위의 반지름)은 캐릭터가 설 수 있는 폭(이웃 단 턱과 같은 0.55m 이상)
    const inner = PLINTH[index + 1]?.radius ?? tiers[0].outerRadius;
    assert.ok(step.radius - inner >= 0.55, `${index}단 디딤면 ${(step.radius - inner).toFixed(2)}m`);
  });
  // 위 단일수록 좁습니다. 받침의 원기둥은 탑의 충돌체에 들어 있습니다.
  for (let i = 1; i < PLINTH.length; i++) assert.ok(PLINTH[i].radius < PLINTH[i - 1].radius);
  for (const step of PLINTH) {
    assert.ok(colliders.some((c) => c.kind === "cylinder" && c.radius === step.radius && c.yMin === 0 && c.yMax === step.yMax));
  }
});

test("받침 바깥 바닥에서 단마다 점프해 맨 위 단까지 오르고, 점프 없이 걸어도 단마다 올라선다(Phase 15b 디딤 턱)", () => {
  const radiusAt = (index: number) => (PLINTH[index].radius + (PLINTH[index + 1]?.radius ?? tiers[0].outerRadius)) / 2;
  // 정면(+Z)에서 계단 어귀가 아닌 방위(디딤돌·큰 TV 상자가 받침 위에 없는 곳)
  const yaw = 0.05;
  const start = standing(Math.sin(yaw) * (PLINTH[0].radius + 1.2), Math.cos(yaw) * (PLINTH[0].radius + 1.2));
  const legs = PLINTH.map((step, index) => ({ ...at(yaw, radiusAt(index)), y: step.yMax }));
  const climbed = drive(start, legs, 20);
  assert.equal(climbed.reached, legs.length, `도착한 단 ${climbed.reached}/${legs.length}, 높이 ${climbed.state.y}`);
  assert.equal(climbed.state.y, PLINTH_TOP);
  assert.deepEqual(climbed.landings, [0, ...PLINTH.map((step) => step.yMax)]);

  // Phase 15b: 받침의 단은 디딤 턱(step)이라 점프하지 않고 축 쪽으로 걸어도 한 단씩(0.25m) 올라서 맨 위에 섭니다(전에는 첫 단의 옆면에 막혔음).
  // 오르는 동안 높이는 단의 윗면만 거치고(사이 높이에 뜨지 않음) 점프를 쓰지 않으며, 맨 위 단 안쪽의 탑 맨 아래 단 옆면에서는 막힙니다.
  let state = start;
  const heights = new Set<number>();
  for (let frame = 0; frame < 240; frame++) {
    state = stepCharacter(state, { moveX: -Math.sin(yaw), moveZ: -Math.cos(yaw), run: false, jump: false }, colliders, CHARACTER, WORLD.radius, DT);
    heights.add(+state.y.toFixed(6));
    assert.equal(state.jumpsUsed, 0);
  }
  assert.equal(state.y, PLINTH_TOP);
  assert.deepEqual([...heights].sort((a, b) => a - b), [0, ...PLINTH.map((step) => step.yMax)]);
  assert.ok(Math.hypot(state.x, state.z) >= tiers[0].outerRadius + CHARACTER.radius - 1e-6);
});

test("받침 위에 세우는 자리(plinthGround)는 한 단의 디딤면 안에 몸이 들고, 받침 바깥은 바닥 그대로다", () => {
  for (let r = tiers[0].outerRadius; r < PLINTH[0].radius + 1; r += 0.05) {
    const ground = plinthGround(PLINTH, r, CHARACTER.radius);
    if (r > PLINTH[0].radius) {
      assert.deepEqual(ground, { radius: r, y: 0 });
      continue;
    }
    const index = PLINTH.findIndex((step) => step.yMax === ground.y);
    assert.ok(index >= 0, `r ${r.toFixed(2)}`);
    const inner = PLINTH[index + 1]?.radius ?? 0;
    assert.ok(ground.radius - CHARACTER.radius >= inner && ground.radius + CHARACTER.radius <= PLINTH[index].radius, `r ${r.toFixed(2)}`);
    const rested = simulate(standing(0, ground.radius, ground.y), 0.5, () => ({}));
    assert.equal(rested.y, ground.y, `r ${r.toFixed(2)}`);
  }
});

// ---------- Phase 15b: 받침의 단은 걸어서 오르고, 탑의 단은 여전히 더블점프보다 높다 ----------

test("받침의 단(디딤 턱)은 바깥 땅에서 점프 없이 걸어 맨 윗단까지 오른다", () => {
  assert.ok(PLINTH.length > 0);
  assert.ok(towerColliders(tiers, TOWER.antenna, flights, PLINTH).filter((c) => c.step).length === PLINTH.length, "받침의 원기둥만 step");
  assert.ok((TOWER.plinth?.rise ?? 0) <= CHARACTER.stepUp, "한 단 높이 ≤ stepUp");
  // 받침 바깥 1m에서 축 쪽으로 걸음(디딤돌이 없는 방위를 고름)
  const outer = PLINTH[0].radius + 1;
  const free = Array.from({ length: 36 }, (_, i) => (i / 36) * Math.PI * 2).find((a) => {
    const probe = { x: Math.sin(a) * (tiers[0].outerRadius + 0.6), z: Math.cos(a) * (tiers[0].outerRadius + 0.6) };
    return colliders.every((c) => c.kind !== "box" || !separation(c, probe.x, probe.z, CHARACTER.radius + 0.4));
  })!;
  let state: CharacterState = { x: Math.sin(free) * outer, y: 0, z: Math.cos(free) * outer, vx: 0, vy: 0, vz: 0, yaw: 0, grounded: true, jumpsUsed: 0 };
  const input: CharacterInput = { moveX: -Math.sin(free), moveZ: -Math.cos(free), run: false, jump: false };
  for (let i = 0; i < 180; i++) state = stepCharacter(state, input, colliders, CHARACTER, WORLD.radius, DT);
  assert.ok(Math.abs(state.y - PLINTH_TOP) < 1e-6, `받침 꼭대기(${PLINTH_TOP}) 위, 지금 ${state.y}`);
  assert.equal(state.jumpsUsed, 0);
});

test("탑이 무너진 뒤(collapsedColliders, Phase 17a)에도 받침의 단은 디딤 턱으로 남고, 탑의 단·안테나·디딤돌은 빠진다", () => {
  const field = [{ kind: "box" as const, x: 30, z: 0, halfX: 0.5, halfZ: 0.5, yaw: 0, yMin: 0, yMax: 1 }];
  const down = collapsedColliders(field, PLINTH);
  assert.deepEqual(down.slice(0, field.length), field, "필드 TV는 그대로");
  const standing = towerColliders(tiers, TOWER.antenna, flights, PLINTH).filter((c) => c.step);
  assert.deepEqual(down.filter((c) => c.step), standing, "받침의 원기둥이 무너지기 전과 같음(step 포함)");
  assert.equal(down.length, field.length + PLINTH.length, "탑의 단·안테나·디딤돌은 없음");
  // 받침 바깥 땅에서 축 쪽으로 걸으면 점프 없이 맨 윗단에 오르고, 탑이 없으니 맨 윗단 안쪽까지 들어감
  const outer = PLINTH[0].radius + 1;
  let state: CharacterState = { x: 0, y: 0, z: outer, vx: 0, vy: 0, vz: 0, yaw: 0, grounded: true, jumpsUsed: 0 };
  const input: CharacterInput = { moveX: 0, moveZ: -1, run: false, jump: false };
  const heights = new Set<number>();
  for (let i = 0; i < 180; i++) {
    state = stepCharacter(state, input, down, CHARACTER, WORLD.radius, DT);
    heights.add(+state.y.toFixed(6));
  }
  assert.equal(state.y, PLINTH_TOP, `받침 꼭대기(${PLINTH_TOP}) 위, 지금 ${state.y}`);
  assert.equal(state.jumpsUsed, 0);
  assert.deepEqual([...heights].sort((a, b) => a - b), [0, ...PLINTH.map((step) => step.yMax)]);
  assert.ok(state.z < tiers[0].outerRadius, "무너진 탑 자리(맨 아래 단 안쪽)까지 받침 위를 걸음");
});

test("탑의 단·디딤돌은 step이 아니어서 단 높이가 더블점프보다 높다는 불변식이 그대로다", () => {
  const tower = towerColliders(tiers, TOWER.antenna, flights, PLINTH).filter((c) => !c.step);
  assert.ok(tower.every((c) => !c.step));
  for (const tier of tiers) assert.ok(tier.yMax - tier.yMin > DOUBLE_JUMP, `단 ${tier.index}`);
  assert.ok(stairColliders(flights).every((c) => !c.step));
});
