// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Nikitid
'use strict';
'require baseclass';
'require fs';

function translate(text) {
	return text;
}

var _ = translate;

function parseKeyValues(text) {
	var result = {};
	(text || '').replace(/\r/g, '').split('\n').forEach(function(line) {
		var p = line.indexOf('=');
		if (p > 0)
			result[line.slice(0, p)] = line.slice(p + 1);
	});
	return result;
}

function parseSwanmon(result) {
	try {
		var parsed = JSON.parse((result && result.stdout) || '{}');
		return parsed.data || [];
	}
	catch (e) {
		return [];
	}
}

function formatBytes(value) {
	var n = Number(value || 0);
	var units = [ 'B', 'KiB', 'MiB', 'GiB', 'TiB' ];
	var i = 0;
	while (n >= 1024 && i < units.length - 1) {
		n /= 1024;
		i++;
	}
	return '%s %s'.format(i ? n.toFixed(1) : n.toFixed(0), units[i]);
}

function formatDuration(value) {
	var seconds = Number(value || 0);
	var days = Math.floor(seconds / 86400);
	var hours = Math.floor(seconds % 86400 / 3600);
	var minutes = Math.floor(seconds % 3600 / 60);
	if (days)
		return '%dd %dh'.format(days, hours);
	if (hours)
		return '%dh %dm'.format(hours, minutes);
	if (minutes)
		return '%dm'.format(minutes);
	return '%ds'.format(Math.max(0, seconds));
}

function formatDate(value) {
	var date = new Date(value);
	if (isNaN(date.getTime()))
		return value || _('Unknown');
	return new Intl.DateTimeFormat('en-US', {
		year: 'numeric',
		month: 'short',
		day: 'numeric'
	}).format(date);
}

function daysUntil(value) {
	var date = new Date(value);
	if (isNaN(date.getTime()))
		return null;
	return Math.ceil((date.getTime() - Date.now()) / 86400000);
}

var STYLE_ID = 'ikev2-manager-styles-v13';

