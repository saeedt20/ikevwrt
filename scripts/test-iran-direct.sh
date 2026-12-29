#!/bin/sh
# SPDX-License-Identifier: MIT
set -eu
root="$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT INT TERM
mkdir -p "$work/bin" "$work/etc" "$work/config"
cat >"$work/bin/uci" <<'UCI'
#!/bin/sh
exec "$TEST_UCI_STUB" -c "$UCI_STUB_DIR" "$@"
UCI
cat >"$work/bin/network-forbidden" <<'NO_NET'
#!/bin/sh
echo 'Iran list operation attempted a network download' >&2
exit 99
NO_NET
for command in curl wget uclient-fetch; do cp "$work/bin/network-forbidden" "$work/bin/$command"; done
cat >"$work/bin/pbr" <<'PBR'
#!/bin/sh
printf '%s\n' "$*" >>"$TEST_RESTARTS"
[ "${TEST_PBR_FAIL:-0}" = 0 ]
PBR
chmod +x "$work/bin"/*
printf 'domains=domains\ndomains.iran_direct=0\ndomains.engine=nftset\n' >"$work/config/ikev2-manager"
printf 'config=pbr\n' >"$work/config/pbr"
export PATH="$work/bin:$PATH" TEST_UCI_STUB="$root/scripts/uci-stub.sh" UCI_STUB_DIR="$work/config"
export IKEV2_IRAN_DIR="$work/etc" IKEV2_IRAN_BUNDLE="$root/luci-ikev2-domains/iran/domains.lst"
export IKEV2_IRAN_CIDR_BUNDLE="$root/luci-ikev2-domains/iran/cidrs.lst"
export IKEV2_IRAN_STATUS="$work/status" IKEV2_IRAN_LOCK="$work/lock"
export IKEV2_RUNTIME_LIB_DIR="$root/ikev2-manager-runtime/lib" IKEV2_ACTION_LOCK="$work/action.lock" IKEV2_ACTION_LOCK_STATUS="$work/action.status"
export IKEV2_IRAN_PBR_INIT="$work/bin/pbr" TEST_RESTARTS="$work/restarts"
run() { sh "$root/ikev2-manager-runtime/ikev2-iran-direct.sh" "$@"; }
run _run update enable >/dev/null
grep -Fxq state=ok "$work/status"
cmp "$IKEV2_IRAN_BUNDLE" "$work/etc/iran-domains.txt"
cmp "$IKEV2_IRAN_CIDR_BUNDLE" "$work/etc/iran-cidrs.txt"
for private_cidr in 10.202.10.10/31 172.29.0.100/32 192.168.204.48/28; do
	if grep -Fxq "$private_cidr" "$work/etc/iran-cidrs.txt"; then
		echo "Private CIDR leaked into Iran direct set: $private_cidr" >&2; exit 1
	fi
done
[ ! -d "$work/lock" ] && [ ! -d "$work/action.lock" ]
[ "$(uci -q get ikev2-manager.domains.iran_direct)" = 1 ]
# The status path is available offline and reports the packaged domain and CIDR counts.
expected_domains="$(wc -l <"$IKEV2_IRAN_BUNDLE" | tr -d ' ')"
expected_cidrs="$(wc -l <"$IKEV2_IRAN_CIDR_BUNDLE" | tr -d ' ')"
[ "$expected_domains" -ge 40000 ]
[ "$expected_cidrs" -ge 2000 ]
run status >"$work/report"
grep -Fxq "domains=$expected_domains" "$work/report"
grep -Fxq "cidrs=$expected_cidrs" "$work/report"
# A failed routing transition preserves the previous setting and releases locks.
TEST_PBR_FAIL=1 run _run disable failure >/dev/null
grep -Fxq state=error "$work/status"
[ "$(uci -q get ikev2-manager.domains.iran_direct)" = 1 ]
run _run disable disable >/dev/null
grep -Fxq state=ok "$work/status"
[ "$(uci -q get ikev2-manager.domains.iran_direct)" = 0 ]
TEST_PBR_FAIL=1 run _run update failure >/dev/null
grep -Fxq state=error "$work/status"
[ "$(uci -q get ikev2-manager.domains.iran_direct)" = 0 ]
[ ! -d "$work/lock" ] && [ ! -d "$work/action.lock" ]
# Verify sync_pbr does not force pbr.config.ipv6_enabled=1 on IPv4-only routers.
if grep -Fq 'config.ipv6_enabled=1' "$work/config/pbr"; then
	echo 'Iran direct unexpectedly forced pbr.config.ipv6_enabled=1' >&2; exit 1
fi
# Negative !domain and !cidr exclusions remove bundled entries while additions merge.
first_dom="$(head -n1 "$IKEV2_IRAN_BUNDLE")"
first_cidr="$(head -n1 "$IKEV2_IRAN_CIDR_BUNDLE")"
printf 'bale.ai\n5.160.0.0/16\n!%s\n!%s\n' "$first_dom" "$first_cidr" >"$work/etc/iran-extra.txt"
run _run update update >/dev/null
grep -Fxq 'bale.ai' "$work/etc/iran-domains.txt"
grep -Fxq '5.160.0.0/16' "$work/etc/iran-cidrs.txt"
if grep -Fxq "$first_dom" "$work/etc/iran-domains.txt"; then
	echo "Excluded domain survived merge: $first_dom" >&2; exit 1
fi
if grep -Fxq "$first_cidr" "$work/etc/iran-cidrs.txt"; then
	echo "Excluded CIDR survived merge: $first_cidr" >&2; exit 1
fi
rm -f "$work/etc/iran-extra.txt"
# Runtime update commands are retired, including the scheduled path.
for action in refresh refresh-async refresh-if-due; do
	if run "$action" >/dev/null 2>&1; then echo "Retired action accepted: $action" >&2; exit 1; fi
done
# Verify the offline Iran-list refresh generator filters RFC1918 CIDRs and normalizes domains.
mkdir -p "$work/gen-in" "$work/gen-out"
printf 'domain:ir\ndomain:Example.IR\nfull:digikala.com\nregexp:^foo\n#comment\n' >"$work/gen-in/ir.txt"
printf '5.160.0.0/24\n5.160.1.0/24\n10.202.10.10/31\n192.168.1.0/24\n2a14:ef80::/29\n' >"$work/gen-in/cidrs.txt"
python3 "$root/scripts/update-iran-lists.py" \
	--local-domains "$work/gen-in/ir.txt" \
	--local-cidrs "$work/gen-in/cidrs.txt" \
	--out-dir "$work/gen-out" \
	--tag 202612290000 --commit 1111111111111111111111111111111111111111 \
	--published 2026-12-29 --no-min-check >/dev/null
grep -Fxq 'ir' "$work/gen-out/domains.lst"
grep -Fxq 'example.ir' "$work/gen-out/domains.lst"
grep -Fxq 'digikala.com' "$work/gen-out/domains.lst"
grep -Fxq '5.160.0.0/23' "$work/gen-out/cidrs.lst"
grep -Fxq '2a14:ef80::/29' "$work/gen-out/cidrs.lst"
if grep -Eq '^(10\.|192\.168\.)' "$work/gen-out/cidrs.lst"; then
	echo 'update-iran-lists.py failed to filter RFC1918 CIDRs' >&2; exit 1
fi
grep -Fq 'Pinned release tag: `202612290000`' "$work/gen-out/SOURCE.md"
printf 'offline Iran snapshot and routing rollback tests OK\n'
