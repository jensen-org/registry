set -euo pipefail

: "${KEYS:?folder outside this repository where root.pem and online.pem are written}"
umask 077
mkdir -p "$KEYS"
case "$(cd "$KEYS" && pwd -P)" in
  "$(pwd -P)"|"$(pwd -P)"/*) echo "KEYS must be outside the repository" >&2; exit 1 ;;
esac
root="tuf/roots/1.root.json"
[ ! -e "$root" ] || [ "${REPLACE:-}" = yes ] || { echo "$root exists, run with REPLACE=yes to replace the trust anchor" >&2; exit 1; }
mkdir -p tuf/roots
rm -f "$root"
tuftool root init "$root"
tuftool root expire "$root" "in 52 weeks"
tuftool root gen-rsa-key "$root" "file://$KEYS/root.pem" --role root --bits 4096
tuftool root gen-rsa-key "$root" "file://$KEYS/online.pem" --role targets --role snapshot --role timestamp --bits 4096
for role in root targets snapshot timestamp; do
  tuftool root set-threshold "$root" "$role" 1
done
tuftool root sign "$root" --key "file://$KEYS/root.pem"
echo "root written to $root"
echo "keep $KEYS/root.pem offline, it only signs the next root"
echo "store $KEYS/online.pem as the repository secret TUF_KEY:  gh secret set TUF_KEY < $KEYS/online.pem"
