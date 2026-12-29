#!/bin/sh
# SPDX-License-Identifier: MIT
# Copyright (c) 2026 Nikitid

set -eu

root="$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT INT TERM
mkdir -p "$tmp/bin" "$tmp/runtime"
cp "$root/ikev2-manager-runtime/lib/actions.sh" "$tmp/runtime/actions.sh"
cp "$root/ikev2-manager-runtime/lib/routing.sh" "$tmp/runtime/routing.sh"

cat >"$tmp/bin/uci" <<'EOF'
#!/bin/sh
while [ "${1:-}" = -q ]; do shift; done
case "${1:-}:${2:-}" in
	get:ikev2-manager.globals.configured) echo 1 ;;
	get:ikev2-manager.client.enabled) echo 0 ;;
	get:ikev2-manager.domains.engine) echo fakeip ;;
	get:pbr.config.enabled) printf '%s\n' "${TEST_PBR_ENABLED:-1}" ;;
	export:pbr) printf 'config pbr config\n\toption enabled 1\n' ;;
	*) exit 1 ;;
esac
EOF
cat >"$tmp/bin/pbr-init" <<'EOF'
#!/bin/sh
printf '%s\n' "$1" >>"$TEST_PBR_LOG"
case "$1" in
reload) exit "${TEST_RELOAD_RC:-0}" ;;
restart) : >"${TEST_PBR_STATE:-/tmp/test-pbr-state}"; exit 0 ;;
running)
	[ "${TEST_PBR_ONESHOT:-0}" != 1 ] || exit 1
	[ "${TEST_RUNTIME_DOWN_UNTIL_RESTART:-0}" != 1 ] ||
		[ -e "${TEST_PBR_STATE:-/tmp/test-pbr-state}" ]
	;;
*) exit 1 ;;
esac
EOF
cat >"$tmp/bin/system" <<'EOF'
#!/bin/sh
case "$1" in _sync-pbr | failclosed-check) exit 0 ;; *) exit 1 ;; esac
EOF
cat >"$tmp/bin/domain-router" <<'EOF'
#!/bin/sh
printf '%s\n' "$1" >>"$TEST_DOMAIN_LOG"
[ "$1" = refresh-rules ]
EOF
cat >"$tmp/bin/xfrm" <<'EOF'
#!/bin/sh
[ "$1" = start ]
EOF
cat >"$tmp/bin/nslookup" <<'EOF'
#!/bin/sh
printf 'Name: %s\nAddress 1: 192.0.2.1\n' "$1"
EOF
cat >"$tmp/bin/nft" <<'EOF'
#!/bin/sh
case "$*" in
	'list chain inet fw4 forward') echo 'jump forward_lan' ;;
	'list chain inet fw4 pbr_prerouting')
		[ "${TEST_PBR_CHAIN_MISSING:-0}" != 1 ] || exit 1
		echo 'chain pbr_prerouting'
		;;
	*) exit 1 ;;
esac
EOF
cat >"$tmp/bin/ip" <<'EOF'
#!/bin/sh
case "$*" in
	'-4 rule show')
		[ "${TEST_PBR_RULE_PRESENT:-0}" = 1 ] &&
			echo '30000: from all fwmark 0x50000/0xff0000 lookup pbr_ikev2out'
		exit 0
		;;
	*) exit 0 ;;
