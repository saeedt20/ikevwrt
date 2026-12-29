#!/bin/sh
# SPDX-License-Identifier: MIT
# Copyright (c) 2026 Nikitid

set -u

config='ikev2-manager'
domain_file="${IKEV2_DOMAIN_FILE:-/etc/pbr-ikev2-domains.txt}"
config_file="${IKEV2_DOMAIN_CONFIG:-/etc/ikev2-manager/domain-router.json}"
ruleset_file="${IKEV2_DOMAIN_RULESET:-/etc/ikev2-manager/domain-router-rules.json}"
iran_ruleset_file="${IKEV2_IRAN_RULESET:-/etc/ikev2-manager/domain-router-iran-rules.json}"
iran_dns_ruleset_file="${IKEV2_IRAN_DNS_RULESET:-/etc/ikev2-manager/domain-router-iran-dns-rules.json}"
resolv_auto_file="${IKEV2_RESOLV_AUTO:-/tmp/resolv.conf.d/resolv.conf.auto}"
work_dir="${IKEV2_DOMAIN_WORK_DIR:-/etc/ikev2-manager/domain-router}"
state_file="${IKEV2_DOMAIN_STATE:-/var/run/ikev2-domain-router.status}"
tunnel_dns_state="${IKEV2_TUNNEL_DNS_STATE:-/var/run/ikev2-tunnel-dns.state}"
log_file="${IKEV2_DOMAIN_LOG:-/tmp/ikev2-domain-router.log}"
lock_dir="${IKEV2_DOMAIN_LOCK:-/var/run/ikev2-domain-router.lock}"
runtime_lib_dir="${IKEV2_RUNTIME_LIB_DIR:-/usr/libexec/ikev2-manager.d}"
dns_address='127.0.0.42'
dns_port='53'
tproxy_address='127.0.0.1'
tproxy_port='1602'
direct_tproxy_port='1603'
router_tproxy_port='1604'
fakeip_range='198.18.0.0/15'
tproxy_mark='0x400000'
tproxy_mask='0xff0000'
direct_tproxy_mark='0x00400001'
router_tproxy_mark='0x00400002'
tproxy_table='51820'
tproxy_priority='11000'
nft_table='ikev2_domain_router'

. "$runtime_lib_dir/actions.sh"
. "$runtime_lib_dir/devices.sh"

die() {
	printf '%s\n' "$*" >&2
	exit 1
}

getv() {
	uci -q get "$config.$1.$2" 2>/dev/null || true
}

defaultv() {
	value="$(getv "$1" "$2")"
	[ -n "$value" ] && printf '%s\n' "$value" || printf '%s\n' "$3"
}

write_status() {
	{
		[ -z "${ACTION_ID:-}" ] || printf 'action_id=%s\n' "$ACTION_ID"
		printf 'state=%s\n' "$1"
		printf 'updated=%s\n' "$(date +%s)"
		[ -z "${2:-}" ] || printf 'message=%s\n' "$2"
	} >"${state_file}.new"
	mv "${state_file}.new" "$state_file"
}

init_config() {
	uci -q get "$config.domains" >/dev/null 2>&1 || {
		uci set "$config.domains=domains"
		uci set "$config.domains.engine=nftset"
		uci set "$config.domains.fakeip_ttl=60"
		uci set "$config.domains.cache_capacity=8192"
		uci set "$config.domains.cache_path=/etc/ikev2-manager/domain-router-cache.db"
		uci set "$config.domains.log_level=warn"
		uci set "$config.domains.route_router_traffic=0"
		uci commit "$config"
	}
}

with_lock() {
	action="$1"
	shift
	lock_wait="${IKEV2_DOMAIN_LOCK_WAIT_SECONDS:-5}"
	case "$lock_wait" in '' | *[!0-9]*) lock_wait=5 ;; esac
	lock_tries=0
	while ! pid_lock_acquire "$lock_dir"; do
		# Periodic health work normally owns this lock for well under a second.
		# A bounded wait serializes a user transaction that starts in that narrow
		# window without hiding a genuinely stuck domain-router operation.
		[ "$lock_tries" -lt "$lock_wait" ] || {
			write_status error 'Another domain-routing action is already running'
			return 1
		}
		lock_tries=$((lock_tries + 1))
		sleep 1
	done
	trap 'pid_lock_release "$lock_dir"' EXIT INT TERM
	"$action" "$@"
	result=$?
	trap - EXIT INT TERM
	pid_lock_release "$lock_dir"
	return "$result"
}

json_array_file() {
	awk '
		BEGIN { printf "["; first = 1 }
		{
			gsub(/\r/, "")
			gsub(/^[ \t]+|[ \t]+$/, "")
			if ($0 == "" || substr($0, 1, 1) == "#")
				next
			if (!first)
				printf ","
			gsub(/\\/, "\\\\")
			gsub(/"/, "\\\"")
			printf "\"%s\"", $0
			first = 0
		}
		END { printf "]" }
	' "$1"
}

validate_domain_file() {
	local file="$1" bytes
	bytes="$(wc -c <"$file" | tr -d ' ')"
	[ "$bytes" -le 8388608 ] || return 1
	awk '
		{
			gsub(/\r/, "")
			gsub(/^[ \t]+|[ \t]+$/, "")
			line = tolower($0)
			if (line == "" || substr(line, 1, 1) == "#") next
			if (++count > 200000) exit 1
			if (length(line) > 253 || line !~ /^[a-z0-9._-]+$/ ||
			    line ~ /^\./ || line ~ /\.$/ || line ~ /\.\./) exit 1
			labels_count = split(line, labels, ".")
			for (i = 1; i <= labels_count; i++)
				if (length(labels[i]) < 1 || length(labels[i]) > 63 ||
				    labels[i] ~ /^-/ || labels[i] ~ /-$/) exit 1
		}
	' "$file"
}

json_array_words() {
	printf '%s\n' "$@" | awk '
		BEGIN { printf "["; first = 1 }
		NF {
			if (!first)
				printf ","
			printf "\"%s\"", $0
			first = 0
		}
		END { printf "]" }
	'
}

dns_segment_https_suffixes() {
	local section enabled compat suffix
	[ "$(defaultv dns managed 0)" = 1 ] || return 0
	for section in $(uci show "$config" 2>/dev/null |
		sed -n "s/^${config}\.\([^.=]*\)=dns_segment\$/\1/p"); do
		enabled="$(defaultv "$section" enabled 1)"
		compat="$(defaultv "$section" https_compat 1)"
		[ "$enabled" = 1 ] && [ "$compat" = 1 ] || continue
		for suffix in $(getv "$section" domains); do
			suffix="${suffix#.}"
			[ -n "$suffix" ] && printf '%s\n' "$suffix"
		done
	done | sort -u
}

dns_segment_server_blocks() {
	local section enabled port tag
	[ "$(defaultv dns managed 0)" = 1 ] || return 0
	for section in $(uci show "$config" 2>/dev/null |
		sed -n "s/^${config}\.\([^.=]*\)=dns_segment\$/\1/p"); do
		enabled="$(defaultv "$section" enabled 1)"
		[ "$enabled" = 1 ] || continue
		port="$(getv "$section" port)"
		case "$port" in '' | *[!0-9]*) die "Invalid DNS segment port: $section" ;; esac
		[ "$port" -ge 5550 ] && [ "$port" -le 5599 ] ||
			die "DNS segment port is outside the reserved range: $section"
		tag="segment-${section#dnsseg_}"
		cat <<EOF
      ,{
        "type": "udp",
        "tag": "$tag",
        "server": "127.0.0.1",
        "server_port": $port
      }
EOF
	done
}

dns_segment_rule_blocks() {
	local section enabled domains suffixes tag
	[ "$(defaultv dns managed 0)" = 1 ] || return 0
	for section in $(uci show "$config" 2>/dev/null |
		sed -n "s/^${config}\.\([^.=]*\)=dns_segment\$/\1/p"); do
		enabled="$(defaultv "$section" enabled 1)"
		[ "$enabled" = 1 ] || continue
		domains=''
		for suffix in $(getv "$section" domains); do
			suffix="${suffix#.}"
			[ -n "$suffix" ] || continue
			domains="${domains:+$domains }$suffix"
		done
		[ -n "$domains" ] || die "DNS segment has no suffixes: $section"
		suffixes="$(json_array_words $domains)"
		tag="segment-${section#dnsseg_}"
		cat <<EOF
      ,{
        "domain_suffix": $suffixes,
        "action": "route",
        "server": "$tag"
      }
EOF
	done
}

network_cidrs() {
	interface="$1"
	device="$(ubus call "network.interface.$interface" status 2>/dev/null |
		jsonfilter -e '@.l3_device' 2>/dev/null || true)"
	[ -n "$device" ] ||
		device="$(ubus call "network.interface.$interface" status 2>/dev/null |
			jsonfilter -e '@.device' 2>/dev/null || true)"
	[ -n "$device" ] || return 1
	ip -4 route show dev "$device" scope link 2>/dev/null |
		awk '$1 ~ /^[0-9.]+\/[0-9]+$/ { print $1 }' | sort -u
}

covered_sources() {
	found=0
	for interface in $(uci -q get "$config.globals.source_interface" 2>/dev/null); do
		cidrs="$(network_cidrs "$interface")"
		[ -n "$cidrs" ] || {
			printf 'Protected network has no usable IPv4 subnet: %s\n' "$interface" >&2
			return 1
		}
		printf '%s\n' "$cidrs"
		found=1
	done
	src="$(uci -q get pbr.ikev2pbr_domains.src_addr 2>/dev/null || true)"
	for address in $src; do
		case "$address" in
			@*) ;;
			*) printf '%s\n' "$address"; found=1 ;;
		esac
	done
	[ "$found" = 1 ]
}

excluded_sources() {
	device_addresses exclude
}

valid_unicast_ipv4() {
	printf '%s\n' "${1:-}" | awk -F. '
		NF != 4 { exit 1 }
		{
			for (i = 1; i <= 4; i++)
				if ($i !~ /^[0-9]+$/ || $i < 0 || $i > 255)
					exit 1
			if ($1 == 0 || $1 == 127 || ($1 == 169 && $2 == 254) || $1 >= 224)
				exit 1
		}
	'
}

tunnel_route_up() {
	[ "${IKEV2_TEST_TUNNEL_UP:-0}" = 1 ] && return 0
	ip -4 route show table pbr_ikev2out 2>/dev/null |
		grep -Eq '^default dev ipsec-out( |$)'
}

client_peer_hostnames() {
	local raw
	raw="$(getv client remote_address) $(getv client backup_servers)"
	printf '%s\n' "$raw" | awk '
		{
			gsub(/,/, " ")
			for (w = 1; w <= NF; w++) {
				h = tolower($w)
				sub(/^\.+/, "", h)
				sub(/\.+$/, "", h)
				if (h == "" || length(h) > 253 || index(h, ":") > 0)
					continue
				if (h ~ /^[0-9.]+$/ || h !~ /^[a-z0-9.-]+$/)
					continue
				n = split(h, labels, ".")
				ok = (n >= 2)
				for (i = 1; i <= n && ok; i++) {
					if (labels[i] == "" || length(labels[i]) > 63 ||
					    (labels[i] !~ /^[a-z0-9][a-z0-9-]*[a-z0-9]$/ &&
					     labels[i] !~ /^[a-z0-9]$/))
						ok = 0
				}
				if (ok && !(h in seen)) {
					seen[h] = 1
					print h
				}
			}
		}
	' | sort -u
}

