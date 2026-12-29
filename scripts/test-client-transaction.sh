#!/bin/sh
# SPDX-License-Identifier: MIT
# Copyright (c) 2026 Nikitid

set -eu

root="$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT INT TERM

mkdir -p \
	"$tmp/root/etc/config" \
	"$tmp/root/etc/ikev2-manager" \
	"$tmp/root/etc/swanctl/conf.d" \
	"$tmp/root/usr/libexec/ikev2-manager.d" \
	"$tmp/root/usr/share/ikev2-manager/ca" \
	"$tmp/bin"
cp "$root/ikev2-manager-runtime/lib/actions.sh" \
	"$tmp/root/usr/libexec/ikev2-manager.d/actions.sh"

cat >"$tmp/bin/uci" <<'EOF'
#!/bin/sh
while [ "$#" -gt 0 ]; do
	case "$1" in
		-c) shift 2 ;;
		-q) shift ;;
		*) break ;;
	esac
done
command="${1:-}"
[ "$#" -eq 0 ] || shift
case "$command" in
	get)
		case "${1:-}" in
			ikev2-manager.globals|ikev2-manager.server|ikev2-manager.client|ikev2-manager.dns)
				exit 0
				;;
			ikev2-manager.globals.schema_version) printf '%s\n' 3 ;;
			ikev2-manager.globals.configured) printf '%s\n' 0 ;;
			ikev2-manager.globals.block_doh)
				[ "${TEST_BLOCK_DOH:-${TEST_OVERVIEW:-0}}" = 1 ] && printf '%s\n' 1 ;;
			ikev2-manager.globals.block_doh_hosts)
				[ "${TEST_BLOCK_DOH_HOSTS:-0}" = 1 ] && printf '%s\n' 1 ;;
			ikev2-manager.globals.filter_aaaa|ikev2-manager.globals.ipv4_only)
				[ "${TEST_OVERVIEW:-0}" = 1 ] && printf '%s\n' 1 ;;
			ikev2-manager.client.enabled) printf '%s\n' 1 ;;
			ikev2-manager.client.remote_address) printf '%s\n' vpn.example.test ;;
			ikev2-manager.client.backup_servers) printf '%s\n' "${TEST_BACKUP_SERVERS:-}" ;;
			ikev2-manager.dns.managed) printf '%s\n' "${TEST_DNS_MANAGED:-0}" ;;
			ikev2-manager.client.remote_id) printf '%s\n' vpn.example.test ;;
			ikev2-manager.client.username) printf '%s\n' office-user ;;
			ikev2-manager.client.dpd) printf '%s\n' 30 ;;
			ikev2-manager.client.mtu) printf '%s\n' 1400 ;;
			ikev2-manager.client.reconnect_cooldown) printf '%s\n' 15 ;;
			ikev2-manager.client.tunnel_dns_provider) printf '%s\n' cloudflare ;;
			ikev2-manager.client.tunnel_dns_upstream) printf '%s\n' 'https://cloudflare-dns.com/dns-query' ;;
			ikev2-manager.client.tunnel_dns_bootstrap) printf '%s\n' '1.1.1.1:53 1.0.0.1:53' ;;
			ikev2-manager.client.custom_config) printf '%s\n' "$TEST_CUSTOM_MODE" ;;
			ikev2-manager.domains.iran_direct) [ -n "${TEST_IRAN_DIRECT:-}" ] && printf '%s\n' "$TEST_IRAN_DIRECT" || exit 1 ;;
			ikev2-manager.dns.tunnel_resolve) [ -n "${TEST_TUNNEL_RESOLVE:-}" ] && printf '%s\n' "$TEST_TUNNEL_RESOLVE" || exit 1 ;;
			'dhcp.@dnsmasq[0].server') [ -n "${TEST_DNSMASQ_SERVER:-}" ] && printf '%s\n' "$TEST_DNSMASQ_SERVER" || exit 1 ;;
			*) exit 1 ;;
		esac
		;;
	set|add_list|delete)
		printf '%s %s\n' "$command" "$*" >>"$TEST_UCI_LOG"
		;;
	commit)
		printf '%s %s\n' "$command" "$*" >>"$TEST_UCI_LOG"
		if [ "${1:-}" = ikev2-manager ] && [ -f "$TEST_FAIL_COMMIT" ]; then
			count="$(cat "$TEST_COMMIT_COUNT" 2>/dev/null || echo 0)"
			count=$((count + 1))
			printf '%s\n' "$count" >"$TEST_COMMIT_COUNT"
			if [ "$count" -ge 1 ]; then
				printf '%s\n' CORRUPTED >"$TEST_CONFIG_DIR/ikev2-manager"
				exit 1
			fi
		fi
		;;
	revert)
		printf '%s %s\n' "$command" "$*" >>"$TEST_UCI_LOG"
		;;
	show)
		exit 0
		;;
