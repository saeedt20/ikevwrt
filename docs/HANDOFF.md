# IkevWrt Engineering Handoff

Status snapshot as of `2026-12-25` for continuing work on `saeedt20/ikevwrt`.

## Repository and release state

- **Default branch:** `main` (pushed to `origin/main`).
- **Recent commits before this handoff commit:**
  - `9e45520` — `Sign IkevWrt APK releases for trusted LuCI uploads`
  - `78a2166` — `Redesign LuCI UI, add Windscribe server picker and Iran CIDR bundle` (also on branch `feat/windscribe-picker-iran-cidrs`)
  - `63ecddd` — `Release 1.14.0 with Windscribe picker, Iran CIDRs and redesigned UI` (annotated tag `v1.14.0` pushed to `origin`)
- **Current package identity (`release.env` and `Makefile`):**
  - `PKG_NAME=luci-app-ikev2-manager`
  - `PKG_VERSION=1.14.0`
  - `PKG_RELEASE=` (empty)
  - `PKG_ARCH=all` (IPK); target-specific OpenWrt APK reports `aarch64_cortex-a53`
- **Target hardware profile (`apk-feed.env`):**
  - Device: **Xiaomi Redmi Router AX6S**
  - OpenWrt release: **`25.12.6`**
  - Target/subtarget: **`mediatek/mt7622`**
  - Package architecture: **`aarch64_cortex-a53`**
  - Official SDK archive: `openwrt-sdk-25.12.6-mediatek-mt7622_gcc-14.3.0_musl.Linux-x86_64.tar.zst`
  - SDK SHA-256: `1b8dd1f1a8de9820fc6ed859cb1032904afcc8d1e25f5e4ed85fc41ed755e021`
  - Public signing key: `keys/ikevwrt-release.pem` (SHA-256 `67d9a98b2527c24269ed688183af18ae2fb8f560292a237822d0cd69e53d24c3`)
  - GitHub Actions secret: `IKEVWRT_APK_SIGNING_KEY` exists in repository secrets (never readable outside Actions)
- **GitHub Releases state:**
  - Latest **published** release: `v1.13.5` (`IkevWrt 1.13.5 — Redmi AX6S`, signed APK attached).
  - **Draft** release exists for `v1.14.0` (release ID `497311420`, `draft: true`, `tag_name: v1.14.0`, `assets: []`).
  - Tag `v1.14.0` currently points to `63ecddd`, which **predates** the 4-provider Tunnel DNS picker and `deslop-ui` commit.

## Completed work

### 1. Windscribe 72-country / 200-server flag picker (`78a2166`)
- File: `luci-ikev2-manager/client.js`.
- Removed manual **Remote address** and **Remote identity** inputs in Outbound tunnel and replaced them with a searchable country/flag grid covering **72 countries and 200 Windscribe IKEv2 servers**, plus a city/server selector panel beneath it for multi-server countries.
- Stripped the shared `-ike.whiskergalaxy.com` suffix from the embedded catalog (`WINDSCRIBE_HOST_SUFFIX`), saving 4,345 bytes.
- Built 72 inline geometric SVG flags (`FLAG_SVG`, `renderFlag()`, `viewBox="0 0 24 16"`, validated strict XML).
- Precomputed O(1) `WINDSCRIBE_BY_HOST` lookup map and lowercase search string; buttons mount once and toggle visibility/selection.
- Preserves legacy non-catalog hostnames with a `Saved` warning pill until switched; `writeClientInput()` sends the selected hostname for both `remote_address` (line 3) and `remote_id` (line 4), and refuses saving an enabled client with no selected server.
- Live connection remote gateway card shows matching flag + `Country, City` when connected.