var CSS = `
	.ikev2-page {
		--ikev2-accent: #2563eb;
		--ikev2-accent-hover: #1d4ed8;
		--ikev2-accent-ink: color-mix(in srgb, var(--ikev2-accent) 72%, currentColor);
		--ikev2-accent-soft: color-mix(in srgb, var(--ikev2-accent) 12%, transparent);
		--ikev2-on-fill: #ffffff;
		--ikev2-border: color-mix(in srgb, currentColor 10%, transparent);
		--ikev2-border-strong: color-mix(in srgb, currentColor 18%, transparent);
		--ikev2-surface-inset: color-mix(in srgb, currentColor 3%, transparent);
		--ikev2-surface: color-mix(in srgb, currentColor 4.5%, transparent);
		--ikev2-surface-2: color-mix(in srgb, currentColor 7.5%, transparent);
		--ikev2-surface-hover: color-mix(in srgb, currentColor 10%, transparent);
		--ikev2-muted: color-mix(in srgb, currentColor 58%, transparent);
		--ikev2-secondary: color-mix(in srgb, currentColor 74%, transparent);
		--ikev2-good: #22c55e;
		--ikev2-warn: #d97706;
		--ikev2-bad: #e5484d;
		--ikev2-info: var(--ikev2-accent-ink);
		--ikev2-s1: 4px;
		--ikev2-s2: 8px;
		--ikev2-s3: 12px;
		--ikev2-s4: 16px;
		--ikev2-s5: 20px;
		--ikev2-s6: 24px;
		--ikev2-s8: 32px;
		--ikev2-radius: 12px;
		--ikev2-radius-sm: 8px;
		--ikev2-radius-xs: 6px;
		--ikev2-ease: cubic-bezier(.22, 1, .36, 1);
		--ikev2-t: 140ms;
		max-width: 1200px;
		font-size: 14px;
		line-height: 1.45;
	}
	.ikev2-page * { box-sizing: border-box; }

	/* ── Header ─────────────────────────────────────────────── */
	.ikev2-header {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--ikev2-s5);
		margin: 0 0 var(--ikev2-s6);
	}
	.ikev2-header h2 {
		margin: 0 0 var(--ikev2-s1);
		font-size: 28px;
		font-weight: 500;
		line-height: 1.15;
		letter-spacing: -.02em;
	}
	.ikev2-subtitle {
		margin: 0;
		font-size: 14px;
		color: var(--ikev2-secondary);
		line-height: 1.5;
	}
	.ikev2-header-actions {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		flex-wrap: wrap;
		gap: var(--ikev2-s2);
		padding-top: var(--ikev2-s1);
	}

	/* ── Cards & sections ───────────────────────────────────── */
	.ikev2-grid {
		display: grid;
		grid-template-columns: repeat(12, minmax(0, 1fr));
		gap: var(--ikev2-s3);
		margin: var(--ikev2-s4) 0;
	}
	.ikev2-card {
		grid-column: span 3;
		min-width: 0;
		padding: var(--ikev2-s4);
		border: 1px solid var(--ikev2-border);
		border-radius: var(--ikev2-radius);
		background: var(--ikev2-surface);
	}
	.ikev2-card.wide { grid-column: span 6; }
	.ikev2-card.third { grid-column: span 4; }
	.ikev2-card.full { grid-column: 1 / -1; }
	.ikev2-card-label {
		margin-bottom: var(--ikev2-s2);
		font-size: 12px;
		font-weight: 400;
		color: var(--ikev2-muted);
	}
	.ikev2-card-value {
		display: flex;
		align-items: center;
		gap: var(--ikev2-s2);
		font-size: 24px;
		font-weight: 500;
		line-height: 1.15;
		font-variant-numeric: tabular-nums;
		overflow-wrap: anywhere;
	}
	.ikev2-card-detail {
		margin-top: var(--ikev2-s1);
		font-size: 12px;
		line-height: 1.45;
		color: var(--ikev2-muted);
		overflow-wrap: anywhere;
	}
	.ikev2-section {
		margin: 0 0 var(--ikev2-s4);
		padding: var(--ikev2-s5);
		border: 1px solid var(--ikev2-border);
		border-radius: var(--ikev2-radius);
		background: var(--ikev2-surface);
	}
	.ikev2-section-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--ikev2-s4);
		margin-bottom: var(--ikev2-s4);
	}
	.ikev2-section-head > .ikev2-actions,
	.ikev2-section-head > .ikev2-advanced-toggle {
		flex: none;
		align-self: flex-start;
	}
	.ikev2-section-head > .ikev2-advanced-toggle { margin-left: auto; }
	.ikev2-section-head h3,
	.ikev2-section-head h4 {
		margin: 0 0 var(--ikev2-s1);
		font-size: 15px;
		font-weight: 500;
		line-height: 1.35;
	}
	.ikev2-section-head p {
		margin: 0;
		font-size: 13px;
		color: var(--ikev2-secondary);
		line-height: 1.5;
	}

	/* ── Status badges (no fake dots, no nested borders) ────── */
	.ikev2-pill {
		display: inline-flex;
		align-items: center;
		height: 24px;
		padding: 0 var(--ikev2-s2);
		border: 0;
		border-radius: var(--ikev2-radius-xs);
		background: var(--ikev2-surface-2);
		font-size: 12px;
		font-weight: 500;
		line-height: 1;
		white-space: nowrap;
		font-variant-numeric: tabular-nums;
	}
	.ikev2-pill.good {
		color: color-mix(in srgb, var(--ikev2-good) 80%, currentColor);
		background: color-mix(in srgb, var(--ikev2-good) 12%, transparent);
	}
	.ikev2-pill.warn {
		color: color-mix(in srgb, var(--ikev2-warn) 84%, currentColor);
		background: color-mix(in srgb, var(--ikev2-warn) 12%, transparent);
	}
	.ikev2-pill.bad {
		color: color-mix(in srgb, var(--ikev2-bad) 84%, currentColor);
		background: color-mix(in srgb, var(--ikev2-bad) 12%, transparent);
	}
	.ikev2-pill.info {
		color: var(--ikev2-accent-ink);
		background: var(--ikev2-accent-soft);
	}
	.ikev2-pill.neutral {
		color: var(--ikev2-secondary);
		background: var(--ikev2-surface-2);
	}

	/* ── Icons & links ──────────────────────────────────────── */
	.ikev2-icon {
		width: 16px;
		height: 16px;
		flex: none;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.5;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.ikev2-quick-link {
		display: inline-flex;
		align-items: center;
		min-height: 36px;
		padding: 0 var(--ikev2-s3);
		border: 1px solid var(--ikev2-border-strong);
		border-radius: var(--ikev2-radius-sm);
		background: var(--ikev2-surface-2);
		color: inherit;
		text-decoration: none;
		font-size: 13px;
		font-weight: 500;
		transition: background-color var(--ikev2-t) var(--ikev2-ease),
			border-color var(--ikev2-t) var(--ikev2-ease),
			transform var(--ikev2-t) var(--ikev2-ease);
	}
	.ikev2-quick-link:hover {
		background: var(--ikev2-surface-hover);
		border-color: color-mix(in srgb, currentColor 26%, transparent);
	}

	/* ── Health, KV tables & diagnostics ────────────────────── */
	.ikev2-health-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--ikev2-s4);
		padding: var(--ikev2-s3) 0;
		border-bottom: 1px solid var(--ikev2-border);
	}
	.ikev2-health-row:last-child { border-bottom: 0; padding-bottom: 0; }
	.ikev2-health-copy { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
	.ikev2-health-copy strong { font-size: 14px; font-weight: 500; }
	.ikev2-health-copy .ikev2-toggle-sub {
		font-size: 13px;
		font-weight: 400;
		color: var(--ikev2-muted);
		line-height: 1.45;
	}
	.ikev2-kv { width: 100%; border-collapse: collapse; }
	.ikev2-kv td {
		padding: var(--ikev2-s2) 0;
		border-top: 1px solid var(--ikev2-border);
		vertical-align: middle;
		font-size: 13px;
		line-height: 1.45;
	}
	.ikev2-kv tr:first-child td { border-top: 0; }
	.ikev2-kv td:first-child {
		width: 42%;
		padding-right: var(--ikev2-s4);
		color: var(--ikev2-muted);
	}
	.ikev2-diagnostics {
		margin-top: var(--ikev2-s3);
		border: 0;
		border-radius: var(--ikev2-radius-sm);
		background: var(--ikev2-surface-inset);
	}
	.ikev2-diagnostics > summary {
		display: flex;
		align-items: center;
		gap: var(--ikev2-s2);
		padding: var(--ikev2-s3) var(--ikev2-s4);
		cursor: pointer;
		font-size: 13px;
		font-weight: 500;
		list-style: none;
	}
	.ikev2-diagnostics > summary::-webkit-details-marker { display: none; }
	.ikev2-diagnostics > summary::before {
		content: "\\203A";
		font-size: 15px;
		line-height: 1;
		color: var(--ikev2-muted);
		transition: transform var(--ikev2-t) var(--ikev2-ease);
	}
	.ikev2-diagnostics[open] > summary::before { transform: rotate(90deg); }
	.ikev2-diagnostics-body {
		padding: var(--ikev2-s3) var(--ikev2-s4) var(--ikev2-s4);
		border-top: 1px solid var(--ikev2-border);
	}

	/* ── Domain engine bar ──────────────────────────────────── */
	.ikev2-engine { display: block; }
	.ikev2-engine-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--ikev2-s5);
	}
	.ikev2-engine-state { display: grid; justify-items: start; gap: var(--ikev2-s2); min-width: 0; }
	.ikev2-engine-summary {
		margin: 0;
		font-size: 13px;
		color: var(--ikev2-secondary);
		line-height: 1.5;
	}
	.ikev2-engine-action {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		flex-wrap: wrap;
		gap: var(--ikev2-s2);
		flex: none;
	}

	/* ── Actions & buttons ──────────────────────────────────── */
	.ikev2-actions {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: var(--ikev2-s2);
	}
	.ikev2-actions.end { justify-content: flex-end; }
	.ikev2-actions.spread { justify-content: space-between; width: 100%; }
	.ikev2-actions.bar {
		justify-content: flex-end;
		margin-top: var(--ikev2-s5);
		padding-top: var(--ikev2-s4);
		border-top: 1px solid var(--ikev2-border);
	}
	.ikev2-save-bar {
		margin-top: var(--ikev2-s5);
		padding-top: var(--ikev2-s4);
		border-top: 1px solid var(--ikev2-border);
	}
	.ikev2-icon-button {
		display: inline-flex !important;
		align-items: center;
		justify-content: center;
		gap: var(--ikev2-s2);
		min-height: 36px;
		padding: 0 var(--ikev2-s3) !important;
		border-radius: var(--ikev2-radius-sm) !important;
		font-weight: 500;
		white-space: nowrap;
	}
	.ikev2-square-action {
		display: inline-grid !important;
		place-content: center;
		width: 36px;
		height: 36px;
		min-width: 36px !important;
		padding: 0 !important;
	}
	.ikev2-wide-button {
		display: block;
		width: 100%;
		margin-top: var(--ikev2-s3);
		text-align: center;
	}
	.ikev2-page .cbi-button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-height: 36px;
		padding: 0 var(--ikev2-s4);
		border: 1px solid var(--ikev2-border-strong);
		border-radius: var(--ikev2-radius-sm);
		background: var(--ikev2-surface-2);
		color: inherit;
		font-size: 13px;
		font-weight: 500;
		line-height: 1.2;
		white-space: nowrap;
		cursor: pointer;
		transition: background-color var(--ikev2-t) var(--ikev2-ease),
			border-color var(--ikev2-t) var(--ikev2-ease),
			opacity var(--ikev2-t) var(--ikev2-ease),
			transform var(--ikev2-t) var(--ikev2-ease);
	}
	.ikev2-page .cbi-button:hover:not([disabled]) {
		background: var(--ikev2-surface-hover);
		border-color: color-mix(in srgb, currentColor 26%, transparent);
	}
	.ikev2-page .cbi-button:active:not([disabled]) { transform: scale(.98); }
	.ikev2-page .cbi-button-apply,
	.ikev2-page .cbi-button-positive,
	.ikev2-page .cbi-button-add,
	.ikev2-page .cbi-button-save {
		background: var(--ikev2-accent);
		background-image: none;
		border-color: transparent;
		color: var(--ikev2-on-fill);
		box-shadow: none;
	}
	.ikev2-page .cbi-button-apply:hover:not([disabled]),
	.ikev2-page .cbi-button-positive:hover:not([disabled]),
	.ikev2-page .cbi-button-add:hover:not([disabled]),
	.ikev2-page .cbi-button-save:hover:not([disabled]) {
		background: var(--ikev2-accent-hover);
		background-image: none;
		border-color: transparent;
	}
	.ikev2-page .cbi-button-action,
	.ikev2-page .cbi-button-edit {
		color: inherit;
		border-color: var(--ikev2-border-strong);
		background: var(--ikev2-surface-2);
	}
	.ikev2-page .cbi-button-remove,
	.ikev2-page .cbi-button-negative {
		color: color-mix(in srgb, var(--ikev2-bad) 84%, currentColor);
		border-color: color-mix(in srgb, var(--ikev2-bad) 26%, transparent);
		background: color-mix(in srgb, var(--ikev2-bad) 6%, transparent);
	}
	.ikev2-page .cbi-button-remove:hover:not([disabled]),
	.ikev2-page .cbi-button-negative:hover:not([disabled]) {
		background: color-mix(in srgb, var(--ikev2-bad) 12%, transparent);
		border-color: color-mix(in srgb, var(--ikev2-bad) 40%, transparent);
	}
	.ikev2-page button[disabled] {
		opacity: .5;
		color: inherit;
		cursor: not-allowed;
		transform: none;
	}

	/* ── Device policies ────────────────────────────────────── */
	.ikev2-device-policy-scroll { overflow-x: auto; }
	.ikev2-device-policy-table { display: grid; gap: 0; min-width: 720px; }
	.ikev2-device-policy-row {
		display: grid;
		grid-template-columns: minmax(180px, 1.5fr) minmax(112px, .65fr)
			repeat(3, 64px) minmax(140px, .8fr) 36px;
		align-items: center;
		gap: var(--ikev2-s3);
		padding: var(--ikev2-s3) 0;
		border: 0;
		border-bottom: 1px solid var(--ikev2-border);
		border-radius: 0;
		background: transparent;
	}
	.ikev2-device-policy-row.no-zapret {
		grid-template-columns: minmax(180px, 1.5fr) minmax(112px, .65fr)
			repeat(2, 64px) minmax(140px, .8fr) 36px;
	}
	.ikev2-device-policy-row:last-child { border-bottom: 0; }
	.ikev2-device-policy-row.head {
		padding: 0 0 var(--ikev2-s2);
		border-bottom: 1px solid var(--ikev2-border);
		background: transparent;
		color: var(--ikev2-muted);
		font-size: 12px;
		font-weight: 500;
	}
	.ikev2-device-policy-name { display: grid; gap: 2px; min-width: 0; }
	.ikev2-device-policy-name strong { font-weight: 500; }
	.ikev2-device-policy-meta {
		display: inline-flex;
		align-items: center;
		flex-wrap: wrap;
		gap: var(--ikev2-s2);
	}
	.ikev2-device-policy-name code {
		font-size: 12px;
		color: var(--ikev2-muted);
		overflow-wrap: anywhere;
	}
	.ikev2-inline-chip-btn {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		height: 24px;
		padding: 0 var(--ikev2-s2);
		border: 0;
		border-radius: var(--ikev2-radius-xs);
		background: var(--ikev2-surface-2);
		color: var(--ikev2-secondary);
		font: inherit;
		font-size: 12px;
		font-weight: 500;
		line-height: 1;
		cursor: pointer;
		transition: background-color var(--ikev2-t) var(--ikev2-ease),
			color var(--ikev2-t) var(--ikev2-ease);
	}
	.ikev2-inline-chip-btn:hover:not([disabled]) {
		background: var(--ikev2-surface-hover);
		color: inherit;
	}
	.ikev2-inline-chip-btn.good {
		color: color-mix(in srgb, var(--ikev2-good) 80%, currentColor);
		background: color-mix(in srgb, var(--ikev2-good) 12%, transparent);
	}
	.ikev2-inline-chip-btn.warn {
		color: color-mix(in srgb, var(--ikev2-warn) 84%, currentColor);
		background: color-mix(in srgb, var(--ikev2-warn) 12%, transparent);
	}
	.ikev2-device-policy-traffic {
		color: var(--ikev2-muted);
		font-size: 12px;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
	.ikev2-policy-check {
		display: inline-grid;
		place-content: center;
		justify-self: start;
		width: 32px;
		height: 32px;
		cursor: pointer;
	}
	.ikev2-policy-check input { position: absolute; opacity: 0; pointer-events: none; }
	.ikev2-policy-check span {
		display: grid;
		place-content: center;
		width: 18px;
		height: 18px;
		border: 1px solid var(--ikev2-border-strong);
		border-radius: 4px;
		background: var(--ikev2-surface);
		transition: background-color var(--ikev2-t) var(--ikev2-ease),
			border-color var(--ikev2-t) var(--ikev2-ease);
	}
	.ikev2-policy-check input:checked + span {
		border-color: transparent;
		background: var(--ikev2-accent);
	}
	.ikev2-policy-check input:checked + span::after {
		content: "\\2713";
		color: var(--ikev2-on-fill);
		font-size: 12px;
		font-weight: 600;
	}
	.ikev2-policy-check input:focus-visible + span {
		outline: 2px solid var(--ikev2-accent);
		outline-offset: 2px;
	}
	.ikev2-policy-check input:disabled + span { opacity: .45; cursor: not-allowed; }
	.ikev2-policy-na { color: var(--ikev2-muted); }

	/* ── Status widget ──────────────────────────────────────── */
	.ikev2-status-widget { display: grid; gap: var(--ikev2-s3); }
	.ikev2-widget-summary,
	.ikev2-widget-component-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: var(--ikev2-s2);
	}
	.ikev2-widget-overview {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--ikev2-s3);
	}
	.ikev2-widget-component {
		display: flex;
		flex-direction: column;
		min-width: 0;
		padding: var(--ikev2-s4);
		border: 0;
		border-radius: var(--ikev2-radius);
		background: var(--ikev2-surface);
	}
	.ikev2-widget-component-label { font-size: 14px; font-weight: 500; }
	.ikev2-widget-component-detail {
		margin: var(--ikev2-s2) 0 0;
		color: var(--ikev2-secondary);
		font-size: 13px;
		line-height: 1.45;
	}
	.ikev2-widget-component-meta {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: var(--ikev2-s2) var(--ikev2-s5);
		margin-top: auto;
		padding-top: var(--ikev2-s4);
		font-size: 12px;
		color: var(--ikev2-muted);
	}
	.ikev2-traffic {
		display: inline-flex;
		align-items: center;
		gap: var(--ikev2-s2);
		color: var(--ikev2-secondary);
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
	.ikev2-traffic .ikev2-icon { color: var(--ikev2-muted); }
	.ikev2-traffic-label { display: block; font-size: 12px; color: var(--ikev2-muted); }
	.ikev2-traffic strong { font-size: 14px; font-weight: 500; color: inherit; }

	/* ── Outbound tunnel & Windscribe server picker ─────────── */
	.ikev2-tunnel-layout {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 280px;
		gap: var(--ikev2-s4);
		align-items: start;
	}
	.ikev2-tunnel-layout > *,
	.ikev2-tunnel-layout aside { min-width: 0; }
	.ikev2-connection-fields {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--ikev2-s4);
		margin-top: var(--ikev2-s4);
	}
	.ikev2-connection-field { display: grid; align-content: start; gap: var(--ikev2-s2); min-width: 0; }
	.ikev2-connection-field-wide { grid-column: 1 / -1; }
	.ikev2-connection-field input,
	.ikev2-connection-field select { width: 100%; min-width: 0; }

	.ikev2-server-picker { display: grid; gap: var(--ikev2-s3); min-width: 0; }
	.ikev2-server-summary {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: var(--ikev2-s2) var(--ikev2-s3);
		min-height: 44px;
		padding: var(--ikev2-s2) var(--ikev2-s3);
		border: 0;
		border-radius: var(--ikev2-radius-sm);
		background: var(--ikev2-surface-inset);
	}
	.ikev2-server-summary.is-selected {
		background: color-mix(in srgb, var(--ikev2-accent) 10%, transparent);
	}
	.ikev2-server-summary.is-legacy {
		background: color-mix(in srgb, var(--ikev2-warn) 10%, transparent);
	}
	.ikev2-server-summary-main {
		display: flex;
		align-items: center;
		gap: var(--ikev2-s2);
		min-width: 0;
		font-weight: 500;
	}
	.ikev2-server-summary-sub {
		color: var(--ikev2-muted);
		font-size: 13px;
		font-weight: 400;
	}
	.ikev2-server-summary code {
		padding: 0;
		border: 0;
		background: transparent;
		color: var(--ikev2-secondary);
		font-size: 12px;
		overflow-wrap: anywhere;
	}
	.ikev2-server-search-row {
		display: flex;
		align-items: center;
		gap: var(--ikev2-s3);
		min-width: 0;
	}
	.ikev2-server-search-wrap { position: relative; flex: 1 1 auto; min-width: 0; }
	.ikev2-page .ikev2-server-search-wrap input[type="text"] {
		width: 100%;
		padding-right: 32px;
	}
	.ikev2-server-clear {
		position: absolute;
		top: 50%;
		right: 4px;
		transform: translateY(-50%);
		display: grid;
		place-content: center;
		width: 28px;
		height: 28px;
		padding: 0;
		border: 0;
		border-radius: var(--ikev2-radius-xs);
		background: transparent;
		color: var(--ikev2-muted);
		cursor: pointer;
		font-size: 16px;
		line-height: 1;
	}
	.ikev2-server-clear:hover { background: var(--ikev2-surface-2); color: inherit; }
	.ikev2-server-count {
		flex: none;
		color: var(--ikev2-muted);
		font-size: 12px;
		white-space: nowrap;
		font-variant-numeric: tabular-nums;
	}
	.ikev2-country-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(184px, 1fr));
		gap: var(--ikev2-s2);
		max-height: 248px;
		overflow-y: auto;
		padding: var(--ikev2-s2);
		border: 0;
		border-radius: var(--ikev2-radius-sm);
		background: var(--ikev2-surface-inset);
		scrollbar-width: thin;
	}
	.ikev2-country-btn {
		display: flex;
		align-items: center;
		gap: var(--ikev2-s2);
		width: 100%;
		min-width: 0;
		height: 36px;
		padding: 0 var(--ikev2-s2);
		border: 0;
		border-radius: var(--ikev2-radius-xs);
		background: var(--ikev2-surface);
		color: inherit;
		font: inherit;
		font-size: 13px;
		font-weight: 400;
		line-height: 1.2;
		text-align: left;
		cursor: pointer;
		transition: background-color var(--ikev2-t) var(--ikev2-ease),
			transform var(--ikev2-t) var(--ikev2-ease);
	}
	.ikev2-country-btn:hover {
		background: var(--ikev2-surface-hover);
	}
	.ikev2-country-btn.selected {
		background: var(--ikev2-accent-soft);
		box-shadow: inset 0 0 0 1px var(--ikev2-accent);
	}
	.ikev2-country-name {
		flex: 1 1 auto;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.ikev2-country-count {
		flex: none;
		color: var(--ikev2-muted);
		font-size: 11px;
		font-variant-numeric: tabular-nums;
	}
	.ikev2-country-btn.selected .ikev2-country-count { color: var(--ikev2-accent-ink); }
	.ikev2-flag {
		width: 21px;
		height: 14px;
		flex: none;
		display: block;
		border-radius: 2px;
	}
	.ikev2-city-panel {
		display: grid;
		gap: var(--ikev2-s3);
		padding: var(--ikev2-s3);
		border: 0;
		border-radius: var(--ikev2-radius-sm);
		background: var(--ikev2-surface-inset);
	}
	.ikev2-city-panel-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: var(--ikev2-s2);
	}
	.ikev2-city-panel-title {
		display: inline-flex;
		align-items: center;
		gap: var(--ikev2-s2);
		font-size: 13px;
		font-weight: 500;
	}
	.ikev2-city-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(216px, 1fr));
		gap: var(--ikev2-s2);
		max-height: 184px;
		overflow-y: auto;
		scrollbar-width: thin;
	}
	.ikev2-city-btn {
		display: grid;
		gap: 2px;
		width: 100%;
		min-width: 0;
		padding: var(--ikev2-s2) var(--ikev2-s3);
		border: 0;
		border-radius: var(--ikev2-radius-xs);
		background: var(--ikev2-surface);
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
		transition: background-color var(--ikev2-t) var(--ikev2-ease),
			transform var(--ikev2-t) var(--ikev2-ease);
	}
	.ikev2-city-btn:hover {
		background: var(--ikev2-surface-hover);
	}
	.ikev2-city-btn.selected {
		background: var(--ikev2-accent-soft);
		box-shadow: inset 0 0 0 1px var(--ikev2-accent);
	}
	.ikev2-city-btn-name {
		font-size: 13px;
		font-weight: 500;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.ikev2-city-btn-host {
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
		font-size: 11px;
		color: var(--ikev2-muted);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.ikev2-city-btn.selected .ikev2-city-btn-host { color: var(--ikev2-accent-ink); }
	.ikev2-server-empty {
		grid-column: 1 / -1;
		padding: var(--ikev2-s5);
		text-align: center;
		color: var(--ikev2-muted);
		font-size: 13px;
	}
	.ikev2-gateway-flag {
		display: inline-flex;
		align-items: center;
		gap: var(--ikev2-s2);
		margin-bottom: var(--ikev2-s1);
		font-size: 13px;
		font-weight: 500;
	}
	.ikev2-tunnel-page .ikev2-advanced-toggle {
		width: auto;
		padding: 0 var(--ikev2-s3);
		gap: var(--ikev2-s2);
		font-size: 13px;
	}
	.ikev2-tunnel-stats { display: grid; gap: var(--ikev2-s4); }
	.ikev2-tunnel-stat { min-width: 0; }
	.ikev2-tunnel-stat + .ikev2-tunnel-stat {
		border-top: 1px solid var(--ikev2-border);
		padding-top: var(--ikev2-s4);
	}
	.ikev2-tunnel-stat-label {
		color: var(--ikev2-muted);
		font-size: 12px;
		margin-bottom: var(--ikev2-s1);
	}
	.ikev2-tunnel-stat .ikev2-card-value {
		font-size: 20px;
		font-weight: 500;
		font-variant-numeric: tabular-nums;
		overflow-wrap: anywhere;
	}
	.ikev2-tunnel-stat .ikev2-card-detail {
		margin-top: var(--ikev2-s1);
		font-size: 12px;
		overflow-wrap: anywhere;
	}
	.ikev2-session-details {
		border-top: 1px solid var(--ikev2-border);
		padding-top: var(--ikev2-s3);
	}
	.ikev2-session-details summary { font-size: 13px; color: var(--ikev2-secondary); cursor: pointer; }
	.ikev2-session-details .ikev2-tunnel-stat { padding-top: var(--ikev2-s3); }
	.ikev2-dns-provider-grid {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: var(--ikev2-s2);
		margin: 0 0 var(--ikev2-s4);
	}
	.ikev2-dns-provider-btn {
		display: flex;
		align-items: center;
		gap: var(--ikev2-s3);
		width: 100%;
		min-width: 0;
		height: 44px;
		padding: 0 var(--ikev2-s3);
		border: 0;
		border-radius: var(--ikev2-radius-sm);
		background: var(--ikev2-surface-inset);
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
		transition: background-color var(--ikev2-t) var(--ikev2-ease),
			transform var(--ikev2-t) var(--ikev2-ease);
	}
	.ikev2-dns-provider-btn:hover {
		background: var(--ikev2-surface-hover);
	}
	.ikev2-dns-provider-btn.selected {
		background: var(--ikev2-accent-soft);
		box-shadow: inset 0 0 0 1px var(--ikev2-accent);
	}
	.ikev2-dns-provider-btn:active { transform: scale(.98); }
	.ikev2-dns-provider-btn:focus-visible {
		outline: 2px solid var(--ikev2-accent);
		outline-offset: 2px;
	}
	.ikev2-dns-logo {
		display: grid;
		place-items: center;
		flex: none;
		width: 22px;
		height: 22px;
		border: 0;
		background: transparent;
	}
	.ikev2-dns-logo svg { width: 20px; height: 20px; display: block; }
	.ikev2-dns-provider-name {
		font-size: 13px;
		font-weight: 500;
		line-height: 1.25;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.ikev2-tunnel-dns-values {
		display: grid;
		grid-template-columns: 144px minmax(0, 1fr);
		gap: var(--ikev2-s2) var(--ikev2-s4);
		margin: 0 0 var(--ikev2-s4);
		font-size: 13px;
	}
	.ikev2-tunnel-dns-values dt { color: var(--ikev2-muted); font-weight: 400; }
	.ikev2-tunnel-dns-values dd { margin: 0; overflow-wrap: anywhere; }
	.ikev2-tunnel-dns-values code { white-space: normal; }
	.ikev2-dns-disclosure {
		margin: 0 0 var(--ikev2-s4);
		border: 1px solid var(--ikev2-border);
		border-radius: var(--ikev2-radius);
		background: var(--ikev2-surface);
	}
	.ikev2-dns-disclosure > summary {
		display: flex;
		align-items: center;
		gap: var(--ikev2-s3);
		padding: var(--ikev2-s4) var(--ikev2-s5);
		cursor: pointer;
		font-size: 14px;
		font-weight: 500;
		list-style: none;
	}
	.ikev2-dns-disclosure > summary::-webkit-details-marker { display: none; }
	.ikev2-dns-disclosure > summary::before {
		content: "\\203A";
		color: var(--ikev2-muted);
		font-size: 15px;
		line-height: 1;
		transition: transform var(--ikev2-t) var(--ikev2-ease);
	}
	.ikev2-dns-disclosure[open] > summary::before { transform: rotate(90deg); }
	.ikev2-dns-disclosure > summary .ikev2-pill { margin-left: auto; }
	.ikev2-dns-disclosure[open] > summary { border-bottom: 1px solid var(--ikev2-border); }
	.ikev2-dns-disclosure-body { padding: var(--ikev2-s5); }

	/* ── Notes (flat tint, no left accent bar) ──────────────── */
	.ikev2-note {
		padding: var(--ikev2-s3) var(--ikev2-s4);
		border: 0;
		border-radius: var(--ikev2-radius-sm);
		background: var(--ikev2-surface-inset);
		font-size: 13px;
		color: var(--ikev2-secondary);
		line-height: 1.5;
	}
	.ikev2-note.warn {
		color: color-mix(in srgb, var(--ikev2-warn) 84%, currentColor);
		background: color-mix(in srgb, var(--ikev2-warn) 10%, transparent);
	}
	.ikev2-note.bad {
		color: color-mix(in srgb, var(--ikev2-bad) 84%, currentColor);
		background: color-mix(in srgb, var(--ikev2-bad) 10%, transparent);
	}

	/* ── Forms & editors ────────────────────────────────────── */
	.ikev2-form-grid {
		display: grid;
		grid-template-columns: minmax(144px, 240px) minmax(240px, 1fr);
		gap: var(--ikev2-s3) var(--ikev2-s5);
		align-items: center;
	}
	.ikev2-form-grid-compact {
		grid-template-columns: minmax(200px, 280px) minmax(0, 1fr);
		align-items: start;
	}
	.ikev2-form-grid-compact > .ikev2-field-label { padding-top: var(--ikev2-s2); }
	.ikev2-field-label { font-size: 13px; font-weight: 500; }
	.ikev2-field-help {
		display: block;
		margin-top: 2px;
		font-size: 12px;
		font-weight: 400;
		color: var(--ikev2-muted);
		line-height: 1.45;
	}
	.ikev2-page input[type="text"],
	.ikev2-page input[type="password"],
	.ikev2-page input[type="number"],
	.ikev2-page select,
	.ikev2-page textarea {
		height: auto;
		min-height: 36px;
		padding: var(--ikev2-s2) var(--ikev2-s3);
		border: 1px solid var(--ikev2-border-strong);
		border-radius: var(--ikev2-radius-sm);
		background: var(--ikev2-surface-inset);
		color: inherit;
		font-size: 13px;
		line-height: 1.35;
		transition: border-color var(--ikev2-t) var(--ikev2-ease),
			background-color var(--ikev2-t) var(--ikev2-ease);
	}
	.ikev2-page textarea,
	.ikev2-page select[multiple] { min-height: 96px; }
	.ikev2-page select:not([multiple]) {
		appearance: none;
		-webkit-appearance: none;
		padding-right: 32px;
		background-color: var(--ikev2-surface-inset);
		background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12' fill='none' stroke='%23808080' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M2.5 4.5 6 8l3.5-3.5'/%3E%3C/svg%3E");
		background-repeat: no-repeat;
		background-position: right 10px center;
		background-size: 12px;
	}
	.ikev2-page input:focus,
	.ikev2-page select:focus,
	.ikev2-page textarea:focus {
		outline: 2px solid color-mix(in srgb, var(--ikev2-accent) 45%, transparent);
		outline-offset: -1px;
		border-color: var(--ikev2-accent);
	}
	.ikev2-form-grid input[type="text"],
	.ikev2-form-grid input[type="password"],
	.ikev2-form-grid input[type="number"],
	.ikev2-form-grid select,
	.ikev2-form-grid textarea { width: 100%; max-width: 540px; }
	.ikev2-form-grid-compact input[type="text"],
	.ikev2-form-grid-compact input[type="password"],
	.ikev2-form-grid-compact input[type="number"],
	.ikev2-form-grid-compact select,
	.ikev2-form-grid-compact textarea { max-width: none; }
	.ikev2-file-picker {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: var(--ikev2-s2);
		align-items: center;
		min-width: 0;
	}
	.ikev2-file-picker > input[type="text"] { width: 100%; max-width: none; }
	.ikev2-file-picker > .ikev2-result { grid-column: 1 / -1; }
	.ikev2-choice-custom { display: grid; gap: var(--ikev2-s2); width: 100%; }
	.ikev2-choice-custom > select,
	.ikev2-choice-custom > input { max-width: none; }
	.ikev2-dns-managed { margin-top: var(--ikev2-s4); }
	.ikev2-dns-editor { display: grid; gap: var(--ikev2-s2); width: 100%; }
	.ikev2-dns-endpoints { display: grid; gap: var(--ikev2-s2); }
	.ikev2-dns-endpoint {
		display: grid;
		grid-template-columns: 184px minmax(0, 1fr) 36px;
		align-items: center;
		gap: var(--ikev2-s2);
		padding: var(--ikev2-s2);
		border: 0;
		border-radius: var(--ikev2-radius);
		background: var(--ikev2-surface-inset);
	}
	.ikev2-dns-editor-choosable .ikev2-dns-endpoint {
		grid-template-columns: 168px 184px minmax(0, 1fr) 36px;
	}
	.ikev2-page .ikev2-dns-endpoint select,
	.ikev2-page .ikev2-dns-endpoint input[type="text"],
	.ikev2-page .ikev2-dns-endpoint .cbi-button {
		width: 100%;
		min-width: 0;
		max-width: none;
		height: 36px;
		min-height: 36px;
		padding-block: 0;
		border-radius: var(--ikev2-radius-xs);
		font-size: 13px;
	}
	.ikev2-page .ikev2-dns-endpoint input[type="text"] {
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
	}
	.ikev2-page .ikev2-dns-endpoint .cbi-button { padding-inline: 0; }
	.ikev2-dns-empty {
		padding: var(--ikev2-s3);
		border: 1px dashed var(--ikev2-border-strong);
		border-radius: var(--ikev2-radius-sm);
		color: var(--ikev2-muted);
		font-size: 13px;
	}
	.ikev2-dns-editor-actions { display: flex; justify-content: flex-start; }
	.ikev2-segment-list { display: flex; flex-direction: column; gap: var(--ikev2-s3); }
	.ikev2-segment-block {
		display: flex;
		flex-direction: column;
		gap: var(--ikev2-s3);
		padding: var(--ikev2-s4);
		border: 0;
		border-radius: var(--ikev2-radius);
		background: var(--ikev2-surface-inset);
	}
	.ikev2-segment-title { display: flex; align-items: center; gap: var(--ikev2-s2); }
	.ikev2-segment-title strong { font-weight: 500; }

	/* Scoped above bare class so page textarea floor never overrides editor heights. */
	.ikev2-page .ikev2-domain-editor {
		width: 100%;
		min-height: 280px;
		resize: vertical;
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
		font-size: 13px;
		line-height: 1.55;
	}
	.ikev2-page .ikev2-domain-editor-small { min-height: 144px; }
	.ikev2-destination-editors {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--ikev2-s4);
		margin: 0 0 var(--ikev2-s4);
	}
	.ikev2-destination-editors > .ikev2-section { min-width: 0; margin: 0; }

	/* ── Toggle switches & rows ─────────────────────────────── */
	.ikev2-switch {
		display: inline-flex;
		align-items: center;
		gap: var(--ikev2-s2);
		cursor: pointer;
		user-select: none;
	}
	.ikev2-switch input { position: absolute; opacity: 0; width: 0; height: 0; }
	.ikev2-switch-track {
		position: relative;
		flex: none;
		width: 40px;
		height: 22px;
		--ikev2-switch-travel: 18px;
		border-radius: 999px;
		border: 1px solid var(--ikev2-border-strong);
		background: var(--ikev2-surface-2);
		transition: background-color var(--ikev2-t) var(--ikev2-ease),
			border-color var(--ikev2-t) var(--ikev2-ease);
	}
	.ikev2-switch-track::after {
		content: "";
		position: absolute;
		top: 2px;
		left: 2px;
		width: 16px;
		height: 16px;
		border-radius: 50%;
		background: #ffffff;
		transition: transform var(--ikev2-t) var(--ikev2-ease);
	}
	.ikev2-switch input:checked + .ikev2-switch-track {
		background: var(--ikev2-accent);
		border-color: transparent;
	}
	.ikev2-switch input:checked + .ikev2-switch-track::after {
		transform: translateX(var(--ikev2-switch-travel));
	}
	.ikev2-switch input:focus-visible + .ikev2-switch-track {
		outline: 2px solid var(--ikev2-accent);
		outline-offset: 2px;
	}
	.ikev2-switch input:disabled + .ikev2-switch-track { opacity: .45; cursor: not-allowed; }
	.ikev2-switch-text { font-weight: 500; }
	.ikev2-toggle-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--ikev2-s4);
		padding: var(--ikev2-s3) var(--ikev2-s4);
		border: 0;
		border-radius: var(--ikev2-radius-sm);
		background: var(--ikev2-surface-inset);
	}
	.ikev2-toggle-row + .ikev2-toggle-row,
	.ikev2-toggle-row + .ikev2-note { margin-top: var(--ikev2-s3); }
	.ikev2-toggle-row .ikev2-toggle-text { font-size: 14px; font-weight: 500; }
	.ikev2-toggle-row .ikev2-toggle-sub {
		display: block;
		margin-top: 2px;
		font-size: 13px;
		font-weight: 400;
		color: var(--ikev2-muted);
		line-height: 1.45;
	}
	.ikev2-toggle-controls {
		display: inline-flex;
		align-items: center;
		justify-content: flex-end;
		gap: var(--ikev2-s3);
		flex: none;
	}

	/* ── Inline result, advanced panel, empty state ─────────── */
	.ikev2-result {
		display: inline-flex;
		align-items: flex-start;
		gap: var(--ikev2-s1);
		flex: 0 1 auto;
		min-width: 0;
		max-width: 520px;
		font-size: 13px;
		font-weight: 400;
		line-height: 1.4;
		white-space: normal;
		overflow-wrap: anywhere;
	}
	.ikev2-result.busy { color: var(--ikev2-muted); }
	.ikev2-result.ok { color: color-mix(in srgb, var(--ikev2-good) 80%, currentColor); }
	.ikev2-result.warn { color: color-mix(in srgb, var(--ikev2-warn) 84%, currentColor); }
	.ikev2-result.err { color: color-mix(in srgb, var(--ikev2-bad) 84%, currentColor); }
	.ikev2-advanced {
		margin-top: var(--ikev2-s4);
		padding-top: var(--ikev2-s3);
		border-top: 1px solid var(--ikev2-border);
	}
	.ikev2-advanced summary,
	.ikev2-section > details > summary {
		cursor: pointer;
		font-size: 13px;
		font-weight: 500;
		margin-bottom: 0;
		list-style: none;
	}
	.ikev2-advanced[open] > summary,
	.ikev2-section > details[open] > summary { margin-bottom: var(--ikev2-s3); }
	.ikev2-advanced summary::-webkit-details-marker { display: none; }
	.ikev2-advanced summary::before {
		content: "\\203A";
		display: inline-block;
		margin-right: var(--ikev2-s2);
		color: var(--ikev2-muted);
		transition: transform var(--ikev2-t) var(--ikev2-ease);
	}
	.ikev2-advanced[open] summary::before { transform: rotate(90deg); }
	.ikev2-advanced-toggle {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex: none;
		width: 36px;
		height: 36px;
		padding: 0;
		border: 1px solid var(--ikev2-border-strong);
		border-radius: var(--ikev2-radius-sm);
		background: var(--ikev2-surface-2);
		color: var(--ikev2-secondary);
		cursor: pointer;
		transition: background-color var(--ikev2-t) var(--ikev2-ease),
			border-color var(--ikev2-t) var(--ikev2-ease),
			color var(--ikev2-t) var(--ikev2-ease);
	}
	.ikev2-advanced-toggle:hover { background: var(--ikev2-surface-hover); color: inherit; }
	.ikev2-advanced-toggle.ikev2-advanced-open {
		border-color: var(--ikev2-accent);
		color: var(--ikev2-accent-ink);
		background: var(--ikev2-accent-soft);
	}
	.ikev2-advanced-panel {
		margin-top: var(--ikev2-s4);
		padding-top: var(--ikev2-s4);
		border-top: 1px solid var(--ikev2-border);
	}
	.ikev2-advanced-group + .ikev2-advanced-group { margin-top: var(--ikev2-s5); }
	.ikev2-advanced-group > h4 {
		margin: 0 0 var(--ikev2-s3);
		font-size: 13px;
		font-weight: 500;
		color: var(--ikev2-muted);
	}
	.ikev2-panel-note {
		margin: 0 0 var(--ikev2-s4);
		font-size: 13px;
		color: var(--ikev2-secondary);
		line-height: 1.5;
	}
	.ikev2-empty {
		padding: var(--ikev2-s6);
		text-align: center;
		color: var(--ikev2-muted);
		border: 1px dashed var(--ikev2-border-strong);
		border-radius: var(--ikev2-radius);
		background: var(--ikev2-surface-inset);
	}

	/* ── Service chips & network picker ─────────────────────── */
	.ikev2-service-catalog {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--ikev2-s2) var(--ikev2-s6);
		align-items: start;
	}
	.ikev2-chip-group { margin-bottom: var(--ikev2-s4); }
	.ikev2-chip-group:last-child { margin-bottom: 0; }
	.ikev2-chip-group h4 {
		margin: 0 0 var(--ikev2-s2);
		font-size: 12px;
		font-weight: 500;
		color: var(--ikev2-muted);
	}
	.ikev2-chips { display: flex; flex-wrap: wrap; gap: var(--ikev2-s2); }
	.ikev2-chip {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		height: 32px;
		padding: 0 var(--ikev2-s3);
		border: 0;
		border-radius: var(--ikev2-radius-xs);
		background: var(--ikev2-surface-2);
		color: inherit;
		cursor: pointer;
		user-select: none;
		font-size: 13px;
		font-weight: 400;
		transition: background-color var(--ikev2-t) var(--ikev2-ease);
	}
	.ikev2-chip:hover { background: var(--ikev2-surface-hover); }
	.ikev2-chip.selected {
		background: var(--ikev2-accent-soft);
		box-shadow: inset 0 0 0 1px var(--ikev2-accent);
	}
	.ikev2-chip.broad { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ikev2-warn) 38%, transparent); }
	.ikev2-chip.broad.selected {
		background: color-mix(in srgb, var(--ikev2-warn) 12%, transparent);
		box-shadow: inset 0 0 0 1px var(--ikev2-warn);
	}
	.ikev2-chip input { position: absolute; opacity: 0; width: 0; height: 0; }
	.ikev2-chip-mark {
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
		font-size: 11px;
		color: var(--ikev2-muted);
	}
	.ikev2-chip.broad .ikev2-chip-mark {
		font-weight: 600;
		color: color-mix(in srgb, var(--ikev2-warn) 84%, currentColor);
	}
	.ikev2-service-editor {
		margin-top: var(--ikev2-s4);
		padding: var(--ikev2-s4);
		border: 0;
		border-radius: var(--ikev2-radius);
		background: var(--ikev2-surface-inset);
	}
	.ikev2-service-editor-heading {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--ikev2-s4);
		margin-bottom: var(--ikev2-s4);
	}
	.ikev2-service-editor-heading h3 { margin: 0; font-size: 15px; font-weight: 500; }
	.ikev2-picker-row { display: flex; align-items: center; gap: var(--ikev2-s2); }
	.ikev2-picker-row > select { flex: 1; min-width: 0; }
	.ikev2-picker-row > .cbi-button { flex: none; }
	.ikev2-netpick-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
		gap: var(--ikev2-s2);
	}
	.ikev2-netpick {
		display: flex;
		align-items: center;
		gap: var(--ikev2-s3);
		padding: var(--ikev2-s3);
		border: 0;
		border-radius: var(--ikev2-radius-sm);
		background: var(--ikev2-surface-inset);
		cursor: pointer;
		transition: background-color var(--ikev2-t) var(--ikev2-ease);
	}
	.ikev2-netpick:hover { background: var(--ikev2-surface-2); }
	.ikev2-netpick.selected {
		background: var(--ikev2-accent-soft);
		box-shadow: inset 0 0 0 1px var(--ikev2-accent);
	}
	.ikev2-netpick input { position: absolute; opacity: 0; width: 0; height: 0; }
	.ikev2-netpick-check {
		flex: none;
		width: 18px;
		height: 18px;
		border-radius: 4px;
		border: 1px solid var(--ikev2-border-strong);
		display: grid;
		place-content: center;
		color: var(--ikev2-on-fill);
		font-size: 12px;
		line-height: 1;
	}
	.ikev2-netpick.selected .ikev2-netpick-check {
		background: var(--ikev2-accent);
		border-color: transparent;
	}
	.ikev2-netpick.selected .ikev2-netpick-check::after { content: "\\2713"; }
	.ikev2-netpick-body { min-width: 0; }
	.ikev2-netpick-name { font-size: 13px; font-weight: 500; }
	.ikev2-netpick-meta {
		display: block;
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
		font-size: 12px;
		color: var(--ikev2-muted);
		overflow-wrap: anywhere;
	}

	/* ── Layout helpers & LuCI primitives ───────────────────── */
	.ikev2-two-col {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--ikev2-s4);
	}
	.ikev2-inline-form {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: var(--ikev2-s2);
	}
	.ikev2-inline-form > input { flex: 1 1 180px; min-width: 160px; }
	.ikev2-inline-form > select { flex: 1 1 220px; min-width: 180px; }
	.ikev2-inline-form > .ikev2-device-picker { flex: 2 1 360px; min-width: 240px; }
	.ikev2-inline-form > .ikev2-device-picker select { width: 100%; }
	.ikev2-inline-form > .ikev2-device-picker + select { flex: 1 1 220px; max-width: 320px; }
	.ikev2-inline-form > .cbi-button { margin-left: auto; }
	.ikev2-page .cbi-tabmenu {
		display: inline-flex;
		width: auto;
		max-width: 100%;
		flex-wrap: wrap;
		gap: var(--ikev2-s1);
		margin: var(--ikev2-s4) 0;
		padding: var(--ikev2-s1);
		border: 0;
		border-radius: 10px;
		background: var(--ikev2-surface-inset);
		list-style: none;
	}
	.ikev2-page .cbi-tabmenu li { margin: 0; border: 0; background: none; }
	.ikev2-page .cbi-tabmenu li a {
		display: block;
		padding: 6px var(--ikev2-s3);
		border-radius: var(--ikev2-radius-xs);
		text-decoration: none;
		font-size: 13px;
		font-weight: 500;
		color: var(--ikev2-muted);
		transition: background-color var(--ikev2-t) var(--ikev2-ease),
			color var(--ikev2-t) var(--ikev2-ease);
	}
	.ikev2-page .cbi-tabmenu li.cbi-tab a {
		color: inherit;
		background: var(--ikev2-surface-2);
	}
	.ikev2-page .cbi-tabmenu li:not(.cbi-tab) a:hover {
		color: inherit;
		background: var(--ikev2-surface);
	}
	.ikev2-page .table { margin: var(--ikev2-s2) 0 0; }
	.ikev2-page .table .th,
	.ikev2-page .table .td { vertical-align: middle; padding: var(--ikev2-s2) var(--ikev2-s3); }
	.ikev2-page .table .tr.table-titles .th {
		font-size: 12px;
		font-weight: 500;
		color: var(--ikev2-muted);
	}
	.ikev2-page .cbi-section-descr { color: var(--ikev2-muted); font-size: 13px; line-height: 1.5; }
	.ikev2-page code {
		font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
		font-size: 12px;
	}

	/* ── Segmented switches, favorites, RTT, diagnostics & tools ─ */
	.ikev2-segmented {
		display: inline-flex;
		align-items: center;
		gap: 2px;
		padding: 3px;
		border: 0;
		border-radius: var(--ikev2-radius-sm);
		background: var(--ikev2-surface-inset);
	}
	.ikev2-seg-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-height: 30px;
		padding: 0 var(--ikev2-s3);
		border: 0;
		border-radius: var(--ikev2-radius-xs);
		background: transparent;
		color: var(--ikev2-secondary);
		font: inherit;
		font-size: 13px;
		font-weight: 500;
		line-height: 1;
		cursor: pointer;
		white-space: nowrap;
		transition: background-color var(--ikev2-t) var(--ikev2-ease),
			color var(--ikev2-t) var(--ikev2-ease);
	}
	.ikev2-seg-btn:hover:not([disabled]) {
		color: inherit;
		background: var(--ikev2-surface);
	}
	.ikev2-seg-btn.selected {
		background: var(--ikev2-accent-soft);
		color: var(--ikev2-accent-ink);
		box-shadow: inset 0 0 0 1px var(--ikev2-accent);
	}
	.ikev2-server-toolbar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: var(--ikev2-s2);
	}
	.ikev2-custom-server-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--ikev2-s3);
	}
	.ikev2-favorites-row {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: var(--ikev2-s2);
	}
	.ikev2-fav-chip {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		height: 30px;
		padding: 0 var(--ikev2-s2);
		border: 0;
		border-radius: var(--ikev2-radius-xs);
		background: var(--ikev2-surface-inset);
		color: inherit;
		font: inherit;
		font-size: 12px;
		font-weight: 500;
		cursor: pointer;
		transition: background-color var(--ikev2-t) var(--ikev2-ease);
	}
	.ikev2-fav-chip:hover { background: var(--ikev2-surface-hover); }
	.ikev2-fav-chip.selected {
		background: var(--ikev2-accent-soft);
		color: var(--ikev2-accent-ink);
		box-shadow: inset 0 0 0 1px var(--ikev2-accent);
	}
	.ikev2-city-item {
		position: relative;
		min-width: 0;
	}
	.ikev2-city-item > .ikev2-city-btn { padding-right: 32px; }
	.ikev2-city-top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--ikev2-s2);
		min-width: 0;
	}
	.ikev2-rtt {
		flex: none;
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
		font-size: 11px;
		font-variant-numeric: tabular-nums;
		color: var(--ikev2-muted);
	}
	.ikev2-rtt.good { color: color-mix(in srgb, var(--ikev2-good) 80%, currentColor); }
	.ikev2-rtt.warn { color: color-mix(in srgb, var(--ikev2-warn) 84%, currentColor); }
	.ikev2-rtt.bad { color: color-mix(in srgb, var(--ikev2-bad) 84%, currentColor); }
	.ikev2-city-star {
		position: absolute;
		top: 6px;
		right: 6px;
		display: inline-grid;
		place-content: center;
		width: 22px;
		height: 22px;
		padding: 0;
		border: 0;
		border-radius: 4px;
		background: transparent;
		color: var(--ikev2-muted);
		font-size: 13px;
		line-height: 1;
		cursor: pointer;
	}
	.ikev2-city-star:hover { background: var(--ikev2-surface-2); color: inherit; }
	.ikev2-city-star.pinned { color: color-mix(in srgb, var(--ikev2-warn) 84%, currentColor); }
	.ikev2-city-panel-actions {
		display: inline-flex;
		align-items: center;
		gap: var(--ikev2-s2);
	}
	.ikev2-selftest-grid {
		display: grid;
		gap: var(--ikev2-s2);
		margin-top: var(--ikev2-s3);
		font-size: 12px;
	}
	.ikev2-selftest-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--ikev2-s2);
		padding: 4px 0;
		border-top: 1px solid var(--ikev2-border);
	}
	.ikev2-selftest-row:first-child { border-top: 0; padding-top: 0; }
	.ikev2-selftest-row > span:first-child { color: var(--ikev2-muted); }
	.ikev2-log-viewer {
		margin: var(--ikev2-s3) 0 0;
		padding: var(--ikev2-s3);
		max-height: 260px;
		overflow: auto;
		border: 0;
		border-radius: var(--ikev2-radius-sm);
		background: var(--ikev2-surface-inset);
		font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
		font-size: 11px;
		line-height: 1.5;
		white-space: pre-wrap;
		word-break: break-word;
		color: var(--ikev2-secondary);
	}
	.ikev2-route-check {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: var(--ikev2-s2);
	}
	.ikev2-route-check > input[type="text"] {
		flex: 1 1 240px;
		min-width: 180px;
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
	}
	.ikev2-route-verdict {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: var(--ikev2-s2);
		margin-top: var(--ikev2-s3);
		font-size: 13px;
		color: var(--ikev2-secondary);
	}
	.ikev2-mode-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: var(--ikev2-s3);
	}

	/* ── Keyboard focus & press ─────────────────────────────── */
	.ikev2-country-btn:active,
	.ikev2-city-btn:active,
	.ikev2-quick-link:active,
	.ikev2-chip:active,
	.ikev2-netpick:active,
	.ikev2-seg-btn:active,
	.ikev2-fav-chip:active,
	.ikev2-inline-chip-btn:active,
	.ikev2-advanced-toggle:active { transform: scale(.98); }
	.ikev2-page .cbi-button:focus-visible,
	.ikev2-quick-link:focus-visible,
	.ikev2-advanced-toggle:focus-visible,
	.ikev2-country-btn:focus-visible,
	.ikev2-city-btn:focus-visible,
	.ikev2-city-star:focus-visible,
	.ikev2-seg-btn:focus-visible,
	.ikev2-fav-chip:focus-visible,
	.ikev2-inline-chip-btn:focus-visible,
	.ikev2-server-clear:focus-visible,
	.ikev2-dns-disclosure > summary:focus-visible,
	.ikev2-session-details summary:focus-visible,
	.ikev2-diagnostics > summary:focus-visible,
	.ikev2-advanced summary:focus-visible,
	.ikev2-page .cbi-tabmenu li a:focus-visible,
	.ikev2-chip:focus-within,
	.ikev2-netpick:focus-within {
		outline: 2px solid var(--ikev2-accent);
		outline-offset: 2px;
	}

	/* ── Busy spinner ───────────────────────────────────────── */
	.ikev2-spin {
		display: inline-block;
		width: 12px;
		height: 12px;
		margin-right: var(--ikev2-s2);
		border: 1.5px solid currentColor;
		border-right-color: transparent;
		border-radius: 50%;
		vertical-align: -2px;
		animation: ikev2-spin .7s linear infinite;
	}
	@keyframes ikev2-spin { to { transform: rotate(360deg); } }

	/* ── Accessibility ──────────────────────────────────────── */
	@media (prefers-reduced-motion: reduce) {
		.ikev2-page *,
		.ikev2-page *::before,
		.ikev2-page *::after {
			transition-duration: .01ms !important;
			animation-duration: .01ms !important;
		}
		.ikev2-page .cbi-button:active,
		.ikev2-country-btn:active,
		.ikev2-city-btn:active,
		.ikev2-dns-provider-btn:active,
		.ikev2-seg-btn:active,
		.ikev2-fav-chip:active,
		.ikev2-inline-chip-btn:active,
		.ikev2-quick-link:active,
		.ikev2-chip:active,
		.ikev2-netpick:active { transform: none; }
		.ikev2-spin { animation: none; opacity: .55; }
	}
	@media (prefers-reduced-transparency: reduce) {
		.ikev2-page {
			--ikev2-border: color-mix(in srgb, currentColor 24%, transparent);
			--ikev2-border-strong: color-mix(in srgb, currentColor 34%, transparent);
		}
	}
	@media (prefers-contrast: more) {
		.ikev2-page {
			--ikev2-border: currentColor;
			--ikev2-border-strong: currentColor;
			--ikev2-muted: inherit;
			--ikev2-secondary: inherit;
		}
		.ikev2-page .cbi-button,
		.ikev2-card,
		.ikev2-section,
		.ikev2-chip,
		.ikev2-netpick,
		.ikev2-country-btn,
		.ikev2-city-btn,
		.ikev2-dns-provider-btn,
		.ikev2-seg-btn,
		.ikev2-fav-chip,
		.ikev2-pill { border-width: 2px; }
	}

	/* ── Responsive ─────────────────────────────────────────── */
	@media (max-width: 900px) {
		.ikev2-tunnel-layout { grid-template-columns: 1fr; }
		.ikev2-tunnel-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
		.ikev2-tunnel-stat + .ikev2-tunnel-stat { border-top: 0; padding-top: 0; }
		.ikev2-tunnel-stats > .ikev2-tunnel-stat:nth-child(3) { grid-column: 1 / -1; }
		.ikev2-session-details { grid-column: 1 / -1; }
		.ikev2-service-catalog { grid-template-columns: 1fr; }
		.ikev2-widget-overview { grid-template-columns: 1fr; }
		.ikev2-destination-editors { grid-template-columns: 1fr; }
		.ikev2-dns-provider-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
		.ikev2-card { grid-column: span 6; }
		.ikev2-card.wide { grid-column: 1 / -1; }
		.ikev2-dns-editor-choosable .ikev2-dns-endpoint {
			grid-template-columns: 1fr 1fr 36px;
		}
		.ikev2-dns-editor-choosable .ikev2-dns-endpoint > input[type="text"] {
			grid-column: 1 / span 2;
		}
	}
	@media (max-width: 600px) {
		.ikev2-header,
		.ikev2-section-head { display: block; }
		.ikev2-header > *,
		.ikev2-section-head > * { margin-bottom: var(--ikev2-s3); }
		.ikev2-tunnel-page .ikev2-section-head { display: flex; }
		.ikev2-tunnel-page .ikev2-section-head > * { margin-bottom: 0; }
		.ikev2-connection-fields,
		.ikev2-custom-server-grid { grid-template-columns: 1fr; }
		.ikev2-country-grid { grid-template-columns: repeat(auto-fill, minmax(144px, 1fr)); }
		.ikev2-city-grid { grid-template-columns: 1fr; }
		.ikev2-dns-provider-grid { grid-template-columns: 1fr; }
		.ikev2-tunnel-dns-values { grid-template-columns: 1fr; gap: var(--ikev2-s1); }
		.ikev2-tunnel-dns-values dd { margin-bottom: var(--ikev2-s2); }
		.ikev2-card, .ikev2-card.wide, .ikev2-card.third { grid-column: 1 / -1; }
		.ikev2-form-grid,
		.ikev2-form-grid-compact,
		.ikev2-two-col { grid-template-columns: 1fr; gap: var(--ikev2-s2); }
		.ikev2-form-grid-compact > .ikev2-field-label { padding-top: 0; }
		.ikev2-dns-endpoint,
		.ikev2-dns-editor-choosable .ikev2-dns-endpoint {
			grid-template-columns: minmax(0, 1fr) 36px;
		}
		.ikev2-dns-endpoint > select { grid-column: 1 / span 2; }
		.ikev2-dns-endpoint > input[type="text"] { grid-column: 1; }
		.ikev2-engine-head { align-items: stretch; flex-direction: column; }
		.ikev2-engine-action { justify-content: flex-start; }
		.ikev2-engine-action .cbi-button { width: 100%; }
		.ikev2-page .cbi-button { white-space: normal; text-align: center; }
		.ikev2-page .table { display: block; overflow-x: auto; }
	}
`;