esac
EOF
chmod 755 "$tmp/bin/uci"
cat >"$tmp/bin/system-helper" <<'EOF'
#!/bin/sh
[ "${1:-}" = strongswan-security ] && [ "${2:-}" = client ]
EOF
chmod 755 "$tmp/bin/system-helper"

write_input() {
	remote_address="${1:-vpn.example.test}"
	remote_id="${2:-vpn.example.test}"
	cat >"$tmp/client.in" <<EOF
save
1
$remote_address
$remote_id
office-user
30
1400
office-password
15
cloudflare
https://cloudflare-dns.com/dns-query
1.1.1.1:53 1.0.0.1:53
EOF
}

run_manager() {
	TEST_UCI_LOG="$tmp/uci.log" \
	TEST_FAIL_COMMIT="$tmp/fail-commit" \
	TEST_COMMIT_COUNT="$tmp/commit-count" \
	TEST_CUSTOM_MODE="${TEST_CUSTOM_MODE:-0}" \
	TEST_CONFIG_DIR="$tmp/root/etc/config" \
	IKEV2_ROOT="$tmp/root" \
	IKEV2_UCI_CONFIG_DIR="$tmp/root/etc/config" \
	IKEV2_UCI_BIN="$tmp/bin/uci" \
	IKEV2_SYSTEM_HELPER="$tmp/bin/system-helper" \
	IKEV2_CLIENT_INPUT="$tmp/client.in" \
	IKEV2_CONFIG_LOCK="$tmp/config.lock" \
	IKEV2_RUNTIME_LIB_DIR="$tmp/root/usr/libexec/ikev2-manager.d" \
	IKEV2_ACTION_STATUS="$tmp/latest.status" \
	IKEV2_ACTION_STATUS_DIR="$tmp/actions" \
	IKEV2_ACTION_LOCK="$tmp/action.lock" \
	IKEV2_ACTION_LOCK_STATUS="$tmp/action.lock.status" \
		sh "$root/luci-ikev2-manager/ikev2-manager.sh" "$@"
}

printf '%s\n' ORIGINAL_UCI >"$tmp/root/etc/config/ikev2-manager"
printf '%s\n' ORIGINAL_SECRET >"$tmp/root/etc/ikev2-manager/client.secret"
printf '%s\n' ORIGINAL_PROFILE >"$tmp/root/etc/swanctl/conf.d/20-proxy-out.conf"
printf '%s\n' ORIGINAL_RENDERED_SECRET >"$tmp/root/etc/swanctl/conf.d/90-proxy-out-secret.conf"

write_input
: >"$tmp/uci.log"
run_manager client-input
grep -q 'proxy-out {' "$tmp/root/etc/swanctl/conf.d/20-proxy-out.conf"
grep -q 'id = "office-user"' "$tmp/root/etc/swanctl/conf.d/90-proxy-out-secret.conf"
if grep -q 'office-password' "$tmp/root/etc/ikev2-manager/client.secret"; then
	printf 'client password was stored in plaintext\n' >&2
	exit 1