### 2. Iran-v2ray-rules `202612241154` update and CIDR bundle (`78a2166`)
- Source release: `Chocolate4U/Iran-v2ray-rules` `202612241154` (`release` branch commit `b42f0a7637f2cffc462727b7f9faebe992cce761`, published `2026-12-24`).
- `luci-ikev2-domains/iran/domains.lst`: unchanged (`57,559` domain suffixes, SHA-256 `d9f398d6cc9dc7888daaf08280060074d62d0665204b5d407e211d9c1dffbf5e`).
- `luci-ikev2-domains/iran/cidrs.lst` (new): **`2,739` public CIDRs** (`2,051` IPv4 + `688` IPv6, SHA-256 `fa4af1587778ed0f8f8279a36d4e91f7568a1cb1c98d8f8f2180ed015d7ebfad`). Filtered out 6 private RFC 1918 entries from raw `text/ir.txt` (2,745 entries).
- Updated `luci-ikev2-domains/iran/SOURCE.md`, `Makefile`, and `scripts/stage-package.sh` (installs `cidrs.lst` → `/usr/share/ikev2-domains/iran-cidrs.txt`).
- Updated `ikev2-manager-runtime/ikev2-iran-direct.sh`, `ikev2-manager-runtime/ikev2-client-migrate.sh` (seeds `iran-cidrs.txt`), and `ikev2-manager-runtime/ikev2-manager-system.sh` (bumped `runtime_schema=5`).
- Updated `ikev2-manager-runtime/pbr.user.ikev2-iran` to load CIDRs via batched atomic `nft -f` transactions (200 entries per statement) with temp-file cleanup.
- Optimized `ikev2-manager-runtime/ikev2-domain-router.sh`: fixed pre-existing `awk` `\"` escape warning, folded count check into single-pass `validate_domain_file()`, and streamed `json_array_file` directly into ruleset files instead of buffering 57,559+ entries in shell memory/argv.
- Updated copy in `luci-ikev2-domains/editor.js`.

### 3. UI redesign (`heydamir/unslop` + `gwevans/skills` `deslop-ui`)
- Initial `unslop` pass (`78a2166`):
  - Replaced purple-blue gradients, glow halos, bold/uppercase labels, and dead legacy CSS in `luci-ikev2-manager/shared.js` (net `-286` lines in `78a2166`) with cool graphite surfaces, single cobalt accent (`#2563eb`, theme-adaptive `--ikev2-accent-ink`), 4px spacing scale (`4/8/12/16/20/24/32px`), `400`/`500` font weights, sentence-case headings, and unified `1.5px` icons.
  - Pruned unused icon paths from `icon()` in `shared.js` (kept `key`, `trash`, `sliders`, `settings`, `down`, `up`).
  - Replaced the `⚠` emoji in `editor.js` with a styled plain `!` mark and snapped inline margins to the 4px scale.
  - Added flat geometric split-tunnel icon `docs/images/ikevwrt-icon.svg` (validated XML, checked light/dark down to `16px`).
  - Rewrote `README.md` with icon, flat badges, feature table, screenshot gallery, honest compatibility/install docs, and MIT/GPL-3.0/`unslop`/upstream credits.
- `deslop-ui` pass (this commit):
  - Removed fake dots (`.ikev2-pill::before` and `.ikev2-pill.neutral::before`).
  - Removed colored left accent borders on `.ikev2-note` (now flat surface tint with readable `.warn`/`.bad` ink).
  - Flattened nested borders across `shared.js`: 1px borders remain only on top-level `.ikev2-card`, `.ikev2-section`, and `.ikev2-dns-disclosure` containers; inner elements (`.ikev2-pill`, `.ikev2-diagnostics`, `.ikev2-toggle-row`, `.ikev2-server-summary` + `code`, `.ikev2-country-grid`, `.ikev2-country-btn`, `.ikev2-city-panel`, `.ikev2-city-btn`, `.ikev2-dns-provider-btn`, `.ikev2-dns-logo`, `.ikev2-device-policy-row`, `.ikev2-netpick`, `.ikev2-chip`, `.ikev2-dns-endpoint`, `.ikev2-segment-block`, `.ikev2-service-editor`, `.ikev2-widget-component`, `.ikev2-flag`, `.cbi-tabmenu`) use flat surface steps, hairline table dividers, or `inset` selection rings. Removed inset `box-shadow` highlight on primary buttons.
  - Eliminated font-weight shift on selection (`.ikev2-country-btn.selected`, `.ikev2-chip.selected`).
  - Enforced **one filled primary button per view**:
    - Overview (`setup.js`): `Apply` (`Add` in Device rules is secondary).
    - Outbound tunnel (`client.js`): `Save and connect` (`Apply tunnel DNS`, `Apply DNS`, `Save custom config`, `Add DNS segment`, and `Save segment` are secondary).
    - Policy Routing (`editor.js`): `Save` (`Enable reliable mode` is secondary).
  - Trimmed redundant subtitles, HTML input sublabels, metadata badge (`v1.14.0` in `setup.js` is now plain muted text), redundant `tunnelDnsPill`, DNS card sublabels (moved to `title` tooltips), and `·` separator characters across `client.js`, `setup.js`, `editor.js`, and `status-widget.js`.

