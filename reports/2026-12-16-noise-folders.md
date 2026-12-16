# Noise folders catalog

## What was asked

Second plan, first step: publish, in the registry, the folders a watcher must ignore, per ecosystem, so Jensen can delete `EDITOR_NOISE_DIRS` and the hardcoded `NOISE_DIRS` list (specs/codegraph/freshness.md).

## What changed

* New hand maintained catalog `tools/noise.yaml` with nine groups: vcs, build, node, python, rust, gradle, cocoapods, go, composer. Each group has `dirs` (what the graph skips), optional `markers` (manifests that name the ecosystem) and optional `editor` (the subset the editor hides as well).
* New schema `tools/schema/noise.json`, wired into `tools/schema.json`, the validator file list, the bundle kinds and the README table.
* `validate` refuses a repeated group id, an `editor` folder that is not in `dirs`, and a folder name that holds a slash.

## Parity with Jensen today

The union of `dirs` equals `NOISE_DIRS` in `kernel/src/noise.rs` (minus `.jensen`, Jensen's own folder, which stays in code), and the union of `editor` equals `EDITOR_NOISE_DIRS` (`.git`, `node_modules`, `__pycache__`, `.venv`, `vendor`). Nothing was widened or narrowed, so the Jensen change that reads this file changes no behaviour by itself.

## Open point for the Jensen change

The spec says `vendor` hides sources a user may want to open. It stays in `editor` for go and composer to keep parity, and removing it is a one line data change plus the per project override the spec describes.

## How it was checked

* `node registry.mjs validate`: no problem outside the 182 grammar query ones that develop reports too.
* `node --test bundle.test.mjs schemas.test.mjs`: 10 pass.
