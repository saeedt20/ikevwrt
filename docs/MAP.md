# Repository map

Where things live, so a task starts at the right file instead of a search.
Pair it with `docs/INDEX.md`, which locates a function by name.

Read this first; read `docs/ARCHITECTURE.md` only for the section you need, and
`docs/OPERATIONS.md` only when running something against a router.

## The shape of it

One OpenWrt package, `luci-app-ikev2-manager`, containing three things:

- **runtime** - POSIX shell helpers under `/usr/libexec`, driven by procd init
  scripts and by the LuCI pages through rpcd
- **LuCI pages** - three views plus a status-overview widget, all built on one
  shared design system rather than stock CBI
- **checks** - scripts under `scripts/`, run as one suite by
  `scripts/ci-check.sh`

Two sibling repositories, not in this tree: `ikev2-site-link-openwrt` (the
site-to-site package, own release) and `openwrt-feed` (the shared signed feed
every router installs from).

## Runtime helpers

Installed to `/usr/libexec`, called by init scripts and by LuCI through the
rpcd `file exec` ACL in `luci-ikev2-manager/acl.json`.

| helper | source | owns |
| --- | --- | --- |
| `ikev2-manager-system` | `ikev2-manager-runtime/ikev2-manager-system.sh` | system state, dependencies, DNS transactions, DNS segments, device policy, routing pause/mode, backup/restore |
| `ikev2-manager` | `luci-ikev2-manager/ikev2-manager.sh` | outbound client, credentials, certificate/CA uploads, tunnel DNS async, failover, server probe, route check, self-test, redacted logs |
| `ikev2-domain-router` | `ikev2-manager-runtime/ikev2-domain-router.sh` | sing-box FakeIP engine, 4-provider tunnel DNS, nftables rules |
| `ikev2-device-routing` | `ikev2-manager-runtime/ikev2-device-routing.sh` | per-device policy marks, Global VPN mode, and their nft chains |
| `ikev2-client-migrate` | `ikev2-manager-runtime/ikev2-client-migrate.sh` | private legacy backup and client-only migration |
| `ikev2-health` | `ikev2-manager-runtime/ikev2-health.sh` | the watcher loop: FakeIP repair, exit IP telemetry, opt-in tunnel auto-recovery, tunnel DNS health |
| `ikev2-devices` | `luci-ikev2-domains/ikev2-devices.sh` | LAN inventory and static DHCP lease pinning (`pin-lease`) |
| `ikev2-domains-community` | `luci-ikev2-domains/community-domains.sh` | service catalogue and destination lists |
| `ikev2-sync-vips` | `ikev2-manager-runtime/ikev2-sync-vips.sh` | virtual IP reconciliation |
| `ikev2-discord-voice` | `ikev2-manager-runtime/ikev2-discord-voice.sh` | Discord voice range handling |

Init scripts in `ikev2-manager-runtime/*.init`: `ikev2-domain-router`,
`ikev2-dns-segments`, `ikev2-health`, `ikev2-xfrm`.

## LuCI pages

Each view is one file. The menu points at the installed resource name, which
carries a version suffix - see `luci-ikev2-manager/AGENTS.md` for why.

| page | source | installed as |
| --- | --- | --- |
| Overview | `luci-ikev2-manager/setup.js` | `view/ikev2-manager/setup-v17.js` |
| Outbound Tunnel | `luci-ikev2-manager/client.js` | `view/ikev2-manager/client-v18.js` |
| Policy Routing | `luci-ikev2-domains/editor.js` | `view/ikev2-domains/editor-v19.js` |
| Status widget | `luci-ikev2-manager/status-widget.js` | `view/status/include/06_ikev2-manager-v4.js` |

`luci-ikev2-manager/shared.js` is the English design system and
the action lifecycle used by all of them; it installs as `shared-v26.js`.
`luci-ikev2-manager/menu.json` wires the pages, `acl.json` grants every helper
call and input-file write.

## Configuration

- `openwrt/files/etc/config/ikev2-manager` - packaged defaults, installed to
  `/usr/share/ikev2-manager/defaults/` and merged on install
- UCI sections: `globals`, `client`, `domains`, `dns`, `dnsseg_*` (one per DNS
  segment), `device_*` (one per device override)

## Checks

`scripts/ci-check.sh` runs everything. Two families:

- `scripts/check-*.sh` - invariants that hold regardless of behaviour: version
  sync, public tree, pinned actions, BusyBox compatibility, the LuCI UI
  contract, the rpcd ACL coverage, the function index
- `scripts/test-*.sh` and `scripts/test-*.js` - behaviour, run against stubbed
  UCI and a stubbed LuCI environment

`scripts/AGENTS.md` explains how to add one and why every check gets mutated
before it is trusted.

## Build and release

- `release.env` - the single source of package identity; the SDK `Makefile`
  repeats the literals and `scripts/check-version-sync.sh` fails on drift
- `scripts/build-ipk.sh` -> `scripts/stage-package.sh` -> `scripts/pack-ipk.py`
  is the local build; the release workflow builds from the SDK `Makefile`
  instead, so anything that must ship has to be in **both**
- `scripts/release.sh` - tag, watch the release, rebuild the feed, install
- `scripts/deploy-luci.sh` - push page assets to one router without a release
- `scripts/health-check.sh` - read-only sweep across routers

## Documentation

| file | for |
| --- | --- |
| `AGENTS.md` | the rules of working here |
| `docs/MAP.md` | this file |
| `docs/INDEX.md` | generated function index; grep it |
| `docs/TRAPS.md` | failures that cost hours and will repeat |
| `docs/ARCHITECTURE.md` | traffic paths, fail-closed boundary, DNS, ownership |
| `docs/OPERATIONS.md` | installing, diagnosing and recovering on a router |
| `docs/OPENWRT25.md` | APK builds, compatibility, release validation |
| `docs/USAGE.md` | full setup, options and removal guide |
| `docs/PRIVACY.md` | publication checks and diagnostic redaction |
| `docs/private/` | site-specific runbooks, untracked on purpose |