// The Status Overview include re-renders on every poll. Returning a fresh
// <style> node each time replaced the entire stylesheet in the live document
// several times a minute, forcing a full style recalculation and a visible
// flash. The sheet is static, so it is installed once per document instead.
// Callers place the result among the children of an E() call. LuCI's E()
// accepts a node or a string it can parse, and falls through to
// document.createElement() for anything else — so returning an empty string
// would raise InvalidCharacterError and break the whole page. An empty
// document fragment satisfies LuCI.dom.elem() and appends nothing.
function styles() {
	if (typeof document === 'undefined')
		return '';
	var oldStyles = document.querySelectorAll('style[id^="ikev2-manager-styles-v"]');
	for (var i = 0; i < oldStyles.length; i++)
		if (oldStyles[i].id !== STYLE_ID)
			oldStyles[i].remove();
	if (!document.getElementById(STYLE_ID))
		document.head.appendChild(E('style', { 'id': STYLE_ID }, [ CSS ]));
	return document.createDocumentFragment();
}

function pill(text, tone) {
	return E('span', { 'class': 'ikev2-pill ' + (tone || 'neutral') }, [ text ]);
}

function setPill(node, text, tone) {
	if (!node)
		return;
	node.className = 'ikev2-pill ' + (tone || 'neutral');
	node.textContent = text;
}

