#!/bin/sh
# SPDX-License-Identifier: MIT
# Copyright (c) 2026 Nikitid

set -eu

root="$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT INT TERM
mkdir -p "$tmp/bin" "$tmp/uci"

grep -Fq 'if [ "$(defaultv dns managed 0)" = 1 ]; then' \
	"$root/ikev2-manager-runtime/ikev2-manager-system.sh"
grep -Fq 'apply_saved_dns || return 1' \
	"$root/ikev2-manager-runtime/ikev2-manager-system.sh"

cp "$root/scripts/uci-stub.sh" "$tmp/bin/uci"
cat >"$tmp/bin/domain-router" <<'EOF'
#!/bin/sh
[ "${1:-}" = refresh ] || exit 1
printf '%s\n' refresh >>"$TEST_DOMAIN_ROUTER_LOG"
[ "${TEST_DOMAIN_ROUTER_FAIL:-0}" != 1 ]
EOF
cat >"$tmp/bin/device-runtime" <<'EOF'
#!/bin/sh
[ "${1:-}" = sync ] || exit 1
[ "${TEST_DEVICE_SYNC_FAIL:-0}" != 1 ]
EOF
cat >"$tmp/bin/iran-helper" <<'EOF'
#!/bin/sh
[ "$1" = enable ] || exit 1
printf '%s\n' iran >>"$TEST_DOMAIN_ROUTER_LOG"
[ "${TEST_IRAN_FAIL:-0}" != 1 ]
EOF
cat >"$tmp/bin/dnsmasq-init" <<'EOF'
#!/bin/sh
[ "$*" = restart ] || exit 1
printf '%s\n' dnsmasq >>"$TEST_DOMAIN_ROUTER_LOG"
if [ -e "$TEST_DNSMASQ_FAIL_ONCE" ]; then
	rm -f "$TEST_DNSMASQ_FAIL_ONCE"
	exit 1
fi
EOF
chmod 755 "$tmp/bin/iran-helper" "$tmp/bin/dnsmasq-init"
chmod 755 "$tmp/bin/uci" "$tmp/bin/domain-router" "$tmp/bin/device-runtime"

cat >"$tmp/uci/ikev2-manager" <<'EOF'
globals=globals
globals.configured=1
domains=domains
domains.engine=fakeip
EOF
TEST_DOMAIN_ROUTER_LOG="$tmp/domain-router.log"
TEST_DNSMASQ_FAIL_ONCE="$tmp/fail-dnsmasq"
export TEST_DOMAIN_ROUTER_LOG TEST_DNSMASQ_FAIL_ONCE

write_firewall() {
	cat >"$tmp/uci/firewall" <<'EOF'
ikev2pbr_dns_lan=redirect
ikev2pbr_dns_lan.src=lan
ikev2pbr_dns_in=redirect
ikev2pbr_dns_in.src=ikev2in
ikev2pbr_dot_lan=rule
ikev2pbr_dot_lan.src=lan
ikev2pbr_dot_in=rule
ikev2pbr_dot_in.src=ikev2in
ikev2pbr_in_dns=rule
ikev2pbr_in_dns.src=ikev2in
unrelated=rule
unrelated.name=keep
EOF
}

force_reconcile() {
	sed -i.bak '/^globals.runtime_schema=/d' "$tmp/uci/ikev2-manager"
}

run_reconcile() {
	PATH="$tmp/bin:$PATH" \
	UCI_STUB_DIR="$tmp/uci" \
	IKEV2_UCI_CONFIG_DIR="$tmp/uci" \
	IKEV2_UCI_BIN="$tmp/bin/uci" \
	IKEV2_IRAN_HELPER="$tmp/bin/iran-helper" \
	IKEV2_DEVICE_RUNTIME_HELPER="$tmp/bin/device-runtime" \
	IKEV2_DNSMASQ_INIT="$tmp/bin/dnsmasq-init" \
	IKEV2_ACTION_LOCK="$tmp/action.lock" \
	IKEV2_ACTION_LOCK_STATUS="$tmp/action.lock.status" \
	IKEV2_DOMAIN_ROUTER_HELPER="$tmp/bin/domain-router" \
	IKEV2_RUNTIME_LIB_DIR="$root/ikev2-manager-runtime/lib" \
		sh "$root/ikev2-manager-runtime/ikev2-manager-system.sh" _upgrade-reconcile
}

