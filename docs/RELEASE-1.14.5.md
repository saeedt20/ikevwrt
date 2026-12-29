# IkevWrt 1.14.5

The OpenWrt APK build targets OpenWrt `25.12.7`, `mediatek/mt7622`
(`aarch64_cortex-a53`).

- Self-test reads grouped dnsmasq entries and compares each VPN peer and the
  optional `.ir` rule against the complete expected resolver set. The bootstrap
  probe can try another configured resolver if the first fails.
- Plain DNS interception, DoT blocking and known-resolver DoH blocking cover
  IPv4 and IPv6 on protected networks. The encrypted DNS rules cover both WAN
  and VPN traffic. The DoH IP list includes the Cloudflare and NextDNS endpoints
  added in this release. IPv4 device DNS exclusions still apply.
- Overview offers an optional blocklist for known DoH hostnames. It applies to
  all clients using the router resolver. The DoH and DoT switches stay
  independent, and Overview calls out an open port 853 when only DoH is blocked.
- The CLI `overview` reports DNS interception and block counters, plus AAAA
  filtering and IPv4-only settings. Standard mode reports the FakeIP service
  checks as inapplicable.
- Upgrades reapply saved dnsmasq DNS policy, including canaries and AAAA
  filtering. An unsuccessful dnsmasq restart restores the previous policy.
  The early DNS guards can load before the router has a WAN device, and WAN
  changes no longer trigger firewall rebuilds just to update an egress list.

The router still loads its early DNS guards before WAN DHCP and PBR finish.
Transient dnsmasq reachability messages can appear until the uplink and tunnel
are ready.
