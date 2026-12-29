# IkevWrt 1.14.4

**Target:** Xiaomi Redmi Router AX6S · OpenWrt `25.12.7` · `mediatek/mt7622` · `aarch64_cortex-a53` (signed OpenWrt APK)

IkevWrt `1.14.4` closes the remaining early-boot and DoH DNS leak vectors, adds automatic failover rotation when a VPN gateway goes down plus a 1-click **Use fastest** server picker, adds true IPv4-only routing and `filter_aaaa` optimizations, surfaces live Tunnel DNS & expanded Self-test diagnostics in LuCI, and automates bundled Iran list refreshes via GitHub Actions.

## What changed

### Closing remaining DNS leak vectors
- **Early-boot DNS hijack (`early-dns`):** `ikev2-device-routing` now supports an `early-dns` boot mode invoked from `ikev2-xfrm.init` (`START=19`) before PBR and `ikev2-health` start, installing `dns_guard`/`dns_prerouting` (plus optional DoT/DoH WAN blocks) immediately so LAN queries cannot escape during the early boot window. Full `sync` atomically upgrades the table once PBR is ready.
- **Opt-in Block DNS-over-HTTPS (`globals.block_doh`):**
  - Rejects TCP/UDP port `443` traffic over WAN to well-known public DoH IPv4 resolvers (`1.1.1.1`, `1.0.0.1`, `8.8.8.8`, `8.8.4.4`, `9.9.9.9`, `149.112.112.112`, `208.67.222.222`, `208.67.220.220`, `94.140.14.14`, `94.140.15.15`, `76.76.2.0`, `76.76.10.0`, `45.90.28.0`, `45.90.30.0`, `185.228.168.168`, `185.228.169.168`, `194.242.2.2`, `194.242.2.3`) while honoring per-device DNS exclusions.
  - Manages reversible `dnsmasq` DoH/Private Relay canaries (`address=/use-application-dns.net/` when DNS enforcement or DoH blocking is enabled; `/mask.icloud.com/` and `/mask-h2.icloud.com/` when DoH blocking is enabled), preserving all user-defined `address` entries and cleaning up cleanly on disable.
- **Standard-mode Tunnel DNS monitoring:** `ikev2-domain-router tunnel-dns-check` (called every 60 s by `ikev2-health`) now monitors live Standard-mode (`nftset`) `@ipsec-out` resolution using an answer-section IPv4 parser (`^Name:` + `Address`), so `SERVFAIL`/`NXDOMAIN` responses surface the Tunnel DNS warning pill in LuCI instead of silently passing.

### Hands-free failover & fastest server picker
- **Down-state failover rotation:** When the tunnel stays `state=down` for 3 consecutive health checks while WAN has a default route, `auto_recover=1`, and `backup_servers` is non-empty, `ikev2-health` rotates to the next backup server via `ikev2-manager auto-recover` (which also updates the peer bootstrap DNS entry before reconnecting), rate-limited by the shared recovery cooldown.
- **1-click Use fastest (`client.js`):** Added a **Use fastest** button alongside **Test latency** in the Windscribe country panel. Clicking it probes the country's servers if needed, picks the lowest-RTT reachable server as primary, and fills up to 3 next-fastest reachable servers into **Backup servers** automatically.

### True IPv4-only optimization
- **Filter AAAA records (`globals.filter_aaaa`):** Opt-in Overview toggle that enables `dhcp.@dnsmasq[0].filter_aaaa='1'` with transactional save/restore (`dnsmasq_prev_filter_aaaa`) so IPv4-only LAN clients do not stall on unused IPv6 lookups.
- **IPv4-only routing (`globals.ipv4_only`):** Opt-in Overview toggle that sets `pbr.config.ipv6_enabled='0'` instead of `'1'`, skips IPv6 PBR fail-closed validation (reporting `failclosed_ipv6_route=ok:ipv4-only` / **Skipped (IPv4-only)** in diagnostics), and skips IPv6 nftset dumps and restores in `ikev2-health` and `pbr.user.ikev2out`.
- Fixed `show_config()` IPv6 fail-fast status reporting so the `unreachable` default IPv6 route still reports **Active** in IPv4-only mode.

### Better LuCI visibility & self-test
- **Live Tunnel DNS summary (`client-get` & `client.js`):** The **Tunnel DNS** card now displays the live **Active path** (e.g. `Standard: 1.1.1.1@ipsec-out 1.0.0.1@ipsec-out` or `Reliable (all DNS): https://...`) and the active **Peer bootstrap** WAN hostname(s).
- **Expanded Self-test (`self-test` & `client.js`):** Now also checks and displays **Router tunnel DNS** (`router_dns_tunnel`), **Peer bootstrap DNS** (`peer_bootstrap_dns`), and **WAN DNS sync** (`wan_dns_sync`, detecting whether `dnsmasq` peer and `/ir/` WAN resolvers match live WAN DNS).
- Bumped LuCI cache-busting view names to `setup-v19.js` and `client-v20.js`, with `postinst` cleanup for superseded `setup-v18.js` and `client-v19.js`.

### Automated Iran list refresh workflow
- Added stdlib Python generator `scripts/update-iran-lists.py` and weekly/manual `.github/workflows/update-iran-lists.yml` (all actions pinned to 40-char commit SHAs) to fetch pinned commits from `Chocolate4U/Iran-v2ray-rules`, normalize domains, filter RFC1918/non-global CIDRs, collapse ranges, regenerate `SOURCE.md`, run `./scripts/ci-check.sh`, and open or update a pull request.

## Upgrading from `1.14.3`

With the `v1.14.1+` public signing key (`keys/ikevwrt-release.pem`, SHA-256 `20d0fc385c67eaba9e5620650fa8452a8ea21c10dc1e7fb35f3ed5eb8a4a0965`) already installed on the router:

```sh
apk add /tmp/luci-app-ikev2-manager-1.14.4.apk
```

After upgrading:
1. Open **Services → IKEv2 Manager → Overview** to optionally enable **Block DNS-over-HTTPS**, **Filter AAAA records**, and **IPv4-only routing**, then click **Apply**.
2. Open **Services → IKEv2 Manager → Outbound Tunnel** to check the live **Active path** and **Peer bootstrap** under **Tunnel DNS**, run **Self-test**, or use **Use fastest** to populate primary + backup servers and enable **Auto-recover stalled tunnel**.

## Verification
- Passed `./scripts/ci-check.sh` including new regression tests for `block_doh`, `early-dns`, Standard-mode `tunnel_dns_check` SERVFAIL handling, reversible `dnsmasq` `filter_aaaa`/canary policy sync, IPv4-only PBR mode, down-state failover guards, `Use fastest`, Setup policy toggles, live Tunnel DNS summary, `self-test` WAN DNS sync, and offline `update-iran-lists.py` generation.
- Signed OpenWrt `25.12.7` APK built and verified against `keys/ikevwrt-release.pem` via GitHub Actions.
