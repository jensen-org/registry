#!/usr/bin/env bash
set -euo pipefail

: "${KEY_DIR:?folder holding targets.pem, snapshot.pem and timestamp.pem}"
: "${OUT:?empty folder the signed repository is written to}"
ROOTS="${ROOTS:-tuf/roots}"
TARGETS_EXPIRES="${TARGETS_EXPIRES:-in 14 days}"
SNAPSHOT_EXPIRES="${SNAPSHOT_EXPIRES:-in 7 days}"
TIMESTAMP_EXPIRES="${TIMESTAMP_EXPIRES:-in 3 days}"

version="$(date +%s)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

latest="$(ls "$ROOTS" | sort -n | tail -n 1)"
node registry.mjs tuf stage "$work/targets"
tuftool create \
  --root "$ROOTS/$latest" \
  --key "file://$KEY_DIR/targets.pem" \
  --key "file://$KEY_DIR/snapshot.pem" \
  --key "file://$KEY_DIR/timestamp.pem" \
  --add-targets "$work/targets" \
  --targets-version "$version" --targets-expires "$TARGETS_EXPIRES" \
  --snapshot-version "$version" --snapshot-expires "$SNAPSHOT_EXPIRES" \
  --timestamp-version "$version" --timestamp-expires "$TIMESTAMP_EXPIRES" \
  --outdir "$OUT"

for root in "$ROOTS"/*.root.json; do
  cp "$root" "$OUT/metadata/$(basename "$root")"
done

tuftool download "$work/check" \
  --root "$ROOTS/1.root.json" \
  --metadata-url "file://$OUT/metadata" \
  --targets-url "file://$OUT/targets"
diff -r "$work/targets" "$work/check"