function icon(name) {
	var paths = {
		key: 'M21 2l-2 2m-7.6 7.6a5 5 0 1 1-7.1-7.1 5 5 0 0 1 7.1 7.1ZM11 11l4 4m0 0 2-2m-2 2-2 2',
		trash: 'M3 6h18M8 6V4h8v2m-9 0 1 14h8l1-14M10 10v6m4-6v6',
		sliders: 'M4 7h6m4 0h6M12 5v4M4 12h10m4 0h2M16 10v4M4 17h3m4 0h9M9 15v4',
		settings: 'M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm7.4-3.5a7.8 7.8 0 0 0-.1-1l2-1.6-2-3.4-2.5 1a8 8 0 0 0-1.7-1L14.7 3h-4L10 6a8 8 0 0 0-1.7 1L5.8 6 3.8 9.4l2 1.6a7.8 7.8 0 0 0 0 2L3.8 14.6l2 3.4 2.5-1a8 8 0 0 0 1.7 1l.7 3h4l.7-3a8 8 0 0 0 1.7-1l2.5 1 2-3.4-2-1.6a7.8 7.8 0 0 0 .1-1Z',
		down: 'M12 3v14m-5-5 5 5 5-5M5 21h14',
		up: 'M12 21V7m-5 5 5-5 5 5M5 3h14'
	};
	return E('<svg class="ikev2-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
		'<path d="' + (paths[name] || paths.key) + '"></path></svg>');
}