wan_bootstrap_dns_servers() {
	local interface candidate clean host count=0 seen=' '
	if [ "$(defaultv dns managed 0)" = 1 ]; then
		printf '%s\n' '127.0.0.1#5453'
		return 0
	fi
	interface="$(defaultv globals wan_interface wan)"
	for candidate in $(ubus call "network.interface.$interface" status 2>/dev/null |
		jsonfilter -e '@["dns-server"][*]' 2>/dev/null || true); do
		valid_unicast_ipv4 "$candidate" || continue
		case "$seen" in *" $candidate "*) continue ;; esac
		seen="$seen$candidate "
		printf '%s\n' "$candidate"
		count=$((count + 1))
		[ "$count" -lt 2 ] || return 0
	done
	if [ "$count" -eq 0 ]; then
		for candidate in $(awk '$1 == "nameserver" { print $2 }' \
			"$resolv_auto_file" 2>/dev/null || true); do
			valid_unicast_ipv4 "$candidate" || continue
			case "$seen" in *" $candidate "*) continue ;; esac
			seen="$seen$candidate "
			printf '%s\n' "$candidate"
			count=$((count + 1))
			[ "$count" -lt 2 ] || return 0
		done
	fi
	if [ "$count" -eq 0 ]; then
		for candidate in $(uci -q get "$config.dns.tunnel_prev_server" 2>/dev/null || true) \
			$(uci -q get dhcp.@dnsmasq[0].server 2>/dev/null || true); do
			case "$candidate" in
				'' | *@ipsec-out | 127.0.0.1 | 127.0.0.1#* | "$dns_address" | "$dns_address"#*)
					continue
					;;
				/*)
					clean="${candidate##*/}"
					;;
				*)
					clean="$candidate"
					;;
			esac
			clean="${clean%%@*}"
			host="${clean%%#*}"
			valid_unicast_ipv4 "$host" || continue
			case "$seen" in *" $host "*) continue ;; esac
			seen="$seen$host "
			printf '%s\n' "$host"
			count=$((count + 1))
			[ "$count" -lt 2 ] || return 0
		done
	fi
	[ "$count" -gt 0 ]
}

dnsmasq_segment_entries() {
	local section enabled domains port suffix decorated
	[ "$(defaultv dns managed 0)" = 1 ] || return 0
	for section in $(uci show "$config" 2>/dev/null |
		sed -n "s/^${config}\.\([^.=]*\)=dns_segment\$/\1/p"); do
		enabled="$(defaultv "$section" enabled 1)"
		[ "$enabled" = 1 ] || continue
		domains="$(getv "$section" domains)"
		port="$(getv "$section" port)"
		case "$port" in '' | *[!0-9]*) continue ;; esac
		decorated=''
		for suffix in $domains; do
			suffix="${suffix#.}"
			[ -n "$suffix" ] || continue
			decorated="$decorated/$suffix"
		done
		[ -n "$decorated" ] || continue
		printf '%s/127.0.0.1#%s\n' "$decorated" "$port"
	done
}

upstream_dns() {
	local servers noresolv saw_tunnel_server=0 server clean host port first
	if [ "$(defaultv dns managed 0)" = 1 ]; then
		printf '127.0.0.1 5453\n'
		return 0
	fi
	if [ "$(defaultv domains dns_saved 0)" = 1 ]; then
		servers="$(uci -q get "$config.domains.prev_server" 2>/dev/null || true)"
		noresolv="$(defaultv domains prev_noresolv 0)"
	else
		servers="$(uci -q get dhcp.@dnsmasq[0].server 2>/dev/null || true)"
		noresolv="$(uci -q get dhcp.@dnsmasq[0].noresolv 2>/dev/null || echo 0)"
	fi
	for server in $servers; do
		case "$server" in
			/* | 127.0.0.1 | 127.0.0.1#53 | "$dns_address" | "$dns_address#$dns_port")
				continue
				;;
			*@ipsec-out)
				saw_tunnel_server=1
				continue
				;;
		esac
		clean="${server%%@*}"
		host="${clean%%#*}"
		port="${clean#*#}"
		[ "$port" != "$clean" ] || port=53
		if printf '%s\n' "$host" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$' &&
		   printf '%s\n' "$port" | grep -Eq '^[0-9]+$'; then
			printf '%s %s\n' "$host" "$port"
			return 0
		fi
	done
	if [ "$noresolv" != 1 ] || [ "$saw_tunnel_server" = 1 ]; then
		host="$(awk '$1 == "nameserver" && $2 ~ /^[0-9]+\./ { print $2; exit }' \
			"$resolv_auto_file" 2>/dev/null)"
		case "$host" in
			'' | 127.0.0.1 | "$dns_address") ;;
			*) printf '%s 53\n' "$host"; return 0 ;;
		esac
	fi
	first="$(wan_bootstrap_dns_servers 2>/dev/null | head -n1 || true)"
	if [ -n "$first" ]; then
		host="${first%%#*}"
		port="${first#*#}"
		[ "$port" != "$first" ] || port=53
		printf '%s %s\n' "$host" "$port"
		return 0
	fi
	die 'Unable to determine the DNS upstream used before FakeIP'
}

valid_dns_name() {
	awk -v value="$1" 'BEGIN {
		if (value == "" || length(value) > 253 || value !~ /^[A-Za-z0-9.-]+$/ ||
		    value ~ /^[0-9.]+$/) exit 1
		count = split(value, labels, ".")
		for (i = 1; i <= count; i++)
			if (labels[i] == "" || length(labels[i]) > 63 ||
			    labels[i] !~ /^[A-Za-z0-9][A-Za-z0-9-]*[A-Za-z0-9]$/ &&
			    labels[i] !~ /^[A-Za-z0-9]$/) exit 1
	}'
}

parse_tunnel_doh() {
	local value="$1" authority host port path
	case "$value" in https://*/*) ;; *) return 1 ;; esac
	[ "${#value}" -le 2048 ] || return 1
	authority="${value#https://}"
	authority="${authority%%/*}"
	path="/${value#https://*/}"
	host="${authority%%:*}"
	port="${authority#*:}"
	[ "$port" != "$authority" ] || port=443
	valid_dns_name "$host" || return 1
	case "$port" in '' | *[!0-9]*) return 1 ;; esac
	[ "$port" -ge 1 ] && [ "$port" -le 65535 ] || return 1
	printf '%s' "$path" | grep -Eq '^/[A-Za-z0-9._~:/?%+=,&;@-]+$' || return 1
	printf '%s\t%s\t%s\n' "$host" "$port" "$path"
}

tunnel_dns_endpoints() {
	local provider=''
	if command -v uci >/dev/null 2>&1; then
		provider="$(uci -q get ikev2-manager.client.tunnel_dns_provider 2>/dev/null || true)"
	fi
	case "$provider" in
		google) printf '%s\n' 'https://dns.google/dns-query' ;;
		quad9) printf '%s\n' 'https://dns.quad9.net/dns-query' ;;
		opendns) printf '%s\n' 'https://doh.opendns.com/dns-query' ;;
		*) printf '%s\n' 'https://cloudflare-dns.com/dns-query' ;;
	esac
}

tunnel_dns_bootstrap() {
	local provider=''
	if command -v uci >/dev/null 2>&1; then
		provider="$(uci -q get ikev2-manager.client.tunnel_dns_provider 2>/dev/null || true)"
	fi
	case "$provider" in
		google) printf '%s\n' '8.8.8.8:53 8.8.4.4:53' ;;
		quad9) printf '%s\n' '9.9.9.9:53 149.112.112.112:53' ;;
		opendns) printf '%s\n' '208.67.222.222:53 208.67.220.220:53' ;;
		*) printf '%s\n' '1.1.1.1:53 1.0.0.1:53' ;;
	esac
}

validate_tunnel_dns() {
	local endpoint bootstrap host port count=0
	for endpoint in $(tunnel_dns_endpoints); do
		parse_tunnel_doh "$endpoint" >/dev/null || die "Invalid tunnel DNS endpoint: $endpoint"
		count=$((count + 1))
		[ "$count" -le 4 ] || die 'Too many tunnel DNS endpoints'
	done
	[ "$count" -gt 0 ] || die 'No tunnel DNS endpoints configured'
	count=0
	for bootstrap in $(tunnel_dns_bootstrap); do
		host="${bootstrap%:*}"
		port="${bootstrap##*:}"
		printf '%s' "$host" | awk -F. 'NF == 4 { for (i=1;i<=4;i++) if ($i !~ /^[0-9]+$/ || $i > 255) exit 1; exit 0 } { exit 1 }' ||
			die "Invalid tunnel DNS bootstrap address: $bootstrap"
		[ "$port" = 53 ] || die 'Tunnel DNS bootstrap currently supports port 53 only'
		count=$((count + 1))
		[ "$count" -le 4 ] || die 'Too many tunnel DNS bootstrap servers'
	done
	[ "$count" -gt 0 ] || die 'No tunnel DNS bootstrap servers configured'
}

selected_tunnel_dns() {
	local selected endpoint configured
	selected="$(sed -n 's/^selected=//p' "$tunnel_dns_state" 2>/dev/null | tail -n1)"
	configured="$(sed -n 's/^configured=//p' "$tunnel_dns_state" 2>/dev/null | tail -n1)"
	[ "$configured" = "$(tunnel_dns_endpoints)" ] || selected=''
	for endpoint in $(tunnel_dns_endpoints); do
		[ -n "$selected" ] && [ "$endpoint" = "$selected" ] && {
			printf '%s\n' "$selected"
			return 0
		}
	done
	set -- $(tunnel_dns_endpoints)
	[ "$#" -gt 0 ] || return 1
	printf '%s\n' "$1"
}

selected_tunnel_bootstrap() {
	local selected configured bootstrap
	selected="$(sed -n 's/^bootstrap=//p' "$tunnel_dns_state" 2>/dev/null | tail -n1)"
	configured="$(sed -n 's/^configured_bootstrap=//p' "$tunnel_dns_state" 2>/dev/null | tail -n1)"
	[ "$configured" = "$(tunnel_dns_bootstrap)" ] || selected=''
	for bootstrap in $(tunnel_dns_bootstrap); do
		[ -n "$selected" ] && [ "$bootstrap" = "$selected" ] && {
			printf '%s\n' "$selected"
			return 0
		}
	done
	set -- $(tunnel_dns_bootstrap)
	[ "$#" -gt 0 ] || return 1
	printf '%s\n' "$1"
}

save_tunnel_dns_state() {
	local bootstrap="${3:-}" candidate="${4:-0}" switched_at="${5:-}" previous="${6:-}"
	[ -n "$bootstrap" ] || bootstrap="$(selected_tunnel_bootstrap)"
	[ -n "$switched_at" ] ||
		switched_at="$(sed -n 's/^switched_at=//p' "$tunnel_dns_state" 2>/dev/null | tail -n1)"
	[ -n "$previous" ] ||
		previous="$(sed -n 's/^previous=//p' "$tunnel_dns_state" 2>/dev/null | tail -n1)"
	{
		printf 'selected=%s\n' "$1"
		printf 'failures=%s\n' "$2"
		printf 'bootstrap=%s\n' "$bootstrap"
		printf 'candidate=%s\n' "$candidate"
		printf 'switched_at=%s\n' "${switched_at:-0}"
		printf 'previous=%s\n' "$previous"
		printf 'configured=%s\n' "$(tunnel_dns_endpoints)"
		printf 'configured_bootstrap=%s\n' "$(tunnel_dns_bootstrap)"
		printf 'updated=%s\n' "$(date +%s)"
	} >"${tunnel_dns_state}.new"
	mv "${tunnel_dns_state}.new" "$tunnel_dns_state"
}

