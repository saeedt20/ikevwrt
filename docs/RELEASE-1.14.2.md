# IkevWrt 1.14.2

**Target:** Xiaomi Redmi Router AX6S · OpenWrt `25.12.7` · `mediatek/mt7622` · `aarch64_cortex-a53` (signed OpenWrt APK)

IkevWrt `1.14.2` adds native compatibility for OpenWrt `25.12.7`'s oneshot `pbr 1.2.4+` service across all runtime apply, rollback, restart, and status checks, and updates the signed release SDK target to OpenWrt `25.12.7`.

## What changed

### OpenWrt `25.12.7` / `pbr 1.2.4+` oneshot compatibility
- OpenWrt `25.12.7` ships `pbr 1.2.4-r4`, which runs as a oneshot service without a persistent procd instance; `/etc/init.d/pbr running` therefore always exits non-zero even while PBR is active.
- Added a shared [`pbr_is_running()`](../ikev2-manager-runtime/lib/routing.sh) helper that checks `/etc/init.d/pbr running` first (fast path for OpenWrt `24.10` / `25.12.6`) and falls back to verifying live kernel PBR state (`pbr.config.enabled == 1`, `nft list chain inet fw4 pbr_prerouting`, and at least one `lookup pbr_*` IPv4 routing rule) so active oneshot PBR is detected accurately while a genuinely stopped or disabled PBR service still reports `stopped`.
- Wired `pbr_is_running()` across all **11** call sites in:
  - `ikev2-manager-runtime/ikev2-manager-system.sh` (`backup_uci_state`, `pbr_restart_checked`, `reload_pbr_for_site_link`, `pbr_reload_awaiting`, `disable`)
  - `luci-ikev2-domains/restart-pbr.sh` (`check_runtime`, `pbr_runtime_ready`, `perform_restart`)
  - `luci-ikev2-manager/ikev2-manager.sh` (`widget_status_live`, `overview`)
- Added unit and regression tests for both procd-backed and oneshot `pbr 1.2.4+` (active, disabled, missing `nft` chain, missing `ip -4 rule`) across `test-runtime-modules.sh`, `test-pbr-restart.sh`, and `test-widget-status.sh`.

### OpenWrt `25.12.7` SDK build target
- Updated `apk-feed.env` to official OpenWrt `25.12.7` (`mediatek/mt7622`, `aarch64_cortex-a53`, `openwrt-sdk-25.12.7-mediatek-mt7622_gcc-14.3.0_musl.Linux-x86_64.tar.zst`, SHA-256 `42c9befba9da5d98c56a73bdeafca58e4c988bea7771ea6c048c7a23797f4bfb`).
- Signed with the existing `v1.14.1+` P-256 release key (`keys/ikevwrt-release.pem`, SHA-256 `20d0fc385c67eaba9e5620650fa8452a8ea21c10dc1e7fb35f3ed5eb8a4a0965`) — **no router key rotation required** if you already installed `v1.14.1`'s public key.

## Upgrading from `1.14.1`

If you already installed the rotated `v1.14.1` public key on your router, install `1.14.2` directly:

```sh
apk add /tmp/luci-app-ikev2-manager-1.14.2.apk
```

If you applied a temporary `1.14.1` local PBR compatibility shim (`/usr/libexec/ikev2-pbr-running` and `/etc/ikev2-manager/pbr-compat-1.14.1/`), it is no longer needed after installing `1.14.2` and can be removed safely:

```sh
rm -rf /usr/libexec/ikev2-pbr-running /etc/ikev2-manager/pbr-compat-1.14.1
```

If you have not installed the `v1.14.1+` public verification key yet, install `ikevwrt-release.pem` first:

```sh
echo '20d0fc385c67eaba9e5620650fa8452a8ea21c10dc1e7fb35f3ed5eb8a4a0965  /tmp/ikevwrt-release.pem' | sha256sum -c -
mkdir -p /etc/apk/keys
cp /tmp/ikevwrt-release.pem /etc/apk/keys/ikevwrt-release.pem
chmod 644 /etc/apk/keys/ikevwrt-release.pem
grep -qxF /etc/apk/keys/ikevwrt-release.pem /etc/sysupgrade.conf ||
  printf '\n/etc/apk/keys/ikevwrt-release.pem\n' >> /etc/sysupgrade.conf
apk add /tmp/luci-app-ikev2-manager-1.14.2.apk
```

## Verification
- Prior `1.14.1` runtime was verified on physical Xiaomi Redmi Router AX6S running OpenWrt `25.12.7` (`r33553-be3d18fc70`, kernel `6.12.122`) across reboot (`proxy-out ESTABLISHED`, `ipsec-out` up, `doctor_ok=1`, `state=up`, `routing_policy=ok`, all 8 fullroute device policies preserved), which surfaced the `pbr 1.2.4-r4` oneshot behavior fixed natively in `1.14.2`.
- Local CI (`./scripts/ci-check.sh`) passed 100%, including new oneshot `pbr 1.2.4+` tests, and the signed APK is built and verified against `keys/ikevwrt-release.pem` via the official OpenWrt `25.12.7` SDK.