function header(title, subtitle, actions) {
	var actionItems = [];
	if (actions) {
		if (Array.isArray(actions))
			actionItems = actionItems.concat(actions);
		else
			actionItems.push(actions);
	}

	return E('div', { 'class': 'ikev2-header' }, [
		E('div', {}, [
			E('h2', {}, [ title ]),
			subtitle ? E('p', { 'class': 'ikev2-subtitle' }, [ subtitle ]) : ''
		]),
		E('div', { 'class': 'ikev2-header-actions' }, actionItems)
	]);
}

function card(label, value, detail, extraClass) {
	return E('div', { 'class': 'ikev2-card ' + (extraClass || '') }, [
		E('div', { 'class': 'ikev2-card-label' }, [ label ]),
		E('div', { 'class': 'ikev2-card-value' }, [ value ]),
		detail ? E('div', { 'class': 'ikev2-card-detail' }, [ detail ]) : ''
	]);
}

function section(title, description, content, actions) {
	return E('section', { 'class': 'ikev2-section' }, [
		E('div', { 'class': 'ikev2-section-head' }, [
			E('div', {}, [
				E('h3', {}, [ title ]),
				description ? E('p', {}, [ description ]) : ''
			]),
			actions || ''
		]),
		content
	]);
}

// Advanced options belong to the section they modify. A square toggle in that
// section's header opens them in place, instead of a disclosure block pushed
// below the controls it qualifies - which read as a separate subject and
// pushed the section's own actions further away the more of them there were.
function advancedPanel(content, label) {
	var title = label || _('Advanced settings');
	var panel = E('div', { 'class': 'ikev2-advanced-panel' }, [ content ]);
	var toggle = E('button', {
		'class': 'ikev2-advanced-toggle',
		'type': 'button',
		'title': title,
		'aria-label': title,
		'aria-expanded': 'false'
	}, [ icon('sliders') ]);
	panel.style.display = 'none';
	toggle.addEventListener('click', function(event) {
		// The toggle often sits inside a <summary>; a click on it must not also
		// collapse the panel it belongs to.
		if (event) {
			if (event.preventDefault) event.preventDefault();
			if (event.stopPropagation) event.stopPropagation();
		}
		var open = panel.style.display === 'none';
		panel.style.display = open ? '' : 'none';
		toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
		toggle.classList.toggle('ikev2-advanced-open', open);
	});
	return { toggle: toggle, panel: panel };
}

