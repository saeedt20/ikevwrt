# Architecture

## Traffic paths

```text
Selected domain (Split mode) or non-Iranian domain (Global mode)
client -> dnsmasq -> sing-box FakeIP -> nftables TProxy
       -> source policy -> PBR mark -> ipsec-out -> IKEv2 gateway

Selected IPv4/CIDR (or default non-Iranian IPv4 in Global mode)
client -> PBR / device-policy mark -> ipsec-out -> IKEv2 gateway

Iranian domain/CIDR or ordinary Split-mode destination
client -> normal OpenWrt routing -> WAN
```

Selected domain suffixes receive persistent addresses from `198.18.0.0/15`.
Only that range is intercepted by TProxy. sing-box checks the original source
network and binds its outbound connection to `ipsec-out`.

Direct-IP service networks and administrator-defined IPv4/CIDR entries use a
separate PBR destination policy. Both paths share the same covered networks,
device exclusions and fail-closed routing table.

When **Global except Iran** (`domains.routing_mode=global`) is enabled,
`ikev2-device-routing` installs a `ikev2-device:global-vpn` nftables rule that
marks non-excluded covered LAN traffic for `pbr_ikev2out` and sends unmatched
FakeIP traffic to the always-tunnel TProxy inbound (`1604`). The Iran-direct
PBR include (`pbr.user.ikev2-iran`) inserts a priority rule ahead of PBR's
marked-packet return so bundled Iranian domains and IPv4 CIDRs (plus custom
additions, minus `!` exclusions) remark back to WAN. IPv6 CIDRs and `6#`
dnsmasq nftsets are emitted only when `pbr.config.ipv6_enabled == 1`.

When Discord is selected, its UDP voice IP-discovery packet is classified
before routing. The exact destination IPv4 address and UDP port are retained in
a timeout-backed nftables set and marked for the same fail-closed PBR table.
This covers literal media endpoints without static Discord or Cloudflare
address ranges and without routing unrelated traffic hosted by Cloudflare.

Full route and Exclude device overrides are persisted only in application-owned
`device_policy` sections and compiled into the `inet ikev2_device_policy`
nftables table. Its prerouting hook runs immediately before PBR and sets the
active WAN or `pbr_ikev2out` mark. PBR retains ownership of routing tables and
the fail-closed default, but no duplicate per-device PBR policies enlarge a
global rebuild. A single device change does not require a service, DNS, XFRM or
tunnel restart. FakeIP TCP and UDP overrides select the direct or always-tunnel
TProxy inbound in the same atomic nftables transaction; generated sing-box
source exclusions no longer duplicate device intent. The transaction verifies
the installed nftables program before publishing its signature. It then closes
that source's existing proxy sessions through an authenticated loopback-only
sing-box controller and deletes only matching conntrack entries. An application
using a closed connection must reconnect. Failure restores saved policy and
reports an error; a failed rollback retains the previous configuration snapshot.

## Fail-closed boundary

PBR table `pbr_ikev2out` always contains an unreachable default. A lower-metric
default through `ipsec-out` exists only while the outbound CHILD_SA and virtual
IPv4 are usable. Reconciliation creates the metric-32767 guard before retiring
an obsolete metric-zero IPv4 guard. It never deletes the current guard and
propagates netlink errors to the caller.

When the tunnel route disappears, marked traffic terminates at the unreachable
route and cannot fall through to the WAN table. A stale route without a
matching SA is additionally rejected by the kernel XFRM policy.

```text
ipsec-out  if_id 42  outbound client
```

strongSwan does not install routes into the main table. The runtime owns the
outbound XFRM interface, synchronizes virtual addresses and lets PBR own route
selection.

Shutdown removes live PBR and firewall references before bringing XFRM links
down. Runtime and package cleanup do not require `ip link del`: deleting an
XFRM link can block in kernel D-state on the validated OpenWrt 25 kernel. Down
links cannot forward and are discarded when the module unloads or the router
reboots.

## DNS

`dnsmasq-full` remains the resolver for protected LAN clients:

```text
client -> dnsmasq-full -> sing-box DNS -> dnsproxy or existing resolver
```

When plain-DNS enforcement is enabled, TCP/UDP port 53 from every protected
local zone is redirected to dnsmasq; a client cannot obtain a real address from
an external plain-DNS resolver and bypass FakeIP domain routing.