fi

printf '%s\n' ORIGINAL_UCI >"$tmp/root/etc/config/ikev2-manager"
printf '%s\n' ORIGINAL_SECRET >"$tmp/root/etc/ikev2-manager/client.secret"
printf '%s\n' ORIGINAL_PROFILE >"$tmp/root/etc/swanctl/conf.d/20-proxy-out.conf"
printf '%s\n' ORIGINAL_RENDERED_SECRET >"$tmp/root/etc/swanctl/conf.d/90-proxy-out-secret.conf"
for name in \
	"etc/config/ikev2-manager" \
	"etc/ikev2-manager/client.secret" \
	"etc/swanctl/conf.d/20-proxy-out.conf" \
	"etc/swanctl/conf.d/90-proxy-out-secret.conf"; do
	cp "$tmp/root/$name" "$tmp/${name##*/}.before"
done
write_input
: >"$tmp/uci.log"
if TEST_CUSTOM_MODE=1 run_manager client-input >/dev/null 2>&1; then
	printf 'missing custom client profile unexpectedly succeeded\n' >&2
	exit 1
fi
cmp -s "$tmp/ikev2-manager.before" "$tmp/root/etc/config/ikev2-manager"
cmp -s "$tmp/client.secret.before" "$tmp/root/etc/ikev2-manager/client.secret"
cmp -s "$tmp/20-proxy-out.conf.before" "$tmp/root/etc/swanctl/conf.d/20-proxy-out.conf"
cmp -s "$tmp/90-proxy-out-secret.conf.before" "$tmp/root/etc/swanctl/conf.d/90-proxy-out-secret.conf"

write_input
: >"$tmp/fail-commit"
: >"$tmp/commit-count"
: >"$tmp/uci.log"
if run_manager client-input >/dev/null 2>&1; then
	printf 'failed client UCI commit unexpectedly succeeded\n' >&2
	exit 1
fi
cmp -s "$tmp/ikev2-manager.before" "$tmp/root/etc/config/ikev2-manager"
cmp -s "$tmp/client.secret.before" "$tmp/root/etc/ikev2-manager/client.secret"
cmp -s "$tmp/20-proxy-out.conf.before" "$tmp/root/etc/swanctl/conf.d/20-proxy-out.conf"
cmp -s "$tmp/90-proxy-out-secret.conf.before" "$tmp/root/etc/swanctl/conf.d/90-proxy-out-secret.conf"
rm -f "$tmp/fail-commit" "$tmp/commit-count"

mkdir -p "$tmp/root/etc/swanctl/x509" "$tmp/root/etc/swanctl/private"
for role in old new; do
	openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes \
		-days 1 -subj "/CN=$role" -keyout "$tmp/$role.key" \
		-out "$tmp/$role.crt" >/dev/null 2>&1
done
cp "$tmp/old.crt" "$tmp/root/etc/swanctl/x509/ikev2-client.pem"
cp "$tmp/old.key" "$tmp/root/etc/swanctl/private/ikev2-client.key"
write_input
printf 'pubkey\n%s\n%s\n' "$tmp/new.crt" "$tmp/new.key" >>"$tmp/client.in"
if TEST_CUSTOM_MODE=1 run_manager client-input >"$tmp/out" 2>"$tmp/err"; then
	printf 'rejected certificate profile unexpectedly succeeded\n' >&2
	exit 1
fi
grep -Fq 'Outbound custom configuration is missing' "$tmp/err"
cmp -s "$tmp/old.crt" "$tmp/root/etc/swanctl/x509/ikev2-client.pem"
cmp -s "$tmp/old.key" "$tmp/root/etc/swanctl/private/ikev2-client.key"

