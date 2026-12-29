#!/bin/sh
# SPDX-License-Identifier: MIT
# Copyright (c) 2026 Nikitid

set -u

config='ikev2-manager'
nft_bin="${IKEV2_NFT:-/usr/sbin/nft}"
table="${IKEV2_DEVICE_TABLE:-ikev2_device_policy}"
signature_file="${IKEV2_DEVICE_SIGNATURE:-/var/run/ikev2-device-routing.signature}"
runtime_lib_dir="${IKEV2_RUNTIME_LIB_DIR:-/usr/libexec/ikev2-manager.d}"

. "$runtime_lib_dir/devices.sh"

runtime_exists() {
	"$nft_bin" list table inet "$table" >/dev/null 2>&1
}

runtime_owned() {
	"$nft_bin" list table inet "$table" 2>/dev/null |
		grep -Fq 'chain ikev2_manager_owned'
}

stop_runtime() {
	if runtime_exists; then
		runtime_owned || {
			printf "nft table '%s' is not owned by IKEv2 Manager\n" "$table" >&2
			return 1
		}
		"$nft_bin" delete table inet "$table" >/dev/null 2>&1 || return 1
	fi
	rm -f "$signature_file"
}

pbr_mark_rule() {
	lookup="$1"
	ip -4 rule show 2>/dev/null |
		awk -v table="$lookup" '
			$0 ~ ("lookup " table "([[:space:]]|$)") {
				for (i = 1; i <= NF; i++)
					if ($i == "fwmark") { print $(i + 1); exit }
			}
		'
}

mark_values() {
	rule="$1"
	case "$rule" in
		0x[0-9A-Fa-f]*/0x[0-9A-Fa-f]*) ;;
		*) return 1 ;;
	esac
	mark="${rule%%/*}"
	mask="${rule#*/}"
	mark_value=$((mark))
	mask_value=$((mask))
	clear_value=$((0xffffffff ^ mask_value))
	printf '%s %s\n' "$(printf '0x%08x' "$clear_value")" \
		"$(printf '0x%08x' "$mark_value")"
}

collect_sources() {
	full="$1"
	excluded="$2"
	dpi="$3"
	dns="$4"
	device_addresses fullroute >"$full" || return 1
	device_addresses exclude >"$excluded" || return 1
	device_flag_addresses dpi_passthrough >"$dpi" || return 1
	device_flag_addresses dns_passthrough >"$dns" || return 1
}

valid_ifname() {
	[ -n "${1:-}" ] && printf '%s\n' "$1" | grep -Eq '^[A-Za-z0-9_.:@-]+$'
}

