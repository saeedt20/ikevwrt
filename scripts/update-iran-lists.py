#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
# Copyright (c) 2026 Nikitid
"""Refresh bundled offline Iranian domain and CIDR lists from Chocolate4U/Iran-v2ray-rules."""

from __future__ import annotations

import argparse
import hashlib
import ipaddress
import json
import os
import re
import sys
import urllib.request
from pathlib import Path
from typing import Iterable

UPSTREAM_REPO = "Chocolate4U/Iran-v2ray-rules"
DOMAIN_RE = re.compile(r"^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$")
MIN_DOMAINS = 40000
MIN_IPV4_CIDRS = 1500
MIN_IPV6_CIDRS = 400


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def http_get(url: str, accept: str | None = None) -> bytes:
    headers = {"User-Agent": "ikevwrt-update-iran-lists"}
    if accept:
        headers["Accept"] = accept
    token = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN")
    if token and url.startswith("https://api.github.com/"):
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.read()


def fetch_upstream_commit(ref: str) -> tuple[str, str, str]:
    api_url = f"https://api.github.com/repos/{UPSTREAM_REPO}/commits/{ref}"
    payload = json.loads(http_get(api_url, accept="application/vnd.github+json").decode("utf-8"))
    sha = str(payload["sha"]).strip()
    commit = payload.get("commit", {})
    msg = str(commit.get("message", "")).splitlines()[0].strip() or sha[:12]
    raw_date = str(commit.get("committer", {}).get("date") or commit.get("author", {}).get("date") or "")
    published = raw_date[:10] if len(raw_date) >= 10 else "unknown"
    return sha, msg, published


def normalize_domains(lines: Iterable[str]) -> list[str]:
    seen: set[str] = set()
    for raw in lines:
        line = raw.strip().lower()
        if not line or line.startswith("#"):
            continue
        if line.startswith(("regexp:", "keyword:")):
            continue
        if line.startswith("domain:"):
            line = line[len("domain:"):]
        elif line.startswith("full:"):
            line = line[len("full:"):]
        line = line.lstrip(".").rstrip(".")
        if not line or len(line) > 253 or not DOMAIN_RE.match(line):
            continue
        seen.add(line)
    return sorted(seen)


def normalize_cidrs(lines: Iterable[str]) -> tuple[list[str], list[str], list[str]]:
    v4_nets: list[ipaddress.IPv4Network] = []
    v6_nets: list[ipaddress.IPv6Network] = []
    filtered: list[str] = []
    for raw in lines:
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        try:
            net = ipaddress.ip_network(line, strict=False)
        except ValueError:
            filtered.append(line)
            continue
        if not net.is_global or net.is_multicast or net.is_unspecified:
            filtered.append(str(net))
            continue
        if isinstance(net, ipaddress.IPv4Network):
            v4_nets.append(net)
        else:
            v6_nets.append(net)
    v4_collapsed = [str(n) for n in ipaddress.collapse_addresses(v4_nets)]
    v6_collapsed = [str(n) for n in ipaddress.collapse_addresses(v6_nets)]
    return v4_collapsed, v6_collapsed, sorted(set(filtered))


def render_source_md(
    tag: str,
    commit_sha: str,
    published: str,
    raw_domains_sha: str,
    raw_cidrs_sha: str,
    cidrs_out_sha: str,
    domain_count: int,
    v4_count: int,
    v6_count: int,
    filtered_cidrs: list[str],
) -> str:
    total_cidrs = v4_count + v6_count
    if filtered_cidrs:
        filtered_list = ", ".join(f"`{c}`" for c in filtered_cidrs)
        filter_note = (
            f"  {len(filtered_cidrs)} non-public/RFC 1918 entries ({filtered_list}) are\n"
            f"  filtered out to match runtime validation. The sorted, non-overlapping\n"
        )
    else:
        filter_note = "  The sorted, non-overlapping\n"
    return (
        "# Bundled Iranian domains and IP networks\n\n"
        f"Source: https://github.com/{UPSTREAM_REPO}\n\n"
        f"Pinned release tag: `{tag}` (release branch commit `{commit_sha}`, published `{published}`).\n\n"
        "Inputs:\n"
        f"- `ir.txt`, SHA-256 `{raw_domains_sha}`.\n"
        "  The `domain:` prefixes are removed and the `.ir` suffix rule is represented by\n"
        f"  `ir`. The sorted snapshot contains {domain_count:,} domain suffixes.\n"
        f"- `text/ir.txt`, SHA-256 `{raw_cidrs_sha}`.\n"
        f"{filter_note}"
        f"  snapshot (`cidrs.lst`, SHA-256 `{cidrs_out_sha}`) contains {total_cidrs:,} public\n"
        f"  networks ({v4_count:,} IPv4 and {v6_count:,} IPv6).\n\n"
        "No advertising, security, sanctioned or other categories are included.\n\n"
        "The upstream project licenses its own material under GPL-3.0; its Iranian\n"
        "domain source (bootmortis/iran-hosted-domains) is MIT-licensed. Preserve this\n"
        "source attribution and the accompanying GPL license when redistributing.\n"
        "The application code retains its existing MIT license.\n\n"
        "The router uses these packaged snapshots offline. They change only with a new\n"
        "application release; there is no runtime download or automatic Iran-list update.\n"
    )


