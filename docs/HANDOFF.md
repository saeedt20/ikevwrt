# IkevWrt Engineering Handoff

Status snapshot as of `2026-12-29` for continuing work on `saeedt20/ikevwrt`.

## Repository and release state

- **Default branch:** `main`.
- **Current package identity (`release.env` and `Makefile`):**
  - `PKG_NAME=luci-app-ikev2-manager`
  - `PKG_VERSION=1.14.8`
  - `PKG_RELEASE=` (empty)
  - `PKG_ARCH=all` (IPK); target-specific OpenWrt APK reports `aarch64_cortex-a53`
- **Target hardware profile (`apk-feed.env`):**
  - Device: **Xiaomi Redmi Router AX6S**
  - OpenWrt release: **`25.12.7`**
  - Target/subtarget: **`mediatek/mt7622`**
  - Package architecture: **`aarch64_cortex-a53`**
  - Official SDK archive: `openwrt-sdk-25.12.7-mediatek-mt7622_gcc-14.3.0_musl.Linux-x86_64.tar.zst`
  - SDK SHA-256: `42c9befba9da5d98c56a73bdeafca58e4c988bea7771ea6c048c7a23797f4bfb`
  - Public signing key: `keys/ikevwrt-release.pem` (SHA-256 `20d0fc385c67eaba9e5620650fa8452a8ea21c10dc1e7fb35f3ed5eb8a4a0965`)
  - GitHub Actions secret: `IKEVWRT_APK_SIGNING_KEY` synced on `2026-12-25` (never readable outside Actions)
- **Completed in 1.14.8:** Batched full-country server latency probing (sequential chunks of 10 with live RTT badges, progress status, mutual button lock, and country-switch cancellation) in `client.js` (`client-v21.js`), covering all 52 US and 11 CA servers for both **Test latency** and **Use fastest**. See [release notes](RELEASE-1.14.8.md).
- **Completed in 1.14.7:** Split TCP (`reject with tcp reset`) and UDP (ICMP `reject`) rules for DoT (`dot_forward`, `dot_fakeip_input`) and DoH (`doh_forward`) across IPv4 and IPv6 so blocked encrypted-DNS clients fail fast instead of stalling on SYN retries, with `runtime_schema=9` upgrade reconciliation. See [release notes](RELEASE-1.14.7.md).
- **Completed in 1.14.6:** Corrected ControlD/Mullvad DoH denylist hostnames with tracked future-safe cleanup (`runtime_schema=8`), added Cloudflare/Mozilla hostname-fronted IPv6 DoH addresses, gated `block_doh_hosts` consistently in `setup.js` (`setup-v21.js`) and `overview`, and wired `release.yml` to publish notes from `docs/RELEASE-<version>.md`. See [release notes](RELEASE-1.14.6.md).
- **Completed in 1.14.5:** Grouped peer DNS diagnostics, dual-stack DNS policy across uplinks, optional DoH hostname blocking, and transactional DNS policy reconciliation for runtime schema 7. See [release notes](RELEASE-1.14.5.md).
- **Completed in 1.14.4:**
  - Early-boot DNS hijack (`ikev2-device-routing early-dns` from `ikev2-xfrm.init`), opt-in `globals.block_doh` (public DoH WAN `:443` reject + `dnsmasq` DoH/Private Relay canaries), and Standard-mode live Tunnel DNS monitoring in `tunnel_dns_check()` with answer-section IPv4 parsing.
  - Down-state failover rotation in `ikev2-health.sh` (rotates via `auto-recover` after 3 down checks with WAN up, `auto_recover=1`, and `backup_servers`) plus 1-click **Use fastest** server picker in `client.js` (selects lowest-RTT primary and fills up to 3 backup servers).
  - Opt-in `globals.filter_aaaa` (reversible `dhcp.@dnsmasq[0].filter_aaaa`) and `globals.ipv4_only` (`pbr.config.ipv6_enabled=0`, skipping IPv6 fail-closed check and IPv6 PBR set dump/restore in `pbr.user.ikev2out` and `ikev2-health.sh`).
  - Live Tunnel DNS active path & WAN peer bootstrap summary in `client-get`/`client.js`, expanded `self-test` (`router_dns_tunnel`, `peer_bootstrap_dns`, `wan_dns_sync`), and weekly/manual `.github/workflows/update-iran-lists.yml` + `scripts/update-iran-lists.py`.