local_devices() {
	ubus call network.interface dump 2>/dev/null |
		jsonfilter -e '@.interface[*].interface' 2>/dev/null |
		while IFS= read -r interface; do
			case "$interface" in
				'' | loopback | lo | wan | wan6 | ikev2out) continue ;;
			esac
			device="$(ubus call "network.interface.$interface" status 2>/dev/null |
				jsonfilter -e '@.l3_device' 2>/dev/null || true)"
			[ -n "$device" ] ||
				device="$(ubus call "network.interface.$interface" status 2>/dev/null |
					jsonfilter -e '@.device' 2>/dev/null || true)"
			[ -n "$device" ] && printf '%s\n' "$device"
		done
}

render_ruleset() {
	[ -f "$domain_file" ] || die 'Active domain list is missing'
	validate_domain_file "$domain_file" ||
		die 'Active domain list is invalid or exceeds resource limits'
	mkdir -p "${ruleset_file%/*}"
	if ! {
		printf '{"version":3,"rules":[{"domain_suffix":' &&
		json_array_file "$domain_file" &&
		printf '}]}\n'
	} >"${ruleset_file}.new"; then
		rm -f "${ruleset_file}.new"
		die 'Unable to render domain ruleset'
	fi
	chmod 600 "${ruleset_file}.new"
	mv "${ruleset_file}.new" "$ruleset_file"
	if [ "$(defaultv domains iran_direct 0)" = 1 ]; then
		iran_domains="${IKEV2_IRAN_DIR:-/etc/ikev2-manager}/iran-domains.txt"
		iran_cidrs="${IKEV2_IRAN_DIR:-/etc/ikev2-manager}/iran-cidrs.txt"
		[ -s "$iran_domains" ] && [ -f "$iran_cidrs" ] ||
			die 'Iran direct lists are missing'
		iran_sig_file="${iran_ruleset_file}.sha256"
		iran_sig="$(sha256sum "$iran_domains" "$iran_cidrs" 2>/dev/null | awk '{ printf "%s ", $1 }')"
		if [ -s "$iran_ruleset_file" ] && [ -s "$iran_dns_ruleset_file" ] &&
		   [ -n "$iran_sig" ] &&
		   [ "$(cat "$iran_sig_file" 2>/dev/null || true)" = "$iran_sig" ]; then
			return 0
		fi
		iran_dom_json="$(mktemp)" || die 'Unable to render Iran direct ruleset'
		if ! json_array_file "$iran_domains" >"$iran_dom_json" ||
		   ! {
			printf '{"version":3,"rules":[{"domain_suffix":' &&
			cat "$iran_dom_json" &&
			printf '}]}\n'
		} >"${iran_dns_ruleset_file}.new" ||
		   ! {
			printf '{"version":3,"rules":[{"domain_suffix":' &&
			cat "$iran_dom_json" &&
			printf ',"ip_cidr":' &&
			json_array_file "$iran_cidrs" &&
			printf '}]}\n'
		} >"${iran_ruleset_file}.new"; then
			rm -f "$iran_dom_json" "${iran_dns_ruleset_file}.new" "${iran_ruleset_file}.new"
			die 'Unable to render Iran direct ruleset'
		fi
		rm -f "$iran_dom_json"
		chmod 600 "${iran_dns_ruleset_file}.new" "${iran_ruleset_file}.new"
		mv "${iran_dns_ruleset_file}.new" "$iran_dns_ruleset_file"
		mv "${iran_ruleset_file}.new" "$iran_ruleset_file"
		[ -z "$iran_sig" ] || printf '%s\n' "$iran_sig" >"$iran_sig_file"
	fi
}

render_config() {
	render_ruleset
	mkdir -p "$work_dir"
	ttl="$(defaultv domains fakeip_ttl 60)"
	cache_capacity="$(defaultv domains cache_capacity 8192)"
	case "$cache_capacity" in '' | *[!0-9]*) die 'Invalid DNS cache capacity' ;; esac
	[ "$cache_capacity" -ge 1024 ] && [ "$cache_capacity" -le 65536 ] ||
		die 'DNS cache capacity must be between 1024 and 65536 entries'
	log_level="$(defaultv domains log_level warn)"
	case "$log_level" in trace | debug | info | warn | error | fatal | panic) ;;
		*) die 'Invalid FakeIP log level' ;;
	esac
	cache_path="$(defaultv domains cache_path /etc/ikev2-manager/domain-router-cache.db)"
	upstream="$(upstream_dns)" || return 1
	set -- $upstream
	upstream_host="$1"
	upstream_port="$2"
	validate_tunnel_dns
	tunnel_dns="$(selected_tunnel_dns)" || die 'Unable to select tunnel DNS endpoint'
	IFS="$(printf '\t')" read -r tunnel_dns_host tunnel_dns_port tunnel_dns_path <<EOF
$(parse_tunnel_doh "$tunnel_dns")
EOF
	tunnel_bootstrap="$(selected_tunnel_bootstrap)" || die 'Unable to select tunnel DNS bootstrap'
	tunnel_bootstrap_host="${tunnel_bootstrap%:*}"
	tunnel_bootstrap_port="${tunnel_bootstrap##*:}"
	covered_file="$(mktemp)"
	excluded_file="$(mktemp)"
	if ! covered_sources >"$covered_file"; then
		rm -f "$covered_file" "$excluded_file"
		return 1
	fi
	# A rejected device configuration must not degrade into an empty exclusion
	# list: that would quietly pull an excluded device back into the tunnel.
	if ! excluded_sources >"$excluded_file"; then
		rm -f "$covered_file" "$excluded_file"
		return 1
	fi
	covered="$(sort -u "$covered_file" | json_array_file /dev/stdin)"
	excluded="$(sort -u "$excluded_file" | json_array_file /dev/stdin)"
	rm -f "$covered_file" "$excluded_file"
	[ "$covered" != '[]' ] || die 'No source networks are enabled for domain routing'
	segment_https_words="$(dns_segment_https_suffixes)"
	# Suffixes are validated UCI words; pass them as arguments because
	# json_array_words intentionally does not consume standard input.
	segment_https_suffixes="$(json_array_words $segment_https_words)"
	segment_https_rule=''
	if [ "$segment_https_suffixes" != '[]' ]; then
		segment_https_rule='
      {
        "domain_suffix": '"$segment_https_suffixes"',
        "query_type": [ "HTTPS" ],
        "action": "predefined",
        "rcode": "NOERROR"
      },'
	fi
	segment_server_blocks="$(dns_segment_server_blocks)"
	segment_rule_blocks="$(dns_segment_rule_blocks)"
	peer_dns_rule=''
	if [ "$(defaultv client enabled 0)" = 1 ]; then
		peer_hosts="$(client_peer_hostnames)"
		if [ -n "$peer_hosts" ]; then
			peer_domains_json="$(json_array_words $peer_hosts)"
			peer_dns_rule='
      {
        "domain": '"$peer_domains_json"',
        "action": "route",
        "server": "upstream"
      },'
		fi
	fi
	iran_dns_rule=''
	iran_route_rule=''
	iran_ruleset_entry=''
	if [ "$(defaultv domains iran_direct 0)" = 1 ]; then
		iran_dns_rule='
      {
        "rule_set": [ "iran-direct-dns" ],
        "action": "route",
        "server": "upstream"
      },'
		iran_route_rule='
      {
        "inbound": [ "tproxy-in", "tproxy-router-in" ],
        "rule_set": [ "iran-direct" ],
        "action": "route",
        "outbound": "direct-out"
      },'
		iran_ruleset_entry=',
      {
        "type": "local",
        "tag": "iran-direct",
        "format": "source",
        "path": "'"$iran_ruleset_file"'"
      },
      {
        "type": "local",
        "tag": "iran-direct-dns",
        "format": "source",
        "path": "'"$iran_dns_ruleset_file"'"
      }'
	fi
	# Ordinary names are resolved over WAN, where per-protocol DNS filtering is
	# applied. Sending them through the tunnel-bound resolver instead removes
	# that exposure, but couples every lookup to tunnel health: while the tunnel
	# is down no name resolves at all. It is therefore opt-in, and only honoured
	# while the outbound client is actually enabled.
	final_server=upstream
	if [ "$(defaultv dns tunnel_resolve 0)" = 1 ] &&
	   [ "$(defaultv client enabled 0)" = 1 ]; then
		final_server=ikev2-upstream
	fi

	# The loopback controller closes only the selected device's existing proxy
	# sessions. Keep its credential stable across resolver refreshes.
	local controller_secret
	controller_secret="$(jsonfilter -i "$config_file" -e '@.experimental.clash_api.secret' 2>/dev/null || true)"
	printf '%s' "$controller_secret" | grep -Eq '^[0-9a-f]{64}$' ||
		controller_secret="$(openssl rand -hex 32)" || return 1
	cat >"${config_file}.new" <<EOF
{
  "log": {
    "level": "$log_level",
    "timestamp": true
  },
  "dns": {
    "servers": [
      {
        "type": "udp",
        "tag": "upstream",
        "server": "$upstream_host",
        "server_port": $upstream_port
      },
      {
		"type": "udp",
		"tag": "ikev2-bootstrap",
		"server": "$tunnel_bootstrap_host",
		"server_port": $tunnel_bootstrap_port,
		"bind_interface": "ipsec-out"
	  },
	  {
        "type": "https",
        "tag": "ikev2-upstream",
        "server": "$tunnel_dns_host",
        "server_port": $tunnel_dns_port,
        "path": "$tunnel_dns_path",
        "tls": {
          "enabled": true,
          "server_name": "$tunnel_dns_host"
        },
        "bind_interface": "ipsec-out",
        "domain_resolver": {
          "server": "ikev2-bootstrap",
          "strategy": "ipv4_only"
        },
        "connect_timeout": "5s"
      }$segment_server_blocks,
      {
        "type": "fakeip",
        "tag": "fakeip",
        "inet4_range": "$fakeip_range"
      }
    ],
    "rules": [
$peer_dns_rule
$iran_dns_rule
      {
        "rule_set": [ "ikev2-domains" ],
        "query_type": [ "HTTPS" ],
        "action": "predefined",
        "rcode": "NOERROR"
      },
$segment_https_rule
      {
        "domain": [ "use-application-dns.net" ],
        "action": "reject"
      },
      {
        "rule_set": [ "ikev2-domains" ],
        "query_type": [ "AAAA" ],
        "action": "predefined",
        "rcode": "NOERROR"
      },
      {
        "rule_set": [ "ikev2-domains" ],
        "query_type": [ "A" ],
        "action": "route",
        "server": "fakeip",
        "rewrite_ttl": $ttl
      }$segment_rule_blocks
    ],
    "final": "$final_server",
    "independent_cache": true,
    "cache_capacity": $cache_capacity
  },
  "inbounds": [
    {
      "type": "direct",
      "tag": "dns-in",
      "listen": "$dns_address",
      "listen_port": $dns_port
    },
    {
      "type": "tproxy",
      "tag": "tproxy-in",
      "listen": "$tproxy_address",
      "listen_port": $tproxy_port
    },
    {
      "type": "tproxy",
      "tag": "tproxy-direct-in",
      "listen": "$tproxy_address",
      "listen_port": $direct_tproxy_port
    },
    {
      "type": "tproxy",
      "tag": "tproxy-router-in",
      "listen": "$tproxy_address",
      "listen_port": $router_tproxy_port
    }
  ],
  "outbounds": [
    {
      "type": "direct",
      "tag": "direct-out",
      "domain_resolver": "upstream"
    },
    {
      "type": "direct",
      "tag": "ikev2-out",
      "bind_interface": "ipsec-out",
      "domain_resolver": {
        "server": "ikev2-upstream",
        "strategy": "ipv4_only"
      }
    }
  ],
  "route": {
    "rules": [
      {
        "inbound": [ "dns-in" ],
        "action": "hijack-dns"
      },
      {
        "inbound": [ "tproxy-in", "tproxy-direct-in", "tproxy-router-in" ],
        "action": "sniff",
        "timeout": "300ms"
      },
$iran_route_rule
      {
        "inbound": [ "tproxy-direct-in" ],
        "action": "route",
        "outbound": "direct-out"
      },
      {
        "inbound": [ "tproxy-router-in" ],
        "action": "route",
        "outbound": "ikev2-out"
      },
      {
        "inbound": [ "tproxy-in" ],
        "source_ip_cidr": $covered,
        "rule_set": [ "ikev2-domains" ],
        "action": "route",
        "outbound": "ikev2-out"
      },
      {
        "inbound": [ "tproxy-in" ],
        "action": "route",
        "outbound": "direct-out"
      }
    ],
    "rule_set": [
      {
        "type": "local",
        "tag": "ikev2-domains",
        "format": "source",
        "path": "$ruleset_file"
      }$iran_ruleset_entry
    ],
    "final": "direct-out",
    "default_domain_resolver": "upstream"
  },
  "experimental": {
    "clash_api": {
      "external_controller": "127.0.0.44:1605",
      "secret": "$controller_secret"
    },
    "cache_file": {
      "enabled": true,
      "path": "$cache_path",
      "store_fakeip": true
    }
  }
}
EOF
	chmod 600 "${config_file}.new"
	mv "${config_file}.new" "$config_file"
}

