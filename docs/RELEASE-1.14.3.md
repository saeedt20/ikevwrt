# IkevWrt 1.14.3

**Target:** Xiaomi Redmi Router AX6S · OpenWrt `25.12.7` · `mediatek/mt7622` · `aarch64_cortex-a53` (signed OpenWrt APK)

IkevWrt `1.14.3` fixes the DNS routing and bootstrap bugs affecting both Standard (`nftset`) and Reliable (`fakeip`) modes, repairs BusyBox `nslookup` parsing in `dns_query_ok()`, splits the Iran-direct DNS rule-set for `sing-box` `1.14+` compatibility, adds a load-failure guard and disable confirmation to the Overview page, and includes runtime/build optimizations.

## What changed

### Native Standard-mode (`nftset`) Tunnel DNS
- **Root cause fixed:** Previously, enabling **Resolve all names through the tunnel** (`dns.tunnel_resolve=1`) saved the setting in UCI but returned early without touching `dnsmasq` whenever `domains.engine=nftset`, leaving `dnsmasq` upstream lookups on WAN (exposing them to ISP DNS poisoning even for `fullroute` devices).
- `ikev2-domain-router` now manages Standard-mode tunnel DNS natively via `dhcp.@dnsmasq[0]` with transactional backup/rollback (`dns.tunnel_dns_saved`, `dns.tunnel_prev_noresolv`, `dns.tunnel_prev_server`):
  - Routes upstream queries over `<provider-bootstrap-ip>@ipsec-out` (following the selected Tunnel DNS preset: Cloudflare, Google, Quad9, or OpenDNS) with `noresolv=1`.
  - Dynamically adds WAN bootstrap exceptions for `client.remote_address` and `client.backup_servers` hostnames (no hardcoded gateway or provider domain) so strongSwan can connect and recover at boot before the tunnel exists.
  - Adds a WAN exception for `/ir/` when `domains.iran_direct=1` so Iranian domains resolve locally instead of through the tunnel.
  - Preserves destination DNS segments and routes peer/Iran exceptions through `127.0.0.1#5453` when Managed DNS (`dnsproxy`) is enabled.
  - Automatically migrates routers with pre-existing manual `@ipsec-out` entries in `/etc/config/dhcp` and cleanly restores previous DNS when disabling `tunnel_resolve`, pausing routing, disabling the client, or removing managed mode.
- Idempotent `sync-tunnel-dns` hooks run on Tunnel DNS provider updates, client save/connect/disable, `auto_recover` server rotation, Iran-direct list changes, Managed DNS apply/disable, pause/resume, WAN DHCP renewal (`90-ikev2-wan`), and periodic health checks (`ikev2-health`), skipping `dnsmasq` restarts whenever the config already matches.

### Reliable (`fakeip`) mode boot-deadlock & `sing-box` 1.14+ fixes
- **VPN peer bootstrap rule:** `render_config()` now emits a top-priority DNS rule routing `client.remote_address` and `client.backup_servers` hostnames (excluding IP literals) to `"upstream"` (WAN) ahead of FakeIP and `final: "ikev2-upstream"`, preventing boot/reconnect deadlocks when `tunnel_resolve=1`.
- **Migration-safe `upstream_dns()`:** Strips `@iface`, ignores `*@ipsec-out` entries when selecting FakeIP's WAN upstream, falls back to `resolv.conf.auto`, `ubus` WAN DNS, or domain-scoped `/.../<ipv4>` entries when migrating from manual fail-closed configs, and uses `127.0.0.1:5453` when Managed DNS is enabled.
- **Split `iran-direct-dns` rule-set:** `render_ruleset()` now writes a domain-only `domain-router-iran-dns-rules.json` for `dns.rules` (referenced as `iran-direct-dns`) while keeping `domain-router-iran-rules.json` (`domain_suffix` + `ip_cidr`) for `route.rules`, avoiding `sing-box` `1.14+` deprecation/rejection when combined with `query_type` DNS rules.
- **Accurate LuCI note:** Updated `routerDnsBypassNote` in Outbound Tunnel to reflect that VPN server bootstrap names and Iran-direct names resolve over WAN while client queries use the tunnel.

### `dns_query_ok()` and tunnel-down runtime checks
- Fixed BusyBox `nslookup` parsing in `dns_query_ok()` (`/^Address[^:]*:/` instead of `/^Address:/`, which missed `Address 1:` lines) and wrapped lookups in `pkg_run_bounded 3` so stalled resolvers cannot hold the global action lock.
- Updated `dns_query_ok()`, `validate_dns_server()`, and `luci-ikev2-domains/restart-pbr.sh` to probe the VPN peer hostname (or `dnsmasq` listener for IP-literal peers) instead of failing closed on `openwrt.org` when `tunnel_resolve=1`, `client.enabled=1`, and the tunnel route is down.

### LuCI Overview guard & cache-busting
- `setup.js` now tracks `configLoaded` and keeps **Let the app manage the router** and **Apply** disabled if the initial `get` RPC fails (even after `doctor-ui` finishes with `ready=true`), retrying `get` alongside the deferred diagnostic check.
- Unchecking **Let the app manage the router** on a configured router now prompts for confirmation before sending `set-async 0`, preventing accidental removal of PBR/firewall/boot links.
- Bumped LuCI view cache-busting suffixes to `setup-v18.js` and `client-v19.js`, with `postinst` cleanup for superseded `setup-v17.js` and `client-v18.js`.

### Optimizations & CI coverage
- Generated `iran-direct` and `iran-direct-dns` JSON rule-sets from a single `awk` pass over the 57,559-line domain list, skipped redundant `sing-box`/`dnsmasq` restarts on unchanged `sync-tunnel-dns`, and added `scripts/optimize-package-assets.py` to CI `py_compile`.
- Added regression tests covering split `iran-direct-dns`, FakeIP `tunnel_resolve=1` peer bootstrap, `upstream_dns()` migration, Standard-mode `tunnel-resolve` lifecycle & idempotency, BusyBox `Address 1:` in `dns_query_ok()`, tunnel-down PBR restarts, and `setup.js` load-failure/disable-confirm guards.

## Upgrading from `1.14.2`

If you already installed the `v1.14.1+` public signing key (`keys/ikevwrt-release.pem`, SHA-256 `20d0fc385c67eaba9e5620650fa8452a8ea21c10dc1e7fb35f3ed5eb8a4a0965`), install `1.14.3` directly:

```sh
apk add /tmp/luci-app-ikev2-manager-1.14.3.apk
```

If you applied a manual `/etc/config/dhcp` `@ipsec-out` workaround on `1.14.2`, you can switch to native management right after upgrading:

1. Open **Services → IKEv2 Manager → Outbound Tunnel**.
2. Under **Tunnel DNS**, select your preferred provider, enable **Resolve all names through the tunnel**, and click **Apply tunnel DNS**.
3. IkevWrt will migrate your manual entries automatically, replace the hardcoded gateway/domain with dynamic WAN DNS and VPN peer + `/ir/` bootstrap rules, and manage them across renewals, provider changes, and upgrades.

## Verification
- Passed `./scripts/ci-check.sh` including all new DNS, BusyBox `nslookup`, tunnel-down PBR, and LuCI Overview guard regression tests, deterministic IPK build, and build-time JS/CSS/JSON optimization.
- Signed OpenWrt `25.12.7` APK built and verified against `keys/ikevwrt-release.pem` via GitHub Actions.
