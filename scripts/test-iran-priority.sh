#!/bin/sh
# SPDX-License-Identifier: MIT
set -eu
root="$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT INT TERM
mkdir -p "$work/bin" "$work/iran"
printf 'ir\n' >"$work/iran/iran-domains.txt"
: >"$work/iran/iran-cidrs.txt"
cat >"$work/bin/uci" <<'EOF'
#!/bin/sh
case "$*" in
	'-q get ikev2-manager.domains.iran_direct') printf '%s\n' "${TEST_IRAN_ENABLED:-1}" ;;
	'-q get ikev2-manager.globals.wan_interface') printf '%s\n' "${TEST_WAN_IFACE:-wan}" ;;
	'-q get ikev2-manager.domains.engine') printf '%s\n' "${TEST_DOMAIN_ENGINE:-nftset}" ;;
	'-q get ikev2-manager.domains.routing_mode') printf '%s\n' "${TEST_ROUTING_MODE:-split}" ;;
	'-q get pbr.config.ipv6_enabled') printf '%s\n' "${TEST_PBR_IPV6:-0}" ;;
	*) exit 1 ;;
esac
EOF
cat >"$work/bin/ip" <<'EOF'
#!/bin/sh
[ "$*" = '-4 rule show' ] || exit 1
[ "${TEST_MISSING_VPN:-0}" != 1 ] || exit 0
echo '29999: from all fwmark 0x50000/0xff0000 lookup pbr_ikev2out'
[ "${TEST_MISSING_WAN_RULE:-0}" = 1 ] || echo "30000: from all fwmark 0x90000/0xff0000 lookup pbr_${TEST_WAN_IFACE:-wan}"
EOF
chmod 755 "$work/bin/uci" "$work/bin/ip"
export PATH="$work/bin:$PATH" IKEV2_IRAN_DIR="$work/iran"
export nftTempFile="$work/pbr.nft" packageDnsmasqFile="$work/pbr.dnsmasq"
export TEST_IRAN_INCLUDE="$root/ikev2-manager-runtime/pbr.user.ikev2-iran"
reset_rules() {
	wan_name="${TEST_WAN_IFACE:-wan}"
	cat >"$nftTempFile" <<EOF
add rule inet fw4 pbr_prerouting meta mark & 0xff0000 != 0 return
add rule inet fw4 pbr_prerouting ip daddr @pbr_${wan_name}_4_dst_ip_user goto pbr_mark_0x090000
EOF
	: >"$packageDnsmasqFile"
}
# Real OpenWrt PBR overrides nft() to append statements to nftTempFile (or
# /var/run/pbr.nft.user on 25.12 ucode PBR). Passing `-f` breaks PBR!
run_include() {
	sh -eu -c '
		nft() {
			if [ "${1:-}" = -f ]; then
				echo "pbr nft() wrapper cannot accept -f" >&2
				exit 99
			fi
			printf "%s\n" "$*" >>"${TEST_NFT_OUT:-$nftTempFile}"
		}
		. "$TEST_IRAN_INCLUDE"
	'
}

# IPv4-only (default pbr.config.ipv6_enabled=0): emit IPv4 nftset only and skip IPv6 CIDRs.
printf '%s\n' 2.144.0.0/14 5.22.0.0/17 2a14:9b00::/29 >"$work/iran/iran-cidrs.txt"
reset_rules
run_include
grep -Fxq 'nftset=/ir/4#inet#fw4#pbr_wan_4_dst_ip_user' "$packageDnsmasqFile"
grep -Fxq 'add element inet fw4 pbr_wan_4_dst_ip_user { 2.144.0.0/14, 5.22.0.0/17 }' "$nftTempFile"
! grep -Fq 'pbr_wan_6_dst_ip_user' "$nftTempFile"

# IPv6 enabled (pbr.config.ipv6_enabled=1): include both IPv4 and IPv6 sets.
reset_rules
TEST_PBR_IPV6=1 run_include
grep -Fxq 'nftset=/ir/4#inet#fw4#pbr_wan_4_dst_ip_user,6#inet#fw4#pbr_wan_6_dst_ip_user' "$packageDnsmasqFile"
grep -Fxq 'add element inet fw4 pbr_wan_4_dst_ip_user { 2.144.0.0/14, 5.22.0.0/17 }' "$nftTempFile"
grep -Fxq 'add element inet fw4 pbr_wan_6_dst_ip_user { 2a14:9b00::/29 }' "$nftTempFile"

