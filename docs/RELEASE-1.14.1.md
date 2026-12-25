# IkevWrt 1.14.1

**Target:** Xiaomi Redmi Router AX6S · OpenWrt `25.12.6` · `mediatek/mt7622` · `aarch64_cortex-a53` (signed OpenWrt APK)

IkevWrt `1.14.1` fixes critical PBR, routing-pause, certificate-auth, and IPv4-only runtime bugs discovered after `1.14.0`, adds **Global except Iran** routing mode, custom server & Windscribe favorites/latency probes, decoupled async 4-provider Tunnel DNS, route verification, redacted diagnostics, static DHCP lease pinning, backup/restore, and refines every LuCI view under `gwevans/skills` (`deslop-ui`).

## Bug fixes

### PBR Iran-direct include & IPv4-only optimization
- **Fixed `nft -f` failure inside OpenWrt PBR (`pbr.user.ikev2-iran`):** OpenWrt PBR overrides `nft()` inside user includes to capture single ruleset statements; passing `-f <tmpfile>` broke CIDR loading. Batched 200-entry `nft add element` statements now emit directly without temporary files.
- **OpenWrt 25.12 ucode PBR compatibility:** When `nftTempFile` is not exported, `pbr.user.ikev2-iran` derives the WAN fwmark directly from `ip -4 rule show` and remarks matching packets in-place.
- **Custom WAN interface support:** `pbr.user.ikev2-iran` and `ikev2-device-routing.sh` now read `globals.wan_interface` instead of hardcoding `wan`.
- **IPv4-only clean defaults:** Stopped forcing `pbr.config.ipv6_enabled='1'` in `ikev2-iran-direct.sh`; IPv6 CIDRs and `6#inet#fw4#...` nftsets are emitted only when `pbr.config.ipv6_enabled == 1`. `show_config()` now reports `ipv6_failfast=na` instead of false `missing` when IPv6 WAN exists without fail-fast.
- **Reduced FakeIP RAM & boot overhead:** Skipped writing 57k redundant `dnsmasq` `nftset=` lines in FakeIP Split mode (while keeping them in Standard and Global modes), cached generated `domain-router-iran-rules.json` via `.sha256` stamp, and unset sourced shell variables in `pbr.user.ikev2-iran`.

### Runtime, UI & Auth fixes
- **Fixed broken Pause / Resume button (`setup.js`):** `pauseRouting` previously polled `depsStatusFile` and passed `true` as an `onSuccess` callback. It now uses `common.runJob` against `action-status` and refreshes UI state in place.
- **Fixed Pause state in Status widget (`status-widget.js`):** Paused routing now shows amber **Paused** instead of false red **Action required** / **Reliable mode degraded**.
- **Fixed `pubkey` certificate auth without username (`ikev2-manager.sh`):** Made `username` / local `id` optional when `auth_method=pubkey`.
- **Fixed double `sing-box` restart during upgrades (`ikev2-manager-system.sh`, `ikev2-iran-direct.sh`):** Added `IKEV2_IRAN_SKIP_DOMAIN_REFRESH=1` during `reconcile_upgrade_runtime()` and bumped `runtime_schema=6`.
- **Fixed health-file parsing (`ikev2-manager.sh`):** Added a single zero-fork `read_health_status()` parser so `widget-status`, `client-get`, and `self-test` reliably extract `state`, `probe_failures`, `exit_ip`, and `exit_loc` from single-line `/var/run/ikev2-health.status`.

## New features

### Routing & Policy Routing (`editor.js`)
- **Global except Iran vs. Split routing mode:** Segmented mode switcher (`ikev2-manager-system routing-mode-async split|global`) routes all covered LAN traffic through the VPN while keeping Iranian domains and CIDRs direct on WAN.
- **Negative Iran-direct exclusions & 1-click Save and apply:** Lines prefixed with `!` (`!domain` or `!cidr`) exclude entries from the bundled Iran-direct lists; `ikev2-iran-direct write-apply` validates, saves, and applies in one step.
- **Route checker:** Test any domain or IPv4 address (`ikev2-manager route-check`) to see the live routing verdict (`VPN`, `WAN`, or `Local`) and the matching rule.
- **Collapsible Service presets & List provenance:** Restored access to service presets and list sources inside a collapsed disclosure below the manual rules.

