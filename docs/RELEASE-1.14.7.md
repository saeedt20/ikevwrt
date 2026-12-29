# IkevWrt 1.14.7

**Target:** Xiaomi Redmi Router AX6S · OpenWrt `25.12.7` · `mediatek/mt7622` · `aarch64_cortex-a53` (signed OpenWrt APK)

IkevWrt `1.14.7` makes blocked DoH and DoT connections fail immediately instead of stalling on TCP SYN retries.

## What changed

- **Fail-fast TCP RST for blocked DoH & DoT (`ikev2-device-routing`):**
  - Split `dot_forward`, `dot_fakeip_input`, and `doh_forward` rules into TCP (`reject with tcp reset`) and UDP (ICMP/ICMPv6 `port-unreachable` `reject`) across both IPv4 and IPv6.
  - Browsers and clients attempting blocked DoH (`:443`) or DoT (`:853`) over TCP now receive an immediate `RST` (~1 ms fallback to router DNS) instead of retrying for ~6 s on ICMP `port-unreachable`, while UDP/QUIC (`:443` / `:853`) continues to fail fast via ICMP/ICMPv6 reject.
  - Updated `policy_runtime_matches()` to verify `reject with tcp reset` on all active DoT/DoH chains, and bumped `runtime_schema=9` so upgrades from `1.14.4`–`1.14.6` atomically replace the nftables rules without restarting `dnsmasq` or re-running Iran/FakeIP migrations.

## Upgrading from `1.14.6`

With the `v1.14.1+` public signing key (`keys/ikevwrt-release.pem`, SHA-256 `20d0fc385c67eaba9e5620650fa8452a8ea21c10dc1e7fb35f3ed5eb8a4a0965`) already installed on the router:

```sh
apk add /tmp/luci-app-ikev2-manager-1.14.7.apk
```

## Verification
- Passed `./scripts/ci-check.sh` including updated regression checks for split TCP `reject with tcp reset` / UDP `reject` rules, stale pre-RST runtime detection and repair, split-rule `overview` packet counter aggregation, and `runtime_schema=9` upgrade reconciliation.
- Validated all IPv4 and IPv6 `dot_forward`, `dot_fakeip_input`, and `doh_forward` rules with real `/usr/sbin/nft` in an isolated network namespace.
