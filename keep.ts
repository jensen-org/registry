//! Moves pins one by one or folder by folder, keeping the old one and naming it when its upstream fails.

import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { thrown } from "./lib.ts";

export type Pin<T> = { name: string; previous: T | undefined; next: () => T | Promise<T> };

const DATA = /\.(yaml|json|txt)$/;
const oneLine = (error: unknown) => String(thrown(error).message).replaceAll(/\s+/g, " ").slice(0, 500);

export async function moveEach<T>(pins: Pin<T>[], kept: string[]) {
  const results: T[] = [];
  let failures = 0;
  for (const { name, previous, next } of pins) {
    try {
      results.push(await next());
    } catch (error) {
      if (previous === undefined) throw new Error(`${name}: ${oneLine(error)}`);
      results.push(previous);
      failures++;
      kept.push(`- **${name}** ${oneLine(error)}`);
    }
  }
  if (pins.length > 1 && failures === pins.length) throw new Error(`every item failed to move:\n${kept.join("\n")}`);
  return results;
}

const dataFiles = (folder: string) =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && DATA.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name));

export async function moveFolder({ folder, move, rebuild, kept }: { folder: string; move: () => Promise<unknown>; rebuild: () => Promise<unknown>; kept: string[] }) {
  const held = new Map(dataFiles(folder).map((path) => [path, readFileSync(path)]));
  try {
    await move();
    return true;
  } catch (error) {
    for (const path of dataFiles(folder)) rmSync(path);
    for (const [path, bytes] of held) {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, bytes);
    }
    await rebuild();
    kept.push(`- **every pin under ${folder.split("/").at(-1)}/** ${oneLine(error)}`);
    return false;
  }
}