for invalid_host in bad_host 999.999.999.999 host..example.test -vpn.example.test; do
	write_input "$invalid_host" vpn.example.test
	: >"$tmp/uci.log"
	if run_manager client-input >/dev/null 2>&1; then
		printf 'invalid client host unexpectedly succeeded: %s\n' "$invalid_host" >&2
		exit 1
	fi
	if grep -Eq '^(set|add_list|delete) ikev2-manager\.client' "$tmp/uci.log"; then
		printf 'invalid client host mutated UCI: %s\n' "$invalid_host" >&2
		exit 1
	fi
done

TEST_CUSTOM_MODE=0
write_input 2001:db8::1 2001:db8::1
: >"$tmp/uci.log"
run_manager client-input
grep -Fq 'set ikev2-manager.client.remote_address=2001:db8::1' "$tmp/uci.log"

cat >"$tmp/profile.in" <<'EOF'
connections {
	proxy-out {
		version = 2
	}
}
EOF
: >"$tmp/uci.log"
run_manager _action-run profile-test advanced-set outbound "$tmp/profile.in"
[ ! -e "$tmp/profile.in" ]
cmp -s "$tmp/root/etc/ikev2-manager/outbound.custom.conf" \
	"$tmp/root/etc/swanctl/conf.d/20-proxy-out.conf"
grep -q '^state=ok$' "$tmp/actions/profile-test.status"
grep -Fq 'set ikev2-manager.client.custom_config=1' "$tmp/uci.log"

cat >"$tmp/profile.in" <<'EOF'
connections {
	wrong-name {
		version = 2
	}
}
EOF
run_manager _action-run profile-invalid advanced-set outbound "$tmp/profile.in"
[ ! -e "$tmp/profile.in" ]
grep -q '^state=error$' "$tmp/actions/profile-invalid.status"

client_state="$(run_manager client-get)"
printf '%s\n' "$client_state" | grep -Fxq 'interface_present=0'
printf '%s\n' "$client_state" | grep -Fxq 'interface_bytes_in=0'
printf '%s\n' "$client_state" | grep -Fxq 'interface_bytes_out=0'

mkdir -p "$tmp/root/sys/class/net/ipsec-out/statistics"
printf '%s\n' 123456 >"$tmp/root/sys/class/net/ipsec-out/statistics/rx_bytes"
printf '%s\n' 654321 >"$tmp/root/sys/class/net/ipsec-out/statistics/tx_bytes"
client_state="$(run_manager client-get)"
printf '%s\n' "$client_state" | grep -Fxq 'interface_present=1'
printf '%s\n' "$client_state" | grep -Fxq 'interface_bytes_in=123456'
printf '%s\n' "$client_state" | grep -Fxq 'interface_bytes_out=654321'

grep -Fq "var trafficCard = liveCard(_('Current session'));" \
	"$root/luci-ikev2-manager/client.js"
grep -Fq "var accumulatedTrafficCard = liveCard(_('Total tunnel traffic'));" \
	"$root/luci-ikev2-manager/client.js"
grep -Fq "_('Counter age: %s').format(common.formatDuration(child['install-time']))" \
	"$root/luci-ikev2-manager/client.js"

for spec in \
	'google|https://dns.google/dns-query|8.8.8.8:53 8.8.4.4:53' \
	'quad9|https://dns.quad9.net/dns-query|9.9.9.9:53 149.112.112.112:53' \
	'opendns|https://doh.opendns.com/dns-query|208.67.222.222:53 208.67.220.220:53'; do
	p="${spec%%|*}"; rest="${spec#*|}"
	u="${rest%%|*}"; b="${rest#*|}"
	printf 'save\n1\nvpn.example.test\nvpn.example.test\noffice-user\n30\n1400\noffice-password\n15\n%s\n%s\n%s\n' \
		"$p" "$u" "$b" >"$tmp/client.in"
	run_manager client-input >"$tmp/dns-preset.out"
	grep -Fq "ikev2-manager.client.tunnel_dns_provider=$p" "$tmp/uci.log"
	grep -Fq "ikev2-manager.client.tunnel_dns_upstream=$u" "$tmp/uci.log"
	grep -Fq "ikev2-manager.client.tunnel_dns_bootstrap=$b" "$tmp/uci.log"
