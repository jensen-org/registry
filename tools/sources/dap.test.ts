import assert from "node:assert/strict";
import test from "node:test";
import { schemaCheck } from "../../lib.ts";
import { flatAdapter, programKind, typedConfigurations } from "./dap.ts";

test("a server adapter carries its binary and arguments at the top and an empty args table is a list", () => {
  assert.deepEqual(flatAdapter({ type: "server", port: "${port}", executable: { command: { bin: "dlv" }, args: ["dap", "-l", "127.0.0.1:${port}"] } }), { type: "server", port: "${port}", bin: "dlv", args: ["dap", "-l", "127.0.0.1:${port}"] });
  assert.deepEqual(flatAdapter({ type: "executable", bin: "x", args: {} }), { type: "executable", bin: "x" });
  assert.equal(flatAdapter({}), undefined);
  assert.deepEqual(typedConfigurations([{ name: "a", args: {}, env: {} }]), [{ name: "a", args: [], env: {} }]);
});

test("program_kind is source only when every launch configuration names its program", () => {
  assert.equal(programKind([{ request: "launch", program: "${file}" }, { request: "attach" }]), "source");
  assert.equal(programKind([{ request: "launch" }]), undefined);
  assert.equal(programKind([{ request: "attach" }]), undefined);
});

test("the debugger schema accepts a VS Code variable and refuses an unknown one", () => {
  const check = schemaCheck("tools/schema/debuggers.json", "configuration");
  const configuration = (cwd: string) => ({ name: "n", type: "t", request: "launch", cwd });
  assert.deepEqual(check(configuration("${fileDirname}"), "ok"), []);
  assert.equal(check(configuration("${nowhere}"), "bad").length > 0, true);
});
