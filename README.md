<p align="center">
  <img src="docs/images/ikevwrt-icon.svg" alt="IkevWrt icon" width="76" height="76">
</p>

<h1 align="center">IkevWrt</h1>

<p align="center">
  Outbound IKEv2 VPN and policy routing for OpenWrt, with a minimal LuCI interface.
</p>

<p align="center">
  <a href="https://github.com/saeedt20/ikevwrt/releases/latest"><img src="https://img.shields.io/github/v/release/saeedt20/ikevwrt?style=flat-square&color=2563eb" alt="Latest release"></a>
  <a href="https://github.com/saeedt20/ikevwrt/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/saeedt20/ikevwrt/ci.yml?branch=main&style=flat-square&label=CI" alt="CI status"></a>
  <img src="https://img.shields.io/badge/tested-Redmi_AX6S-1f2937?style=flat-square" alt="Tested on Redmi AX6S only">
  <a href="NOTICE"><img src="https://img.shields.io/badge/license-MIT_code_%2B_GPL_data-1f2937?style=flat-square" alt="MIT code and GPL data"></a>
</p>

<p align="center">
  <a href="https://github.com/saeedt20/ikevwrt/releases/latest">Releases</a> ·
  <a href="docs/USAGE.md">User guide</a> ·
  <a href="docs/OPENWRT25.md#signed-release-apks">Install &amp; keys</a> ·
  <a href="docs/RELEASE-1.14.8.md">Release notes</a> ·
  <a href="https://github.com/saeedt20/ikevwrt/issues">Issues</a>
</p>

---

Connect an OpenWrt router to Windscribe or any custom IKEv2 VPN server and steer traffic by device, domain, or IP network from **Services → IKEv2 Manager**. Everything stays local, fail-closed, IPv4-first, and readable across light and dark LuCI themes.

![IkevWrt Status widget with synthetic demo data](docs/images/status-widget-demo.jpg)

## Features