### 4. Four-provider Tunnel DNS logo selector (this commit)
Replaced the Cloudflare-only Tunnel DNS lock with an exact 4-provider allowlist and logo radio-card selector:

| ID | Label | DoH server | Bootstrap DNS |
| --- | --- | --- | --- |
| `cloudflare` | `Cloudflare` | `https://cloudflare-dns.com/dns-query` | `1.1.1.1:53 1.0.0.1:53` |
| `google` | `Google` | `https://dns.google/dns-query` | `8.8.8.8:53 8.8.4.4:53` |
| `quad9` | `Quad9` | `https://dns.quad9.net/dns-query` | `9.9.9.9:53 149.112.112.112:53` |
| `opendns` | `OpenDNS` | `https://doh.opendns.com/dns-query` | `208.67.222.222:53 208.67.220.220:53` |

- `luci-ikev2-manager/client.js`: 4-column responsive radio-card grid (2 cols `<=900px`, 1 col `<=600px`) with crisp naked inline SVG brand logos (XML-validated), Sentence case labels, tooltips, live-updated `DoH server` / `Bootstrap DNS` readouts, and `writeClientInput()` sending the chosen provider tuple on lines 10–12.
- `luci-ikev2-manager/ikev2-manager.sh`: exact `provider|upstream|bootstrap` allowlist check; in `mode = save`, calls `/usr/libexec/ikev2-domain-router tunnel-dns-check` when `ipsec-out` exists so provider switches apply without reconnecting.
- `ikev2-manager-runtime/ikev2-domain-router.sh`: `tunnel_dns_endpoints()` and `tunnel_dns_bootstrap()` read `ikev2-manager.client.tunnel_dns_provider` via `uci` (falling back safely to Cloudflare if unset/unknown/unavailable). Outages never silently switch providers.
- `ikev2-manager-runtime/ikev2-client-migrate.sh`: preserves any valid 4-provider exact tuple during upgrades; resets incomplete/legacy entries to Cloudflare.
- Updated tests: `scripts/test-luci-client-ui.sh`, `scripts/test-client-only.py`, `scripts/test-client-transaction.sh`.

### 5. Version bump, release notes, and previews
- Created `docs/RELEASE-1.14.0.md`, bumped `release.env` and `Makefile` to `1.14.0`, updated `README.md` and `docs/OPENWRT25.md` (`63ecddd`).
- Re-rendered all 4 synthetic-data screenshots in `docs/images/` directly from the live LuCI modules via headless Chrome/Playwright (no EXIF, zero page/console errors):
  - `docs/images/outbound-tunnel-demo.jpg` (dark; also spot-checked light theme)
  - `docs/images/overview-demo.jpg` (shows `v1.14.0`)
  - `docs/images/policy-routing-demo.jpg` (`57559 domains, 2739 IP networks`)
  - `docs/images/status-widget-demo.jpg`
- Regenerated `docs/INDEX.md` (`528` entries).

## Current LuCI cache-busting resource names

Keep these synchronized across `menu.json`, `Makefile`, `scripts/stage-package.sh`, `docs/MAP.md`, and every `'require ...'` line (enforced by `scripts/check-luci-ui-contract.sh`):