Reliable mode disables the dnsmasq cache and stores FakeIP mappings in
`/etc/ikev2-manager/domain-router-cache.db`. Existing mappings therefore
survive service restarts and boots. Only `A` queries for selected domains enter
the FakeIP transport. Their `AAAA` and HTTPS queries receive a successful empty
answer, so clients fall back to the routed IPv4 address instead of receiving a
real IPv6 address or HTTPS address hint that could bypass the IPv4-only
outbound tunnel. Every DNS record type for ordinary domains and non-address
record types for selected domains continue to the normal upstream.

Managed DNS is optional. `dnsproxy` supports UDP, TCP, DoT, DoH, HTTP/3, DoQ
and DNSCrypt. Multiple primary resolvers can use load balancing, parallel
queries or fastest-address selection. Bootstrap and fallback resolvers are
managed independently. Standard DoH over TCP/443 is the default because it
crosses the broadest range of access networks; DoQ and forced HTTP/3 are
advanced UDP transports. Resolver changes are validated and rolled back on
failure.

Both the primary and the fallback group may mix transports. Filtering is
applied per protocol per provider rather than to a provider as a whole, so a
group that combines DoH, DoQ and DNSCrypt keeps working where a group built on
one protocol does not. The protocol setting selects the interface preset and
the HTTP/3 flag; each endpoint is validated against the transport its own
scheme names.

A bootstrap entry may be an `IPv4:port` resolver or a DoH, DoT or DoQ endpoint
whose authority is a literal IPv4 address. Only literal authorities qualify,
because a bootstrap entry must not need a resolver of its own. Without this the
whole ladder rests on plaintext UDP/53: when those datagrams are dropped, no
group can resolve its own endpoint names and every tier fails together.

The fallback group is proven before it is committed to. Its endpoints are run
by a short-lived `dnsproxy` bound to an application-owned loopback address, and
one query must succeed. The ordinary health query cannot establish this,
because the primary group answers it — a fallback that has been unreachable for
months otherwise reports healthy until the exact moment it is needed. The time
of the last successful proof is reported beside the configuration, as is the
effective resolver timeout, which is bounded by sing-box's own deadline and can
therefore be lower than the stored value.

An optional WAN-provider fallback appends the IPv4 resolvers published by
netifd for the configured WAN interface to dnsproxy's fallback group. It is an
explicit plaintext downgrade and is never used for tunnel-selected
destinations. DHCP/PPPoE updates reconcile only dnsproxy and destination
segment workers; an empty transitional netifd result keeps the last validated
group, and a failed refresh restores the previous resolver state.

DNS-segment health checks probe one representative suffix through both the
segment listener and the normal dnsmasq path. All suffixes in a segment share
those components, so diagnostic work stays bounded.

Destination resolution follows the selected traffic path. The direct outbound
uses the ordinary WAN upstream. The IKEv2 outbound uses an in-process DoH
resolver bound to `ipsec-out` selected from a strict 4-provider allowlist
(`cloudflare`, `google`, `quad9`, `opendns`), so the address returned for a
selected service comes from the same network geography as its connection. Its
bootstrap DNS is also bound to `ipsec-out` and does not change global client
DNS behavior. Switching Tunnel DNS providers runs through a decoupled async
worker (`ikev2-manager tunnel-dns-start`) that probes the chosen provider
through `ipsec-out` with a temporary bounded sing-box worker and rolls back
on failure without touching VPN credentials or restarting the IKEv2 tunnel.
Outages never silently switch providers or fall back to WAN resolvers; the
selected request remains fail-closed while the chosen resolver is unreachable.