# Custom WAN interface (wan2) uses pbr_wan2_* sets.
TEST_WAN_IFACE=wan2 reset_rules
TEST_WAN_IFACE=wan2 run_include
grep -Fxq 'nftset=/ir/4#inet#fw4#pbr_wan2_4_dst_ip_user' "$packageDnsmasqFile"
grep -Fxq 'add element inet fw4 pbr_wan2_4_dst_ip_user { 2.144.0.0/14, 5.22.0.0/17 }' "$nftTempFile"

# FakeIP split mode skips redundant dnsmasq nftset= lines (sing-box handles domains);
# FakeIP global mode keeps them so .ir domains on non-Iran IPs stay on WAN.
reset_rules
TEST_DOMAIN_ENGINE=fakeip TEST_ROUTING_MODE=split run_include
[ ! -s "$packageDnsmasqFile" ]
grep -Fxq 'add element inet fw4 pbr_wan_4_dst_ip_user { 2.144.0.0/14, 5.22.0.0/17 }' "$nftTempFile"
reset_rules
TEST_DOMAIN_ENGINE=fakeip TEST_ROUTING_MODE=global run_include
grep -Fxq 'nftset=/ir/4#inet#fw4#pbr_wan_4_dst_ip_user' "$packageDnsmasqFile"

# OpenWrt 25.12 ucode PBR does not export nftTempFile; derive WAN fwmark from ip rule.
ucode_nft="$work/ucode.nft"
: >"$ucode_nft"
(unset nftTempFile; TEST_NFT_OUT="$ucode_nft" run_include)
grep -Fxq 'add element inet fw4 pbr_wan_4_dst_ip_user { 2.144.0.0/14, 5.22.0.0/17 }' "$ucode_nft"
grep -Fq 'meta mark & 0xff0000 == 0x50000 ip daddr @pbr_wan_4_dst_ip_user meta mark set meta mark & 0xff00ffff | 0x90000 counter return comment "ikev2-iran:priority"' "$ucode_nft"

: >"$work/iran/iran-cidrs.txt"
reset_rules
run_include
python3 - "$nftTempFile" <<'PY'
import re, sys
from pathlib import Path
rules = Path(sys.argv[1]).read_text()
priority = re.search(r'^insert rule inet fw4 pbr_prerouting meta mark & (0x[0-9a-f]+) == (0x[0-9a-f]+) ip daddr @pbr_wan_4_dst_ip_user counter goto (pbr_mark_0x[0-9a-f]+) comment "ikev2-iran:priority"$', rules, re.M)
assert priority, 'Iran bypass must precede PBR\'s marked-packet return'
mask, vpn = (int(x, 16) for x in priority.group(1, 2))
wan = int(priority.group(3).removeprefix('pbr_mark_'), 16)
def route(mark, iran):
    if mark & mask == vpn and iran:
        mark = (mark & ~mask) | wan
    return mark
assert route(0x50000, True) == 0x90000
assert route(0x40050000, True) == 0x40090000, 'preserve unrelated DPI marks'
assert route(0x50000, False) == 0x50000, 'ordinary full-route traffic stays VPN'
assert route(0x400000, True) == 0x400000, 'do not steal FakeIP proxy packets'
assert route(0x90000, True) == 0x90000, 'keep excluded devices direct'
PY
reset_rules
TEST_IRAN_ENABLED=0 run_include
[ ! -s "$packageDnsmasqFile" ]
! grep -q ikev2-iran:priority "$nftTempFile"
reset_rules
if TEST_MISSING_VPN=1 run_include 2>/dev/null; then
	echo 'Missing VPN mark was silently accepted' >&2; exit 1
fi
! grep -q ikev2-iran:priority "$nftTempFile"
reset_rules
sed -i.bak 's/pbr_mark_0x090000/foreign_chain/' "$nftTempFile"
if TEST_MISSING_WAN_RULE=1 run_include 2>/dev/null; then
	echo 'Unrecognized WAN mark chain was accepted' >&2; exit 1
fi
printf 'Iran-direct priority over device full-route tests OK\n'
