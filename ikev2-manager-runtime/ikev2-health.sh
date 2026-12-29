#!/bin/sh
# SPDX-License-Identifier: MIT
# Copyright (c) 2026 Nikitid

[ "$#" -eq 0 ] || {
	printf '%s\n' 'usage: ikev2-health' >&2
	exit 2
}

runtime_lib_dir="${IKEV2_RUNTIME_LIB_DIR:-/usr/libexec/ikev2-manager.d}"
action_lock_dir="${IKEV2_ACTION_LOCK:-/var/run/ikev2-action.lock}"
action_lock_status="${IKEV2_ACTION_LOCK_STATUS:-/var/run/ikev2-action.lock.status}"
. "$runtime_lib_dir/actions.sh"

status_file='/var/run/ikev2-health.status'
volatile_set_dump='/var/run/pbr-ikev2-set4.dump'
persistent_set_dump='/etc/ikev2-manager/pbr-set4.dump'
volatile_set6_dump='/var/run/pbr-ikev2-set6.dump'
persistent_set6_dump='/etc/ikev2-manager/pbr-set6.dump'
probe_state='/var/run/ikev2-health-probe.state'
probe_interval=20
down_failures_state='/var/run/ikev2-down-failures.state'
dns_probe_state='/var/run/ikev2-dns-segments-probe.state'
dns_probe_interval=60
tunnel_dns_probe_state='/var/run/ikev2-tunnel-dns-probe.state'
tunnel_dns_probe_interval=60
wan_dns_probe_state='/var/run/ikev2-wan-dns-probe.state'
wan_dns_probe_interval=60
pbr_dump_state='/var/run/ikev2-pbr-dump.state'
pbr_dump_interval=60
community_refresh_state='/var/run/ikev2-community-refresh.state'
community_refresh_interval=900

has_proxy4() {
	printf '%s' "$1" | grep -q 'name=proxy4[^{}]* state=INSTALLED'
}

tunnel_probe() {
	local trace ip loc
	probe_exit_ip=''
	probe_exit_loc=''
	# Both endpoints can stall. Keep the probe bounded so a slow uplink cannot
	# delay DNS, PBR and fail-closed checks later in the coordinator cycle.
	trace="$(curl -4fsS --interface ipsec-out \
		--connect-timeout 3 --max-time 5 \
		https://1.1.1.1/cdn-cgi/trace 2>/dev/null || true)"
	ip="$(printf '%s\n' "$trace" | sed -n 's/^ip=\([0-9.]*\).*/\1/p' | head -n1)"
	if [ -n "$ip" ]; then
		loc="$(printf '%s\n' "$trace" | sed -n 's/^loc=\([A-Za-z][A-Za-z]\).*/\1/p' | head -n1)"
		probe_exit_ip="$ip"
		probe_exit_loc="$loc"
		return 0
	fi
	ip="$(curl -4fsS --interface ipsec-out \
		--connect-timeout 3 --max-time 5 \
		https://checkip.amazonaws.com 2>/dev/null |
		sed -n 's/^\([0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*\).*/\1/p' | head -n1)"
	if [ -n "$ip" ]; then
		probe_exit_ip="$ip"
		return 0
	fi
	return 1
}

load_probe_state() {
	probe_last=0
	failures=0
	exit_ip=''
	exit_loc=''
	[ -r "$probe_state" ] || return 0
	while IFS='=' read -r k v; do
		case "$k" in
			last) probe_last="$v" ;;
			failures) failures="$v" ;;
			exit_ip) exit_ip="$v" ;;
			exit_loc) exit_loc="$v" ;;
		esac
	done <"$probe_state"
	case "$probe_last" in '' | *[!0-9]*) probe_last=0 ;; esac
	case "$failures" in '' | *[!0-9]*) failures=0 ;; esac
}

save_probe() {
	{
		printf 'last=%s\n' "$1"
		printf 'failures=%s\n' "$2"
		[ -z "${3:-}" ] || printf 'exit_ip=%s\n' "$3"
		[ -z "${4:-}" ] || printf 'exit_loc=%s\n' "$4"
	} >"${probe_state}.new"
	mv "${probe_state}.new" "$probe_state"
}

