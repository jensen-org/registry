import assert from "node:assert/strict";
import { test } from "node:test";
import { readYaml } from "../lib.ts";
import { coverageOf } from "./coverage-google.ts";
import { generate, loadInput } from "./generate-google.ts";
import { catalogShape } from "./shapes.ts";
import { EXPECTED_LEVELS } from "./google.rules.ts";

const types = new Map(generate(loadInput()).map((entry) => [entry.type, entry]));

test("every type of the pinned provider is mapped and google.yaml is what the generator writes", () => {
  assert.deepEqual(coverageOf().problems, []);
});

test("the network, subnetwork, cluster, node pool nesting and the router, NAT and firewall on the network come out", () => {
  const parent = (type: string) => types.get(type)!.group_parent?.[0];
  assert.equal(parent("google_compute_subnetwork"), "google_compute_network");
  assert.equal(parent("google_container_cluster"), "google_compute_subnetwork");
  assert.equal(parent("google_container_node_pool"), "google_container_cluster");
  assert.equal(parent("google_compute_router"), "google_compute_network");
  assert.equal(parent("google_compute_router_nat"), "google_compute_router");
  assert.equal(parent("google_compute_firewall"), "google_compute_network");
  for (const [type, level] of Object.entries(EXPECTED_LEVELS)) assert.equal(types.get(type)!.group_level, level, type);
});

test("an instance nests through its network interface and an IAM member is a compact row of its resource", () => {
  assert.deepEqual(types.get("google_compute_instance")!.parent_ref, ["network_interface.subnetwork", "network_interface.network"]);
  const member = types.get("google_kms_crypto_key_iam_member")!;
  assert.deepEqual([member.group_parent, member.parent_ref, member.compact], [["google_kms_crypto_key"], ["crypto_key_id"], true]);
});

test("names and purposes fit the schema and every nesting target is mapped", () => {
  for (const entry of types.values()) {
    assert.ok(entry.service.length <= 40 && entry.purpose.length <= 140, entry.type);
    for (const parent of entry.group_parent ?? []) assert.ok(types.has(parent), `${entry.type} nests in ${parent}`);
    assert.equal(Boolean(entry.group_parent?.length), Boolean(entry.parent_ref?.length), entry.type);
  }
  assert.equal(catalogShape(readYaml("architecture/google.yaml"), "google.yaml").types!.length, types.size);
});