| Area | What it does |
| --- | --- |
| **Outbound IKEv2** | Connects via strongSwan (`swanctl`) with EAP-MSCHAPv2, EAP-TLS, or `pubkey` certificate auth, optional private server CA upload, backup failover servers, opt-in stalled/down auto-recovery, and live exit IP/cipher diagnostics. |
| **Windscribe & custom servers** | Searchable **72-country / 200-server** Windscribe flag grid with pinned favorites, per-country latency probes, and 1-click **Use fastest** (primary + 3 backups), plus a **Custom server** switch for any IKEv2 gateway. |
| **Split & Global except Iran** | Choose **Split** (selected domains/IPs via VPN) or **Global except Iran** (all traffic via VPN except bundled Iranian domains and IPv4 networks from [Iran-v2ray-rules](https://github.com/Chocolate4U/Iran-v2ray-rules)), with custom additions and `!` exclusions. |
| **Policy & device routing** | Per-device inclusions and exclusions (PBR, DNS, and Zapret when installed), 1-click static DHCP lease pinning, live traffic counters, FakeIP **Reliable mode** via `sing-box` + `nftables`, IPv4-only routing mode, and a built-in **Route checker**. |
| **DNS protection** | Decoupled 4-provider Tunnel DNS (**Cloudflare**, **Google**, **Quad9**, **OpenDNS**) in both Standard and Reliable modes, early-boot plain-DNS redirect (`:53`), dual-stack DoT (`:853`) and known-resolver DoH (`:443`) blocking, `filter_aaaa`, router DNS upstream controls, and destination DNS segments. |
| **Fail-closed & diagnostics** | Drops routed destinations instead of leaking them over WAN when the tunnel is down, with an explicit pause switch, read-only **Self-test**, redacted **Logs**, and credential-free **Backup & Restore**. |

> **Note:** Since v1.13.5, the inbound server and VPN Users views are removed. Service presets and list provenance remain accessible inside a collapsed disclosure on **Policy Routing**.

## Interface previews

All screenshots are rendered directly from the LuCI views using synthetic demo data (`198.51.100.x`, `203.0.113.x`, `192.0.2.x`, `demo-user`, `example.com`).

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>Outbound tunnel</strong><br>
      <sub>Searchable country/flag grid, city picker, and live gateway status.</sub><br><br>
      <img src="docs/images/outbound-tunnel-demo.jpg" alt="Outbound tunnel page with Windscribe flag picker">
    </td>
    <td width="50%" valign="top">
      <strong>Policy Routing</strong><br>
      <sub>Bundled Iranian domain and IP lists, Reliable mode, and custom rules.</sub><br><br>
      <img src="docs/images/policy-routing-demo.jpg" alt="Policy Routing page with Iranian direct routing lists">
    </td>
  </tr>
  <tr>
    <td colspan="2" valign="top">
      <strong>Overview</strong><br>
      <sub>Managed mode, tunnel pause, runtime dependency checks, network integration, device rules, and DNS policy.</sub><br><br>
      <img src="docs/images/overview-demo.jpg" alt="IKEv2 Manager Overview page">
    </td>
  </tr>
</table>

## Compatibility

- **Verified hardware:** Xiaomi Redmi Router AX6S (`OpenWrt 25.12.7`).
- **Release artifact:** signed APK built with the official **OpenWrt 25.12.7 SDK** for target `mediatek/mt7622`, architecture `aarch64_cortex-a53`.
- **Unverified:** other router targets, other OpenWrt releases, and legacy IPK builds.
- This repository ships an OpenWrt LuCI package, not firmware or a desktop/mobile VPN app.

## Installation

1. Back up your OpenWrt configuration.
2. Complete the [one-time public-key setup](docs/OPENWRT25.md#signed-release-apks).
3. Download the latest signed APK from [Releases](https://github.com/saeedt20/ikevwrt/releases/latest).
4. Install it via **System → Software → Upload Package… → Install**, or over SSH:

```sh
apk add /tmp/luci-app-ikev2-manager-1.14.8.apk
```

Upgrading over an existing installation preserves outbound settings and custom policies; retired inbound data is kept in a private recovery archive on the router. Open **Services → IKEv2 Manager** to finish setup, or see the [user guide](docs/USAGE.md).

## Documentation

| Document | Contents |
| --- | --- |
| [docs/USAGE.md](docs/USAGE.md) | Day-to-day setup, server selection, device rules, and DNS controls |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Runtime flow across strongSwan, PBR, FakeIP, DNS, and firewall rules |
| [docs/OPENWRT25.md](docs/OPENWRT25.md) | Signed APK setup, SDK build steps, and OpenWrt 25.12 notes |
| [docs/OPERATIONS.md](docs/OPERATIONS.md) | Diagnostics, troubleshooting, pause/resume, and rollback |
| [docs/PRIVACY.md](docs/PRIVACY.md) | Secret handling, APK scans, and synthetic screenshot policy |
| [docs/RELEASE-1.14.8.md](docs/RELEASE-1.14.8.md) | v1.14.8 batched full-country server latency probing for Test latency and Use fastest |
| [docs/RELEASE-1.14.7.md](docs/RELEASE-1.14.7.md) | v1.14.7 fail-fast TCP RST for blocked DoH/DoT connections |
| [docs/RELEASE-1.14.6.md](docs/RELEASE-1.14.6.md) | v1.14.6 DoH denylist corrections, tracked cleanup, IPv6 Cloudflare/Mozilla DoH IPs, and release-note automation |
| [docs/RELEASE-1.14.5.md](docs/RELEASE-1.14.5.md) | v1.14.5 dual-stack DNS enforcement, bootstrap diagnostics, and upgrade reconciliation |
| [docs/RELEASE-1.14.4.md](docs/RELEASE-1.14.4.md) | v1.14.4 early-boot DNS hijack, DoH blocking, failover, Use fastest, IPv4-only mode, and live DNS diagnostics |
| [docs/RELEASE-1.14.3.md](docs/RELEASE-1.14.3.md) | v1.14.3 native Standard-mode Tunnel DNS, FakeIP peer bootstrap, and LuCI Overview guards |
| [docs/RELEASE-1.14.2.md](docs/RELEASE-1.14.2.md) | v1.14.2 OpenWrt 25.12.7 / oneshot PBR 1.2.4+ fix and upgrade guide |
| [docs/RELEASE-1.14.1.md](docs/RELEASE-1.14.1.md) | v1.14.1 changelog, bug fixes, new features, and install guide |
| [docs/RELEASE-1.14.0.md](docs/RELEASE-1.14.0.md) | v1.14.0 Windscribe picker, Iran CIDR bundle, and UI redesign notes |
| [docs/RELEASE-1.13.5.md](docs/RELEASE-1.13.5.md) | Prior AX6S hardware validation record |
| [docs/MAP.md](docs/MAP.md) | Repository layout and module map |

## Validation and development

The repository ships a full local check suite covering LuCI view contracts, English-only checks, rpcd exec ACLs, BusyBox compatibility, version synchronization, function index checks, Iran-direct priority, Global routing mode, oneshot PBR 1.2.4+ detection, DNS rollback, migration tests, and deterministic IPK packaging:

```sh
./scripts/ci-check.sh
```

Required host tools: Node.js, Python 3, `jq`, and OpenSSL. Signed APK builds additionally require the matching official OpenWrt 25.12.7 SDK; see [build notes](docs/OPENWRT25.md).

`v1.14.1` passed reboot-verified hardware checks on Redmi AX6S / OpenWrt `25.12.7` (`doctor_ok=1`, `state=up`, 8 device policies preserved), surfacing the `pbr 1.2.4-r4` oneshot service behavior fixed natively in `v1.14.2`; see [docs/RELEASE-1.14.2.md](docs/RELEASE-1.14.2.md).

## Credits and license

- **Application code:** [MIT License](LICENSE).
- **Bundled Iranian routing data:** [GPL-3.0](luci-ikev2-domains/iran/LICENSE) from [Chocolate4U/Iran-v2ray-rules](https://github.com/Chocolate4U/Iran-v2ray-rules) (see [source notes](luci-ikev2-domains/iran/SOURCE.md)).
- **UI design direction:** refined using guidance from [heydamir/unslop](https://github.com/heydamir/unslop) and [gwevans/skills (`deslop-ui`)](https://github.com/gwevans/skills) (flat graphite surfaces, single primary CTA per view, single cobalt accent, 4px spacing scale, sentence-case typography).
- **Upstream heritage:** based on [Nikitid/ikev2-openwrt](https://github.com/Nikitid/ikev2-openwrt), with inherited work from [dreamboxone/ikev2-openwrt](https://github.com/dreamboxone/ikev2-openwrt).
- Maintained by [@saeedt20](https://github.com/saeedt20).
