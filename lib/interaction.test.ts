import assert from "node:assert/strict";
import { test } from "node:test";
import { INTERACTION } from "../config/world.ts";
import { pickInteractable, splitTarget, type Interactable } from "./interaction.ts";

// 원점에 놓여 +Z를 바라보는 화면
const SCREEN: Interactable = { id: "tv", x: 0, z: 0, normalX: 0, normalZ: 1 };
const FACING_SCREEN = Math.PI; // -Z를 봄
const pick = (x: number, z: number, yaw: number, items = [SCREEN]) =>
  pickInteractable({ x, z, yaw }, items, INTERACTION);

test("화면 앞에서 화면을 보고 있으면 고른다", () => {
  assert.equal(pick(0, 1.5, FACING_SCREEN), "tv");
  assert.equal(pick(0.8, 1.5, FACING_SCREEN), "tv"); // 조금 비켜 서도
});

test("멀리 있으면 고르지 않는다", () => {
  assert.equal(pick(0, INTERACTION.range + 0.1, FACING_SCREEN), null);
});

test("화면 뒤나 바로 옆에서는 고르지 않는다", () => {
  assert.equal(pick(0, -1.5, 0), null);
  assert.equal(pick(2, 0.2, -Math.PI / 2), null);
});

test("등을 돌리고 있으면 고르지 않는다", () => {
  assert.equal(pick(0, 1.5, 0), null);
});

test("여럿이면 가장 가까운 것을 고른다", () => {
  const other: Interactable = { id: "near", x: 0.5, z: 0.6, normalX: 0, normalZ: 1 };
  assert.equal(pick(0.4, 1.6, FACING_SCREEN, [SCREEN, other]), "near");
});

test("위아래로 쌓인 화면은 눈높이에 가까운 줄을 고른다", () => {
  const lower: Interactable = { ...SCREEN, id: "lower", y: 0.23 };
  const upper: Interactable = { ...SCREEN, id: "upper", y: 0.69 };
  const above: Interactable = { ...SCREEN, id: "above", y: 1.65 }; // 위 단의 화면
  const stack = [lower, upper, above];
  const at = (y: number) => pickInteractable({ x: 0, z: 0.5, yaw: FACING_SCREEN, y }, stack, INTERACTION);
  assert.equal(at(0), "upper"); // 눈높이 0.75m
  assert.equal(at(0.96), "above"); // 한 단 위의 턱에 서면 그 단의 화면
});

test("눈높이에서 너무 먼 화면은 고르지 않는다", () => {
  const high: Interactable = { ...SCREEN, y: INTERACTION.eyeHeight + INTERACTION.verticalReach + 0.1 };
  assert.equal(pickInteractable({ x: 0, z: 1, yaw: FACING_SCREEN, y: 0 }, [high], INTERACTION), null);
  // TV 위에 올라서면 발밑의 그 TV는 고르지 않습니다.
  const tv: Interactable = { ...SCREEN, y: 0.46 };
  assert.equal(pickInteractable({ x: 0, z: 0.1, yaw: FACING_SCREEN, y: 0.92 }, [tv], INTERACTION), null);
});

test("어느 쪽에서든 고를 수 있는 대상(NPC)은 뒤나 옆에서도 고르지만, 등을 돌리면 고르지 않는다", () => {
  const npc: Interactable = { ...SCREEN, id: "npc", anySide: true };
  assert.equal(pick(0, -1.5, 0, [npc]), "npc"); // 뒤(-Z)에 서서 +Z를 봄
  assert.equal(pick(1.5, 0, -Math.PI / 2, [npc]), "npc"); // 옆에서
  assert.equal(pick(0, -1.5, Math.PI, [npc]), null); // 등을 돌림
  // TV와 함께 있으면 더 가까운 쪽을 고릅니다.
  assert.equal(pick(0, 1.5, FACING_SCREEN, [SCREEN, { ...npc, z: 1 }]), "npc");
  assert.equal(pick(0, 1.5, FACING_SCREEN, [SCREEN, { ...npc, x: 2.4, z: 1.5 }]), "tv");
});

test("말 걸기 대상(GUIDE, priority)은 범위 안이면 더 가까운 TV보다 먼저, 범위 밖·등 뒤면 TV(Phase 17a)", () => {
  const guide: Interactable = { ...SCREEN, id: "npc", anySide: true, priority: true };
  // TV 앞 1m에 서서 TV를 봄. GUIDE가 TV 옆(앞에서 2m, 옆 1m)에 서 있음: TV가 더 가깝지만 GUIDE
  assert.equal(pick(0, 1, FACING_SCREEN, [SCREEN, { ...guide, x: 1, z: -0.8 }]), "npc");
  // GUIDE가 TV 바로 앞(캐릭터와 TV 사이)
  assert.equal(pick(0, 1.5, FACING_SCREEN, [SCREEN, { ...guide, z: 0.6 }]), "npc");
  // 목록 순서와 상관없음
  assert.equal(pick(0, 1, FACING_SCREEN, [{ ...guide, x: 1, z: -0.8 }, SCREEN]), "npc");
  // 말 걸기 범위(range) 밖이면 TV
  assert.equal(pick(0, 1, FACING_SCREEN, [SCREEN, { ...guide, x: 0.5, z: 1 - INTERACTION.range - 0.1 }]), "tv");
  // 등 뒤(바라봄 판정 밖)면 TV
  assert.equal(pick(0, 1, FACING_SCREEN, [SCREEN, { ...guide, z: 2 }]), "tv");
  // 높이가 다르면(다른 턱) TV
  assert.equal(pickInteractable({ x: 0, z: 1, yaw: FACING_SCREEN }, [SCREEN, { ...guide, z: 0.2, y: 3 }], INTERACTION), "tv");
});

test("고장 난 TV 앞에 서면 C의 대상은 없고, 그 TV는 안내에만 나온다", () => {
  const isInert = (id: string) => id === "broken-tv";
  assert.deepEqual(splitTarget("tv", isInert), { nearby: "tv", blocked: null });
  assert.deepEqual(splitTarget("broken-tv", isInert), { nearby: null, blocked: "broken-tv" });
  assert.deepEqual(splitTarget(null, isInert), { nearby: null, blocked: null });

  // 고장 난 TV(정면)와 멀쩡한 TV(옆 칸)가 나란히 있을 때: 정면에 서면 옆 칸으로 넘어가지 않습니다.
  const broken: Interactable = { id: "broken-tv", x: 0, z: 0, normalX: 0, normalZ: 1 };
  const working: Interactable = { id: "tv", x: 1.1, z: 0, normalX: 0, normalZ: 1 };
  assert.deepEqual(splitTarget(pick(0, 1.5, FACING_SCREEN, [broken, working]), isInert), {
    nearby: null,
    blocked: "broken-tv",
  });
  // 멀쩡한 TV 앞으로 옮기면 그 TV가 대상입니다.
  assert.deepEqual(splitTarget(pick(1.1, 1.5, FACING_SCREEN, [broken, working]), isInert), {
    nearby: "tv",
    blocked: null,
  });
});
