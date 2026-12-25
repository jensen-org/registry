import assert from "node:assert/strict";
import test from "node:test";
import { readYaml } from "../lib.ts";
import { azureCoverage } from "./coverage-azure.ts";
import { AZURE_FILE, purposeOf } from "./generate-azure.ts";
import { catalogShape } from "./shapes.ts";

test("every provider type is mapped and azure.yaml is what the generator writes", () => {
  assert.deepEqual(azureCoverage().problems, []);
});

test("a subnet nests in its virtual network and resource group", () => {
  const subnet = catalogShape(readYaml(AZURE_FILE), AZURE_FILE).types!.find((row) => row.type === "azurerm_subnet")!;
  assert.deepEqual(subnet.group_parent, ["azurerm_virtual_network", "azurerm_resource_group"]);
  assert.deepEqual(subnet.parent_ref, ["virtual_network_name", "resource_group_name"]);
});

test("a purpose is one sentence of at most 140 characters", () => {
  assert.equal(purposeOf("Manages a [thing](https://x.y). Second sentence."), "Manages a thing.");
  assert.ok(purposeOf(`${"word ".repeat(60)}end.`).length <= 140);
});
