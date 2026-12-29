# IkevWrt 1.14.6

**Target:** Xiaomi Redmi Router AX6S · OpenWrt `25.12.7` · `mediatek/mt7622` · `aarch64_cortex-a53` (signed OpenWrt APK)

IkevWrt `1.14.6` polishes the DNS hardening introduced in `1.14.5`: correcting ControlD and Mullvad DoH denylist hostnames with future-safe migration cleanup, adding Cloudflare and Mozilla hostname-fronted IPv6 DoH addresses, keeping `block_doh_hosts` consistent when DoH blocking is disabled, and automating release notes publishing in the Release workflow.

## What changed

- **Corrected DoH hostname denylist & future-safe cleanup (`ikev2-manager-system`):**
  - Replaced `doh.controld.com` with `freedns.controld.com` and `dns.controld.com`, and replaced `doh.mullvad.net` with `dns.mullvad.net`.
  - Tracked the managed `dnsmasq` DoH denylist entry in `ikev2-manager.globals.dnsmasq_doh_hosts_entry` (and recognized the `1.14.5` string) so future denylist updates cleanly replace the prior managed entry without leaving stale entries behind.
  - Bumped `runtime_schema=8` so upgrading from `1.14.4` or `1.14.5` atomically updates `doh_servers_ipv6` and migrates the `dnsmasq` DoH denylist without re-running Iran or FakeIP migrations.
- **Complete IPv6 Cloudflare/Mozilla DoH coverage (`ikev2-device-routing`):**
  - Added `2606:4700::6810:f8f9`, `2606:4700::6810:f9f9` (`cloudflare-dns.com`), `2803:f800:53::4`, and `2a06:98c1:52::4` (`mozilla.cloudflare-dns.com`) to `doh_servers_ipv6`.
- **Consistent `block_doh_hosts` state (`setup.js`, `ikev2-manager`):**
  - Overview now submits `block_doh_hosts=0` when **Block DNS-over-HTTPS** is unchecked so disabling DoH blocking does not leave a stale `block_doh_hosts=1` flag in UCI.
  - CLI `overview` reports `block_doh_hosts=1` only when `block_doh=1` is also enabled.
  - Bumped Overview LuCI view to `setup-v21.js` with `postinst` cleanup for `setup-v20.js`.
- **Automated release notes (`.github/workflows/release.yml`):**
  - Tag and manual release builds now publish the release title and body directly from `docs/RELEASE-<version>.md` when present.

## Upgrading from `1.14.4` or `1.14.5`

With the `v1.14.1+` public signing key (`keys/ikevwrt-release.pem`, SHA-256 `20d0fc385c67eaba9e5620650fa8452a8ea21c10dc1e7fb35f3ed5eb8a4a0965`) already installed on the router:

```sh
apk add /tmp/luci-app-ikev2-manager-1.14.6.apk
```

## Verification
- Passed `./scripts/ci-check.sh` including new regression coverage for `1.14.5` → `1.14.6` DoH denylist replacement, tracked `dnsmasq_doh_hosts_entry` migration/cleanup, `runtime_schema=8` upgrade reconciliation, `doh_servers_ipv6` Cloudflare/Mozilla entries, `setup.js` `block_doh_hosts` clearing, and `overview` gating.
- Validated the full `ikev2_device_policy` IPv4/IPv6 nftables ruleset with real `/usr/sbin/nft` in an isolated network namespace.