- Shared module: `shared-v25.js` (`STYLE_ID = 'ikev2-manager-styles-v12'`)
- Overview: `setup-v16.js`
- Outbound tunnel: `client-v17.js`
- Policy Routing: `editor-v18.js`
- Status widget: `06_ikev2-manager-v3.js`
- `Makefile` `postinst` cleans up superseded `shared-v23.js`, `shared-v24.js`, `client-v15.js`, `client-v16.js`, `setup-v15.js`, `editor-v17.js`, etc.

## Verification status

**Passed locally:**
- `./scripts/ci-check.sh` exited `0` (`ci-check OK`, `function index OK: 528 entries`, `check-version-sync OK: luci-app-ikev2-manager 1.14.0 all`, `check-public-tree OK`, `busybox-compat OK`, `LuCI resource naming OK`, `luci UI contract OK`, `LuCI exec ACL checks OK: 48 grants, 32 named commands`, `client UI render and file picker tests OK`, `English-only interface checks OK`, `client-only upgrade, failure/retry, credentials, retired APIs and Tunnel DNS preset tests OK`, `DNS and reliable-mode regression checks OK`, `client transaction tests OK`, deterministic double IPK build).
- All 4 Tunnel DNS SVG logos, 72 Windscribe country flag SVGs, and `docs/images/ikevwrt-icon.svg` passed XML parsing.
- All 4 `docs/images/*.jpg` screenshots checked with zero EXIF metadata and visually inspected (dark + light spot-check on Outbound tunnel).

**Prior build (STALE — predates Tunnel DNS + `deslop-ui` commit):**
- An **unsigned** `dist/apk/luci-app-ikev2-manager-1.14.0.apk` (`454K`, SHA-256 `751ea2215a5a77509d46262199b5281a73204ad221b29ea1612d34f4513a1c64`) was compiled locally from `63ecddd` using the verified OpenWrt `25.12.6` `mediatek/mt7622` SDK. It does **not** include the 4-provider Tunnel DNS selector or `deslop-ui` changes — **rebuild before distributing**.

**Not yet tested:**
- Flashing onto physical Xiaomi Redmi Router AX6S (`OpenWrt 25.12.6`, `mediatek/mt7622`, `aarch64_cortex-a53`).
- Live switching between all 4 Tunnel DNS providers on-router and Windscribe server reconnection.
- Reboot recovery and sustained-load testing.

## Next steps for the continuing agent

1. **Update docs for the new commit:**
   - Update `README.md` (replace "Cloudflare-only tunnel DoH" with the 4-provider selector: Cloudflare, Google, Quad9, OpenDNS) and note the `deslop-ui` pass.
   - Update `docs/RELEASE-1.14.0.md` — **or bump to `1.14.1` and create `docs/RELEASE-1.14.1.md`** (recommended if avoiding moving the already-pushed `v1.14.0` tag; if keeping `1.14.0`, replace the tag cleanly and update draft release `497311420`).
   - Run `./scripts/gen-index.sh` if any JS/SH file >= 300 lines changes, then `./scripts/ci-check.sh`.
2. **Rebuild the OpenWrt `25.12.6` APK (`mediatek/mt7622`, `aarch64_cortex-a53`):**
   - Download/verify `openwrt-sdk-25.12.6-mediatek-mt7622_gcc-14.3.0_musl.Linux-x86_64.tar.zst` (or reuse `build/` if still present in the environment) and run `OPENWRT_SDK_DIR="$PWD/build/openwrt-sdk-25.12.6-mediatek-mt7622_gcc-14.3.0_musl.Linux-x86_64" ./scripts/build-apk.sh`.
   - Confirm `apk adbdump` metadata (`version`, `arch: aarch64_cortex-a53`), payload files (`shared-v25.js`, `client-v17.js`, `iran-cidrs.txt`, `usr/share/ikev2-manager/version`), and `SHA256SUMS.apk`.