function keyValueTable(rows) {
	return E('table', { 'class': 'ikev2-kv' }, rows.map(function(row) {
		return E('tr', {}, [
			E('td', {}, [ row[0] ]),
			E('td', {}, [ row[1] == null || row[1] === '' ? '-' : row[1] ])
		]);
	}));
}

function fieldLabel(title, help) {
	return E('label', { 'class': 'ikev2-field-label' }, [
		title,
		help ? E('span', { 'class': 'ikev2-field-help' }, [ help ]) : ''
	]);
}

function setBusy(button, busy, label) {
	if (!button)
		return;
	var rewritesContent = String(button.tagName || '').toLowerCase() === 'button';
	if (busy) {
		if (button.dataset.busy !== '1') {
			button.dataset.idleDisabled = button.disabled ? '1' : '0';
			if (rewritesContent) {
				button.dataset.idleLabel = button.textContent;
				button.dataset.idleHtml = button.innerHTML;
			}
		}
		button.dataset.busy = '1';
		button.disabled = true;
		button.setAttribute('aria-busy', 'true');
		// A disabled button alone reads as broken. The spinner says the action was
		// accepted and is still running, which is the difference between "nothing
		// happened" and "wait".
		if (rewritesContent) {
			button.replaceChildren(
				E('span', { 'class': 'ikev2-spin', 'aria-hidden': 'true' }),
				document.createTextNode(label || _('Working...')));
		}
	}
	else {
		delete button.dataset.busy;
		button.disabled = button.dataset.idleDisabled === '1';
		delete button.dataset.idleDisabled;
		button.removeAttribute('aria-busy');
		if (rewritesContent && button.dataset.idleHtml != null)
			button.innerHTML = button.dataset.idleHtml;
		else if (rewritesContent)
			button.textContent = button.dataset.idleLabel || button.textContent;
	}
}