done
printf 'save\n1\nvpn.example.test\nvpn.example.test\noffice-user\n30\n1400\noffice-password\n15\ngoogle\nhttps://cloudflare-dns.com/dns-query\n1.1.1.1:53 1.0.0.1:53\n' \
	>"$tmp/client.in"
if run_manager client-input >/dev/null 2>&1; then
	printf '%s\n' 'expected mismatched Tunnel DNS preset to fail' >&2
	exit 1
fi

# Pubkey auth with blank username must succeed and omit an empty `id =` line.
printf 'save\n1\nvpn.example.test\nvpn.example.test\n\n30\n1400\n\n15\ncloudflare\nhttps://cloudflare-dns.com/dns-query\n1.1.1.1:53 1.0.0.1:53\npubkey\n%s\n%s\n%s\nde.windscribe.com nl.windscribe.com\n1\n' \
	"$tmp/new.crt" "$tmp/new.key" "$tmp/old.crt" >"$tmp/client.in"
: >"$tmp/uci.log"
run_manager client-input
grep -Fq "ikev2-manager.client.server_ca=$tmp/old.crt" "$tmp/uci.log"
grep -Fq 'ikev2-manager.client.backup_servers=de.windscribe.com nl.windscribe.com' "$tmp/uci.log"
grep -Fq 'ikev2-manager.client.auto_recover=1' "$tmp/uci.log"

# Favorites persistence validates hostnames and allows clearing via `none`.
: >"$tmp/uci.log"
run_manager client-favorites 'de.windscribe.com,nl.windscribe.com' |
	grep -Fxq 'favorite_servers=de.windscribe.com nl.windscribe.com'
grep -Fq 'ikev2-manager.client.favorite_servers=de.windscribe.com nl.windscribe.com' "$tmp/uci.log"
run_manager client-favorites none | grep -Fxq 'favorite_servers='

# Route checker respects private IP, Iran direct, policy domain, and default WAN.
printf 'example.ir\n' >"$tmp/root/etc/ikev2-manager/iran-domains.txt"
printf '5.160.0.0/16\n' >"$tmp/root/etc/ikev2-manager/iran-cidrs.txt"
printf 'openai.com\n' >"$tmp/root/etc/pbr-ikev2-domains.txt"
run_manager route-check 192.168.1.10 | grep -Fxq 'action=local'
run_manager route-check api.openai.com | grep -Fxq 'action=vpn'
run_manager route-check api.openai.com | grep -Fxq 'match=openai.com'
run_manager route-check unblocked.example | grep -Fxq 'action=wan'

# Sanitized logs must redact secrets, passwords, base64 0s-strings, and private keys.
mkdir -p "$tmp/root/tmp"
pem_marker='BEGIN ''PRIVATE KEY'
cat >"$tmp/root/tmp/ikev2-manager-action.log" <<LOG
secret = SuperSecret123
password=MyPassword99
token 0sYWJjZGVmZ2hpamtsbW5vcA==
Authorization: Bearer secret-jwt-token
-----${pem_marker}-----
LOG
redacted="$(run_manager logs)"
for leaked in SuperSecret123 MyPassword99 YWJjZGVmZ2hpamtsbW5vcA secret-jwt-token "$pem_marker"; do
	if printf '%s\n' "$redacted" | grep -Fq "$leaked"; then
		printf 'log redaction leaked sensitive string: %s\n' "$leaked" >&2
		exit 1
	fi
done

# Health status written as a single space-separated line by ikev2-health must be
# parsed accurately by client-get, widget-status, and self-test.
mkdir -p "$tmp/root/var/run"
printf 'state=degraded updated=1700000000 probe_failures=2 routing_policy=ok exit_ip=198.51.100.42 exit_loc=DE\n' \
	>"$tmp/root/var/run/ikev2-health.status"