3. **Sign and publish the GitHub Release (known environment constraints):**
   - The `IKEVWRT_APK_SIGNING_KEY` secret exists on GitHub, and `.github/workflows/release.yml` builds and signs on `push: tags: "v*"`.
   - Previously, pushes from the remote agent's GitHub App token produced `total_count: 0` in `actions/runs` (including historical commits), so `release.yml` did **not** trigger automatically on `v1.14.0`.
   - Previously, uploading binary assets to `uploads.github.com` via `gh release create` returned `HTTP 401: Bad credentials` (while `api.github.com` and `git push` worked).
   - Remote `attach_project_resource` also rejects `.apk` file uploads.
   - To get a **signed** APK on GitHub Releases, the user should push/re-push the release tag from their own GitHub account (triggering `release.yml` with `IKEVWRT_APK_SIGNING_KEY`), or sign locally with `OPENWRT_APK_SIGNING_KEY=/path/to/key.pem` and upload the APK + `SHA256SUMS.apk` + `ikevwrt-release.pem` to the draft release before publishing.
4. **Hardware validation on Redmi AX6S:**
   - Install signed APK via **System → Software → Upload Package… → Install** (or `apk add /tmp/luci-app-ikev2-manager-<version>.apk`).
   - Verify Windscribe server selection & reconnect, switching across Cloudflare/Google/Quad9/OpenDNS (confirming `tunnel-dns-check` updates `sing-box`), Iran-direct domain + CIDR bypass, fail-closed checks, PBR restart, and reboot recovery.
   - Optionally delete the already-merged `feat/windscribe-picker-iran-cidrs` branch on `origin`.

## Key repository guardrails

- **BusyBox compatibility** (`scripts/check-busybox-compat.sh`): no `timeout`, `od`, `stat`, `sort -o`, `grep -P`, `find -printf`, `base64`, `tr [:upper:] [:lower:]`, `[[`, `pipefail`, or bash parameter substitution in runtime scripts.
- **English-only LuCI UI** (`scripts/test-luci-english.sh`): no Arabic/Cyrillic scripts in LuCI JS/JSON and no legacy `languageSwitch|Vazirmatn|defaultLanguage`.
- **String/DOM contracts** checked by `scripts/check-luci-ui-contract.sh`, `scripts/test-luci-client-ui.sh`, `scripts/test-luci-status-widget.js`, `scripts/test-dns-regressions.sh`, and `scripts/test-client-transaction.sh`:
  - `setup.js`: `Network and DNS changes are applied together by the button at the bottom.`, `Reset app and remove dependencies`, `dependencyOverview(depRows)`, `_('Technical details')`, `common.choiceWithCustom(choices.length`, `common.choiceWithCustom(value.wan_interface`, `renderDevicePolicies(data[3].stdout, data[4].stdout, data[5].stdout)`, `[ 'set-exclusions', entry.addr`, `'routing-resume-async'`.
  - `client.js`: `Save and connect` (kept as `cbi-button-apply`), `Saved` legacy pill, `Counter age: %s`, `Current session`, `Total tunnel traffic`, `it also removes the fallback group`, 72 `.ikev2-country-btn` / 200 servers, 4 `.ikev2-dns-provider-btn` (`Cloudflare,Google,Quad9,OpenDNS`) with logo icons and `aria-checked`, `fields.server.children[0].htmlFor === fields.server.children[1].children[1].children[0].children[0].id`.
  - `status-widget.js`: `Operational`, `Outbound tunnel`, `Connected`, `Online for 600 s`, `Policy routing`, `Reliable mode active`, `PBR running`, `Fail-closed active`, `Project status is unavailable.`, `Connection state is unavailable.`.
  - `editor.js`: `Date.now() + 120000`, `result.busy(_(st.message))`, `runServiceOperation('save'|'reset'|'delete')`, `_('Manage services')`, `function runPageAction(options)`, `_('Discard unsaved service changes?')`.
  - `shared.js`: `.ikev2-page .ikev2-domain-editor` before `.ikev2-page .ikev2-domain-editor-small`; `styles()` returns a `DocumentFragment`.
- **Function index:** always run `./scripts/gen-index.sh` after changing JS/SH files >= 300 lines.
- **Branch hygiene:** never commit `build/`, `dist/`, `*.apk`, `*.ipk`, or private signing keys (`scripts/check-public-tree.sh` checks tracked files).