Destination DNS segments are explicit, locally maintained suffix lists. Each
enabled segment runs an application-owned loopback dnsproxy instance with its
own protocol and selection mode. In Standard mode dnsmasq selects the worker
with its domain-specific server syntax. In Reliable mode sing-box routes the
suffix directly to the segment worker, avoiding a second dnsproxy deadline
around its primary and fallback attempts. The global upstream remains the
default for every other name. Segment state lives in `dns_segment` UCI sections
and is therefore independent of generated PBR and FakeIP rule files. Each
segment has an optional fallback group; when it is empty, it inherits both the
global fallback and the global primary group.
Enabled segments must have disjoint suffix trees and are limited to eight
concurrent dnsproxy instances to bound router resource use. Segment workers run
as the unprivileged `dnsproxy` account. They do not add another cache: dnsmasq
owns it in Standard mode and sing-box owns it in Reliable mode.
Browser compatibility is enabled per segment by default. In Reliable mode it
returns a successful empty HTTPS resource-record response for the segment
suffixes, allowing Chromium-family clients to fall back to ordinary A/AAAA
resolution when an authoritative server mishandles HTTPS queries. It does not
alter A/AAAA answers, the selected segment upstreams or DNS behavior outside
those suffixes, and is inactive while managed DNS is disabled.

Each segment gives its primary group three seconds and, when necessary, its
fallback group another three seconds. The main resolver is bounded to eight
seconds without fallback and four seconds per group with fallback. These
budgets leave time inside sing-box's ten-second DNS deadline instead of letting
an inner resolver begin recovery after the outer request has already expired.
Reliable mode uses an explicit 8192-entry DNS cache; persistent FakeIP mappings
remain stored separately in the application cache database.

The main dnsproxy and segment workers keep caching disabled to avoid retaining
and amplifying transient upstream `SERVFAIL` responses through multiple cache
layers. Applying the primary resolver restarts its process. The operation is
transactional and validates both the global path and every enabled destination
segment after cutover, but it is not a zero-downtime resolver handoff; LuCI
warns about the brief interruption before the action is started.

The DNS-enforcement hook discards UDP/53 datagrams whose payload is shorter
than the 12-byte DNS header before redirecting them to sing-box. Such datagrams
cannot contain a complete DNS header and are one known source of
`dns: buffer size too small` noise. The owned nftables rule has a counter so
their rate remains observable without logging every packet. A dynamic set keeps
only the source IPv4 address and packet/byte counters for at most 256 sources;
entries expire after one hour and no DNS payload or queried name is retained.
If the sing-box error count grows while this counter is stable, the packet did
not arrive through the protected client UDP/53 path and the remaining local,
TCP or alternate-listener source must be investigated separately.

Before the first managed-DNS change, the runtime records the existing
`dnsproxy`, `dnsmasq` and service state. Reliable mode temporarily points
dnsmasq at `127.0.0.42`; that application-owned endpoint is never accepted as
an original upstream. Legacy snapshots containing it are repaired only from a
saved pre-FakeIP upstream or an already-running saved loopback dnsproxy.

Reliable mode requires sing-box 1.13.19 or later. Version 1.13.19 fixes the
upstream asynchronous FakeIP metadata-save race that could remove allocator
metadata across process restarts while cached client addresses were still in
use. The project builds the unmodified upstream release from a pinned official
OpenWrt package recipe until that version reaches the target release feed.

## Destination lifecycle

The active policy is built from:

- selected service domain lists;
- selected service IPv4/CIDR lists;
- `/etc/pbr-ikev2-domains.manual.txt`;
- `/etc/pbr-ikev2-addresses.manual.txt`.

Every input is normalized in a temporary directory. Service downloads are
size-limited, validated and cached. Downloaded service-network lists may contain
only bounded public prefixes and are capped per service, so an upstream list
cannot silently turn one selection into a cloud-wide or default route. Bundled
and administrator-entered CIDRs remain trusted inputs. Bare custom IPv4
addresses become `/32`. The active domain and CIDR files are replaced only
after the complete build succeeds.

Optional external lists come from `itdoginfo/allow-domains` at runtime. They
are not redistributed by this project. Packaged `.lst` and `.cidrs` files are
project-maintained and covered by the project license. Remote domain revisions
containing a single-label public suffix are rejected as a unit; a cached,
previously validated revision remains eligible.

Zoom Meetings networks are the exception to that source. They come from Zoom's
published list (`assets.zoom.us/docs/ipranges/ZoomMeetings.txt`) on the same
cache cycle, pass the same unsafe-range filter, and merge over the packaged
snapshot, so coverage cannot fall below that snapshot when the vendor source is
unreachable or returns a truncated list.