for cmd in client-get self-test; do
	out="$(run_manager "$cmd")"
	printf '%s\n' "$out" | grep -Fxq 'health=degraded'
	printf '%s\n' "$out" | grep -Fxq 'probe_failures=2'
	printf '%s\n' "$out" | grep -Fxq 'exit_ip=198.51.100.42'
	printf '%s\n' "$out" | grep -Fxq 'exit_loc=DE'
done
wout="$(run_manager widget-status)"
printf '%s\n' "$wout" | grep -Fxq 'health=degraded'
printf '%s\n' "$wout" | grep -Fxq 'exit_ip=198.51.100.42'
printf '%s\n' "$wout" | grep -Fxq 'exit_loc=DE'

# client-get and self-test must report live Standard-mode tunnel DNS path,
# peer bootstrap hostnames, and WAN DNS sync (both in-sync and drift).
mkdir -p "$tmp/root/tmp/resolv.conf.d"
printf 'nameserver 192.168.1.1\n' >"$tmp/root/tmp/resolv.conf.d/resolv.conf.auto"
cg="$(TEST_TUNNEL_RESOLVE=1 TEST_IRAN_DIRECT=1 \
	TEST_DNSMASQ_SERVER='1.1.1.1@ipsec-out 1.0.0.1@ipsec-out /vpn.example.test/192.168.1.1 /ir/192.168.1.1' \
	run_manager client-get)"
printf '%s\n' "$cg" | grep -Fxq 'domains_engine=nftset'
printf '%s\n' "$cg" | grep -Fxq 'tunnel_dns_mode=standard'
printf '%s\n' "$cg" | grep -Fxq 'tunnel_dns_effective=1.1.1.1@ipsec-out 1.0.0.1@ipsec-out'
printf '%s\n' "$cg" | grep -Fxq 'tunnel_dns_peer_bootstrap=vpn.example.test'
st_ok="$(TEST_TUNNEL_RESOLVE=1 TEST_IRAN_DIRECT=1 \
	TEST_DNSMASQ_SERVER='1.1.1.1@ipsec-out 1.0.0.1@ipsec-out /vpn.example.test/192.168.1.1 /ir/192.168.1.1' \
	run_manager self-test)"
printf '%s\n' "$st_ok" | grep -Fxq 'router_dns_tunnel=skipped'
printf '%s\n' "$st_ok" | grep -Fxq 'peer_bootstrap_dns=skipped'
printf '%s\n' "$st_ok" | grep -Fxq 'wan_dns_sync=ok'
printf 'nameserver 192.168.99.1\n' >"$tmp/root/tmp/resolv.conf.d/resolv.conf.auto"
st_drift="$(TEST_TUNNEL_RESOLVE=1 TEST_IRAN_DIRECT=1 \
	TEST_DNSMASQ_SERVER='1.1.1.1@ipsec-out 1.0.0.1@ipsec-out /vpn.example.test/192.168.1.1 /ir/192.168.1.1' \
	run_manager self-test)"
printf '%s\n' "$st_drift" | grep -Fxq 'wan_dns_sync=drift'