def write_atomic(path: Path, data: bytes) -> None:
    tmp = path.with_name(f"{path.name}.tmp.{os.getpid()}")
    tmp.write_bytes(data)
    os.replace(tmp, path)


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description="Refresh bundled Iran-direct lists.")
    parser.add_argument("--ref", default="release", help="Upstream branch, tag, or commit SHA (default: release)")
    parser.add_argument("--out-dir", default="luci-ikev2-domains/iran", help="Target directory for domains.lst/cidrs.lst/SOURCE.md")
    parser.add_argument("--local-domains", help="Read raw ir.txt from a local file (for offline testing)")
    parser.add_argument("--local-cidrs", help="Read raw text/ir.txt from a local file (for offline testing)")
    parser.add_argument("--tag", default="", help="Override tag label when using local inputs")
    parser.add_argument("--commit", default="", help="Override commit SHA label when using local inputs")
    parser.add_argument("--published", default="", help="Override publish date label when using local inputs")
    parser.add_argument("--no-min-check", action="store_true", help="Skip minimum entry count sanity checks (for unit tests)")
    parser.add_argument("--dry-run", action="store_true", help="Validate and report counts without writing files")
    args = parser.parse_args(argv)

    if args.local_domains or args.local_cidrs:
        if not (args.local_domains and args.local_cidrs):
            parser.error("--local-domains and --local-cidrs must be specified together")
        raw_domains = Path(args.local_domains).read_bytes()
        raw_cidrs = Path(args.local_cidrs).read_bytes()
        commit_sha = args.commit or "0" * 40
        tag = args.tag or "local-test"
        published = args.published or "1970-01-01"
    else:
        commit_sha, tag, published = fetch_upstream_commit(args.ref)
        raw_base = f"https://raw.githubusercontent.com/{UPSTREAM_REPO}/{commit_sha}"
        raw_domains = http_get(f"{raw_base}/ir.txt")
        raw_cidrs = http_get(f"{raw_base}/text/ir.txt")

    domains = normalize_domains(raw_domains.decode("utf-8", errors="strict").splitlines())
    v4_cidrs, v6_cidrs, filtered_cidrs = normalize_cidrs(
        raw_cidrs.decode("utf-8", errors="strict").splitlines()
    )

    if not args.no_min_check:
        if "ir" not in domains:
            raise SystemExit("Refusing update: apex 'ir' rule missing from upstream domains")
        if len(domains) < MIN_DOMAINS:
            raise SystemExit(f"Refusing update: only {len(domains)} domains (min {MIN_DOMAINS})")
        if len(v4_cidrs) < MIN_IPV4_CIDRS or len(v6_cidrs) < MIN_IPV6_CIDRS:
            raise SystemExit(
                f"Refusing update: CIDR counts too low ({len(v4_cidrs)} IPv4, {len(v6_cidrs)} IPv6)"
            )

    domains_bytes = ("\n".join(domains) + "\n").encode("utf-8")
    cidrs_bytes = ("\n".join(v4_cidrs + v6_cidrs) + "\n").encode("utf-8")
    source_md = render_source_md(
        tag=tag,
        commit_sha=commit_sha,
        published=published,
        raw_domains_sha=sha256_bytes(raw_domains),
        raw_cidrs_sha=sha256_bytes(raw_cidrs),
        cidrs_out_sha=sha256_bytes(cidrs_bytes),
        domain_count=len(domains),
        v4_count=len(v4_cidrs),
        v6_count=len(v6_cidrs),
        filtered_cidrs=filtered_cidrs,
    ).encode("utf-8")

    print(
        f"tag={tag} commit={commit_sha[:12]} domains={len(domains)} "
        f"cidrs={len(v4_cidrs) + len(v6_cidrs)} (v4={len(v4_cidrs)}, v6={len(v6_cidrs)}, "
        f"filtered={len(filtered_cidrs)})"
    )
    if args.dry_run:
        return 0

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    write_atomic(out_dir / "domains.lst", domains_bytes)
    write_atomic(out_dir / "cidrs.lst", cidrs_bytes)
    write_atomic(out_dir / "SOURCE.md", source_md)
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