- **Completed in 1.14.3:**
  - Native Standard-mode (`nftset`) Tunnel DNS in `ikev2-domain-router.sh` using `@ipsec-out` upstreams with dynamic WAN bootstrap rules for VPN peer hostnames and `/ir/`, migration from manual `@ipsec-out` configs, and idempotent `sync-tunnel-dns` / `restore-tunnel-dns` hooks across system, client, Iran-direct, PBR, hotplug, and health flows.
  - Reliable (`fakeip`) mode boot-deadlock fix (top-priority `peer_dns_rule` routing VPN peer hostnames to `upstream`), migration-safe `upstream_dns()`, and split `iran-direct-dns` domain-only ruleset for `sing-box` `1.14+` compatibility.
  - Fixed BusyBox `Address 1:` parsing and added bounded timeout in `dns_query_ok()`, plus tunnel-down peer-hostname checks in `dns_query_ok()`, `validate_dns_server()`, and `restart-pbr.sh`.
  - Added `configLoaded` guard, `get` retry alongside deferred `doctor-ui`, and managed-mode disable confirmation in `setup.js`, plus accurate `routerDnsBypassNote` copy in `client.js` and `optimize-package-assets.py` in CI `py_compile`.
- **Completed in 1.14.2:**
  - Native OpenWrt `25.12.7` / `pbr 1.2.4+` oneshot service compatibility via shared `pbr_is_running()` in `ikev2-manager-runtime/lib/routing.sh`, wired across all 11 call sites in `ikev2-manager-system.sh`, `restart-pbr.sh`, and `ikev2-manager.sh`, with full regression coverage.
  - Updated SDK profile to OpenWrt `25.12.7` (`mediatek/mt7622`, `aarch64_cortex-a53`) after reboot-verified AX6S validation on `25.12.7`.
- **Release workflow (`.github/workflows/release.yml`):**
  - Triggers on both `push: tags: "v*"` and manual `workflow_dispatch` (with `tag` input, e.g. `v1.14.1`) so signed APKs can be built and published from GitHub Actions even if a tag push does not trigger Actions automatically.

## Completed in 1.14.1

### 1. Core PBR, IPv4-only & runtime bug fixes
- **`ikev2-manager-runtime/pbr.user.ikev2-iran`:**
  - Replaced invalid `nft -f` with 200-entry `nft add element` batches compatible with OpenWrt 24.10 & 25.12 PBR `nft()` wrapper.
  - Added OpenWrt 25.12 ucode PBR fallback (when `nftTempFile` is unset, derives WAN fwmark from `ip -4 rule show` and remarks in-place).
  - Reads `globals.wan_interface` instead of hardcoding `wan`.
  - Gates IPv6 CIDRs and `6#inet#fw4#...` nftsets on `pbr.config.ipv6_enabled == 1`.
  - Skips 57k redundant `dnsmasq` `nftset=` lines in FakeIP Split mode (keeps them in Standard and Global modes).
  - Unsets sourced `iran_*` shell variables before returning to avoid holding batch strings in PBR's parent shell.
- **`ikev2-manager-runtime/ikev2-iran-direct.sh`:**
  - Stopped forcing `pbr.config.ipv6_enabled='1'`.
  - Added `!domain` and `!cidr` negative exclusions in `merge_extra()`.
  - Added `IKEV2_IRAN_SKIP_DOMAIN_REFRESH=1` gate to eliminate double `sing-box` restart during upgrades (`runtime_schema=6`).
  - Added 1-click `write-apply TOKEN` command.
- **`ikev2-manager-runtime/ikev2-manager-system.sh`:**
  - Fixed `ipv6_failfast=na` instead of false `missing` on IPv4-only / non-failfast systems.
  - Added `routing_mode` & `zapret_installed` to `show_config()`.
  - Added `routing-mode-async`, `config-export`, `config-import-async`, and `device-async pin-lease`.
- **`luci-ikev2-manager/setup.js` & `status-widget.js`:**
  - Fixed broken `pauseRouting` button (now uses `common.runJob` against `action-status` and refreshes UI state).
  - Fixed paused status in the dashboard widget (shows amber `Paused` instead of false red `Action required`).
- **`luci-ikev2-manager/ikev2-manager.sh`:**
  - Made `username` / local `id` optional for `pubkey` certificate auth.
  - Added zero-fork `read_health_status()` helper so `widget-status`, `overview`, `client-get`, and `self-test` accurately parse single-line space-separated `/var/run/ikev2-health.status`.