check_config() {
	command -v sing-box >/dev/null 2>&1 || die 'sing-box is not installed'
	render_config
	sing-box check -c "$config_file"
}

backup_generated() {
	backup_dir="$1"
	mkdir -p "$backup_dir"
	[ -s "$config_file" ] && cp "$config_file" "$backup_dir/config.json"
	[ -s "$ruleset_file" ] && cp "$ruleset_file" "$backup_dir/rules.json"
}

restore_generated() {
	backup_dir="$1"
	if [ -s "$backup_dir/config.json" ]; then
		cp "$backup_dir/config.json" "${config_file}.restore"
		mv "${config_file}.restore" "$config_file"
	fi
	if [ -s "$backup_dir/rules.json" ]; then
		cp "$backup_dir/rules.json" "${ruleset_file}.restore"
		mv "${ruleset_file}.restore" "$ruleset_file"
	fi
}

snapshot_generated() {
	local destination="$1"
	case "$destination" in
		/tmp/ikev2-manager-dns-rollback-*/domain-router | /tmp/ikev2-manager-dns-disable-rollback-*/domain-router) ;;
		*) return 1 ;;
	esac
	[ ! -L "$destination" ] || return 1
	rm -rf "$destination"
	sing-box check -c "$config_file" >/dev/null 2>&1 || return 1
	backup_generated "$destination"
	[ -s "$destination/config.json" ] && [ -s "$destination/rules.json" ] || return 1
	cp "$destination/config.json" "$destination/config.verified" || return 1
	cp "$destination/rules.json" "$destination/rules.verified" || return 1
}

restore_generated_snapshot() {
	local source="$1"
	case "$source" in
		/tmp/ikev2-manager-dns-rollback-*/domain-router | /tmp/ikev2-manager-dns-disable-rollback-*/domain-router) ;;
		*) return 1 ;;
	esac
	[ -d "$source" ] && [ ! -L "$source" ] || return 1
	[ -s "$source/config.json" ] && [ -s "$source/rules.json" ] &&
		[ -s "$source/config.verified" ] && [ -s "$source/rules.verified" ] || return 1
	cmp -s "$source/config.json" "$source/config.verified" || return 1
	cmp -s "$source/rules.json" "$source/rules.verified" || return 1
	restore_generated "$source"
	/etc/init.d/ikev2-domain-router restart >/dev/null 2>&1 || return 1
	wait_for_dns && validate_dns_server "$dns_address" && runtime_healthy
}

routing_slot_available() {
	local foreign routes
	foreign="$(ip -4 rule show 2>/dev/null | awk \
		-v priority="${tproxy_priority}:" \
		-v mark="$tproxy_mark/$tproxy_mask" \
		-v table="$tproxy_table" '
		$1 == priority || index($0, "lookup " table) {
			if (!($1 == priority && index($0, "fwmark " mark) &&
			      index($0, "lookup " table))) print
		}')"
	[ -z "$foreign" ] || return 1
	routes="$(ip -4 route show table "$tproxy_table" 2>/dev/null || true)"
	printf '%s\n' "$routes" | awk '
		NF && !($1 == "local" && ($2 == "default" || $2 == "0.0.0.0/0") &&
		        $3 == "dev" && $4 == "lo") { bad = 1 }
		END { exit bad }
	'
}

nft_slot_available() {
	local state
	state="$(nft list table inet "$nft_table" 2>/dev/null || true)"
	[ -n "$state" ] || return 0
	printf '%s\n' "$state" | grep -Fq 'set local_devices' || return 1
	printf '%s\n' "$state" | grep -Fq "$fakeip_range" || return 1
	printf '%s\n' "$state" | grep -Fq ":$tproxy_port" || return 1
}

delete_local_tproxy_route() {
	local table="$1"
	while ip -4 route del local 0.0.0.0/0 dev lo table "$table" \
		2>/dev/null; do :; done
	while ip -4 route del local default dev lo table "$table" \
		2>/dev/null; do :; done
}

nft_stop() {
	nft delete table inet "$nft_table" >/dev/null 2>&1 || true
	while ip -4 rule del fwmark "$tproxy_mark/$tproxy_mask" \
		table "$tproxy_table" priority "$tproxy_priority" 2>/dev/null; do :; done
	delete_local_tproxy_route "$tproxy_table"
	# Remove the exact route/rule used by releases before 1.1. No table flush is
	# used, so unrelated routes in the legacy numeric table remain untouched.
	while ip -4 rule del fwmark "$tproxy_mark/$tproxy_mask" \
		table 100 priority 100 2>/dev/null; do :; done
	delete_local_tproxy_route 100
}

listener_ready() {
	netstat -ln 2>/dev/null | grep -Fq "$1:$2"
}

nft_runtime_ready() {
	nft list chain inet "$nft_table" prerouting 2>/dev/null |
		grep -Fq "$fakeip_range" || return 1
	nft list chain inet "$nft_table" prerouting 2>/dev/null |
		grep -Fq "$direct_tproxy_mark" || return 1
	if [ "$(defaultv domains route_router_traffic 0)" = 1 ]; then
		nft list chain inet "$nft_table" prerouting 2>/dev/null |
			grep -Fq ":$router_tproxy_port" || return 1
		nft list chain inet "$nft_table" output 2>/dev/null |
			grep -Fq "$router_tproxy_mark" || return 1
	else
		! nft list chain inet "$nft_table" output 2>/dev/null |
			grep -Fq "$fakeip_range" || return 1
	fi
	ip -4 rule show |
		grep -q "fwmark $tproxy_mark/$tproxy_mask.*lookup $tproxy_table" || return 1
	ip -4 route show table "$tproxy_table" 2>/dev/null |
		grep -Eq '^local (default|0\.0\.0\.0/0) dev lo( |$)'
}

nft_start() {
	routing_slot_available || die "TProxy routing table $tproxy_table or priority $tproxy_priority is already in use"
	nft_slot_available || die "nft table '$nft_table' exists but is not owned by IKEv2 Manager"
	nft_stop
	devices="$(local_devices | sort -u)"
	[ -n "$devices" ] || die 'No local interfaces found for FakeIP interception'
	device_set="$(json_array_words $devices | tr '[]' '{}')"
	output_rules=''
	if [ "$(defaultv domains route_router_traffic 0)" = 1 ]; then
		output_rules="
    ip daddr $fakeip_range meta l4proto tcp meta mark set $router_tproxy_mark counter
    ip daddr $fakeip_range meta l4proto udp meta mark set $router_tproxy_mark counter"
	fi

	if ! nft -f - <<EOF
table inet $nft_table {
  set local_devices {
    type ifname
    elements = $device_set
  }

  chain prerouting {
    type filter hook prerouting priority -151; policy accept;
    meta mark == $direct_tproxy_mark return
    meta mark == $router_tproxy_mark meta l4proto tcp tproxy ip to $tproxy_address:$router_tproxy_port counter accept
    meta mark == $router_tproxy_mark meta l4proto udp tproxy ip to $tproxy_address:$router_tproxy_port counter accept
    meta mark & $tproxy_mask == $tproxy_mark meta l4proto tcp tproxy ip to $tproxy_address:$tproxy_port counter accept
    meta mark & $tproxy_mask == $tproxy_mark meta l4proto udp tproxy ip to $tproxy_address:$tproxy_port counter accept
    iifname @local_devices ip daddr $fakeip_range meta l4proto tcp meta mark set $tproxy_mark tproxy ip to $tproxy_address:$tproxy_port counter accept
    iifname @local_devices ip daddr $fakeip_range meta l4proto udp meta mark set $tproxy_mark tproxy ip to $tproxy_address:$tproxy_port counter accept
  }

  chain output {
    type route hook output priority -151; policy accept;
$output_rules
  }
}
EOF
	then
		nft_stop
		return 1
	fi
	if ! ip -4 route replace local 0.0.0.0/0 dev lo table "$tproxy_table" ||
	   ! ip -4 rule add fwmark "$tproxy_mark/$tproxy_mask" \
		table "$tproxy_table" priority "$tproxy_priority" || ! nft_runtime_ready; then
		nft_stop
		return 1
	fi
}