write_firewall
run_reconcile
[ "$(wc -l <"$TEST_DOMAIN_ROUTER_LOG" | tr -d ' ')" = 1 ]
grep -Fxq 'globals.runtime_schema=9' "$tmp/uci/ikev2-manager"
if grep -Eq '^ikev2pbr_(dns|dot)_' "$tmp/uci/firewall"; then
	printf '%s\n' 'obsolete DNS/DoT firewall sections survived upgrade reconcile' >&2
	exit 1
fi
grep -Fxq 'ikev2pbr_in_dns=rule' "$tmp/uci/firewall"
grep -Fxq 'unrelated.name=keep' "$tmp/uci/firewall"

# Installing another build with the same generated-runtime schema is a strict
# no-op for DNS/FakeIP and does not restart resolver processes.
: >"$TEST_DOMAIN_ROUTER_LOG"
run_reconcile
[ ! -s "$TEST_DOMAIN_ROUTER_LOG" ]

# FakeIP + Iran direct must pass IKEV2_IRAN_SKIP_DOMAIN_REFRESH=1 so sing-box
# refreshes only once during upgrade reconciliation.
force_reconcile
printf '%s\n' domains.iran_direct=1 >>"$tmp/uci/ikev2-manager"
: >"$TEST_DOMAIN_ROUTER_LOG"
run_reconcile
[ "$(grep -cx 'refresh' "$TEST_DOMAIN_ROUTER_LOG")" = 1 ]
[ "$(grep -cx 'iran' "$TEST_DOMAIN_ROUTER_LOG")" = 1 ]
sed -i.bak '/^domains\.iran_direct=1$/d' "$tmp/uci/ikev2-manager"

# A replacement runtime failure must leave the old UCI state intact. This is
# the no-outage guarantee: retirement happens only after the atomic nft load.
write_firewall
force_reconcile
if TEST_DEVICE_SYNC_FAIL=1 run_reconcile >/dev/null 2>&1; then
	printf '%s\n' 'failed replacement runtime was reported as reconciled' >&2
	exit 1
fi
grep -Fxq 'ikev2pbr_dns_lan=redirect' "$tmp/uci/firewall"
grep -Fxq 'ikev2pbr_dot_lan=rule' "$tmp/uci/firewall"

# A failed DNS-policy refresh is reported before any obsolete firewall state
# is retired. The domain helper owns restoration of its generated config and
# process, while this reconciler leaves persistent UCI untouched.
write_firewall
force_reconcile
if TEST_DOMAIN_ROUTER_FAIL=1 run_reconcile >/dev/null 2>&1; then
	printf '%s\n' 'failed Reliable-mode refresh was reported as reconciled' >&2
	exit 1
fi
grep -Fxq 'ikev2pbr_dns_lan=redirect' "$tmp/uci/firewall"
grep -Fxq 'ikev2pbr_dot_lan=rule' "$tmp/uci/firewall"

# Standard routing must also apply the bundled list; a failure stays retryable.
force_reconcile
sed -i.bak 's/domains.engine=fakeip/domains.engine=nftset/' "$tmp/uci/ikev2-manager"
printf '%s\n' domains.iran_direct=1 >>"$tmp/uci/ikev2-manager"
: >"$TEST_DOMAIN_ROUTER_LOG"
if TEST_IRAN_FAIL=1 run_reconcile >/dev/null 2>&1; then
 echo 'failed Iran policy was marked reconciled' >&2; exit 1
fi
! grep -q '^globals.runtime_schema=' "$tmp/uci/ikev2-manager"
run_reconcile
[ "$(tail -1 "$TEST_DOMAIN_ROUTER_LOG")" = iran ]
grep -Fxq 'globals.runtime_schema=9' "$tmp/uci/ikev2-manager"