// rpcd refuses a call the session's ACL does not cover. On its own its wording
// names neither the cause nor anything the reader can act on, and it is not a
// failure of the operation the button describes - so say where it came from.
function errorMessage(error, fallback) {
	var message = (error && error.message) ||
		(typeof error === 'string' ? error : '') ||
		fallback || _('Operation failed');
	if (/permission denied|access denied/i.test(message))
		return _('Permission denied by the router: this call is not covered by the application\'s rpcd rules.');
	return message;
}

function execChecked(path, args, fallback) {
	return fs.exec(path, args || []).then(function(response) {
		if (response && response.code)
			throw new Error(((response.stderr || response.stdout || '').trim()) ||
				fallback || _('Operation failed'));
		return response || {};
	});
}

function delay(ms) {
	return new Promise(function(resolve) { window.setTimeout(resolve, ms); });
}

// Poll a key=value status command for one exact backend action id. A unique id
// prevents a stale status from an earlier click being mistaken for this run.
function pollAction(path, args, actionId, options) {
	options = options || {};
	var deadline = Date.now() + (options.timeout || 90000);
	var interval = options.interval || 1500;

	function once() {
		return L.resolveDefault(fs.exec(path, args || []), { stdout: '' }).then(function(response) {
			var status = parseKeyValues((response && response.stdout) || '');
			if (options.onProgress)
				options.onProgress(status);
			if (status.action_id === actionId &&
			    (status.state === 'ok' || status.state === 'error'))
				return status;
			if (Date.now() >= deadline)
				return null;
			return delay(interval).then(once);
		});
	}

	return once();
}

// Standard action lifecycle for every button:
// idle -> busy -> success/error/timeout -> idle.
// The button is always restored in finally, so navigation/reload is never
// responsible for clearing "Saving...".
function runAction(options) {
	options = options || {};
	var button = options.button;
	var result = options.result;
	setBusy(button, true, options.busy || _('Working...'));
	if (result)
		result.busy(options.busy || _('Working...'));

	return Promise.resolve().then(options.run).then(function(value) {
		if (options.success && result)
			result.ok(options.success);
		if (options.onSuccess)
			return Promise.resolve(options.onSuccess(value)).then(function() { return value; });
		return value;
	}).catch(function(error) {
		var message = errorMessage(error, options.failure);
		if (result)
			result.err(message);
		if (options.onError)
			options.onError(message, error);
		return null;
	}).finally(function() {
		setBusy(button, false);
	});
}