save_standard_tunnel_dns() {
	local prev_noresolv prev_servers has_tunnel=0 has_plain=0 kept='' s peer_hosts
	local dom_part is_peer p
	[ "$(defaultv dns tunnel_dns_saved 0)" = 1 ] && return 0
	prev_noresolv="$(uci -q get dhcp.@dnsmasq[0].noresolv 2>/dev/null || echo 0)"
	prev_servers="$(uci -q get dhcp.@dnsmasq[0].server 2>/dev/null || true)"
	for s in $prev_servers; do
		case "$s" in
			*@ipsec-out) has_tunnel=1 ;;
		esac
	done
	if [ "$has_tunnel" = 1 ]; then
		peer_hosts="$(client_peer_hostnames)"
		for s in $prev_servers; do
			case "$s" in
				*@ipsec-out) continue ;;
				/*)
					dom_part="${s#/}"
					dom_part="${dom_part%/*}"
					is_peer=0
					if [ -n "$peer_hosts" ]; then
						for p in $peer_hosts; do
							case "/$dom_part/" in
								*/"$p"/*) is_peer=1 ;;
								*)
									case "$p" in
										*."${dom_part#*/}") is_peer=1 ;;
										*)
											if printf '%s\n' "$dom_part" | tr '/' '\n' | awk -v peer="$p" '
												NF { d = tolower($0); sub(/^\.+/, "", d); if (d == peer || (length(peer) > length(d) && substr(peer, length(peer) - length(d)) == "." d)) found = 1 }
												END { exit !found }
											'; then
												is_peer=1
											fi
											;;
									esac
									;;
							esac
							[ "$is_peer" = 0 ] || break
						done
					fi
					[ "$is_peer" = 0 ] && [ "$dom_part" != 'ir' ] || continue
					kept="${kept:+$kept }$s"
					;;
				127.0.0.1 | 127.0.0.1#53 | "$dns_address" | "$dns_address#$dns_port")
					continue
					;;
				*)
					has_plain=1
					kept="${kept:+$kept }$s"
					;;
			esac
		done
		[ "$has_plain" = 1 ] || prev_noresolv=0
		prev_servers="$kept"
	fi
	uci set "$config.dns.tunnel_dns_saved=1"
	uci set "$config.dns.tunnel_prev_noresolv=$prev_noresolv"
	uci -q delete "$config.dns.tunnel_prev_server" || true
	for s in $prev_servers; do
		uci add_list "$config.dns.tunnel_prev_server=$s"
	done
	uci commit "$config"
}

clear_standard_tunnel_dns_snapshot() {
	local opt
	for opt in tunnel_dns_saved tunnel_prev_noresolv tunnel_prev_server; do
		uci -q delete "$config.dns.$opt" || true
	done
	uci commit "$config"
}

desired_standard_tunnel_dns_servers() {
	local bootstrap host port peer_hosts wan_servers ws batch='' count=0 p
	validate_tunnel_dns
	for bootstrap in $(tunnel_dns_bootstrap); do
		host="${bootstrap%:*}"
		port="${bootstrap##*:}"
		if [ "$port" = 53 ]; then
			printf '%s@ipsec-out\n' "$host"
		else
			printf '%s#%s@ipsec-out\n' "$host" "$port"
		fi
	done
	peer_hosts="$(client_peer_hostnames)"
	wan_servers="$(wan_bootstrap_dns_servers 2>/dev/null || true)"
	if [ -n "$peer_hosts" ]; then
		[ -n "$wan_servers" ] || {
			printf '%s\n' 'Unable to determine WAN bootstrap DNS for VPN server hostnames' >&2
			return 1
		}
		for ws in $wan_servers; do
			batch=''
			count=0
			for p in $peer_hosts; do
				batch="$batch/$p"
				count=$((count + 1))
				if [ "$count" -ge 8 ]; then
					printf '%s/%s\n' "$batch" "$ws"
					batch=''
					count=0
				fi
			done
			[ -z "$batch" ] || printf '%s/%s\n' "$batch" "$ws"
		done
	fi
	if [ "$(defaultv domains iran_direct 0)" = 1 ] && [ -n "$wan_servers" ]; then
		for ws in $wan_servers; do
			printf '/ir/%s\n' "$ws"
		done
	fi
	dnsmasq_segment_entries
}

apply_standard_tunnel_dns() {
	local verify_mode="${1:-sync}" desired_lines desired_flat current_noresolv current_flat
	local old_noresolv old_servers s first_peer=''
	desired_lines="$(desired_standard_tunnel_dns_servers)" || return 1
	desired_flat="$(printf '%s\n' "$desired_lines" | tr '\n' ' ' | awk '{ $1=$1; print }')"
	current_noresolv="$(uci -q get dhcp.@dnsmasq[0].noresolv 2>/dev/null || echo 0)"
	current_flat="$(uci -q get dhcp.@dnsmasq[0].server 2>/dev/null || true)"
	current_flat="$(printf '%s\n' "$current_flat" | awk '{ $1=$1; print }')"
	if [ "$current_noresolv" = 1 ] && [ "$current_flat" = "$desired_flat" ]; then
		if [ "$verify_mode" = strict ] || [ "$verify_mode" = probe ]; then
			if tunnel_route_up; then
				wait_for_query 127.0.0.1 openwrt.org || return 1
			fi
		fi
		return 0
	fi
	old_noresolv="$current_noresolv"
	old_servers="$current_flat"
	save_standard_tunnel_dns || return 1
	uci set dhcp.@dnsmasq[0].noresolv='1' || return 1
	uci -q delete dhcp.@dnsmasq[0].server || true
	for s in $desired_flat; do
		uci add_list "dhcp.@dnsmasq[0].server=$s" || return 1
	done
	uci commit dhcp || return 1
	if ! /etc/init.d/dnsmasq restart >/dev/null 2>&1; then
		uci set "dhcp.@dnsmasq[0].noresolv=$old_noresolv" || true
		uci -q delete dhcp.@dnsmasq[0].server || true
		for s in $old_servers; do uci add_list "dhcp.@dnsmasq[0].server=$s" || true; done
		uci commit dhcp || true
		/etc/init.d/dnsmasq restart >/dev/null 2>&1 || true
		return 1
	fi
	first_peer="$(client_peer_hostnames | head -n1 || true)"
	local ok=1
	if tunnel_route_up; then
		wait_for_query 127.0.0.1 openwrt.org || ok=0
		if [ "$ok" = 1 ] && [ -n "$first_peer" ]; then
			wait_for_query 127.0.0.1 "$first_peer" || ok=0
		fi
	else
		if ! /etc/init.d/dnsmasq running >/dev/null 2>&1 &&
		   ! listener_ready 127.0.0.1 53; then
			ok=0
		fi
		if [ "$ok" = 1 ] && [ "$verify_mode" = strict ] && [ -n "$first_peer" ]; then
			wait_for_query 127.0.0.1 "$first_peer" || ok=0
		fi
	fi
	if [ "$ok" != 1 ]; then
		uci set "dhcp.@dnsmasq[0].noresolv=$old_noresolv" || true
		uci -q delete dhcp.@dnsmasq[0].server || true
		for s in $old_servers; do uci add_list "dhcp.@dnsmasq[0].server=$s" || true; done
		uci commit dhcp || true
		/etc/init.d/dnsmasq restart >/dev/null 2>&1 || true
		return 1
	fi
	return 0
}

restore_standard_tunnel_dns() {
	local target_noresolv target_servers current_noresolv current_flat target_flat has_tunnel=0 s
	[ "$(defaultv domains engine nftset)" = fakeip ] && return 0
	current_noresolv="$(uci -q get dhcp.@dnsmasq[0].noresolv 2>/dev/null || echo 0)"
	current_flat="$(uci -q get dhcp.@dnsmasq[0].server 2>/dev/null || true)"
	current_flat="$(printf '%s\n' "$current_flat" | awk '{ $1=$1; print }')"
	if [ "$(defaultv dns managed 0)" = 1 ]; then
		target_noresolv=1
		target_servers="127.0.0.1#5453 $(dnsmasq_segment_entries | tr '\n' ' ')"
		[ "$(defaultv dns tunnel_dns_saved 0)" != 1 ] || clear_standard_tunnel_dns_snapshot
	elif [ "$(defaultv dns tunnel_dns_saved 0)" = 1 ]; then
		target_noresolv="$(defaultv dns tunnel_prev_noresolv 0)"
		target_servers="$(uci -q get "$config.dns.tunnel_prev_server" 2>/dev/null || true)"
		clear_standard_tunnel_dns_snapshot
	else
		target_servers=''
		for s in $current_flat; do
			case "$s" in
				*@ipsec-out) has_tunnel=1 ;;
				*) target_servers="${target_servers:+$target_servers }$s" ;;
			esac
		done
		[ "$has_tunnel" = 1 ] || return 0
		target_noresolv=0
	fi
	target_flat="$(printf '%s\n' "$target_servers" | awk '{ $1=$1; print }')"
	if [ "$current_noresolv" = "$target_noresolv" ] && [ "$current_flat" = "$target_flat" ]; then
		return 0
	fi
	uci set "dhcp.@dnsmasq[0].noresolv=$target_noresolv" || return 1
	uci -q delete dhcp.@dnsmasq[0].server || true
	for s in $target_flat; do
		uci add_list "dhcp.@dnsmasq[0].server=$s" || return 1
	done
	uci commit dhcp || return 1
	/etc/init.d/dnsmasq restart >/dev/null 2>&1 || return 1
}

sync_tunnel_dns() {
	local mode="${1:-sync}" prev_cfg
	if [ "$(defaultv domains engine nftset)" = fakeip ]; then
		/etc/init.d/ikev2-domain-router running >/dev/null 2>&1 || return 0
		prev_cfg="$(mktemp)" || return 1
		if [ -s "$config_file" ]; then
			cp "$config_file" "$prev_cfg" || { rm -f "$prev_cfg"; return 1; }
		else
			: >"$prev_cfg"
		fi
		if ! ( render_config ); then
			if [ -s "$prev_cfg" ]; then
				cp "$prev_cfg" "${config_file}.restore" && mv "${config_file}.restore" "$config_file"
			fi
			rm -f "$prev_cfg"
			return 1
		fi
		if [ -s "$prev_cfg" ] && cmp -s "$prev_cfg" "$config_file"; then
			rm -f "$prev_cfg"
			return 0
		fi
		if [ -s "$prev_cfg" ]; then
			cp "$prev_cfg" "${config_file}.restore" && mv "${config_file}.restore" "$config_file"
		fi
		rm -f "$prev_cfg"
		refresh
		return $?
	fi
	if [ "$(defaultv dns tunnel_resolve 0)" = 1 ] &&
	   [ "$(defaultv client enabled 0)" = 1 ] &&
	   [ "$(defaultv domains paused 0)" != 1 ]; then
		apply_standard_tunnel_dns "$mode"
	else
		restore_standard_tunnel_dns
	fi
}

# Opt-in: resolve ordinary names through the tunnel-bound resolver instead of
# the WAN one. The change is validated the same way the router-traffic policy
# is, and rolled back when the refreshed runtime does not resolve, because a bad
# value here takes DNS away from every client at once.
set_tunnel_resolve() {
	value="${1:-}"
	case "$value" in 0 | 1) ;; *) die 'Expected tunnel resolve value: 0 or 1' ;; esac
	old="$(defaultv dns tunnel_resolve 0)"
	[ "$old" = "$value" ] && return 0
	[ "$value" = 0 ] || [ "$(defaultv client enabled 0)" = 1 ] ||
		die 'Enable the outbound tunnel before resolving ordinary names through it'
	uci set "$config.dns.tunnel_resolve=$value" &&
		uci commit "$config" || die 'Unable to save the tunnel resolution policy'
	if [ "$(defaultv domains engine nftset)" = fakeip ]; then
		if ! refresh || ! runtime_healthy || ! wait_for_dns; then
			restored=1
			uci set "$config.dns.tunnel_resolve=$old" &&
				uci commit "$config" || restored=0
			[ "$restored" = 0 ] || refresh >/dev/null 2>&1 || restored=0
			[ "$restored" = 1 ] ||
				die 'Tunnel resolution failed and automatic rollback was incomplete'
			die 'Unable to apply tunnel resolution; previous setting restored'
		fi
	elif [ "$value" = 1 ]; then
		if ! apply_standard_tunnel_dns strict; then
			restored=1
			uci set "$config.dns.tunnel_resolve=$old" &&
				uci commit "$config" || restored=0
			[ "$restored" = 0 ] || restore_standard_tunnel_dns >/dev/null 2>&1 || restored=0
			[ "$restored" = 1 ] ||
				die 'Tunnel resolution failed and automatic rollback was incomplete'
			die 'Unable to apply tunnel resolution; previous setting restored'
		fi
	else
		if ! restore_standard_tunnel_dns; then
			uci set "$config.dns.tunnel_resolve=$old" &&
				uci commit "$config" || true
			die 'Unable to restore previous DNS settings'
		fi
	fi
}

