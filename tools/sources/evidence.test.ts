import assert from "node:assert/strict";
import test from "node:test";
import { evidenceProblems, quoteIn } from "./evidence.ts";

test("a quote is found across line breaks and a missing or unreadable one is reported", async () => {
  assert.equal(quoteIn("Line comments start with // and end", "Line comments  start with //"), true);
  const entries = [
    { id: "ok", evidence: [{ url: "https://a.test/", quote: "start with //" }] },
    { id: "wrong", evidence: [{ url: "https://a.test/", quote: "start with ##" }] },
    { id: "gone", evidence: [{ url: "https://b.test/", quote: "anything here" }] },
  ];
  const read = async (url: string) => {
    if (url === "https://b.test/") throw new Error("answered 404");
    return "Line comments start with // and end";
  };
  const problems = await evidenceProblems(entries, read);
  assert.equal(problems.length, 2);
  assert.match(problems.join("\n"), /wrong quotes "start with ##"/);
  assert.match(problems.join("\n"), /b\.test\/ cannot be read/);
});