esac
EOF
cat >"$tmp/bin/pbr-user" <<'EOF'
#!/bin/sh
exit 0
EOF
cat >"$tmp/bin/discord" <<'EOF'
#!/bin/sh
[ "$1" = sync ]
EOF
chmod 755 "$tmp/bin"/*
# Keep chmod confined to test stubs; flock remains owned by the host system.
ln -s "$(command -v flock)" "$tmp/bin/flock"

run_restart() {
	PATH="$tmp/bin:/usr/bin:/sbin:/bin" \
	TEST_PBR_LOG="$tmp/pbr.log" \
	TEST_DOMAIN_LOG="$tmp/domain.log" \
	TEST_RELOAD_RC="${TEST_RELOAD_RC:-0}" \
	TEST_RUNTIME_DOWN_UNTIL_RESTART="${TEST_RUNTIME_DOWN_UNTIL_RESTART:-0}" \
	TEST_PBR_ONESHOT="${TEST_PBR_ONESHOT:-0}" \
	TEST_PBR_ENABLED="${TEST_PBR_ENABLED:-1}" \
	TEST_PBR_CHAIN_MISSING="${TEST_PBR_CHAIN_MISSING:-0}" \
	TEST_PBR_RULE_PRESENT="${TEST_PBR_RULE_PRESENT:-0}" \
	TEST_CLIENT_ENABLED="${TEST_CLIENT_ENABLED:-0}" \
	TEST_TUNNEL_RESOLVE="${TEST_TUNNEL_RESOLVE:-0}" \
	TEST_REMOTE_ADDR="${TEST_REMOTE_ADDR:-}" \
	TEST_PBR_STATE="$tmp/pbr.state" \
	IKEV2_PBR_RESTART_LOCK="$tmp/restart.lock" \
	IKEV2_ACTION_LOCK="$tmp/action.lock" \
	IKEV2_ACTION_LOCK_STATUS="$tmp/action.status" \
	IKEV2_PBR_RESTART_LOG="$tmp/restart.log" \
	IKEV2_PBR_WAIT_SECONDS=1 \
	IKEV2_PBR_SIGNATURE="$tmp/pbr.signature" \
	IKEV2_DOMAIN_FILE="$tmp/domains.txt" \
	IKEV2_SERVICE_CIDR_FILE="$tmp/cidrs.txt" \
	IKEV2_RUNTIME_LIB_DIR="$tmp/runtime" \
	IKEV2_SYSTEM_HELPER="$tmp/bin/system" \
	IKEV2_DOMAIN_ROUTER_HELPER="$tmp/bin/domain-router" \
	IKEV2_XFRM_INIT="$tmp/bin/xfrm" \
	IKEV2_PBR_INIT="$tmp/bin/pbr-init" \
	IKEV2_SYNC_VIPS="${IKEV2_SYNC_VIPS:-$tmp/bin/unused-sync-vips}" \
	IKEV2_PBR_USER="$tmp/bin/pbr-user" \
	IKEV2_DISCORD_VOICE="$tmp/bin/discord" \
		sh "$root/luci-ikev2-domains/restart-pbr.sh" --wait
}

: >"$tmp/pbr.log"
: >"$tmp/domain.log"
run_restart
grep -Fxq refresh-rules "$tmp/domain.log"
[ "$(grep -c '^reload$' "$tmp/pbr.log")" = 1 ]
if grep -Fxq restart "$tmp/pbr.log"; then
	printf '%s\n' 'successful PBR reload unnecessarily used the stop/start path' >&2
	exit 1
fi

# Reliable-mode domain-only edits hot-reload the sing-box ruleset. They do not
# change the PBR policy signature and must not rebuild PBR a second time.
: >"$tmp/pbr.log"
printf '%s\n' example.net >"$tmp/domains.txt"
run_restart
if grep -Eq '^(reload|restart)$' "$tmp/pbr.log"; then
	printf '%s\n' 'domain-only reliable-mode update rebuilt PBR' >&2
	exit 1
fi

: >"$tmp/pbr.log"
rm -f "$tmp/pbr.signature"
TEST_RELOAD_RC=1 run_restart
[ "$(sed -n '1p' "$tmp/pbr.log")" = reload ]
if grep -Fxq restart "$tmp/pbr.log"; then
	printf '%s\n' 'non-zero reload result caused a redundant restart despite healthy runtime' >&2
	exit 1
fi

# A genuinely absent runtime fails without starting a second overlapping
# rebuild. The operator can retry after the first reload has settled.
: >"$tmp/pbr.log"
rm -f "$tmp/pbr.signature" "$tmp/pbr.state"
if TEST_RELOAD_RC=1 TEST_RUNTIME_DOWN_UNTIL_RESTART=1 run_restart; then
	printf '%s\n' 'missing PBR runtime was accepted after reload' >&2
	exit 1
fi
if grep -Fxq restart "$tmp/pbr.log"; then
	printf '%s\n' 'failed reload triggered a second PBR rebuild' >&2
	exit 1
fi

# OpenWrt 25.12.7+ ships oneshot pbr 1.2.4+ where `/etc/init.d/pbr running`
# always exits 1; active fw4 chain + ip rule must be recognized as running,
# while a stopped oneshot service (missing chain or rule) must still fail.
: >"$tmp/pbr.log"
rm -f "$tmp/pbr.signature"
TEST_PBR_ONESHOT=1 TEST_PBR_RULE_PRESENT=1 run_restart
if TEST_PBR_ONESHOT=1 TEST_PBR_RULE_PRESENT=0 run_restart; then
	printf '%s\n' 'stopped oneshot PBR without ip rule was accepted' >&2
	exit 1
fi
if TEST_PBR_ONESHOT=1 TEST_PBR_RULE_PRESENT=1 TEST_PBR_CHAIN_MISSING=1 run_restart; then
	printf '%s\n' 'stopped oneshot PBR without nft chain was accepted' >&2
	exit 1
fi

# With tunnel_resolve=1 and the tunnel down, openwrt.org fails closed; PBR
# restart must verify the VPN peer hostname instead of failing on openwrt.org.
cat >"$tmp/bin/uci" <<'EOF'
#!/bin/sh
while [ "${1:-}" = -q ]; do shift; done
case "${1:-}:${2:-}" in
	get:ikev2-manager.globals.configured) echo 1 ;;
	get:ikev2-manager.client.enabled) printf '%s\n' "${TEST_CLIENT_ENABLED:-0}" ;;
	get:ikev2-manager.client.remote_address) printf '%s\n' "${TEST_REMOTE_ADDR:-}" ;;
	get:ikev2-manager.client.backup_servers) printf '%s\n' "${TEST_BACKUP_ADDRS:-}" ;;
	get:ikev2-manager.dns.tunnel_resolve) printf '%s\n' "${TEST_TUNNEL_RESOLVE:-0}" ;;
	get:ikev2-manager.domains.paused) echo 0 ;;
	get:ikev2-manager.domains.engine) echo nftset ;;
	get:pbr.config.enabled) printf '%s\n' "${TEST_PBR_ENABLED:-1}" ;;
	export:pbr) printf 'config pbr config\n\toption enabled 1\n' ;;
	*) exit 1 ;;
esac
EOF
cat >"$tmp/bin/nslookup" <<'EOF'
#!/bin/sh
[ "${1:-}" = 'iad-481-ike.whiskergalaxy.com' ] || exit 1
printf 'Name: %s\nAddress 1: 198.51.100.42\n' "$1"
EOF
cat >"$tmp/bin/sync-vips" <<'EOF'
#!/bin/sh
exit 0
EOF
chmod 755 "$tmp/bin/uci" "$tmp/bin/nslookup" "$tmp/bin/sync-vips"
rm -f "$tmp/pbr.signature"
IKEV2_SYNC_VIPS="$tmp/bin/sync-vips" \
TEST_PBR_ONESHOT=1 TEST_PBR_RULE_PRESENT=1 \
TEST_TUNNEL_RESOLVE=1 TEST_CLIENT_ENABLED=1 \
TEST_REMOTE_ADDR='iad-481-ike.whiskergalaxy.com' run_restart

printf '%s\n' 'PBR restart tests OK'