set_router_traffic() {
	value="${1:-}"
	case "$value" in 0 | 1) ;; *) die 'Expected router traffic value: 0 or 1' ;; esac
	old="$(defaultv domains route_router_traffic 0)"
	[ "$old" = "$value" ] && return 0
	uci set "$config.domains.route_router_traffic=$value" &&
		uci commit "$config" || die 'Unable to save router-originated traffic policy'
	if [ "$(defaultv domains engine nftset)" = fakeip ] &&
	   { ! nft_start || ! runtime_healthy; }; then
		restored=1
		uci set "$config.domains.route_router_traffic=$old" &&
			uci commit "$config" || restored=0
		[ "$restored" = 0 ] || nft_start >/dev/null 2>&1 || restored=0
		[ "$restored" = 1 ] ||
			die 'Router-originated traffic policy failed and automatic rollback was incomplete'
		die 'Unable to apply router-originated traffic policy; previous setting restored'
	fi
}

set_log_level() {
	value="${1:-}"
	case "$value" in trace | debug | info | warn | error) ;;
		*) die 'Expected log level: trace, debug, info, warn or error' ;;
	esac
	old="$(defaultv domains log_level warn)"
	[ "$old" = "$value" ] && return 0
	uci set "$config.domains.log_level=$value" &&
		uci commit "$config" || die 'Unable to save FakeIP log level'
	if [ "$(defaultv domains engine nftset)" = fakeip ] && ! refresh; then
		restored=1
		uci set "$config.domains.log_level=$old" &&
			uci commit "$config" || restored=0
		[ "$restored" = 0 ] || refresh >/dev/null 2>&1 || restored=0
		[ "$restored" = 1 ] ||
			die 'FakeIP log level failed and automatic rollback was incomplete'
		die 'Unable to apply FakeIP log level; previous setting restored'
	fi
}

resolver_diagnostic_inner() {
	duration="$1"
	old="$(defaultv domains log_level warn)"
	restored=0
	restore_level() {
		[ "$restored" = 0 ] || return 0
		uci set "$config.domains.log_level=$old" || return 1
		uci commit "$config" || return 1
		refresh >/dev/null 2>&1 || return 1
		restored=1
	}
	trap 'restore_level >/dev/null 2>&1 || true' EXIT INT TERM HUP
	uci set "$config.domains.log_level=debug" || return 1
	uci commit "$config" || return 1
	if ! refresh; then
		restore_level >/dev/null 2>&1 || true
		return 1
	fi
	write_status running "FakeIP debug logging is active for $duration seconds"
	sleep "$duration"
	if ! restore_level; then
		write_status error 'Diagnostic ended, but the normal FakeIP log level could not be restored'
		return 1
	fi
	trap - EXIT INT TERM HUP
	write_status active "FakeIP diagnostic completed; log level restored to $old"
}

resolver_diagnostic() {
	duration="${1:-60}"
	case "$duration" in '' | *[!0-9]*) die 'Invalid diagnostic duration' ;; esac
	[ "$duration" -ge 30 ] && [ "$duration" -le 300 ] ||
		die 'Diagnostic duration must be 30-300 seconds'
	[ "$(defaultv domains engine nftset)" = fakeip ] ||
		die 'FakeIP diagnostics require Reliable mode'
	# Keep the restoration trap inside a subshell so it cannot replace the
	# outer action-lock trap maintained by with_lock().
	( resolver_diagnostic_inner "$duration" )
}

save_dnsmasq() {
	[ "$(defaultv domains dns_saved 0)" = 1 ] && return 0
	uci set "$config.domains.dns_saved=1"
	uci set "$config.domains.prev_noresolv=$(uci -q get dhcp.@dnsmasq[0].noresolv 2>/dev/null || echo 0)"
	uci set "$config.domains.prev_cachesize=$(uci -q get dhcp.@dnsmasq[0].cachesize 2>/dev/null || echo 150)"
	uci -q delete "$config.domains.prev_server" || true
	for server in $(uci -q get dhcp.@dnsmasq[0].server 2>/dev/null); do
		uci add_list "$config.domains.prev_server=$server"
	done
	uci commit "$config"
}

clear_dnsmasq_snapshot() {
	for option in dns_saved prev_noresolv prev_cachesize prev_server; do
		uci -q delete "$config.domains.$option" || true
	done
	uci commit "$config"
}

use_fakeip_dns() {
	save_dnsmasq
	uci set dhcp.@dnsmasq[0].noresolv='1'
	uci set dhcp.@dnsmasq[0].cachesize='0'
	uci -q delete dhcp.@dnsmasq[0].server || true
	uci add_list "dhcp.@dnsmasq[0].server=$dns_address"
	uci commit dhcp
	/etc/init.d/dnsmasq restart
}

restore_dnsmasq() {
	[ "$(defaultv domains dns_saved 0)" = 1 ] || return 0
	uci set "dhcp.@dnsmasq[0].noresolv=$(defaultv domains prev_noresolv 0)"
	uci set "dhcp.@dnsmasq[0].cachesize=$(defaultv domains prev_cachesize 150)"
	uci -q delete dhcp.@dnsmasq[0].server || true
	for server in $(uci -q get "$config.domains.prev_server" 2>/dev/null); do
		uci add_list "dhcp.@dnsmasq[0].server=$server"
	done
	uci commit dhcp
	/etc/init.d/dnsmasq restart
	clear_dnsmasq_snapshot
}

is_fakeip() {
	printf '%s\n' "$1" | grep -Eq '^198\.(18|19)\.'
}

lookup_address() {
	bounded_nslookup "$1" "$2" |
		sed -n 's/^Address[^:]*:[[:space:]]*//p' |
		grep -E '^[0-9]+\.' | tail -n1
}

selected_test_domain() {
	sed -n '/^[[:space:]]*#/d; /^[[:space:]]*$/d; { s/[[:space:]]//g; p; q; }' \
		"$domain_file"
}

wait_for_dns() {
	tries=0
	while [ "$tries" -lt 15 ]; do
		if listener_ready "$dns_address" "$dns_port"; then
			return 0
		fi
		tries=$((tries + 1))
		sleep 1
	done
	return 1
}

validate_dns_server() {
	server="${1:-$dns_address}"
	selected="$(selected_test_domain)"
	if [ -n "$selected" ]; then
		selected_ip="$(lookup_address "$selected" "$server")"
		is_fakeip "$selected_ip" || {
			printf 'Selected domain did not receive FakeIP: %s -> %s\n' "$selected" "${selected_ip:-none}" >&2
			return 1
		}
	fi
	if [ "$(defaultv dns tunnel_resolve 0)" = 1 ] &&
	   [ "$(defaultv client enabled 0)" = 1 ] &&
	   ! tunnel_route_up; then
		control="$(client_peer_hostnames | head -n1 || true)"
		[ -n "$control" ] || return 0
	else
		control='openwrt.org'
		grep -qx "$control" "$domain_file" 2>/dev/null && control='example.com'
	fi
	control_ip="$(lookup_address "$control" "$server")"
	[ -n "$control_ip" ] && ! is_fakeip "$control_ip" || {
		printf 'Control domain did not receive a real address: %s -> %s\n' "$control" "${control_ip:-none}" >&2
		return 1
	}
}

runtime_healthy() {
	[ "$(defaultv domains engine nftset)" = fakeip ] || return 1
	/etc/init.d/ikev2-domain-router running >/dev/null 2>&1 || return 1
	listener_ready "$dns_address" "$dns_port" || return 1
	listener_ready "$tproxy_address" "$tproxy_port" || return 1
	listener_ready "$tproxy_address" "$direct_tproxy_port" || return 1
	listener_ready "$tproxy_address" "$router_tproxy_port" || return 1
	[ "$(uci -q get dhcp.@dnsmasq[0].server 2>/dev/null || true)" = "$dns_address" ] ||
		return 1
	[ "$(uci -q get dhcp.@dnsmasq[0].cachesize 2>/dev/null || true)" = 0 ] ||
		return 1
	nft_runtime_ready
}

wait_for_query() {
	server="$1"
	domain="$2"
	tries=0
	while [ "$tries" -lt 15 ]; do
		[ -n "$(lookup_address "$domain" "$server")" ] && return 0
		tries=$((tries + 1))
		sleep 1
	done
	return 1
}

repair_runtime() {
	[ "$(defaultv domains engine nftset)" = fakeip ] || return 0
	if ! /etc/init.d/ikev2-domain-router running >/dev/null 2>&1 ||
	   ! listener_ready "$dns_address" "$dns_port" ||
	   ! listener_ready "$tproxy_address" "$tproxy_port" ||
	   ! listener_ready "$tproxy_address" "$direct_tproxy_port" ||
	   ! listener_ready "$tproxy_address" "$router_tproxy_port"; then
		/etc/init.d/ikev2-domain-router restart
		wait_for_dns || return 1
	fi
	validate_dns_server "$dns_address" || return 1
	if ! nft_runtime_ready; then
		nft_start || return 1
	fi
	if [ "$(uci -q get dhcp.@dnsmasq[0].server 2>/dev/null || true)" != "$dns_address" ] ||
	   [ "$(uci -q get dhcp.@dnsmasq[0].cachesize 2>/dev/null || true)" != 0 ]; then
		validate_dns_server "$dns_address"
		use_fakeip_dns
		wait_for_query 127.0.0.1 openwrt.org
		validate_dns_server 127.0.0.1
	fi
	runtime_healthy || return 1
	write_status active 'FakeIP runtime repaired'
}

ensure_runtime() {
	init_config
	[ "$(defaultv domains engine nftset)" = fakeip ] || return 0
	runtime_healthy && return 0
	pid_lock_busy "$lock_dir" && return 0
	with_lock repair_runtime
}

bounded_nslookup() {
	local query_pid watchdog_pid sleeper_pid='' rc=0

	# OpenWrt's BusyBox build does not necessarily include the timeout applet.
	# Keep the health loop bounded without adding another runtime dependency.
	nslookup "$@" 2>/dev/null &
	query_pid=$!
	(
		trap '[ -z "$sleeper_pid" ] || kill "$sleeper_pid" 2>/dev/null; exit 0' TERM INT
		sleep 2 &
		sleeper_pid=$!
		wait "$sleeper_pid" 2>/dev/null || exit 0
		kill "$query_pid" 2>/dev/null || :
	) >/dev/null 2>&1 &
	watchdog_pid=$!
	wait "$query_pid" 2>/dev/null || rc=$?
	kill "$watchdog_pid" 2>/dev/null || :
	wait "$watchdog_pid" 2>/dev/null || :
	return "$rc"
}

