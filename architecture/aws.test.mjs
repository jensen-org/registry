import assert from "node:assert/strict";
import { test } from "node:test";
import { readYaml } from "../lib.mjs";
import { awsCoverage } from "./coverage-aws.mjs";
import { AWS_FILE, humanize, purposeOf, readSnapshot } from "./generate-aws.mjs";

test("every type the pinned aws provider registers is mapped and aws.yaml is what the generator writes", () => {
  const { problems, counts } = awsCoverage();
  assert.deepEqual(problems, []);
  assert.equal(counts.mapped, counts.provider_types);
});

test("coverage fails on a missing type and on a type the provider does not have", () => {
  const snapshot = readSnapshot();
  const entry = readYaml(AWS_FILE);
  const missing = { ...entry, types: entry.types.filter((type) => type.type !== "aws_vpc") };
  assert.ok(awsCoverage(snapshot, missing).problems.some((problem) => problem.includes("aws_vpc is in aws")));
  const extra = { ...entry, types: [...entry.types, { ...entry.types[0], type: "aws_made_up" }] };
  assert.ok(awsCoverage(snapshot, extra).problems.some((problem) => problem.includes("aws_made_up is not an aws")));
});

test("containment follows the attributes the docs list", () => {
  const byType = new Map(readYaml(AWS_FILE).types.map((type) => [type.type, type]));
  assert.deepEqual(byType.get("aws_subnet").group_parent, ["aws_vpc"]);
  assert.deepEqual(byType.get("aws_eks_node_group").group_parent, ["aws_eks_cluster", "aws_subnet"]);
  assert.equal(byType.get("aws_iam_role_policy_attachment").compact, true);
  assert.equal(byType.get("aws_vpc").service, "VPC");
  assert.equal(byType.get("aws_instance").service, "EC2 instance");
});

test("service names and purposes respect the schema limits", () => {
  assert.equal(humanize("aws_eks_node_group", "EKS (Elastic Kubernetes)"), "EKS node group");
  assert.ok(humanize("aws_ec2_transit_gateway_default_route_table_propagation", "EC2 (Elastic Compute Cloud)").length <= 40);
  const long = `${"word ".repeat(40)}end`;
  assert.ok(purposeOf(long).length <= 140);
  assert.equal(purposeOf("Manages a thing - and more"), "Manages a thing");
});
