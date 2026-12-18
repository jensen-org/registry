//! Fetches the pages that exceptions cite and checks that each quoted sentence is on its page.

import pMap from "p-map";
import { convert } from "html-to-text";
import { fetchWithRetry } from "../../lib.mjs";

const squash = (text) => text.replace(/\s+/g, " ").trim();

export async function pageText(url) {
  const response = await fetchWithRetry(url, { headers: { "user-agent": "registry-evidence", accept: "text/html,text/plain" } });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  const body = await response.text();
  const html = (response.headers.get("content-type") ?? "").includes("html");
  return squash(html ? convert(body, { wordwrap: false, selectors: [{ selector: "a", options: { ignoreHref: true } }, { selector: "img", format: "skip" }] }) : body);
}

export const quoteIn = (text, quote) => text.includes(squash(quote));

export async function evidenceProblems(entries, read = pageText) {
  const wanted = entries.flatMap((entry) => (entry.evidence ?? []).map((item) => ({ id: entry.id, ...item })));
  const pages = new Map();
  const problems = [];
  await pMap([...new Set(wanted.map((item) => item.url))], async (url) => {
    try {
      pages.set(url, await read(url));
    } catch (error) {
      problems.push(`tools/exceptions.yaml: ${url} cannot be read: ${error.message}`);
    }
  }, { concurrency: 4 });
  for (const item of wanted) if (pages.has(item.url) && !quoteIn(pages.get(item.url), item.quote)) problems.push(`tools/exceptions.yaml: ${item.id} quotes "${item.quote}", which ${item.url} does not contain`);
  return problems;
}
