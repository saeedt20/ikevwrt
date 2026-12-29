# IkevWrt 1.14.8

**Target:** Xiaomi Redmi Router AX6S · OpenWrt `25.12.7` · `mediatek/mt7622` · `aarch64_cortex-a53` (signed OpenWrt APK)

IkevWrt `1.14.8` removes the 10-server ceiling from **Test latency** and **Use fastest** on **Outbound Tunnel** so countries with more than 10 servers (United States: 52 servers, Canada: 11 servers) are probed and ranked in full.

## What changed

- **Batched full-country server latency probing (`client.js`):**
  - Replaced the `.slice(0, 10)` cap in `probeCountryServers()` and **Use fastest** with sequential batches of 10 servers, keeping router load bounded by the backend's 10-server concurrency guard while probing every server in the country.
  - Updates each server's latency badge live as each batch completes, displays progress (`Probing 10/52...` / `Finding fastest (10/52)...`), locks the sibling button while a probe is in flight, cancels remaining batches if you switch countries mid-probe, and reuses cached RTTs when clicking **Use fastest** after **Test latency**.
  - Bumped Outbound Tunnel LuCI view to `client-v21.js` with `postinst` cleanup for `client-v20.js`.

## Upgrading from `1.14.7`

With the `v1.14.1+` public signing key (`keys/ikevwrt-release.pem`, SHA-256 `20d0fc385c67eaba9e5620650fa8452a8ea21c10dc1e7fb35f3ed5eb8a4a0965`) already installed on the router:

```sh
apk add /tmp/luci-app-ikev2-manager-1.14.8.apk
```

## Verification
- Passed `./scripts/ci-check.sh` including expanded UI regression checks verifying all 52 US servers are probed across 6 batches of ≤10, selecting the lowest-RTT server past index 10 with 3 backups, and reusing cached results on repeat clicks.