# Run the same DNS transport as the live resolver, without its cache or routing
# listeners. This proves a DNS answer, not merely a successful TLS exchange.
tunnel_dns_query() (
	local endpoint="$1" bootstrap="$2" host port path parsed work worker='' attempt=0
	local address="${IKEV2_DNS_PROBE_ADDRESS:-127.0.0.44}"
	parsed="$(parse_tunnel_doh "$endpoint")" || return 1
	IFS="$(printf '\t')" read -r host port path <<EOF
$parsed
EOF
	listener_ready "$address" 53 && return 1
	work="$(mktemp -d)" || return 1
	cleanup_dns_probe() {
		if [ -n "$worker" ]; then
			kill "$worker" 2>/dev/null || true
			# A stuck worker must not hold the DNS action lock indefinitely.
			(sleep 2; kill -KILL "$worker" 2>/dev/null) &
			local reaper=$!
			wait "$worker" 2>/dev/null || true
			kill "$reaper" 2>/dev/null || true
			wait "$reaper" 2>/dev/null || true
		fi
		rm -rf "$work"
	}
	trap cleanup_dns_probe EXIT
	trap 'exit 1' INT TERM
	cat >"$work/config.json" <<EOF
{
  "log": { "disabled": true },
  "dns": {
    "servers": [
      { "type": "udp", "tag": "bootstrap", "server": "${bootstrap%:*}",
        "server_port": ${bootstrap##*:}, "bind_interface": "ipsec-out" },
      { "type": "https", "tag": "probe", "server": "$host", "server_port": $port,
        "path": "$path", "tls": { "enabled": true, "server_name": "$host" },
        "bind_interface": "ipsec-out", "connect_timeout": "2s",
        "domain_resolver": { "server": "bootstrap", "strategy": "ipv4_only" } }
    ],
    "final": "probe", "disable_cache": true
  },
  "inbounds": [{ "type": "direct", "tag": "dns", "listen": "$address", "listen_port": 53 }],
  "route": { "default_domain_resolver": "probe",
    "rules": [{ "inbound": ["dns"], "action": "hijack-dns" }] }
}
EOF
	chmod 600 "$work/config.json"
	"${IKEV2_SING_BOX:-/usr/bin/sing-box}" run -c "$work/config.json" -D "$work" >"$work/log" 2>&1 &
	worker=$!
	while ! listener_ready "$address" 53; do
		kill -0 "$worker" 2>/dev/null || return 1
		[ "$attempt" -lt 3 ] || return 1
		attempt=$((attempt + 1))
		sleep 1
	done
	kill -0 "$worker" 2>/dev/null || return 1
	bounded_nslookup openwrt.org "$address" >"$work/answer" || return 1
	awk '
		/^Name:/ { answer=1; next }
		answer && /^Address[^:]*:/ {
			for (i=1;i<=NF;i++) if ($i ~ /^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$/) found=1
		}
		END { exit !found }
	' "$work/answer"
)

nslookup_has_ipv4() {
	bounded_nslookup "$1" "$2" | awk '
		/^Name:/ { answer=1; next }
		answer && /^Address[^:]*:/ {
			for (i=1;i<=NF;i++) if ($i ~ /^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$/) found=1
		}
		END { exit !found }
	'
}

probe_tunnel_dns() {
	local endpoint="$1" bootstrap preferred attempted_bootstraps=''
	probe_bootstrap=''
	preferred="$(selected_tunnel_bootstrap)"
	# First prove the bootstrap that the running configuration actually uses.
	for bootstrap in "$preferred" $(tunnel_dns_bootstrap); do
		[ -n "$bootstrap" ] || continue
		case " $attempted_bootstraps " in *" $bootstrap "*) continue ;; esac
		attempted_bootstraps="${attempted_bootstraps:+$attempted_bootstraps }$bootstrap"
		if tunnel_dns_query "$endpoint" "$bootstrap"; then
			probe_bootstrap="$bootstrap"
			return 0
		fi
	done
	return 1
}

rendered_tunnel_dns() {
	[ -s "$config_file" ] || return 1
	awk '/"tag": "ikev2-bootstrap"/ { bootstrap=1; next }
		bootstrap && /"server":/ && bootstrap_host == "" { bootstrap_host=$2; gsub(/[",]/, "", bootstrap_host) }
		bootstrap && /"server_port":/ { bootstrap_port=$2; gsub(/,/, "", bootstrap_port); bootstrap=0 }
		/"tag": "ikev2-upstream"/ { found=1; next }
		found && /"server":/ && host == "" { host=$2; gsub(/[",]/, "", host) }
		found && /"server_port":/ { port=$2; gsub(/,/, "", port) }
		found && /"path":/ { path=$2; gsub(/[",]/, "", path); print host "\t" port "\t" path "\t" bootstrap_host "\t" bootstrap_port; exit }' "$config_file"
}

tunnel_dns_check() {
	local selected failures old_state rendered rendered_endpoint state_selected state_configured parsed bootstrap engine
	init_config
	engine="$(defaultv domains engine nftset)"
	[ "$(defaultv client enabled 0)" = 1 ] || return 0
	ip link show ipsec-out >/dev/null 2>&1 || return 0
	validate_tunnel_dns
	selected="$(selected_tunnel_dns)" || return 1
	state_selected="$(sed -n 's/^selected=//p' "$tunnel_dns_state" 2>/dev/null | tail -n1)"
	state_configured="$(sed -n 's/^configured=//p' "$tunnel_dns_state" 2>/dev/null | tail -n1)"
	failures=0
	if [ "$state_selected" = "$selected" ] &&
	   [ "$state_configured" = "$(tunnel_dns_endpoints)" ]; then
		failures="$(sed -n 's/^failures=//p' "$tunnel_dns_state" 2>/dev/null | tail -n1)"
	fi
	case "$failures" in '' | *[!0-9]*) failures=0 ;; esac
	if [ "$engine" != fakeip ]; then
		[ "$(defaultv dns tunnel_resolve 0)" = 1 ] || return 0
		[ "$(defaultv domains paused 0)" != 1 ] || return 0
		tunnel_route_up || return 0
		bootstrap="$(selected_tunnel_bootstrap)"
		if uci -q get dhcp.@dnsmasq[0].server 2>/dev/null | grep -Fq '@ipsec-out' &&
		   nslookup_has_ipv4 openwrt.org 127.0.0.1; then
			save_tunnel_dns_state "$selected" 0 "$bootstrap" 0
			return 0
		fi
		failures=$((failures + 1))
		save_tunnel_dns_state "$selected" "$failures" "$bootstrap" 0
		return 1
	fi
	if probe_tunnel_dns "$selected"; then
		# The active bootstrap was tried first. Change it only after a real DNS
		# failure there and a successful query through another configured one.
		rendered="$(rendered_tunnel_dns 2>/dev/null || true)"
		rendered_endpoint="$(printf '%s\n' "$rendered" | awk -F '\t' 'NF >= 3 { print $1 "\t" $2 "\t" $3 }')"
		parsed="$(parse_tunnel_doh "$selected")"
		bootstrap="$(printf '%s\n' "$rendered" | awk -F '\t' 'NF >= 5 { print $4 ":" $5 }')"
		old_state="$(cat "$tunnel_dns_state" 2>/dev/null || true)"
		save_tunnel_dns_state "$selected" 0 "$probe_bootstrap" 0
		if [ "$rendered_endpoint" != "$parsed" ] || [ "$bootstrap" != "$probe_bootstrap" ]; then
			if ! refresh; then
				printf '%s\n' "$old_state" >"$tunnel_dns_state"
				return 1
			fi
		fi
		return 0
	fi
	failures=$((failures + 1))
	bootstrap="$(selected_tunnel_bootstrap)"
	# An outage never silently switches to a different provider.
	save_tunnel_dns_state "$selected" "$failures" "$bootstrap" 0
	return 1
}

prepare() {
	init_config
	check_config
	nft_start
}

refresh() {
	init_config
	[ "$(defaultv domains engine nftset)" = fakeip ] || return 0
	backup="/tmp/ikev2-domain-router-refresh.$$"
	backup_generated "$backup"
	if ! check_config; then
		restore_generated "$backup"
		rm -rf "$backup"
		write_status error 'New domain rules failed validation; previous rules remain active'
		return 1
	fi
	if ! /etc/init.d/ikev2-domain-router restart ||
	   ! wait_for_dns ||
	   ! validate_dns_server "$dns_address"; then
		restore_generated "$backup"
		/etc/init.d/ikev2-domain-router restart >/dev/null 2>&1 || true
		rm -rf "$backup"
		write_status error 'New domain rules failed at runtime; previous rules restored'
		return 1
	fi
	if ! nft_start || ! runtime_healthy; then
		restore_generated "$backup"
		/etc/init.d/ikev2-domain-router restart >/dev/null 2>&1 || true
		wait_for_dns >/dev/null 2>&1 || true
		nft_start >/dev/null 2>&1 || true
		rm -rf "$backup"
		write_status error 'New domain TProxy runtime failed; previous rules restored'
		return 1
	fi
	rm -rf "$backup"
	write_status active 'FakeIP domain rules refreshed'
}

refresh_rules() {
	init_config
	[ "$(defaultv domains engine nftset)" = fakeip ] || return 0
	# Local rule-sets are watched and reloaded by sing-box. A service/domain-list
	# edit therefore does not need to restart the resolver, discard its in-memory
	# cache or pause DNS. Configuration changes still use the full refresh path.
	if ! runtime_healthy; then
		refresh
		return $?
	fi
	backup="/tmp/ikev2-domain-rules.$$"
	if [ -s "$ruleset_file" ]; then
		cp "$ruleset_file" "$backup" || return 1
	else
		: >"$backup"
	fi
	if ! ( render_ruleset ); then
		rm -f "$backup"
		write_status error 'New domain rules failed validation; previous rules remain active'
		return 1
	fi
	if [ -s "$backup" ] && cmp -s "$backup" "$ruleset_file"; then
		rm -f "$backup"
		write_status active 'FakeIP domain rules are unchanged'
		return 0
	fi
	# The file watcher is asynchronous. Give it one tick, then verify that the
	# resolver still applies the current policy. A bounded lookup prevents a
	# broken resolver from holding the global action lock indefinitely.
	sleep 1
	attempt=0
	while [ "$attempt" -lt 5 ]; do
		if validate_dns_server "$dns_address"; then
			rm -f "$backup"
			write_status active 'FakeIP domain rules reloaded without restarting DNS'
			return 0
		fi
		attempt=$((attempt + 1))
		sleep 1
	done
	if [ -s "$backup" ]; then
		if ! cp "$backup" "${ruleset_file}.restore" ||
		   ! mv "${ruleset_file}.restore" "$ruleset_file"; then
			rm -f "${ruleset_file}.restore" "$backup"
			write_status error 'New domain rules failed and the previous rules could not be restored'
			return 1
		fi
	else
		rm -f "$ruleset_file" || {
			rm -f "$backup"
			write_status error 'New domain rules failed and the empty previous policy could not be restored'
			return 1
		}
	fi
	rm -f "$backup"
	# Fall back to the existing transactional restart. It backs up the restored
	# ruleset first, so a failed runtime validation still returns to the exact
	# policy that was active before this update.
	refresh
}

adopt_upstream() {
	init_config
	[ "$(defaultv domains engine nftset)" = fakeip ] || return 0
	rollback="/tmp/ikev2-domain-router-upstream.$$"
	uci export "$config" >"$rollback"
	clear_dnsmasq_snapshot
	save_dnsmasq
	if ! refresh ||
	   ! use_fakeip_dns ||
	   ! wait_for_query 127.0.0.1 openwrt.org ||
	   ! validate_dns_server 127.0.0.1; then
		uci import "$config" <"$rollback"
		uci commit "$config"
		refresh >/dev/null 2>&1 || true
		use_fakeip_dns >/dev/null 2>&1 || true
		rm -f "$rollback"
		write_status error 'DNS upstream update failed; previous FakeIP resolver restored'
		return 1
	fi
	rm -f "$rollback"
	write_status active 'FakeIP DNS upstream updated'
}

activate() {
	init_config
	check_config
	uci set "$config.domains.engine=fakeip"
	uci commit "$config"
	if ! /etc/init.d/ikev2-domain-router enable >/dev/null 2>&1 ||
	   ! /etc/init.d/ikev2-domain-router restart; then
		uci set "$config.domains.engine=nftset"
		uci commit "$config"
		/etc/init.d/ikev2-domain-router stop >/dev/null 2>&1 || true
		/etc/init.d/ikev2-domain-router disable >/dev/null 2>&1 || true
		write_status error 'FakeIP service could not be enabled; standard routing was restored'
		return 1
	fi
	if ! wait_for_dns || ! validate_dns_server "$dns_address"; then
		uci set "$config.domains.engine=nftset"
		uci commit "$config"
		/etc/init.d/ikev2-domain-router stop >/dev/null 2>&1 || true
		/etc/init.d/ikev2-domain-router disable >/dev/null 2>&1 || true
		write_status error 'FakeIP resolver validation failed; existing DNS was not changed'
		return 1
	fi

	if ! nft_start; then
		uci set "$config.domains.engine=nftset"
		uci commit "$config"
		/etc/init.d/ikev2-domain-router stop >/dev/null 2>&1 || true
		/etc/init.d/ikev2-domain-router disable >/dev/null 2>&1 || true
		nft_stop
		write_status error 'TProxy setup failed; existing DNS was not changed'
		return 1
	fi

	if ! use_fakeip_dns ||
	   ! wait_for_query 127.0.0.1 openwrt.org ||
	   ! validate_dns_server 127.0.0.1; then
		restored=1
		restore_dnsmasq || restored=0
		nft_stop
		uci set "$config.domains.engine=nftset"
		uci commit "$config"
		/etc/init.d/ikev2-domain-router stop >/dev/null 2>&1 || true
		/etc/init.d/ikev2-domain-router disable >/dev/null 2>&1 || true
		if [ "$restored" = 1 ]; then
			write_status error 'DNS cutover failed; previous resolver restored'
		else
			write_status error 'DNS cutover failed and resolver rollback was incomplete'
		fi
		return 1
	fi
	write_status active 'FakeIP domain routing is active'
}

deactivate() {
	restore_dnsmasq || {
		write_status error 'Unable to restore DNS before disabling FakeIP routing'
		return 1
	}
	nft_stop
	uci set "$config.domains.engine=nftset"
	uci commit "$config"
	/etc/init.d/ikev2-domain-router stop >/dev/null 2>&1 || return 1
	/etc/init.d/ikev2-domain-router disable >/dev/null 2>&1 || return 1
	if [ "$(defaultv dns tunnel_resolve 0)" = 1 ] &&
	   [ "$(defaultv client enabled 0)" = 1 ] &&
	   [ "$(defaultv domains paused 0)" != 1 ]; then
		apply_standard_tunnel_dns sync || true
	fi
	write_status disabled 'Standard nftset domain routing is active'
}

# Pause differs from deactivate: deactivate switches the engine to nftset and
# keeps routing selected traffic, while pause stops interception altogether and
# leaves the engine setting untouched, so resume restores exactly what was
# configured rather than a different mode.
pause_routing() {
	restore_dnsmasq || {
		write_status error 'Unable to restore DNS before pausing FakeIP routing'
		return 1
	}
	nft_stop
	/etc/init.d/ikev2-domain-router stop >/dev/null 2>&1 || return 1
	/etc/init.d/ikev2-domain-router disable >/dev/null 2>&1 || return 1
	write_status paused 'FakeIP routing is paused; selected names resolve normally'
}

resume_routing() {
	init_config
	check_config
	if ! /etc/init.d/ikev2-domain-router enable >/dev/null 2>&1 ||
	   ! /etc/init.d/ikev2-domain-router restart; then
		write_status error 'FakeIP service could not be resumed'
		return 1
	fi
	# The listener binds before sing-box can answer: its first upstream query
	# still has to complete. A single probe here failed on a cold start and the
	# health watcher repaired it a cycle later, so resume reported an error for
	# something that worked. Give the first answer a bounded moment.
	if ! wait_for_dns; then
		write_status error 'FakeIP resolver did not come back after resume'
		return 1
	fi
	resume_tries=0
	while ! validate_dns_server "$dns_address"; do
		resume_tries=$((resume_tries + 1))
		if [ "$resume_tries" -ge 10 ]; then
			write_status error 'FakeIP resolver did not answer after resume'
			return 1
		fi
		sleep 2
	done
	if ! nft_start; then
		write_status error 'TProxy could not be restored after resume'
		return 1
	fi
	if ! use_fakeip_dns || ! wait_for_query 127.0.0.1 openwrt.org ||
	   ! validate_dns_server 127.0.0.1; then
		restore_dnsmasq >/dev/null 2>&1 || true
		write_status error 'DNS cutover failed after resume'
		return 1
	fi
	write_status active 'FakeIP routing resumed'
}

fallback() {
	restore_dnsmasq || {
		write_status error 'FakeIP startup failed and previous DNS could not be restored'
		return 1
	}
	nft_stop
	uci set "$config.domains.engine=nftset"
	uci commit "$config"
	write_status error 'FakeIP startup failed; previous DNS was restored'
}

run_async() {
	action="$1"
	ACTION_ID="${2:-}"
	shift 2
	exec >>"$log_file" 2>&1
	write_status running "Domain-routing action: $action"
	if with_lock "$action" "$@"; then
		return 0
	fi
	write_status error "Domain-routing action failed: $action"
	return 1
}

schedule() {
	action="$1"
	shift
	ACTION_ID="$(date +%s)-$$"
	write_status running "Starting domain-routing action: $action"
	if command -v start-stop-daemon >/dev/null 2>&1; then
		if ! start-stop-daemon -b -q -S -x "$0" -- _run "$action" "$ACTION_ID" "$@"; then
			write_status error "Unable to start domain-routing action: $action"
			return 1
		fi
	else
		setsid "$0" _run "$action" "$ACTION_ID" "$@" </dev/null >/dev/null 2>&1 &
	fi
	printf 'action_id=%s\n' "$ACTION_ID"
}

status() {
	local engine
	init_config
	engine="$(defaultv domains engine nftset)"
	printf 'engine=%s\n' "$engine"
	printf 'routing_mode=%s\n' "$(defaultv domains routing_mode split)"
	printf 'route_router_traffic=%s\n' "$(defaultv domains route_router_traffic 0)"
	printf 'log_level=%s\n' "$(defaultv domains log_level warn)"
	printf 'system_log_size=%s\n' "$(uci -q get 'system.@system[0].log_size' 2>/dev/null || echo 0)"
	printf 'dnsmasq_upstream=%s\n' "$(uci -q get dhcp.@dnsmasq[0].server 2>/dev/null || true)"
	printf 'dnsmasq_cache=%s\n' "$(uci -q get dhcp.@dnsmasq[0].cachesize 2>/dev/null || true)"
	if [ "$engine" = fakeip ]; then
		printf 'service=%s\n' "$(/etc/init.d/ikev2-domain-router running >/dev/null 2>&1 &&
			echo running || echo stopped)"
		printf 'nft=%s\n' "$(nft list table inet "$nft_table" >/dev/null 2>&1 && echo active || echo missing)"
		printf 'rule=%s\n' "$(ip -4 rule show | grep -q "fwmark $tproxy_mark/$tproxy_mask.*lookup $tproxy_table" &&
			echo active || echo missing)"
		printf 'healthy=%s\n' "$(runtime_healthy && echo yes || echo no)"
	else
		printf 'service=na\nnft=na\nrule=na\nhealthy=na\n'
	fi
	cat "$state_file" 2>/dev/null || true
}

case "${1:-}" in
	render) init_config; render_config ;;
	check) init_config; check_config ;;
	prepare) prepare ;;
	refresh) with_lock refresh >>"$log_file" 2>&1 ;;
	refresh-rules) with_lock refresh_rules >>"$log_file" 2>&1 ;;
	snapshot) with_lock snapshot_generated "${2:-}" >>"$log_file" 2>&1 ;;
	restore-snapshot) with_lock restore_generated_snapshot "${2:-}" >>"$log_file" 2>&1 ;;
	adopt-upstream) with_lock adopt_upstream >>"$log_file" 2>&1 ;;
	activate) with_lock activate >>"$log_file" 2>&1 ;;
	deactivate) with_lock deactivate >>"$log_file" 2>&1 ;;
	fallback) fallback >>"$log_file" 2>&1 ;;
	activate-async) schedule activate ;;
	deactivate-async) schedule deactivate ;;
	refresh-async) schedule refresh ;;
	diagnostic-start)
		case "${2:-60}" in '' | *[!0-9]*) die 'Invalid diagnostic duration' ;; esac
		[ "${2:-60}" -ge 30 ] && [ "${2:-60}" -le 300 ] ||
			die 'Diagnostic duration must be 30-300 seconds'
		schedule resolver_diagnostic "${2:-60}"
		;;
	_run)
		shift
		run_async "$@"
		;;
	ensure) ensure_runtime >>"$log_file" 2>&1 ;;
	tunnel-dns-check) with_lock tunnel_dns_check >>"$log_file" 2>&1 ;;
	sync-tunnel-dns) init_config; with_lock sync_tunnel_dns "${2:-sync}" >>"$log_file" 2>&1 ;;
	restore-tunnel-dns) init_config; with_lock restore_standard_tunnel_dns >>"$log_file" 2>&1 ;;
	nft-start) nft_start ;;
	nft-stop) nft_stop ;;
	status) status ;;
	pause) with_lock pause_routing ;;
	resume) with_lock resume_routing ;;
	router-traffic) init_config; with_lock set_router_traffic "${2:-}" ;;
	tunnel-resolve) init_config; with_lock set_tunnel_resolve "${2:-}" ;;
	log-level) init_config; with_lock set_log_level "${2:-}" ;;
	*)
		die 'Usage: ikev2-domain-router {render|check|prepare|refresh|refresh-rules|snapshot DIR|restore-snapshot DIR|adopt-upstream|activate|deactivate|pause|resume|fallback|activate-async|deactivate-async|refresh-async|diagnostic-start 30..300|ensure|tunnel-dns-check|sync-tunnel-dns [sync|probe]|restore-tunnel-dns|nft-start|nft-stop|status|router-traffic 0|1|tunnel-resolve 0|1|log-level LEVEL}'
		;;
esac
