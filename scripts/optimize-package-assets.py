#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
"""Optimize staged LuCI JS and JSON assets for low-flash OpenWrt routers.

Operates only on staged build copies (never repository sources):
- Minifies the CSS template literal in shared-*.js while preserving calc()/color-mix().
- Strips full-line comments, leading/trailing indentation, and blank lines in LuCI JS
  while preserving 'use strict' / 'require ...' lines, strings, and multiline templates.
- Compacts LuCI menu.d and rpcd acl.d JSON files deterministically.
"""

import json
import os
import re
import shutil
import subprocess
import sys


def minify_css(css: str) -> str:
    # Protect quoted strings (e.g. data:image/svg+xml URLs and content strings)
    strings = []

    def _stash(match: re.Match) -> str:
        strings.append(match.group(0))
        return f"__IKEV2_STR_{len(strings) - 1}__"

    css = re.sub(r'"(?:\\.|[^"\\])*"|\'(?:\\.|[^\'\\])*\'', _stash, css)
    # Remove CSS /* ... */ comments
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    # Collapse runs of whitespace (including newlines) to a single space
    css = re.sub(r"\s+", " ", css).strip()
    # Remove spaces around structural tokens where safe (keep space around + / - for calc()
    # and never strip leading space before ':' to preserve descendant pseudo-selectors)
    css = re.sub(r"\s*([{};,])\s*", r"\1", css)
    css = re.sub(r":\s+", ":", css)
    # Restore required space in media queries: `and(` -> `and (`, `not(` -> `not (`
    css = re.sub(r"\b(and|not|only)\(", r"\1 (", css)
    # Remove trailing semicolon before closing brace
    css = css.replace(";}", "}")
    # Restore stashed strings verbatim
    for idx, val in enumerate(strings):
        css = css.replace(f"__IKEV2_STR_{idx}__", val)
    return css


def optimize_js(text: str) -> str:
    # Minify the `var CSS = \`...\`;` template literal in shared.js safely first.
    css_pat = re.compile(r"(var CSS = `)([^`]*)(`;)", re.S)
    text = css_pat.sub(lambda m: m.group(1) + minify_css(m.group(2)) + m.group(3), text, count=1)

    # Line-by-line safe compaction: skip multiline template literals and block comments.
    out = []
    in_block_comment = False
    in_template = False
    lines = text.splitlines()
    for raw in lines:
        line = raw
        if in_template:
            out.append(line)
            # Toggle out if an unescaped backtick closes the template literal on this line
            if re.search(r"(?<!\\)`", line):
                if len(re.findall(r"(?<!\\)`", line)) % 2 == 1:
                    in_template = False
            continue

        stripped = line.strip()
        if in_block_comment:
            if "*/" in stripped:
                after = stripped.split("*/", 1)[1].strip()
                in_block_comment = False
                if after:
                    out.append(after)
            continue

        if not stripped:
            continue
        # Keep SPDX header on line 1 if present
        if stripped.startswith("//"):
            continue
        if stripped.startswith("/*"):
            if "*/" in stripped:
                after = stripped.split("*/", 1)[1].strip()
                if after:
                    out.append(after)
            else:
                in_block_comment = True
            continue

        # Track whether this line opens an unclosed template literal
        ticks = len(re.findall(r"(?<!\\)`", stripped))
        if ticks % 2 == 1:
            in_template = True
        out.append(stripped)

    return "\n".join(out) + "\n"


def optimize_json(text: str) -> str:
    data = json.loads(text)
    return json.dumps(data, separators=(",", ":"), ensure_ascii=False) + "\n"


def main() -> int:
    if len(sys.argv) != 2 or not os.path.isdir(sys.argv[1]):
        print(f"Usage: {sys.argv[0]} STAGED_ROOT", file=sys.stderr)
        return 2

    root = sys.argv[1]
    node = shutil.which("node")
    js_saved = 0
    json_saved = 0

    for dirpath, _, filenames in os.walk(root):
        for name in sorted(filenames):
            path = os.path.join(dirpath, name)
            rel = os.path.relpath(path, root)
            if rel.startswith("www/luci-static/resources/") and name.endswith(".js"):
                with open(path, "r", encoding="utf-8") as fh:
                    orig = fh.read()
                compacted = optimize_js(orig)
                with open(path, "w", encoding="utf-8") as fh:
                    fh.write(compacted)
                if node:
                    subprocess.run([node, "--check", path], check=True)
                js_saved += len(orig.encode("utf-8")) - len(compacted.encode("utf-8"))
            elif rel in (
                "usr/share/luci/menu.d/luci-app-ikev2-manager.json",
                "usr/share/rpcd/acl.d/luci-app-ikev2-manager.json",
            ):
                with open(path, "r", encoding="utf-8") as fh:
                    orig = fh.read()
                compacted = optimize_json(orig)
                with open(path, "w", encoding="utf-8") as fh:
                    fh.write(compacted)
                json_saved += len(orig.encode("utf-8")) - len(compacted.encode("utf-8"))

    print(
        f"optimize-package-assets: saved {js_saved} bytes in LuCI JS/CSS, "
        f"{json_saved} bytes in JSON"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