### Outbound Tunnel (`client.js`)
- **Windscribe + Custom server mode:** Segmented `Windscribe` | `Custom server` switcher lets you enter any IKEv2 gateway (`remote_address` + optional `remote_id`) while keeping the 72-country / 200-server Windscribe flag picker.
- **Favorites & per-country RTT probe:** Star/pin favorite Windscribe locations (`client-favorites`) and run bounded parallel ICMP latency checks (`probe-servers`) per country.
- **Decoupled async 4-provider Tunnel DNS:** Switch between **Cloudflare**, **Google**, **Quad9**, and **OpenDNS** via a dedicated background job (`tunnel-dns-start`) without touching VPN credentials or restarting the IKEv2 tunnel, with keyboard arrow navigation and live failure indicator.
- **Custom Server CA, Backup servers & opt-in Auto-recover:** Upload a private/self-signed PEM CA (`client-material-import ca`), configure fallback hosts (`backup_servers`), and opt into automatic reconnect/server rotation after 3 consecutive health probe failures (`auto_recover=1`).
- **Live diagnostics sidebar:** Displays exit IP & country (`exit_ip (exit_loc)`), stall warnings, negotiated IKE/ESP cipher inside session details, plus collapsed **Self-test** (read-only tunnel/DNS/fail-closed/Iran checks) and redacted **Logs** (with copy button) disclosures.

### Overview & Devices (`setup.js`)
- **Hide inapplicable Zapret column:** Automatically hides the Zapret bypass column when Zapret is not installed on the router.
- **Static DHCP lease pinning (`Pin IP`):** One-click UCI DHCP reservation (`ikev2-devices pin-lease`) for dynamic LAN clients so device rules don't drift when leases renew.
- **In-place Inclusion ↔ Exclusion toggle, live 5s traffic polling, and client search filter** (shown automatically when more than 6 clients are connected).
- **Backup & Restore:** Export UCI config and custom domain/IP/Iran lists (excluding VPN credentials and private keys) and restore up to 512 KiB via `config-export` / `config-import-async`.

### UI polish, APK optimization & Release workflow
- Applied `gwevans/skills` (`deslop-ui`) across all views: flat borderless inset controls, single primary filled CTA per page, zero `·` separators, badges reserved for status/exceptions, monospace reserved for machine values.
- Added deterministic build-time optimization (`scripts/optimize-package-assets.py`) for staged LuCI JS/CSS and menu/ACL JSON assets to reduce flash usage and page-load bytes on the Redmi AX6S without altering repository source files.
- Rotated the dedicated P-256 APK signing key (`keys/ikevwrt-release.pem`, SHA-256 `20d0fc385c67eaba9e5620650fa8452a8ea21c10dc1e7fb35f3ed5eb8a4a0965`); private key is stored encrypted in GitHub Actions secret `IKEVWRT_APK_SIGNING_KEY` and never committed or published.
- Bumped cache-busting LuCI filenames together (`shared-v26.js`, `STYLE_ID='ikev2-manager-styles-v13'`, `setup-v17.js`, `client-v18.js`, `editor-v19.js`, `06_ikev2-manager-v4.js`) with `postinst` cleanup for superseded assets.
- Added manual `workflow_dispatch` (with `tag` input) to `.github/workflows/release.yml` so signed APK releases can also be triggered from the GitHub Actions UI.

## Installation

1. Back up your OpenWrt configuration.
2. **Signing key rotated for `v1.14.1`:** Download `ikevwrt-release.pem` from this release to `/tmp`, verify its SHA-256 fingerprint, and install it on your router (replacing any older `/etc/apk/keys/ikevwrt-release.pem`):

   ```sh
   echo '20d0fc385c67eaba9e5620650fa8452a8ea21c10dc1e7fb35f3ed5eb8a4a0965  /tmp/ikevwrt-release.pem' | sha256sum -c -
   mkdir -p /etc/apk/keys
   cp /tmp/ikevwrt-release.pem /etc/apk/keys/ikevwrt-release.pem
   chmod 644 /etc/apk/keys/ikevwrt-release.pem
   grep -qxF /etc/apk/keys/ikevwrt-release.pem /etc/sysupgrade.conf ||
     printf '\n/etc/apk/keys/ikevwrt-release.pem\n' >> /etc/sysupgrade.conf
   ```

3. Download `luci-app-ikev2-manager-1.14.1.apk` and install it via **System → Software → Upload Package… → Install**, or over SSH:

   ```sh
   apk add /tmp/luci-app-ikev2-manager-1.14.1.apk
   ```

4. Reload LuCI and open **Services → IKEv2 Manager**.

## Verification and known limitations

- Local CI (`./scripts/ci-check.sh`) passed: version sync (`1.14.1`), public-tree scan, function index, BusyBox compatibility, LuCI UI contracts, English-only checks, rpcd exec ACLs (`58` grants, `42` named commands), status-widget tests, Iran-direct priority & OpenWrt 25.12 ucode PBR tests, Global mode & lease-pinning tests, client failover/redaction/route-check/health-parsing tests, and deterministic IPK packaging.
- **Not yet tested on hardware:** `v1.14.1` has not yet been flashed onto a physical Xiaomi Redmi Router AX6S (`OpenWrt 25.12.6`, `mediatek/mt7622`, `aarch64_cortex-a53`); on-router smoke tests, reboot recovery, and sustained-load testing remain required before full hardware sign-off.
