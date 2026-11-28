#!/usr/bin/env bash
set -euo pipefail

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
umask 077
mkdir -p "$work/keys" "$work/roots"
root="$work/roots/1.root.json"
tuftool root init "$root"
tuftool root expire "$root" "in 1 day"
tuftool root gen-rsa-key "$root" "file://$work/keys/root.pem" --role root --bits 2048
tuftool root gen-rsa-key "$root" "file://$work/keys/online.pem" --role targets --role snapshot --role timestamp --bits 2048
for role in root targets snapshot timestamp; do
  tuftool root set-threshold "$root" "$role" 1
done
tuftool root sign "$root" --key "file://$work/keys/root.pem"

KEY_FILE="$work/keys/online.pem" ROOTS="$work/roots" OUT="$work/out" "$(dirname "$0")/publish.sh"
echo "rehearsal signed and verified $(ls "$work/out/targets" | wc -l) files"
