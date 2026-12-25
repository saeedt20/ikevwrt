# IkevWrt 1.14.0

**Target:** Xiaomi Redmi Router AX6S · OpenWrt `25.12.6` · `mediatek/mt7622` · `aarch64_cortex-a53` (signed OpenWrt APK)

IkevWrt `1.14.0` introduces a searchable 72-country / 200-server Windscribe picker, bundles public Iranian IPv4/IPv6 CIDR networks alongside domain suffixes, redesigns the LuCI interface for clarity across light and dark themes, and refreshes project documentation and previews.

## Highlights

### Windscribe server picker (Outbound tunnel)
- Replaced manual **Remote address** and **Remote identity** text inputs with a searchable flag-and-country grid covering **72 countries and 200 Windscribe IKEv2 servers**.
- Added a compact city/server selector panel beneath the country grid for multi-server countries; selecting a server sets both `remote_address` and `remote_id` automatically.
- Existing non-catalog hostnames remain preserved with a **Saved** notice until you choose a server from the list.
- Added a matching country flag and `Country · City` display to the live remote gateway card when connected.

### Updated Iran-direct routing (Policy Routing)
- Synced with [Chocolate4U/Iran-v2ray-rules](https://github.com/Chocolate4U/Iran-v2ray-rules) release `202612241154` (published `2026-12-24`).
- Added **2,739 public IPv4/IPv6 CIDRs** (`2,051` IPv4 + `688` IPv6) from `text/ir.txt` — with 6 RFC 1918 private entries filtered out — alongside the **57,559 domain suffixes**.
- Updated `pbr.user.ikev2-iran` to load CIDRs in batched atomic `nft -f` transactions (`200` elements per statement) with clean temp-file handling.
- Bumped `runtime_schema=5` in `ikev2-manager-system.sh` so upgrades seed `/usr/share/ikev2-domains/iran-cidrs.txt` cleanly.

### Redesigned LuCI interface
- Refined all views (`Status` widget, `Overview`, `Outbound tunnel`, and `Policy Routing`) following design guidance from [heydamir/unslop](https://github.com/heydamir/unslop):
  - Cool graphite surfaces, hairline borders, and a single cobalt accent (`#2563eb`) that adapts cleanly to both light and dark OpenWrt themes.
  - Consistent 4px spacing scale, sentence-case headings, `400`/`500` font weights, `tabular-nums` on figures, and unified `1.5px` stroke icons.
  - Removed purple-blue gradients, glow halos, decorative bounce animations, emoji marks, and legacy CSS (`shared.js` reduced by 286 net lines).
- Added a flat geometric split-tunnel icon (`docs/images/ikevwrt-icon.svg`), re-rendered all four synthetic-data screenshots directly from the live LuCI modules (no EXIF), and rewrote `README.md`.

### Runtime and build improvements
- Stripped the common `-ike.whiskergalaxy.com` suffix from the embedded Windscribe catalog to shrink `client.js` (4,345 bytes saved).
- Streamed domain JSON directly in `ikev2-domain-router.sh` instead of buffering 57,559+ entries in shell memory/argv, and fixed a pre-existing `awk` regex escape warning.
- Removed unused SVG icon definitions from `shared.js` and updated `docs/INDEX.md` and `docs/MAP.md`.
- Advanced LuCI asset filenames (`shared-v24.js`, `setup-v16.js`, `client-v16.js`, `editor-v18.js`, `06_ikev2-manager-v3.js`) together and added `postinst` cleanup for superseded assets.

## Upgrade behavior and compatibility

- **Verified target:** Xiaomi Redmi Router AX6S running official OpenWrt `25.12.6` (`mediatek/mt7622`, `aarch64_cortex-a53`). Other targets, firmware versions, and legacy IPK builds are unverified.
- **Preserves settings:** Upgrading over `v1.13.5` keeps your outbound credentials, custom domains/IPs, hidden service selections, and personal policies. If your saved server is outside the Windscribe list, it stays active until you pick a new location.
- **Client-only:** As in `v1.13.5`, the inbound server and VPN Users views remain removed, and the optional Services selector and List sources panels stay hidden while their backend rules remain intact.
- **Signed APK:** Built and signed via GitHub Actions with the dedicated `IKEVWRT_APK_SIGNING_KEY` P-256 key (`ikevwrt-release.pem`).

## Installation

1. Back up your OpenWrt configuration.
2. If you have not already trusted the IkevWrt release key, download `ikevwrt-release.pem` from this release to `/tmp`, verify its SHA-256 checksum, and install it once:

   ```sh
   echo '67d9a98b2527c24269ed688183af18ae2fb8f560292a237822d0cd69e53d24c3  /tmp/ikevwrt-release.pem' | sha256sum -c -
   mkdir -p /etc/apk/keys
   cp /tmp/ikevwrt-release.pem /etc/apk/keys/ikevwrt-release.pem
   chmod 644 /etc/apk/keys/ikevwrt-release.pem
   grep -qxF /etc/apk/keys/ikevwrt-release.pem /etc/sysupgrade.conf ||
     printf '\n/etc/apk/keys/ikevwrt-release.pem\n' >> /etc/sysupgrade.conf
   ```

3. Download `luci-app-ikev2-manager-1.14.0.apk` and install it via **System → Software → Upload Package… → Install**, or over SSH:

   ```sh
   apk add /tmp/luci-app-ikev2-manager-1.14.0.apk
   ```

4. Reload LuCI and open **Services → IKEv2 Manager**.

## Verification and known limitations

- Local CI (`./scripts/ci-check.sh`) passed: version sync, public-tree scan, function index (`526` entries), BusyBox compatibility, LuCI UI contracts, English-only checks, rpcd exec ACLs (`48` grants, `32` named commands), migration/DNS/Iran-direct priority tests, and deterministic IPK packaging.
- Headless Chrome/Playwright renders verified all four views on desktop (`1240–1280px`) and confirmed light/dark contrast on Outbound Tunnel. All shipped screenshots use synthetic data and contain no EXIF metadata.
- The signed OpenWrt `25.12.6` APK is compiled by the official SDK inside the `Release` GitHub Actions workflow and verified against `keys/ikevwrt-release.pem` before upload.
- **Not yet tested on hardware:** `v1.14.0` has not yet been flashed onto a physical Redmi AX6S router; reboot recovery and sustained-load testing remain open (see `docs/RELEASE-1.13.5.md` for the prior hardware baseline).

## Credits and license

- Application code: [MIT](LICENSE).
- Bundled Iranian routing data: [GPL-3.0](luci-ikev2-domains/iran/LICENSE) from [Chocolate4U/Iran-v2ray-rules](https://github.com/Chocolate4U/Iran-v2ray-rules) (`luci-ikev2-domains/iran/SOURCE.md`).
- UI design guidance: [heydamir/unslop](https://github.com/heydamir/unslop).
- Upstream heritage: [Nikitid/ikev2-openwrt](https://github.com/Nikitid/ikev2-openwrt) and [dreamboxone/ikev2-openwrt](https://github.com/dreamboxone/ikev2-openwrt).