# dnsmasq groups names before the final upstream. The active peer must probe
# through the configured upstream even when it is not first in the group.
cat >"$tmp/bin/nslookup" <<'EOF'
#!/bin/sh
[ "$1" = vpn.example.test ] && [ "$2" = "${TEST_EXPECT_DNS:-192.168.1.1}" ] || exit 1
printf 'Server: %s\nName: %s\nAddress: 192.0.2.11\n' "$2" "$1"
EOF
chmod 755 "$tmp/bin/nslookup"
printf 'nameserver 192.168.1.1\nnameserver 192.168.1.2\n' >"$tmp/root/tmp/resolv.conf.d/resolv.conf.auto"
for group in /vpn.example.test/not-vpn.example.test /not-vpn.example.test/vpn.example.test; do
	st_group="$(PATH="$tmp/bin:$PATH" IKEV2_TEST_SELF_TEST_DNS=1 \
		TEST_TUNNEL_RESOLVE=1 TEST_IRAN_DIRECT=1 TEST_BACKUP_SERVERS=not-vpn.example.test \
		TEST_DNSMASQ_SERVER="1.1.1.1@ipsec-out $group/192.168.1.1 $group/192.168.1.2 /ir/192.168.1.1 /ir/192.168.1.2" \
		run_manager self-test)"
	printf '%s\n' "$st_group" | grep -Fxq 'peer_bootstrap_dns=ok'
	printf '%s\n' "$st_group" | grep -Fxq 'wan_dns_sync=ok'
done
st_missing="$(TEST_TUNNEL_RESOLVE=1 TEST_BACKUP_SERVERS=not-vpn.example.test \
	TEST_DNSMASQ_SERVER="$group/192.168.1.1 /vpn.example.test/192.168.1.2" run_manager self-test)"
printf '%s\n' "$st_missing" | grep -Fxq 'wan_dns_sync=drift'
st_managed="$(PATH="$tmp/bin:$PATH" IKEV2_TEST_SELF_TEST_DNS=1 TEST_EXPECT_DNS=127.0.0.1 \
	TEST_TUNNEL_RESOLVE=1 TEST_DNS_MANAGED=1 TEST_BACKUP_SERVERS=not-vpn.example.test \
	TEST_DNSMASQ_SERVER="$group/127.0.0.1#5453" run_manager self-test)"
printf '%s\n' "$st_managed" | grep -Fxq 'peer_bootstrap_dns=ok'
printf '%s\n' "$st_managed" | grep -Fxq 'wan_dns_sync=ok'

cat >"$tmp/bin/nft" <<'EOF'
#!/bin/sh
case "$*" in
	'list chain inet ikev2_device_policy dns_prerouting')
		printf '%s\n' 'counter packets 7 bytes 210 redirect to :53 comment "ikev2-device:dns-enforce"' \
			'counter packets 4 bytes 160 redirect to :53 comment "ikev2-device:dns-enforce-ipv6"' ;;
	'list chain inet ikev2_device_policy dot_forward')
		printf '%s\n' 'tcp dport 853 counter packets 2 bytes 120 reject with tcp reset comment "ikev2-device:dot-block"' \
			'udp dport 853 counter packets 3 bytes 110 reject comment "ikev2-device:dot-block-ipv6"' ;;
	'list chain inet ikev2_device_policy dot_fakeip_input')
		printf '%s\n' 'tcp dport 853 counter packets 3 bytes 90 reject with tcp reset comment "ikev2-device:dot-block"' ;;
	*) exit 1 ;;
esac
EOF
printf '%s\n' '#!/bin/sh' 'exit 0' >"$tmp/bin/lsmod"
chmod 755 "$tmp/bin/nft" "$tmp/bin/lsmod"
overview="$(PATH="$tmp/bin:$PATH" TEST_OVERVIEW=1 TEST_BLOCK_DOH_HOSTS=1 run_manager overview)"
for field in dns_hijack=active dns_hijack_packets=11 dot_block=active dot_block_packets=8 \
	doh_block=configured doh_block_packets=0 block_doh_hosts=1 filter_aaaa=1 ipv4_only=1; do
	printf '%s\n' "$overview" | grep -Fxq "$field"
done
overview_no_doh="$(PATH="$tmp/bin:$PATH" TEST_OVERVIEW=1 TEST_BLOCK_DOH=0 TEST_BLOCK_DOH_HOSTS=1 run_manager overview)"
for field in doh_block=missing doh_block_packets=0 block_doh_hosts=0; do
	printf '%s\n' "$overview_no_doh" | grep -Fxq "$field"
done

printf 'client transaction tests OK\n'