# An install from schema 6 only needs the new firewall and dnsmasq policy.
sed -i.bak 's/^globals.runtime_schema=9$/globals.runtime_schema=6/' "$tmp/uci/ikev2-manager"
printf '%s\n' globals.block_doh=1 globals.block_doh_hosts=1 globals.filter_aaaa=1 >>"$tmp/uci/ikev2-manager"
cat >"$tmp/uci/dhcp" <<'EOF'
@dnsmasq[0]=dnsmasq
@dnsmasq[0].address=/custom.lan/192.168.1.50
EOF
cp "$tmp/uci/dhcp" "$tmp/dhcp.before"
cp "$tmp/uci/ikev2-manager" "$tmp/config.before"
: >"$TEST_DOMAIN_ROUTER_LOG"
touch "$TEST_DNSMASQ_FAIL_ONCE"
if run_reconcile; then
	printf '%s\n' 'failed dnsmasq restart was marked reconciled' >&2
	exit 1
fi
cmp "$tmp/uci/dhcp" "$tmp/dhcp.before"
cmp "$tmp/uci/ikev2-manager" "$tmp/config.before"
[ "$(grep -cx dnsmasq "$TEST_DOMAIN_ROUTER_LOG")" = 2 ]
: >"$TEST_DOMAIN_ROUTER_LOG"
run_reconcile
grep -Fxq 'globals.runtime_schema=9' "$tmp/uci/ikev2-manager"
grep -Fxq '@dnsmasq[0].filter_aaaa=1' "$tmp/uci/dhcp"
grep -Fq '/custom.lan/192.168.1.50' "$tmp/uci/dhcp"
grep -Fq '/freedns.controld.com/dns.controld.com/' "$tmp/uci/dhcp"
[ "$(cat "$TEST_DOMAIN_ROUTER_LOG")" = dnsmasq ]
run_reconcile
[ "$(cat "$TEST_DOMAIN_ROUTER_LOG")" = dnsmasq ]

# An install from schema 7 replaces the v1.14.5 DoH hostname entry without re-running Iran/FakeIP migration.
sed -i.bak 's/^globals.runtime_schema=9$/globals.runtime_schema=7/' "$tmp/uci/ikev2-manager"
sed -i.bak '/^globals\.dnsmasq_doh_hosts_entry=/d' "$tmp/uci/ikev2-manager"
cat >"$tmp/uci/dhcp" <<'EOF'
@dnsmasq[0]=dnsmasq
@dnsmasq[0].filter_aaaa=1
@dnsmasq[0].address=/custom.lan/192.168.1.50 /use-application-dns.net/ /mask.icloud.com/ /mask-h2.icloud.com/ /cloudflare-dns.com/dns.google/dns.quad9.net/dns.adguard-dns.com/dns.nextdns.io/doh.opendns.com/doh.cleanbrowsing.org/doh.mullvad.net/doh.controld.com/
EOF
: >"$TEST_DOMAIN_ROUTER_LOG"
run_reconcile
grep -Fxq 'globals.runtime_schema=9' "$tmp/uci/ikev2-manager"
grep -Fq '/dns.mullvad.net/freedns.controld.com/dns.controld.com/' "$tmp/uci/dhcp"
if grep -Eq 'doh\.mullvad\.net|doh\.controld\.com' "$tmp/uci/dhcp"; then
	printf '%s\n' 'schema 7 upgrade left superseded DoH hostnames in dhcp' >&2
	exit 1
fi
[ "$(cat "$TEST_DOMAIN_ROUTER_LOG")" = dnsmasq ]

# An install from schema 8 only refreshes the nftables rules (no Iran/FakeIP or redundant dnsmasq restart).
sed -i.bak 's/^globals.runtime_schema=9$/globals.runtime_schema=8/' "$tmp/uci/ikev2-manager"
: >"$TEST_DOMAIN_ROUTER_LOG"
run_reconcile
grep -Fxq 'globals.runtime_schema=9' "$tmp/uci/ikev2-manager"
[ ! -s "$TEST_DOMAIN_ROUTER_LOG" ]

printf '%s\n' 'upgrade reconcile tests OK'