normalized_address() {
	local value="$1" calculated network prefix
	case "$value" in
		*/*)
			calculated="$(ipcalc.sh "$value" 2>/dev/null)" || return 1
			network="$(printf '%s\n' "$calculated" | sed -n 's/^NETWORK=//p' | head -n1)"
			prefix="$(printf '%s\n' "$calculated" | sed -n 's/^PREFIX=//p' | head -n1)"
			[ -n "$network" ] && [ -n "$prefix" ] || return 1
			[ "$prefix" = 32 ] && printf '%s\n' "$network" ||
				printf '%s/%s\n' "$network" "$prefix"
			;;
		*) printf '%s\n' "$value" ;;
	esac
}

network_device() {
	local interface="$1" device
	device="$(ubus call "network.interface.$interface" status 2>/dev/null |
		jsonfilter -e '@.l3_device' 2>/dev/null || true)"
	[ -n "$device" ] ||
		device="$(ubus call "network.interface.$interface" status 2>/dev/null |
			jsonfilter -e '@.device' 2>/dev/null || true)"
	[ -n "$device" ] ||
		device="$(uci -q get "network.$interface.device" 2>/dev/null || true)"
	valid_ifname "$device" && printf '%s\n' "$device"
}

global_vpn_enabled() {
	[ "$(uci -q get "$config.domains.routing_mode" 2>/dev/null || echo split)" = global ] &&
		[ "$(uci -q get "$config.domains.paused" 2>/dev/null || echo 0)" != 1 ]
}

collect_policy_ifaces() {
	local sources="$1" dns_enforce block_dot block_doh global_vpn interface device
	: >"$sources"
	dns_enforce="$(uci -q get "$config.globals.dns_enforce" 2>/dev/null || echo 0)"
	block_dot="$(uci -q get "$config.globals.block_dot" 2>/dev/null || echo 0)"
	block_doh="$(uci -q get "$config.globals.block_doh" 2>/dev/null || echo 0)"
	global_vpn=0
	global_vpn_enabled && global_vpn=1
	[ "$dns_enforce" = 1 ] || [ "$block_dot" = 1 ] || [ "$block_doh" = 1 ] || [ "$global_vpn" = 1 ] || return 0
	for interface in $(uci -q get "$config.globals.source_interface" 2>/dev/null || true); do
		device="$(network_device "$interface" || true)"
		[ -n "$device" ] || {
			printf "Protected network '%s' has no usable device\n" "$interface" >&2
			return 1
		}
		printf '%s\n' "$device" >>"$sources"
	done
	sort -u "$sources" >"${sources}.sorted" || return 1
	mv "${sources}.sorted" "$sources" || return 1
	[ -s "$sources" ] || {
		printf '%s\n' 'Routing policy has no protected network devices' >&2
		return 1
	}
}

runtime_matches() {
	full="$1"
	excluded="$2"
	dpi="$3"
	listing="$4"
	ike_clear="$5"
	ike_mark="$6"
	wan_clear="$7"
	wan_mark="$8"
	dpi_mark="$9"
	dpi_backend="${10}"
	"$nft_bin" list chain inet "$table" prerouting >"$listing" 2>/dev/null || return 1
	expected=0
	if [ -s "$dpi" ] && [ "$dpi_backend" = zapret2 ]; then
		# nftables lists "!= 0" back as "!= 0x00000000", the same canonicalisation
		# the mark comparisons below already allow for. Matching only the written
		# form made this rule impossible to verify, so the runtime reported itself
		# missing while it was in fact installed and working.
		restore_prefix="ct original ip saddr @dpi_bypass_ipv4 ct mark & $dpi_mark != "
		restore_suffix=" meta mark set meta mark | $dpi_mark"
		grep -F 'comment "ikev2-device:dpi-restore"' "$listing" >"${listing}.restore" ||
			return 1
		grep -Fq "${restore_prefix}0${restore_suffix}" "${listing}.restore" ||
			grep -Fq "${restore_prefix}0x00000000${restore_suffix}" "${listing}.restore" ||
			return 1
		"$nft_bin" list set inet "$table" dpi_bypass_ipv4 >"${listing}.dpi" 2>/dev/null || return 1
		while IFS= read -r address; do
			[ -n "$address" ] || continue
			address="$(normalized_address "$address")" || return 1
			pattern="$(printf '%s' "$address" | sed 's/[.]/\\./g')"
			grep -Eq "(^|[,{[:space:]])${pattern}([,}[:space:]]|$)" \
				"${listing}.dpi" || return 1
		done <"$dpi"
		expected=$((expected + 1))
	fi
	for spec in "fullroute:$full" "exclude:$excluded" "dpi:$dpi"; do
		kind="${spec%%:*}"
		file="${spec#*:}"
		while IFS= read -r address; do
			[ -n "$address" ] || continue
			line="$(grep -F "comment \"ikev2-device:$kind:$address\"" "$listing" || true)"
			[ -n "$line" ] || return 1
			case "$kind" in
				fullroute)
					expected_mark="meta mark & $ike_clear | $ike_mark"
					canonical_clear="$(printf '0x%08x' "$((ike_clear | ike_mark))")"
					canonical_mark="meta mark & $canonical_clear | $ike_mark"
					;;
				exclude)
					expected_mark="meta mark & $wan_clear | $wan_mark"
					canonical_clear="$(printf '0x%08x' "$((wan_clear | wan_mark))")"
					canonical_mark="meta mark & $canonical_clear | $wan_mark"
					;;
				dpi)
				expected_mark="meta mark | $dpi_mark"
				[ "$dpi_backend" != zapret2 ] ||
					printf '%s\n' "$line" | grep -Fq "ct mark set ct mark | $dpi_mark" || return 1
				;;
			esac
			if [ "$kind" = dpi ]; then
				printf '%s\n' "$line" | grep -Fq "$expected_mark" || return 1
			else
				printf '%s\n' "$line" | grep -Fq "$expected_mark" ||
					printf '%s\n' "$line" | grep -Fq "$canonical_mark" || return 1
			fi
			expected=$((expected + 1))
		done <"$file"
	done
	if global_vpn_enabled; then
		line="$(grep -F 'comment "ikev2-device:global-vpn"' "$listing" || true)"
		[ -n "$line" ] || return 1
		expected_mark="meta mark & $ike_clear | $ike_mark"
		canonical_clear="$(printf '0x%08x' "$((ike_clear | ike_mark))")"
		canonical_mark="meta mark & $canonical_clear | $ike_mark"
		printf '%s\n' "$line" | grep -Fq "$expected_mark" ||
			printf '%s\n' "$line" | grep -Fq "$canonical_mark" || return 1
		expected=$((expected + 1))
	fi
	actual="$(grep -c 'comment "ikev2-device:' "$listing" 2>/dev/null || true)"
	[ "$actual" -eq "$expected" ]
}

policy_runtime_matches() {
	local dns="$1" sources="$2" work="$3"
	local dns_enforce block_dot block_doh spec name file value pattern
	dns_enforce="$(uci -q get "$config.globals.dns_enforce" 2>/dev/null || echo 0)"
	block_dot="$(uci -q get "$config.globals.block_dot" 2>/dev/null || echo 0)"
	block_doh="$(uci -q get "$config.globals.block_doh" 2>/dev/null || echo 0)"
	if fakeip_policy_enabled; then
		"$nft_bin" list chain inet "$table" fakeip_policy >"$work/fakeip-chain" 2>/dev/null || return 1
		for port in 1603 1604; do
			for proto in tcp udp; do
				grep -Eq "meta l4proto $proto .*tproxy ip to 127.0.0.1:$port" "$work/fakeip-chain" || return 1
			done
		done
		"$nft_bin" list chain inet "$table" prerouting 2>/dev/null |
			grep -q 'jump fakeip_policy' || return 1
	else
		! "$nft_bin" list chain inet "$table" fakeip_policy >/dev/null 2>&1 || return 1
	fi
	for spec in "dns_bypass_ipv4:$dns" "source_ifaces:$sources"; do
		name="${spec%%:*}"
		file="${spec#*:}"
		"$nft_bin" list set inet "$table" "$name" >"$work/set-$name" 2>/dev/null || return 1
		while IFS= read -r value; do
			[ -n "$value" ] || continue
			if [ "$name" = dns_bypass_ipv4 ]; then
				value="$(normalized_address "$value")" || return 1
				pattern="$(printf '%s' "$value" | sed 's/[.]/\\./g')"
				grep -Eq "(^|[,{[:space:]])${pattern}([,}[:space:]]|$)" \
					"$work/set-$name" || return 1
			else
				grep -Fq "\"$value\"" "$work/set-$name" || return 1
			fi
		done <"$file"
	done
	if [ "$dns_enforce" = 1 ]; then
		"$nft_bin" list set inet "$table" dns_malformed_ipv4 \
			>"$work/set-dns_malformed_ipv4" 2>/dev/null || return 1
		grep -Fq 'flags dynamic,timeout' "$work/set-dns_malformed_ipv4" || return 1
		"$nft_bin" list chain inet "$table" dns_guard >"$work/dns-guard" 2>/dev/null || return 1
		grep -Fq 'comment "ikev2-device:dns-malformed-source"' "$work/dns-guard" || return 1
		grep -Fq 'comment "ikev2-device:dns-malformed"' "$work/dns-guard" || return 1
		grep -Fq 'comment "ikev2-device:dns-malformed-ipv6"' "$work/dns-guard" || return 1
		"$nft_bin" list chain inet "$table" dns_prerouting >"$work/dns-chain" 2>/dev/null || return 1
		grep -Fq 'comment "ikev2-device:dns-enforce"' "$work/dns-chain" || return 1
		grep -Fq 'comment "ikev2-device:dns-enforce-ipv6"' "$work/dns-chain" || return 1
	else
		! "$nft_bin" list chain inet "$table" dns_guard >/dev/null 2>&1 || return 1
		! "$nft_bin" list chain inet "$table" dns_prerouting >/dev/null 2>&1 || return 1
	fi
	if [ "$block_dot" = 1 ]; then
		"$nft_bin" list chain inet "$table" dot_forward >"$work/dot-chain" 2>/dev/null || return 1
		grep -Fq 'comment "ikev2-device:dot-block"' "$work/dot-chain" || return 1
		grep -Fq 'comment "ikev2-device:dot-block-ipv6"' "$work/dot-chain" || return 1
		grep -Fq 'reject with tcp reset' "$work/dot-chain" || return 1
		! grep -Fq 'oifname' "$work/dot-chain" || return 1
		"$nft_bin" list chain inet "$table" dot_fakeip_input >"$work/dot-fakeip" 2>/dev/null || return 1
		grep -Fq 'comment "ikev2-device:dot-block"' "$work/dot-fakeip" || return 1
		grep -Fq 'reject with tcp reset' "$work/dot-fakeip" || return 1
	else
		! "$nft_bin" list chain inet "$table" dot_forward >/dev/null 2>&1 || return 1
		! "$nft_bin" list chain inet "$table" dot_fakeip_input >/dev/null 2>&1 || return 1
	fi
	if [ "$block_doh" = 1 ]; then
		"$nft_bin" list set inet "$table" doh_servers_ipv4 >/dev/null 2>&1 || return 1
		"$nft_bin" list chain inet "$table" doh_forward >"$work/doh-chain" 2>/dev/null || return 1
		"$nft_bin" list set inet "$table" doh_servers_ipv6 >/dev/null 2>&1 || return 1
		grep -Fq 'comment "ikev2-device:doh-block"' "$work/doh-chain" || return 1
		grep -Fq 'comment "ikev2-device:doh-block-ipv6"' "$work/doh-chain" || return 1
		grep -Fq 'reject with tcp reset' "$work/doh-chain" || return 1
		! grep -Fq 'oifname' "$work/doh-chain" || return 1
	else
		! "$nft_bin" list chain inet "$table" doh_forward >/dev/null 2>&1 || return 1
	fi
}

valid_desync_mark() {
	value="$1"
	printf '%s\n' "$value" | grep -Eq '^0x[0-9A-Fa-f]{1,8}$' || return 1
	[ "$((value))" -ne 0 ]
}

zapret_desync_config() {
	value="$(uci -q get zapret2.main.desync_mark 2>/dev/null || true)"
	if [ "$(uci -q get zapret2.main.enabled 2>/dev/null || echo 0)" = 1 ] &&
	   valid_desync_mark "$value"; then
		printf 'zapret2 %s\n' "$(printf '%s' "$value" | tr 'A-F' 'a-f')"
		return 0
	fi
	value="$(uci -q get zapret.config.DESYNC_MARK 2>/dev/null || true)"
	valid_desync_mark "$value" || return 1
	printf 'zapret1 %s\n' "$(printf '%s' "$value" | tr 'A-F' 'a-f')"
}

set_elements() {
	file="$1"
	[ -s "$file" ] || return 0
	awk 'BEGIN { first=1 } NF { if (!first) printf ", "; printf "%s", $0; first=0 }' "$file"
}

write_set() {
	name="$1"
	file="$2"
	printf '  set %s {\n    type ipv4_addr\n    flags interval\n' "$name"
	if [ -s "$file" ]; then
		printf '    elements = { '
		set_elements "$file"
		printf ' }\n'
	fi
	printf '  }\n\n'
}

ifname_elements() {
	file="$1"
	[ -s "$file" ] || return 0
	awk 'BEGIN { first=1 } NF { if (!first) printf ", "; printf "\"%s\"", $0; first=0 }' "$file"
}

write_ifname_set() {
	name="$1"
	file="$2"
	printf '  set %s {\n    type ifname\n' "$name"
	if [ -s "$file" ]; then
		printf '    elements = { '
		ifname_elements "$file"
		printf ' }\n'
	fi
	printf '  }\n\n'
}

write_dpi_rules() {
	file="$1"
	mark="$2"
	backend="$3"
	if [ "$backend" = zapret2 ]; then
		printf '    ct original ip saddr @dpi_bypass_ipv4 ct mark & %s != 0 meta mark set meta mark | %s counter comment "ikev2-device:dpi-restore"\n' \
			"$mark" "$mark"
	fi
	while IFS= read -r address; do
		[ -n "$address" ] || continue
		if [ "$backend" = zapret2 ]; then
			printf '    ip saddr %s ct mark set ct mark | %s meta mark set meta mark | %s counter comment "ikev2-device:dpi:%s"\n' \
				"$address" "$mark" "$mark" "$address"
		else
			printf '    ip saddr %s meta mark set meta mark | %s counter comment "ikev2-device:dpi:%s"\n' \
				"$address" "$mark" "$address"
		fi
	done <"$file"
}

write_route_rules() {
	file="$1"
	kind="$2"
	clear="$3"
	mark="$4"
	while IFS= read -r address; do
		[ -n "$address" ] || continue
		printf '    ip saddr %s meta mark set meta mark & %s | %s counter accept comment "ikev2-device:%s:%s"\n' \
			"$address" "$clear" "$mark" "$kind" "$address"
	done <"$file"
}

fakeip_policy_enabled() {
	[ "$(uci -q get "$config.domains.engine" 2>/dev/null || true)" = fakeip ] &&
		[ "$(uci -q get "$config.domains.paused" 2>/dev/null || echo 0)" != 1 ]
}

write_fakeip_rules() {
	local kind mark port proto
	printf '  chain fakeip_policy {\n'
	for kind in exclude full_route; do
		case "$kind" in
			exclude) mark=0x00400001; port=1603 ;;
			# The existing router inbound always selects the tunnel, independent
			# of covered source subnets. Full-route devices need that same path.
			full_route) mark=0x00400002; port=1604 ;;
		esac
		for proto in tcp udp; do
			printf '    iifname @source_ifaces ip saddr @%s_ipv4 ip daddr 198.18.0.0/15 meta l4proto %s meta mark set %s tproxy ip to 127.0.0.1:%s counter accept\n' \
				"$kind" "$proto" "$mark" "$port"
		done
	done
	if global_vpn_enabled; then
		for proto in tcp udp; do
			printf '    iifname @source_ifaces ip saddr != @exclude_ipv4 ip daddr 198.18.0.0/15 meta l4proto %s meta mark set 0x00400002 tproxy ip to 127.0.0.1:1604 counter accept\n' \
				"$proto"
		done
	fi
	printf '  }\n\n'
}

wan_pbr_mark_values() {
	local iface rule
	iface="$(uci -q get "$config.globals.wan_interface" 2>/dev/null || echo wan)"
	case "$iface" in '' | *[!A-Za-z0-9_]*) iface=wan ;; esac
	rule="$(pbr_mark_rule "pbr_${iface}")"
	[ -n "$rule" ] || rule="$(pbr_mark_rule pbr_wan)"
	mark_values "$rule"
}

write_dns_policy_chains() {
	local dns_enforce="$1" block_dot="$2" block_doh="$3"
	if [ "$dns_enforce" = 1 ]; then
		cat <<'EOF'
  set dns_malformed_ipv4 {
    type ipv4_addr
    flags dynamic,timeout
    timeout 1h
    size 256
    counter
  }

  chain dns_guard {
    type filter hook prerouting priority -103; policy accept;
    iifname @source_ifaces ip saddr != @dns_bypass_ipv4 udp dport 53 udp length < 20 update @dns_malformed_ipv4 { ip saddr timeout 1h } comment "ikev2-device:dns-malformed-source"
    iifname @source_ifaces ip saddr != @dns_bypass_ipv4 udp dport 53 udp length < 20 counter drop comment "ikev2-device:dns-malformed"
    iifname @source_ifaces meta nfproto ipv6 udp dport 53 udp length < 20 counter drop comment "ikev2-device:dns-malformed-ipv6"
  }

  chain dns_prerouting {
    type nat hook prerouting priority -102; policy accept;
    iifname @source_ifaces ip saddr != @dns_bypass_ipv4 meta l4proto { tcp, udp } th dport 53 counter redirect to :53 comment "ikev2-device:dns-enforce"
    iifname @source_ifaces meta nfproto ipv6 meta l4proto { tcp, udp } th dport 53 counter redirect to :53 comment "ikev2-device:dns-enforce-ipv6"
  }

EOF
	fi
	if [ "$block_dot" = 1 ]; then
		cat <<'EOF'
  chain dot_forward {
    type filter hook forward priority -2; policy accept;
    iifname @source_ifaces ip saddr != @dns_bypass_ipv4 tcp dport 853 counter reject with tcp reset comment "ikev2-device:dot-block"
    iifname @source_ifaces ip saddr != @dns_bypass_ipv4 udp dport 853 counter reject comment "ikev2-device:dot-block"
    iifname @source_ifaces meta nfproto ipv6 tcp dport 853 counter reject with tcp reset comment "ikev2-device:dot-block-ipv6"
    iifname @source_ifaces meta nfproto ipv6 udp dport 853 counter reject comment "ikev2-device:dot-block-ipv6"
  }

  # FakeIP TProxy delivers synthetic destinations to local input.
  chain dot_fakeip_input {
    type filter hook input priority -2; policy accept;
    iifname @source_ifaces ip saddr != @dns_bypass_ipv4 ip daddr 198.18.0.0/15 tcp dport 853 counter reject with tcp reset comment "ikev2-device:dot-block"
    iifname @source_ifaces ip saddr != @dns_bypass_ipv4 ip daddr 198.18.0.0/15 udp dport 853 counter reject comment "ikev2-device:dot-block"
  }

EOF
	fi
	if [ "$block_doh" = 1 ]; then
		cat <<'EOF'
  set doh_servers_ipv4 {
    type ipv4_addr
    elements = {
      1.1.1.1, 1.0.0.1, 1.1.1.2, 1.0.0.2, 1.1.1.3, 1.0.0.3,
      104.16.248.249, 104.16.249.249, 172.64.41.4, 162.159.61.4,
      8.8.8.8, 8.8.4.4,
      9.9.9.9, 149.112.112.112, 9.9.9.10, 149.112.112.10, 9.9.9.11, 149.112.112.11,
      94.140.14.14, 94.140.15.15, 94.140.14.15, 94.140.15.16, 94.140.14.140, 94.140.14.141,
      208.67.222.222, 208.67.220.220,
      76.76.2.0, 76.76.10.0, 45.90.28.0, 45.90.30.0,
      194.242.2.2, 194.242.2.3, 194.242.2.4,
      185.228.168.9, 185.228.169.9, 185.228.168.168, 185.228.169.168,
      77.88.8.8, 77.88.8.1
    }
  }

  set doh_servers_ipv6 {
    type ipv6_addr
    elements = {
      2606:4700:4700::1111, 2606:4700:4700::1001,
      2606:4700:4700::1112, 2606:4700:4700::1002, 2606:4700:4700::1113, 2606:4700:4700::1003,
      2606:4700::6810:f8f9, 2606:4700::6810:f9f9, 2803:f800:53::4, 2a06:98c1:52::4,
      2001:4860:4860::8888, 2001:4860:4860::8844,
      2620:fe::fe, 2620:fe::9, 2620:fe::10, 2620:fe::fe:10, 2620:fe::11, 2620:fe::fe:11,
      2a10:50c0::ad1:ff, 2a10:50c0::ad2:ff, 2a10:50c0::bad1:ff, 2a10:50c0::bad2:ff,
      2620:119:35::35, 2620:119:53::53, 2606:1a40::, 2606:1a40:1::,
      2a07:a8c0::, 2a07:a8c1::, 2a07:e340::2, 2a07:e340::3, 2a07:e340::4,
      2a0d:2a00:1::2, 2a0d:2a00:2::2
    }
  }

  chain doh_forward {
    type filter hook forward priority -2; policy accept;
    iifname @source_ifaces ip saddr != @dns_bypass_ipv4 ip daddr @doh_servers_ipv4 tcp dport 443 counter reject with tcp reset comment "ikev2-device:doh-block"
    iifname @source_ifaces ip saddr != @dns_bypass_ipv4 ip daddr @doh_servers_ipv4 udp dport 443 counter reject comment "ikev2-device:doh-block"
    iifname @source_ifaces ip6 daddr @doh_servers_ipv6 tcp dport 443 counter reject with tcp reset comment "ikev2-device:doh-block-ipv6"
    iifname @source_ifaces ip6 daddr @doh_servers_ipv6 udp dport 443 counter reject comment "ikev2-device:doh-block-ipv6"
  }

EOF
	fi
}

early_dns_runtime() {
	local dns_enforce block_dot block_doh work dns sources rules interface device
	[ "$(uci -q get "$config.globals.configured" 2>/dev/null || echo 0)" = 1 ] || return 0
	[ "$(uci -q get "$config.domains.paused" 2>/dev/null || echo 0)" != 1 ] || return 0
	# Skip if the full PBR+device runtime is already loaded and signed.
	if runtime_owned && [ -s "$signature_file" ]; then
		return 0
	fi
	dns_enforce="$(uci -q get "$config.globals.dns_enforce" 2>/dev/null || echo 0)"
	block_dot="$(uci -q get "$config.globals.block_dot" 2>/dev/null || echo 0)"
	block_doh="$(uci -q get "$config.globals.block_doh" 2>/dev/null || echo 0)"
	[ "$dns_enforce" = 1 ] || [ "$block_dot" = 1 ] || [ "$block_doh" = 1 ] || return 0
	if runtime_exists && ! runtime_owned; then
		return 1
	fi
	work="${TMPDIR:-/tmp}/ikev2-device-early.$$"
	mkdir -p "$work" || return 1
	trap 'rm -rf "$work"' EXIT INT TERM
	dns="$work/dns"
	sources="$work/sources"
	: >"$dns"
	: >"$sources"
	device_flag_addresses dns_passthrough >"$dns" 2>/dev/null || : >"$dns"
	for interface in $(uci -q get "$config.globals.source_interface" 2>/dev/null || true); do
		device="$(network_device "$interface" || true)"
		[ -z "$device" ] || printf '%s\n' "$device" >>"$sources"
	done
	if [ -s "$sources" ]; then
		sort -u "$sources" >"${sources}.sorted" && mv "${sources}.sorted" "$sources"
	fi
	if [ ! -s "$sources" ]; then
		rm -rf "$work"
		trap - EXIT INT TERM
		return 0
	fi
	rules="$work/rules.nft"
	{
		runtime_exists && printf 'delete table inet %s\n' "$table"
		printf 'table inet %s {\n' "$table"
		cat <<'EOF'
  chain ikev2_manager_owned {
    comment "IKEv2 Manager device routing"
  }

EOF
		write_set dns_bypass_ipv4 "$dns"
		write_ifname_set source_ifaces "$sources"
		write_dns_policy_chains "$dns_enforce" "$block_dot" "$block_doh"
		printf '}\n'
	} >"$rules"
	"$nft_bin" -c -f "$rules" >/dev/null 2>&1 && "$nft_bin" -f "$rules" >/dev/null 2>&1
	status=$?
	rm -rf "$work"
	trap - EXIT INT TERM
	return "$status"
}

sync_runtime() {
	[ "$(uci -q get "$config.globals.configured" 2>/dev/null || echo 0)" = 1 ] || {
		stop_runtime
		return $?
	}
	ike_values="$(mark_values "$(pbr_mark_rule pbr_ikev2out)")" || {
		printf '%s\n' 'Unable to derive the active IKEv2 PBR mark' >&2
		return 1
	}
	wan_values="$(wan_pbr_mark_values)" || {
		printf '%s\n' 'Unable to derive the active WAN PBR mark' >&2
		return 1
	}
	ike_clear="${ike_values%% *}"
	ike_mark="${ike_values#* }"
	wan_clear="${wan_values%% *}"
	wan_mark="${wan_values#* }"

	work="${TMPDIR:-/tmp}/ikev2-device-routing.$$"
	mkdir -p "$work" || return 1
	trap 'rm -rf "$work"' EXIT INT TERM
	full="$work/full"
	excluded="$work/excluded"
	dpi="$work/dpi"
	dns="$work/dns"
	sources="$work/sources"
	collect_sources "$full" "$excluded" "$dpi" "$dns" || return 1
	collect_policy_ifaces "$sources" || return 1
	dns_enforce="$(uci -q get "$config.globals.dns_enforce" 2>/dev/null || echo 0)"
	block_dot="$(uci -q get "$config.globals.block_dot" 2>/dev/null || echo 0)"
	block_doh="$(uci -q get "$config.globals.block_doh" 2>/dev/null || echo 0)"
	dpi_mark=''
	dpi_backend=''
	if [ -s "$dpi" ]; then
		dpi_config="$(zapret_desync_config)" || {
			printf '%s\n' 'DPI passthrough requires an enabled Zapret2 mark or a valid Zapret1 mark' >&2
			return 1
		}
		dpi_backend="${dpi_config%% *}"
		dpi_mark="${dpi_config#* }"
	fi

	signature="$({
		printf 'fakeip=%s\n' "$(fakeip_policy_enabled && echo 1 || echo 0)"
		printf 'global=%s\n' "$(global_vpn_enabled && echo 1 || echo 0)"
		printf 'ike=%s/%s\nwan=%s/%s\nfull\n' "$ike_clear" "$ike_mark" "$wan_clear" "$wan_mark"
		cat "$full"
		printf 'excluded\n'
		cat "$excluded"
		printf 'dpi=%s/%s\n' "$dpi_backend" "$dpi_mark"
		cat "$dpi"
		printf 'dns=%s\n' "$dns_enforce"
		cat "$dns"
		printf 'dot=%s\ndoh=%s\nsources\n' "$block_dot" "$block_doh"
		cat "$sources"

	} | sha256sum | awk '{ print $1 }')"
	if runtime_owned && [ "$(cat "$signature_file" 2>/dev/null || true)" = "$signature" ] &&
	   runtime_matches "$full" "$excluded" "$dpi" "$work/listing" \
		"$ike_clear" "$ike_mark" "$wan_clear" "$wan_mark" "$dpi_mark" "$dpi_backend" &&
	   policy_runtime_matches "$dns" "$sources" "$work"; then
		rm -rf "$work"
		trap - EXIT INT TERM
		return 0
	fi
	if runtime_exists && ! runtime_owned; then
		printf "nft table '%s' is not owned by IKEv2 Manager\n" "$table" >&2
		return 1
	fi

	rules="$work/rules.nft"
	{
		runtime_exists && printf 'delete table inet %s\n' "$table"
		printf 'table inet %s {\n' "$table"
		cat <<'EOF'
  chain ikev2_manager_owned {
    comment "IKEv2 Manager device routing"
  }

EOF
		write_set full_route_ipv4 "$full"
		write_set exclude_ipv4 "$excluded"
		write_set dpi_bypass_ipv4 "$dpi"
		write_set dns_bypass_ipv4 "$dns"
		write_ifname_set source_ifaces "$sources"
		fakeip_policy_enabled && write_fakeip_rules
		cat <<EOF
  chain prerouting {
    type filter hook prerouting priority -152; policy accept;
EOF
		[ -s "$dpi" ] && write_dpi_rules "$dpi" "$dpi_mark" "$dpi_backend"
		# Preserve packets already marked for the FakeIP proxy.
		printf '    meta mark & 0x00ff0000 == 0x00400000 return\n'
		fakeip_policy_enabled && printf '    jump fakeip_policy\n'
		write_route_rules "$excluded" exclude "$wan_clear" "$wan_mark"
		write_route_rules "$full" fullroute "$ike_clear" "$ike_mark"
		if global_vpn_enabled; then
			printf '    iifname @source_ifaces fib daddr type != { local, broadcast, multicast } ip daddr != { 10.0.0.0/8, 100.64.0.0/10, 127.0.0.0/8, 169.254.0.0/16, 172.16.0.0/12, 192.168.0.0/16, 198.18.0.0/15, 224.0.0.0/4, 240.0.0.0/4 } meta mark set meta mark & %s | %s counter accept comment "ikev2-device:global-vpn"\n' \
				"$ike_clear" "$ike_mark"
		fi
		printf '  }\n\n'
		write_dns_policy_chains "$dns_enforce" "$block_dot" "$block_doh"
		cat <<'EOF'
}
EOF
	} >"$rules"
	"$nft_bin" -c -f "$rules" >"$work/nft-check.log" 2>&1 || {
		printf '%s\n' 'Device-routing nftables validation failed' >&2
		cat "$work/nft-check.log" >&2
		return 1
	}
	"$nft_bin" -f "$rules" >/dev/null 2>&1 || {
		printf '%s\n' 'Unable to install device-routing nftables rules' >&2
		return 1
	}
	# Publish the generation only after reading the kernel's installed program.
	runtime_matches "$full" "$excluded" "$dpi" "$work/listing" "$ike_clear" "$ike_mark" "$wan_clear" "$wan_mark" "$dpi_mark" "$dpi_backend" || return 1
	policy_runtime_matches "$dns" "$sources" "$work" || return 1
	mkdir -p "${signature_file%/*}"
	printf '%s\n' "$signature" >"${signature_file}.new"
	mv "${signature_file}.new" "$signature_file"
	rm -rf "$work"
	trap - EXIT INT TERM
}

check_runtime() {
	[ "$(uci -q get "$config.globals.configured" 2>/dev/null || echo 0)" = 1 ] || {
		! runtime_exists
		return
	}
	runtime_owned || return 1
	work="${TMPDIR:-/tmp}/ikev2-device-check.$$"
	mkdir -p "$work" || return 1
	trap 'rm -rf "$work"' EXIT INT TERM
	collect_sources "$work/full" "$work/excluded" "$work/dpi" "$work/dns" || return 1
	collect_policy_ifaces "$work/sources" || return 1
	ike_values="$(mark_values "$(pbr_mark_rule pbr_ikev2out)")" || return 1
	wan_values="$(wan_pbr_mark_values)" || return 1
	ike_clear="${ike_values%% *}"
	ike_mark="${ike_values#* }"
	wan_clear="${wan_values%% *}"
	wan_mark="${wan_values#* }"
	dpi_mark=''
	dpi_backend=''
	if [ -s "$work/dpi" ]; then
		dpi_config="$(zapret_desync_config)" || return 1
		dpi_backend="${dpi_config%% *}"
		dpi_mark="${dpi_config#* }"
	fi
	runtime_matches "$work/full" "$work/excluded" "$work/dpi" "$work/listing" \
		"$ike_clear" "$ike_mark" "$wan_clear" "$wan_mark" "$dpi_mark" "$dpi_backend" &&
		policy_runtime_matches "$work/dns" "$work/sources" "$work"
	status=$?
	rm -rf "$work"
	trap - EXIT INT TERM
	return "$status"
}

stats_runtime() {
	runtime_owned || return 0
	"$nft_bin" list chain inet "$table" prerouting 2>/dev/null |
	while IFS= read -r line; do
		case "$line" in
			*'comment "ikev2-device:'*) ;;
			*) continue ;;
		esac
		identifier="$(printf '%s\n' "$line" |
			sed -n 's/.*comment "ikev2-device:\([^"]*\)".*/\1/p')"
		packets="$(printf '%s\n' "$line" |
			sed -n 's/.*counter packets \([0-9][0-9]*\) bytes.*/\1/p')"
		bytes="$(printf '%s\n' "$line" |
			sed -n 's/.*counter packets [0-9][0-9]* bytes \([0-9][0-9]*\).*/\1/p')"
		kind="${identifier%%:*}"
		address="${identifier#*:}"
		[ -n "$kind" ] && [ "$address" != "$identifier" ] || continue
		printf 'addr=%s kind=%s packets=%s bytes=%s\n' \
			"$address" "$kind" "${packets:-0}" "${bytes:-0}"
	done
}