### 2. New features
- **Global except Iran mode (`ikev2-device-routing.sh`, `ikev2-manager-system.sh`, `editor.js`):** Segmented `Split` | `Global except Iran` toggle (`domains.routing_mode`) with `ikev2-device:global-vpn` nftables rule and FakeIP global fallback to `tproxy-router-in:1604`.
- **Custom server, Favorites & RTT probe (`client.js`, `ikev2-manager.sh`):** Segmented `Windscribe` | `Custom server` mode, pinned favorite chips (`client-favorites`), and bounded parallel ICMP latency probes (`probe-servers`).
- **Decoupled async 4-provider Tunnel DNS (`client.js`, `ikev2-manager.sh`):** `tunnel-dns-start` updates Cloudflare/Google/Quad9/OpenDNS without restarting the IKEv2 tunnel, with keyboard arrow-key radiogroup navigation and failure badge.
- **Custom Server CA, Backup servers & opt-in Auto-recover (`ikev2-health.sh`, `ikev2-manager.sh`, `client.js`):** PEM CA upload (`client-material-import ca`), fallback `backup_servers`, and rate-limited `auto_recover=1` rotation after 3 consecutive probe failures.
- **Diagnostics & Operations (`ikev2-manager.sh`, `client.js`, `editor.js`, `setup.js`, `ikev2-devices.sh`):**
  - Live `exit_ip (exit_loc)`, stall warning, negotiated cipher, read-only `self-test`, and BusyBox-safe redacted `logs` viewer.
  - `route-check` domain/IPv4 routing verifier and collapsible Service presets & List provenance on Policy Routing.
  - Dynamic Zapret column hiding, 1-click `Pin IP` static DHCP lease (`ikev2-devices pin-lease`), in-place Inclusion ↔ Exclusion toggle, 5s live traffic polling, client search filter (>6 clients), and credential-free Backup & Restore (up to 512 KiB).

### 3. `deslop-ui` pass (`gwevans/skills`)
- Flat borderless inset controls (`--ikev2-surface-inset`), zero nested borders, zero `·` middot separators, exactly one primary filled CTA (`cbi-button-apply`) per page, badges reserved for status/exceptions, monospace reserved for machine values.

## Current LuCI cache-busting resource names

Keep these synchronized across `menu.json`, `Makefile`, `scripts/stage-package.sh`, `docs/MAP.md`, and every `'require ...'` line (enforced by `scripts/check-luci-ui-contract.sh`):

- Shared module: `shared-v26.js` (`STYLE_ID = 'ikev2-manager-styles-v13'`)
- Overview: `setup-v21.js`
- Outbound tunnel: `client-v21.js`
- Policy Routing: `editor-v19.js`
- Status widget: `06_ikev2-manager-v4.js`
- `Makefile` `postinst` and `scripts/stage-package.sh` clean up superseded `v23–v25`, `v15–v20`, and `v1–v3` assets.

## Verification status

**Passed locally:**
- `./scripts/ci-check.sh` exited `0` (`ci-check OK`, `check-version-sync OK: luci-app-ikev2-manager 1.14.1 all`, `check-public-tree OK`, `function index OK`, `check-actions-pinned OK`, `check-apk-feed OK`, `busybox-compat OK`, `LuCI resource naming OK`, `luci UI contract OK`, `LuCI exec ACL checks OK: 58 grants, 42 named commands`, all unit/regression/audit tests, and deterministic double IPK build).

**Not yet tested:**
- Flashing `v1.14.1` signed APK onto physical Xiaomi Redmi Router AX6S (`OpenWrt 25.12.6`, `mediatek/mt7622`, `aarch64_cortex-a53`).
- On-router verification of Global except Iran mode, PBR Iran CIDR loading on 25.12 ucode PBR, decoupled Tunnel DNS switching, custom server CA, auto-recovery, lease pinning, and reboot recovery.

## Next steps for publishing `v1.14.1`

1. Tag `v1.14.1` on `main` (or trigger the **Release** workflow manually via GitHub Actions `workflow_dispatch` with `tag: v1.14.1`) to build and sign `luci-app-ikev2-manager-1.14.1.apk` using `IKEVWRT_APK_SIGNING_KEY`.
2. Flash and validate on Redmi AX6S (`OpenWrt 25.12.6`), then publish the GitHub release.
3. Optionally clean up the stale `v1.14.0` draft release (`497311420`) and merged `feat/windscribe-picker-iran-cidrs` branch.

## Key repository guardrails

- **BusyBox compatibility** (`scripts/check-busybox-compat.sh`): no `timeout`, `od`, `stat`, `sort -o`, `grep -P`, `find -printf`, `base64`, `tr [:upper:] [:lower:]`, `[[`, `pipefail`, or bash parameter substitution in runtime scripts.
- **English-only LuCI UI** (`scripts/test-luci-english.sh`): no Arabic/Cyrillic scripts in LuCI JS/JSON and no legacy `languageSwitch|Vazirmatn|defaultLanguage`.
- **Function index:** always run `./scripts/gen-index.sh` after changing JS/SH files >= 300 lines.
- **Branch hygiene:** never commit `build/`, `dist/`, `*.apk`, `*.ipk`, or private signing keys (`scripts/check-public-tree.sh` checks tracked files).