Prepared service identifiers come from the package-owned catalog. A packaged
definition has priority over its optional provider list. Editing a prepared
service creates a complete local override in
`/etc/ikev2-manager/services.d/`; it is never merged with later provider
changes. User-created services use the same directory and remain distinct from
the common manual domain list. Definition changes preserve the independently
staged service selection; deleting a custom service also removes it from that
selection. Saving, resetting or deleting a definition rebuilds the active
policy under one lock. If validation or the routing restart fails, both the
service definition and selection are restored.

## Ownership and recovery

Persistent settings live in `/etc/config/ikev2-manager`. Generated UCI sections
use the `ikev2pbr_` prefix. Disabling managed mode removes generated network,
firewall and PBR state while preserving user settings, certificates and
destination lists.

Per-device intent is stored in application-owned `device_policy` sections.
The earlier prerouting table applies direct/full-route marks and the validated
Zapret bypass mark; legacy generated PBR sections are removed after migration.
The same owned,
atomically replaced nftables table redirects plain DNS, rejects outbound DoT
and holds the shared per-device DNS-bypass set; it does not encode a list in a
scalar firewall redirect option. Explicit routing rules carry counters per
address. The Unmanaged preset is only a convenience that
sets direct routing, DNS passthrough and DPI passthrough; the three settings
remain independently editable.

Router-originated domain routing is disabled by default. When enabled in
Reliable mode, only connections to the reserved FakeIP range enter the output
TProxy path. The IKE transport endpoint and local management addresses are real
addresses, so they cannot match that range or loop through the tunnel. The
output hook uses a distinct mark and TProxy inbound that always selects the
IKEv2 outbound. Keeping router traffic on its own inbound avoids dependence on
the router's changing WAN address and does not expand the protected client
source networks.

The health service checks:

- outbound CHILD_SA data-plane reachability, recording live `exit_ip` and
  `exit_loc` telemetry;
- virtual IP and fail-closed routes;
- sing-box, dnsmasq, TProxy and policy-rule invariants;
- every enabled destination DNS segment, with per-segment degraded status;
- the direct-service CIDR PBR rule.

Repairs are serialized and avoid restarting WAN or the router. By default, the
health loop reports a failed HTTPS data probe as degraded without terminating an
installed SA; when `client.auto_recover=1` is explicitly enabled and WAN has a
default route, 3 consecutive probe failures trigger rate-limited reconnection or
rotation across `client.backup_servers`. The watcher never starts a global PBR
rebuild: missing PBR state is reported as degraded until an explicit Apply. PBR
set snapshots and destination-segment probes run once per minute. The loop
yields while a configuration transaction owns the global action lock. A bounded
local domain-router lock then closes the remaining check-to-lock race without
concealing a stuck runtime operation. The watcher accepts no command-line
operations, and a stale-safe PID lock permits exactly one loop even when it is
invoked outside procd. PID publication, stale-owner reclamation and release
share a permanent kernel-flock gate inode; release checks the owner PID and
process-start identity. The global action lock uses the same gate protocol.
Orderly shutdown persists the warm PBR sets before releasing that lock.

All mutating LuCI actions use detached workers with per-action status files and
a shared router-action lock. A second action fails promptly instead of queuing
for minutes. UI pages poll the action ID and reload the affected model data in
place after completion.

Dependency installation records the package baseline, DNS provider and every
package added by the transaction. A full dependency reset removes only that
owned set. Package-manager solver dependencies used by other applications are
retained. An applied Site Link role is also an explicit shared consumer: its
PBR, XFRM, strongSwan and certificate/DNS contract survives a Manager reset.
Only Site Link's applied snapshot grants that ownership; an unsaved or failed
candidate does not. Package removal itself has a narrower lifecycle contract
and preserves user configuration.

## Status overview widget

The LuCI Status Overview include combines the lightweight, read-only
`ikev2-manager widget-status` summary with `swanmon list-sas`. It reports
outbound SA state, live exit IP and country (`exit_ip` / `exit_loc`),
accumulated `ipsec-out` interface traffic, Split vs. Global except Iran mode,
PBR/domain-routing and fail-closed state, and an explicit amber **Paused** state
when tunnel routing is paused. The widget does not mutate runtime state.
(Retired inbound server and VPN user policies from versions prior to `1.13.5`
are archived privately on upgrade by `ikev2-client-migrate` and are no longer
configured or rendered.)