dns_malformed_stats() {
	runtime_owned || {
		printf 'state=inactive\n'
		return 0
	}
	if ! "$nft_bin" list set inet "$table" dns_malformed_ipv4 >/dev/null 2>&1; then
		printf 'state=disabled\n'
		return 0
	fi
	line="$("$nft_bin" list chain inet "$table" dns_guard 2>/dev/null |
		sed -n '/comment "ikev2-device:dns-malformed"/p' | head -n1)"
	packets="$(printf '%s\n' "$line" |
		sed -n 's/.*counter packets \([0-9][0-9]*\) bytes.*/\1/p')"
	bytes="$(printf '%s\n' "$line" |
		sed -n 's/.*counter packets [0-9][0-9]* bytes \([0-9][0-9]*\).*/\1/p')"
	printf 'state=active\npackets=%s\nbytes=%s\n' \
		"${packets:-0}" "${bytes:-0}"
	"$nft_bin" list set inet "$table" dns_malformed_ipv4 2>/dev/null |
		sed -n '/elements = {/,/}/p' |
		sed -e 's/.*elements = {//' -e 's/}.*//' |
		tr ',' '\n' |
	while IFS= read -r entry; do
		address="$(printf '%s\n' "$entry" |
			sed -n 's/^[[:space:]]*\([0-9][0-9.]*\).*/\1/p')"
		[ -n "$address" ] || continue
		source_packets="$(printf '%s\n' "$entry" |
			sed -n 's/.*counter packets \([0-9][0-9]*\) bytes.*/\1/p')"
		source_bytes="$(printf '%s\n' "$entry" |
			sed -n 's/.*counter packets [0-9][0-9]* bytes \([0-9][0-9]*\).*/\1/p')"
		printf 'source=%s packets=%s bytes=%s\n' "$address" \
			"${source_packets:-0}" "${source_bytes:-0}"
	done
}

case "${1:-sync}" in
	sync) sync_runtime ;;
	early-dns) early_dns_runtime ;;
	stop) stop_runtime ;;
	check) check_runtime ;;
	stats) stats_runtime ;;
	dns-malformed-stats) dns_malformed_stats ;;
	*) printf 'usage: %s [sync|early-dns|stop|check|stats|dns-malformed-stats]\n' "$0" >&2; exit 2 ;;
esac