// Start a detached backend action. The starter must return action_id=<id>
// immediately; completion is read from the supplied status command.
function runJob(options) {
	options = options || {};
	return runAction({
		button: options.button,
		result: options.result,
		busy: options.busy,
		failure: options.failure,
		run: function() {
			return execChecked(options.startPath, options.startArgs, options.failure)
				.then(function(response) {
					var started = parseKeyValues(response.stdout || '');
					var actionId = started.action_id;
					if (!actionId && options.allowImmediate) {
						if (options.result)
							options.result.ok(options.success || _('Done'));
						return { state: 'ok', immediate: true };
					}
					if (!actionId)
						throw new Error(options.failure || _('Action did not start'));
					var statusArgs = (options.statusArgs || []).slice();
					if (options.statusIdArg !== false)
						statusArgs.push(actionId);
					return pollAction(options.statusPath, statusArgs, actionId, {
						timeout: options.timeout,
						interval: options.interval,
						onProgress: function(status) {
							if (options.onProgress)
								options.onProgress(status);
							if (options.result && status.action_id === actionId &&
							    status.state === 'running' && status.message)
								options.result.busy(_(status.message));
						}
					}).then(function(status) {
						if (!status) {
							if (options.result)
								options.result.warn(options.timeoutMessage ||
									_('The operation is still running in the background.'));
							if (options.onTimeout)
								options.onTimeout();
							return { state: 'timeout', action_id: actionId };
						}
						if (status.state === 'error')
							throw new Error(status.message ? _(status.message) :
								(options.failure || _('Operation failed')));
						if (options.result)
							options.result.ok(options.success || _('Done'));
						return status;
					});
				});
		},
		onSuccess: options.onSuccess,
		onError: options.onError
	});
}

function copyText(text) {
	if (navigator.clipboard && navigator.clipboard.writeText)
		return navigator.clipboard.writeText(text);
	var input = E('textarea', {
		'style': 'position:fixed;left:-9999px;top:-9999px;'
	}, [ text ]);
	document.body.appendChild(input);
	input.select();
	document.execCommand('copy');
	input.remove();
	return Promise.resolve();
}

function switchLabel(input, text) {
	return E('label', { 'class': 'ikev2-switch' }, [
		input,
		E('span', { 'class': 'ikev2-switch-track' }),
		text ? E('span', { 'class': 'ikev2-switch-text' }, [ text ]) : ''
	]);
}

// A finite set of safe presets with an explicit final Custom… branch. The
// current value is always preserved: an unknown value selects Custom and is
// shown in the input instead of being replaced by a default.
function choiceWithCustom(value, choices, options) {
	options = options || {};
	var customValue = '__ikev2_custom__';
	var field = E('input', Object.assign({
		'type': options.type || 'text',
		'class': 'cbi-input-text',
		'placeholder': options.placeholder || ''
	}, options.attrs || {}));
	var select = E('select', { 'class': 'cbi-input-select' },
		(choices || []).map(function(choice) {
			return E('option', { 'value': String(choice.value) }, [ choice.label ]);
		}).concat([
			E('option', { 'value': customValue }, [ options.customLabel || _('Custom…') ])
		]));
	var node = E('div', { 'class': 'ikev2-choice-custom' }, [ select, field ]);

	function hasChoice(next) {
		return (choices || []).some(function(choice) {
			return String(choice.value) === String(next == null ? '' : next);
		});
	}

	function sync() {
		var custom = select.value === customValue;
		field.style.display = custom ? '' : 'none';
		field.disabled = !custom;
	}

	function setValue(next) {
		next = String(next == null ? '' : next);
		field.value = next;
		select.value = hasChoice(next) ? next : customValue;
		sync();
	}

	select.addEventListener('change', function() {
		if (select.value !== customValue)
			field.value = select.value;
		sync();
	});
	setValue(value);
	return {
		node: node,
		select: select,
		input: field,
		value: function() { return select.value === customValue ? field.value.trim() : select.value; },
		setValue: setValue
	};
}

// Multi-value counterpart used for detected firewall zones. Known values are
// checkboxes; values no longer present on the router stay in the Custom field.
function multiChoiceWithCustom(value, choices, options) {
	options = options || {};
	var picks = [];
	var customField = E('input', {
		'type': 'text',
		'class': 'cbi-input-text',
		'placeholder': options.placeholder || ''
	});
	var knownNodes = (options.prependNodes || []).slice();
	knownNodes = knownNodes.concat((choices || []).map(function(choice) {
			var pick = netPick(String(choice.value), choice.name || choice.label,
				choice.meta || '', false);
			picks.push(pick);
			return pick.node;
		}));
	var list = E('div', { 'class': 'ikev2-netpick-grid' }, knownNodes);
	var customPick = netPick('__custom__', options.customLabel || _('Custom…'),
		options.customMeta || '', false);
	var customList;
	if (options.customBelow)
		customList = E('div', { 'class': 'ikev2-netpick-grid' }, [ customPick.node ]);
	else {
		list.appendChild(customPick.node);
		customList = '';
	}
	var node = E('div', { 'class': 'ikev2-choice-custom' },
		[ list, customList, customField ]);

	function sync() {
		customField.style.display = customPick.input.checked ? '' : 'none';
		customField.disabled = !customPick.input.checked;
	}

	function setValue(next) {
		var selected = String(next || '').trim().split(/\s+/).filter(Boolean);
		var known = {};
		picks.forEach(function(pick) {
			known[pick.input.value] = true;
			pick.setChecked(selected.indexOf(pick.input.value) >= 0);
		});
		var custom = selected.filter(function(item) { return !known[item]; });
		customField.value = custom.join(' ');
		customPick.setChecked(custom.length > 0 || !picks.length);
		sync();
	}

	customPick.input.addEventListener('change', sync);
	setValue(value);
	return {
		node: node,
		value: function() {
			var selected = picks.filter(function(pick) { return pick.input.checked; })
				.map(function(pick) { return pick.input.value; });
			if (customPick.input.checked)
				selected = selected.concat(customField.value.trim().split(/\s+/).filter(Boolean));
			return selected.filter(function(item, index) { return selected.indexOf(item) === index; }).join(' ');
		},
		setValue: setValue
	};
}

// A labelled toggle row: title/description on the left, switch on the right.
function toggleRow(input, title, sub, status) {
	return E('div', { 'class': 'ikev2-toggle-row' }, [
		E('div', {}, [
			E('span', { 'class': 'ikev2-toggle-text' }, [ title ]),
			sub ? E('span', { 'class': 'ikev2-toggle-sub' }, [ sub ]) : ''
		]),
		E('div', { 'class': 'ikev2-toggle-controls' }, [
			status || '',
			switchLabel(input, '')
		])
	]);
}

// Selectable network card (modern replacement for a bare checkbox). Returns
// { node, input }; the card highlights when its hidden checkbox is checked.
function netPick(value, name, meta, checked) {
	var input = E('input', { 'type': 'checkbox', 'value': value, 'checked': checked ? '' : null });
	var card = E('label', { 'class': 'ikev2-netpick' + (checked ? ' selected' : '') }, [
		input,
		E('span', { 'class': 'ikev2-netpick-check' }),
		E('span', { 'class': 'ikev2-netpick-body' }, [
			E('span', { 'class': 'ikev2-netpick-name' }, [ name ]),
			meta ? E('span', { 'class': 'ikev2-netpick-meta' }, [ meta ]) : ''
		])
	]);
	function setChecked(next) {
		input.checked = !!next;
		card.classList.toggle('selected', input.checked);
	}
	input.addEventListener('change', function() { setChecked(input.checked); });
	return { node: card, input: input, setChecked: setChecked };
}

// Inline status chip shown next to an action button instead of a top-of-page
// notification. err() truncates with a hover tooltip carrying the full text.
function inlineResult() {
	var node = E('span', { 'class': 'ikev2-result', 'style': 'display:none' }, []);
	function set(cls, text, full) {
		node.className = 'ikev2-result ' + cls;
		node.style.display = '';
		node.textContent = text;
		node.title = full || text;
	}
	return {
		node: node,
		busy: function(msg) { set('busy', msg || _('Working...'), ''); },
		ok: function(msg) { set('ok', '✓ ' + (msg || _('Done')), msg || ''); },
		warn: function(msg) { set('warn', '… ' + (msg || _('Still running')), msg || ''); },
		err: function(msg) { set('err', '✕ ' + (msg || _('Failed')), msg || ''); },
		clear: function() { node.style.display = 'none'; node.textContent = ''; node.title = ''; }
	};
}

function inputToken() {
	var random = Math.floor(Math.random() * 0x100000000).toString(36);
	return Date.now().toString(36) + '-' + random;
}

function gate(title, subtitle) {
	return E('div', { 'class': 'ikev2-page' }, [
		header(title, subtitle),
		E('div', { 'class': 'ikev2-empty', 'style': 'padding:32px 24px' }, [
			E('div', { 'style': 'font-size:16px;font-weight:500;margin-bottom:8px' }, [
				_('Runtime dependencies are not installed') ]),
			E('p', { 'style': 'margin:0 auto 16px;max-width:540px;color:var(--ikev2-secondary)' }, [
				_('Install PBR and strongSwan on the Overview page, then this page becomes available.') ]),
			E('a', { 'class': 'ikev2-quick-link',
				'href': L.url('admin', 'services', 'ikev2-manager', 'setup') }, [
				_('Go to Overview') ])
		])
	]);
}

return baseclass.extend({
	t: translate,
	parseKeyValues: parseKeyValues,
	parseSwanmon: parseSwanmon,
	formatBytes: formatBytes,
	formatDuration: formatDuration,
	formatDate: formatDate,
	daysUntil: daysUntil,
	styles: styles,
	pill: pill,
	setPill: setPill,
	icon: icon,
	header: header,
	gate: gate,
	switchLabel: switchLabel,
	toggleRow: toggleRow,
	netPick: netPick,
	choiceWithCustom: choiceWithCustom,
	multiChoiceWithCustom: multiChoiceWithCustom,
	inlineResult: inlineResult,
	inputToken: inputToken,
	card: card,
	section: section,
	advancedPanel: advancedPanel,
	keyValueTable: keyValueTable,
	fieldLabel: fieldLabel,
	setBusy: setBusy,
	execChecked: execChecked,
	pollAction: pollAction,
	runAction: runAction,
	runJob: runJob,
	copyText: copyText
});