periodic_due() {
	now="$1"
	state="$2"
	interval="$3"
	last="$(cat "$state" 2>/dev/null || echo 0)"
	case "$last" in '' | *[!0-9]*) last=0 ;; esac
	[ $((now - last)) -ge "$interval" ]
}

mark_periodic() {
	printf '%s\n' "$1" >"${2}.new"
	mv "${2}.new" "$2"
}

domain_set_name() {
	local family="$1"
	nft list table inet fw4 2>/dev/null |
		sed -n "s/^[[:space:]]*set \(pbr_ikev2out_${family}_dst_ip_[^[:space:]]*\) {.*/\1/p" |
		grep -v '_user$' | head -n1
}

# Persist the PBR domain set so pbr.user.ikev2out can restore it after a
# firewall/pbr restart. Without this, clients with warm DNS caches can bypass
# policy until dnsmasq repopulates the IPv4 and IPv6 sets.
dump_pbr_set() {
	local family="$1" dump="$2" set_name
	set_name="$(domain_set_name "$family")"
	[ -n "$set_name" ] || return 0
	nft list set inet fw4 "$set_name" 2>/dev/null |
		sed -n '/elements = {/,/}/p' | tr -d '\n\t' |
		sed 's/.*{//; s/}.*//' | tr ',' '\n' |
		tr -d ' ' | grep -v '^$' >"${dump}.new" || :
	if [ -s "${dump}.new" ]; then
		mv "${dump}.new" "$dump"
	else
		rm -f "${dump}.new"
	fi
}

ipv6_pbr_enabled() {
	[ "$(uci -q get pbr.config.ipv6_enabled 2>/dev/null || echo 0)" = 1 ]
}

auto_recover_cooldown() {
	local cd
	cd="$(uci -q get ikev2-manager.client.reconnect_cooldown 2>/dev/null || echo 15)"
	case "$cd" in '' | *[!0-9]*) cd=15 ;; esac
	[ "$cd" -ge 60 ] || cd=60
	printf '%s\n' "$cd"
}

dump_pbr_sets() {
	dump_pbr_set 4 "$volatile_set_dump"
	if ipv6_pbr_enabled; then
		dump_pbr_set 6 "$volatile_set6_dump"
	fi
}

persist_pbr_sets() {
	dump_pbr_sets
	mkdir -p "${persistent_set_dump%/*}"
	if [ -s "$volatile_set_dump" ]; then
		cp "$volatile_set_dump" "${persistent_set_dump}.new"
		chmod 600 "${persistent_set_dump}.new"
		mv "${persistent_set_dump}.new" "$persistent_set_dump"
	fi
	if ipv6_pbr_enabled && [ -s "$volatile_set6_dump" ]; then
		cp "$volatile_set6_dump" "${persistent_set6_dump}.new"
		chmod 600 "${persistent_set6_dump}.new"
		mv "${persistent_set6_dump}.new" "$persistent_set6_dump"
	fi
}

service_cidr_policy_healthy() {
	[ -s /etc/pbr-ikev2-service-cidrs.txt ] || return 0
	[ "$(uci -q get pbr.ikev2pbr_service_cidrs.enabled)" = 1 ] || return 1
	nft list chain inet fw4 pbr_prerouting 2>/dev/null |
		grep -q 'comment "IKEv2 PBR service networks"'
}

ensure_discord_voice_policy() {
	[ -x /usr/libexec/ikev2-discord-voice ] || return 0
	/usr/libexec/ikev2-discord-voice check >/dev/null 2>&1 && return 0
	action_lock_busy && return 0
	/usr/libexec/ikev2-discord-voice sync >/dev/null 2>&1 || :
}

ensure_device_routing_policy() {
	[ -x /usr/libexec/ikev2-device-routing ] || return 0
	/usr/libexec/ikev2-device-routing check >/dev/null 2>&1 && return 0
	action_lock_busy && return 0
	/usr/libexec/ikev2-device-routing sync >/dev/null 2>&1 || :
}

# Persist once during an orderly reboot/service stop. Keeping the hot runtime
# dump in /var/run avoids flash writes every 15 seconds, while the shutdown
# snapshot lets warm client DNS caches survive the next boot without leaking.
health_lock="${IKEV2_HEALTH_LOCK:-/var/run/ikev2-health.lock}"
if ! pid_lock_acquire "$health_lock"; then
	printf '%s\n' 'ikev2-health is already running' >&2
	exit 1
fi

health_cleanup() {
	trap - EXIT INT TERM
	persist_pbr_sets
	pid_lock_release "$health_lock"
}

trap 'health_cleanup; exit 0' INT TERM
trap 'health_cleanup' EXIT

while true; do
	if [ "$(uci -q get ikev2-manager.globals.configured)" != 1 ]; then
		printf 'state=disabled updated=%s\n' "$(date +%s)" >"$status_file"
		sleep 60
		continue
	fi
	# Configuration transactions own the global action lock. Leave their DNS,
	# PBR, nftables and strongSwan snapshots untouched; the next watcher pass
	# reconciles runtime after the transaction has committed or rolled back.
	if action_lock_busy; then
		sleep 5
		continue
	fi

	# A pause is an operator decision, not a fault. Repairing the FakeIP runtime
	# or the device policy through it would silently undo exactly what was asked
	# for, and the pause would report success while traffic kept using the
	# tunnel.
	if [ "$(uci -q get ikev2-manager.domains.paused 2>/dev/null || echo 0)" = 1 ]; then
		sleep 15
		continue
	fi

	if [ "$(uci -q get ikev2-manager.domains.engine)" = fakeip ] &&
	   [ -x /usr/libexec/ikev2-domain-router ]; then
		/usr/libexec/ikev2-domain-router ensure >/dev/null 2>&1 || :
	fi
	# Missing PBR policy is reported, never rebuilt by the watchdog. Current PBR
	# releases disable forwarding while rebuilding; only an explicit Apply may
	# start that router-wide transaction.
	routing_policy_state=ok
	service_cidr_policy_healthy || routing_policy_state=degraded
	ensure_discord_voice_policy
	ensure_device_routing_policy

	/etc/init.d/ikev2-xfrm start

	client_enabled="$(uci -q get ikev2-manager.client.enabled || echo 0)"
	raw="$(swanctl --list-sas --raw 2>/dev/null || true)"
	if [ "$client_enabled" != 1 ]; then
		rm -f /var/run/ikev2-vip4 "$down_failures_state"
		/usr/share/pbr/pbr.user.ikev2out || :
		state=client-disabled
		[ "$routing_policy_state" = ok ] || state=degraded
		printf 'state=%s updated=%s routing_policy=%s\n' \
			"$state" "$(date +%s)" "$routing_policy_state" >"$status_file"
	fi

	# strongSwan normally owns reconnects. Its boot-time start_action can run
	# before WAN is usable, however, and that initial failure is not reliably
	# retried. ensure-client is idempotent, locked and rate-limited, so the
	# watcher safely fills that gap without racing manual actions or hotplug.
	if [ "$client_enabled" = 1 ] && ! has_proxy4 "$raw"; then
		/usr/libexec/ikev2-manager ensure-client >/dev/null 2>&1 || :
		raw="$(swanctl --list-sas --raw 2>/dev/null || true)"
	fi

	if [ "$client_enabled" = 1 ] && has_proxy4 "$raw"; then
		rm -f "$down_failures_state"
		if /usr/libexec/ikev2-sync-vips &&
			/usr/share/pbr/pbr.user.ikev2out; then
			now="$(date +%s)"
			load_probe_state
			if [ $((now - probe_last)) -ge "$probe_interval" ]; then
				if tunnel_probe; then
					failures=0
					exit_ip="$probe_exit_ip"
					exit_loc="$probe_exit_loc"
				else
					failures=$((failures + 1))
				fi
				save_probe "$now" "$failures" "$exit_ip" "$exit_loc"
			fi
			# Public endpoints are independent third parties. Probe failures are
			# telemetry by default and never tear down an SA unless auto_recover=1.
			state=up
			[ "$routing_policy_state" = ok ] && [ "$failures" = 0 ] || state=degraded
			printf 'state=%s updated=%s probe_failures=%s routing_policy=%s exit_ip=%s exit_loc=%s\n' \
				"$state" "$now" "$failures" "$routing_policy_state" "$exit_ip" "$exit_loc" >"$status_file"
			if [ "$failures" -ge 3 ] &&
			   [ "$(uci -q get ikev2-manager.client.auto_recover 2>/dev/null || echo 0)" = 1 ] &&
			   ip -4 route show table main default 2>/dev/null | grep -q .; then
				recover_cooldown="$(auto_recover_cooldown)"
				if periodic_due "$now" /var/run/ikev2-auto-recover.state "$recover_cooldown"; then
					mark_periodic "$now" /var/run/ikev2-auto-recover.state
					logger -t ikev2-health "tunnel data probe failed $failures times; running auto-recover" || :
					/usr/libexec/ikev2-manager auto-recover >/dev/null 2>&1 || :
					save_probe "$now" 0 "" ""
				fi
			fi
		else
			printf 'state=degraded updated=%s\n' "$(date +%s)" >"$status_file"
		fi
	elif [ "$client_enabled" = 1 ]; then
		rm -f "$probe_state"
		rm -f /var/run/ikev2-vip4
		/usr/share/pbr/pbr.user.ikev2out || :
		down_now="$(date +%s)"
		printf 'state=down updated=%s\n' "$down_now" >"$status_file"
		# When the current gateway stays down while WAN is reachable, rotate to
		# configured backup servers once three consecutive checks fail.
		if ip -4 route show table main default 2>/dev/null | grep -q .; then
			down_failures="$(cat "$down_failures_state" 2>/dev/null || echo 0)"
			case "$down_failures" in '' | *[!0-9]*) down_failures=0 ;; esac
			down_failures=$((down_failures + 1))
			printf '%s\n' "$down_failures" >"${down_failures_state}.new"
			mv "${down_failures_state}.new" "$down_failures_state"
			if [ "$down_failures" -ge 3 ] &&
			   [ "$(uci -q get ikev2-manager.client.auto_recover 2>/dev/null || echo 0)" = 1 ] &&
			   [ -n "$(uci -q get ikev2-manager.client.backup_servers 2>/dev/null || true)" ]; then
				recover_cooldown="$(auto_recover_cooldown)"
				if periodic_due "$down_now" /var/run/ikev2-auto-recover.state "$recover_cooldown"; then
					mark_periodic "$down_now" /var/run/ikev2-auto-recover.state
					logger -t ikev2-health "tunnel down for $down_failures checks; rotating via auto-recover" || :
					/usr/libexec/ikev2-manager auto-recover >/dev/null 2>&1 || :
					rm -f "$down_failures_state"
				fi
			fi
		else
			rm -f "$down_failures_state"
		fi
	fi

	loop_now="$(date +%s)"
	if periodic_due "$loop_now" "$dns_probe_state" "$dns_probe_interval"; then
		/usr/libexec/ikev2-manager-system dns-segments-check >/dev/null 2>&1 || :
		mark_periodic "$loop_now" "$dns_probe_state"
	fi
	if periodic_due "$loop_now" "$tunnel_dns_probe_state" "$tunnel_dns_probe_interval"; then
		/usr/libexec/ikev2-domain-router tunnel-dns-check >/dev/null 2>&1 || :
		mark_periodic "$loop_now" "$tunnel_dns_probe_state"
	fi
	if periodic_due "$loop_now" "$wan_dns_probe_state" "$wan_dns_probe_interval"; then
		/usr/libexec/ikev2-manager-system _dns-wan-refresh >/dev/null 2>&1 || :
		mark_periodic "$loop_now" "$wan_dns_probe_state"
	fi
	if periodic_due "$loop_now" "$pbr_dump_state" "$pbr_dump_interval"; then
		dump_pbr_sets
		mark_periodic "$loop_now" "$pbr_dump_state"
	fi
	# Service lists refresh on their own schedule. The helper decides whether a
	# refresh is due (after boot, then daily) and queues it detached, so this
	# check costs a file read and never delays the probes above.
	if periodic_due "$loop_now" "$community_refresh_state" "$community_refresh_interval"; then
		[ ! -x /usr/libexec/ikev2-domains-community ] ||
			/usr/libexec/ikev2-domains-community refresh-if-due >/dev/null 2>&1 || :
		mark_periodic "$loop_now" "$community_refresh_state"
	fi
	sleep 15
done
