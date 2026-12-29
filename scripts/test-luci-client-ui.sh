#!/bin/sh
# SPDX-License-Identifier: MIT
# Copyright (c) 2026 Nikitid

# A parse check proves only that the file is syntactically valid. A LuCI page
# dies at render time instead - a control referenced before it is declared, a
# helper that is not exported, a section built from a variable that was never
# assigned - and every command-line check still passes while the page shows
# nothing. This harness stubs the LuCI environment and actually renders the
# outbound tunnel view, which owns the DNS controls.

set -eu
root="$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)"

node - "$root" <<'JS'
'use strict';
const fs = require('fs');
const path = require('path');
const root = process.argv[2];

// LuCI installs a printf-style String.prototype.format; the modules rely on it.
if (!String.prototype.format) {
	Object.defineProperty(String.prototype, 'format', {
		value: function() {
			const args = Array.prototype.slice.call(arguments);
			let index = 0;
			return String(this).replace(/%[sdif]|%\.\d+f/g, function() {
				const value = args[index++];
				return value === undefined ? '' : String(value);
			});
		}
	});
}

function fail(message) {
	process.stderr.write('client UI contract failed: ' + message + '\n');
	process.exit(1);
}

function makeNode(tag, attrs) {
	return {
		tagName: String(tag || 'div').toUpperCase(),
		attrs: attrs || {},
		children: [],
		style: {},
		dataset: {},
		listeners: {},
		// A real <select> reports the selected option's value when none was set
		// explicitly. Without this the modules see an empty protocol and build
		// empty option lists, which is a stub artefact rather than a page defect.
		_value: (attrs && attrs.value != null) ? String(attrs.value) : '',
		get value() {
			if (this._value) return this._value;
			if (this.tagName !== 'SELECT') return '';
			const chosen = this.children.find(function(child) {
				return child.attrs && child.attrs.selected != null;
			}) || this.children[0];
			return chosen && chosen.attrs ? String(chosen.attrs.value || '') : '';
		},
		set value(next) { this._value = next == null ? '' : String(next); },
		checked: !!(attrs && attrs.checked !== undefined && attrs.checked !== null),
		disabled: !!(attrs && attrs.disabled),
		textContent: '',
		title: '',
		className: (attrs && attrs['class']) || '',
		// A <select> exposes its <option> children as .options; the modules read it.
		get options() { return this.children; },
		get firstChild() { return this.children[0] || null; },
		classList: { add() {}, remove() {}, contains() { return false; }, toggle() {} },
		addEventListener(name, handler) { this.listeners[name] = handler; },
		removeAttribute(k) { delete this.attrs[k]; },
		setAttribute(k, v) { this.attrs[k] = String(v); },
		focus() {}, remove() {},
		appendChild(child) { this.children.push(child); return child; },
		insertBefore(child) { this.children.unshift(child); return child; },
		replaceChildren() { this.children = Array.prototype.slice.call(arguments); },
		appendChildren() {},
		querySelector() { return null; },
		querySelectorAll() { return []; }
	};
}

function E(tag, attrs, children) {
	// E([a, b]) builds a fragment from the array; keep the children or the page
	// looks empty to the harness even though it rendered.
	if (Array.isArray(tag)) {
		const fragment = makeNode('div', {});
		tag.forEach(function(child) { if (child) fragment.children.push(child); });
		return fragment;
	}
	if (typeof tag === 'string' && tag.charAt(0) === '<')
		return makeNode('svg', {});
	if (Array.isArray(attrs)) { children = attrs; attrs = {}; }
	const node = makeNode(tag, attrs);
	(children || []).forEach(function(child) { if (child) node.children.push(child); });
	return node;
}

const documentStub = {
	createTextNode(text) { const n = makeNode('#text', {}); n.textContent = String(text); return n; },
	getElementById() { return null; },
	head: { appendChild() {} },
	createDocumentFragment() { return makeNode('fragment', {}); },
	documentElement: { lang: 'en' },
	querySelector() { return null; },
	querySelectorAll() { return []; }
};
const windowStub = {
	localStorage: null, setTimeout() {}, clearTimeout() {},
	location: { reload() {} }, _: null
};

const L = {
	resolveDefault: function(p, d) { return Promise.resolve(p).catch(function() { return d; }); },
	Poll: { add() {}, remove() {} }
};
const baseclass = { extend: function(o) { return o; } };
const materialWrites = [];
const materialImports = [];
const fsStub = {
	exec: function(helper, args) {
		if (args && args[0] === 'client-material-import') {
			materialImports.push(args);
			return Promise.resolve({ code: 0, stdout: 'path=/etc/ikev2-manager/client-imported-' +
				args[1] + '.pem\n' });
		}
		return Promise.resolve({ code: 0, stdout: '' });
	},
	stat: function() { return Promise.resolve({}); },
	write: function() {
		materialWrites.push(Array.prototype.slice.call(arguments));
		return Promise.resolve();
	}
};
const uiStub = {
	createHandlerFn: function(self, fn) { return fn; },
	showModal() {}, hideModal() {}, addNotification() {}
};
const pollStub = { add() {}, remove() {} };

function loadModule(file, extra, fileApi) {
	const src = fs.readFileSync(path.join(root, 'luci-ikev2-manager', file), 'utf8');
	const names = [ 'window', 'document', 'L', 'baseclass', 'E', 'fs', 'ui', 'uci',
		'view', 'poll', 'common' ];
	const values = [ windowStub, documentStub, L, baseclass, E, fileApi || fsStub, uiStub, {},
		{ extend: function(o) { return o; } }, pollStub, extra ];
	return new Function(names.join(','), src).apply(null, values);
}

const common = loadModule('shared.js', null);
[ 't', 'styles', 'card', 'pill', 'setPill', 'header', 'section', 'fieldLabel',
	'inlineResult', 'runAction', 'execChecked', 'inputToken', 'toggleRow',
	'switchLabel', 'gate', 'parseKeyValues', 'parseSwanmon' ].forEach(function(name) {
	if (typeof common[name] !== 'function')
		fail('shared.js does not export ' + name + ', which client.js uses');
});

const view = loadModule('client.js', common);
if (typeof view.render !== 'function')
	fail('client.js does not return a view with render()');

// Reliable mode, managed DNS, tunnel resolution on, one destination segment.
const clientGet = [
	'enabled=1', 'remote_address=vpn.example.net', 'remote_id=vpn.example.net',
	'username=proxy', 'dpd=30', 'mtu=1400', 'custom_config=0',
	'reconnect_cooldown=15', 'tunnel_dns_provider=custom',
	'tunnel_dns_upstream=https://dns.cloudflare.com/dns-query https://dns.google/dns-query',
	'tunnel_dns_bootstrap=8.8.8.8:53 1.1.1.1:53',
	'tunnel_dns_active=https://dns.cloudflare.com/dns-query',
	'tunnel_dns_failures=0', 'interface_present=1',
	'interface_bytes_in=1', 'interface_bytes_out=1'
].join('\n');
const dnsGet = [
	'managed=1', 'protocol=doh', 'provider=custom', 'upstream_mode=fastest_addr',
	'upstream=https://freedns.controld.com/p0', 'bootstrap=9.9.9.10:53',
	'fallback=https://dns.google/dns-query', 'wan_fallback=1',
	'timeout=2s', 'timeout_effective=2s', 'fallback_verified=1788000000',
	'tunnel_resolve=1', 'segment_health=up', 'running=1'
].join('\n');
const segments = [
	'id=ru\tname=RU\tenabled=1\tdomains=ru su\tprotocol=doh\tmode=load_balance',
	'upstream=https://common.dot.dns.yandex.net/dns-query\tbootstrap=77.88.8.8:53',
	'fallback=\tfallback_effective=https://dns.google/dns-query\tinherits_fallback=1',
	'https_compat=1\tport=5550'
].join('\t');

const data = [
	{ code: 0, stdout: clientGet }, { stdout: '' }, { code: 0, stdout: '0' },
	{ code: 0, stdout: '' }, { stdout: dnsGet }, { stdout: segments }
];
data.ready = true;

let page;
try {
	page = view.render(data);
} catch (error) {
	fail('render() threw: ' + (error && error.stack ? error.stack : error));
}
if (!page || !page.children || !page.children.length)
	fail('render() produced an empty page');

const source = fs.readFileSync(path.join(root, 'luci-ikev2-manager', 'client.js'), 'utf8');

// Each DNS group keeps its own controls and status when collapsed.
if (source.indexOf("dnsDisclosure(_('Destination DNS segments')") < 0 ||
    source.indexOf("dnsDisclosure(_('Router DNS upstream')") < 0)
 fail('router and destination DNS must have separate disclosures');
if (source.indexOf('tunnelDnsApply.addEventListener') < 0)
	fail('tunnel DNS has no apply of its own');
if (source.indexOf('routerDnsBypassNote') < 0)
	fail('router DNS section does not report being bypassed');

// Switching authentication hides the whole field, including its label.
function walkFields(node, result) {
 if (!node || typeof node !== 'object') return;
 if (node.attrs && node.attrs['data-field']) result[node.attrs['data-field']] = node;
 (node.children || []).forEach(child => walkFields(child, result));
}
const fields = {};
walkFields(page, fields);
const auth = fields.authentication.children[1];
for (const method of ['eap-mschapv2', 'pubkey', 'eap-tls']) {
 auth.value = method; auth.listeners.change();
 if ((fields.certificate.style.display === 'none') !== (method === 'eap-mschapv2') ||
     (fields.key.style.display === 'none') !== (method === 'eap-mschapv2') ||
     (fields.password.style.display === 'none') !== (method !== 'eap-mschapv2') ||
     (fields.username.style.display === 'none') !== (method === 'pubkey'))
  fail('authentication left irrelevant fields or labels visible: ' + method);
}
auth.value = 'eap-mschapv2'; auth.listeners.change();
function findNodesByClass(node, cls, out) {
 if (!node || typeof node !== 'object') return out;
 if (node.attrs && typeof node.attrs['class'] === 'string' &&
  node.attrs['class'].split(/\s+/).indexOf(cls) >= 0) out.push(node);
 (node.children || []).forEach(child => findNodesByClass(child, cls, out));
 return out;
}
function hasNodeText(node, text) {
 if (typeof node === 'string') return node === text;
 return Boolean(node && typeof node === 'object' &&
  (node.textContent === text || (node.children || []).some(child => hasNodeText(child, text))));
}
const searchWrap = findNodesByClass(fields.server, 'ikev2-server-search-wrap', [])[0];
for (const [name, field] of Object.entries(fields)) {
 const control = name === 'certificate' || name === 'key' ? field.children[1].children[0] :
  name === 'server' ? searchWrap.children[0] : field.children[1];
 if (!control || !control.id || field.children[0].htmlFor !== control.id)
  fail('connection field lacks a label association: ' + name);
}
if (fields.address || fields.identity)
 fail('separate Remote address and Remote identity top-level fields must stay unified in server selector');
if (!fields.server)
 fail('Windscribe server selector field is missing');
const countryButtons = findNodesByClass(fields.server, 'ikev2-country-btn', []);
if (countryButtons.length !== 72)
 fail('expected 72 Windscribe country buttons, got ' + countryButtons.length);
const totalServers = countryButtons.reduce(function(sum, btn) {
 return sum + Number(btn.children[2].children[0] || 0);
}, 0);
if (totalServers !== 200)
 fail('expected 200 Windscribe servers across countries, got ' + totalServers);
// Legacy non-catalog server stays visible with a warning until user switches.
if (!hasNodeText(fields.server, 'vpn.example.net') || !hasNodeText(fields.server, 'Saved'))
 fail('legacy saved server was not preserved with a notice');
const searchBox = searchWrap.children[0];
const clearSearch = searchWrap.children[1];
searchBox.value = 'frankfurt';
searchBox.listeners.input();
const visibleAfterSearch = countryButtons.filter(btn => btn.style.display !== 'none');
if (visibleAfterSearch.length !== 1 || visibleAfterSearch[0].attrs['data-country'] !== 'DE')
 fail('searching frankfurt did not filter to Germany');
clearSearch.listeners.click();
if (countryButtons.some(btn => btn.style.display === 'none'))
 fail('clearing search did not restore all country buttons');
const deButton = countryButtons.find(btn => btn.attrs['data-country'] === 'DE');
deButton.listeners.click();
const cityButtons = findNodesByClass(fields.server, 'ikev2-city-btn', []);
if (cityButtons.length !== 3)
 fail('expected 3 Germany server buttons, got ' + cityButtons.length);
cityButtons[1].listeners.click();
const savedPayloads = [];
const tdnsPayloads = [];
const tdnsExecs = [];
const saveFs = {
 exec: function(helper, args) {
  if (args && args[0] === 'client-input')
   return Promise.resolve({ code: 0, stdout: 'action_id=save-test\n' });
  if (args && args[0] === 'tunnel-dns-start') {
   tdnsExecs.push(args);
   return Promise.resolve({ code: 0, stdout: 'action_id=tdns-test\n' });
  }
  if (args && args[0] === 'action-status')
   return Promise.resolve({ code: 0, stdout: 'action_id=' + (args[1] || 'save-test') + '\nstate=ok\n' });
  return fsStub.exec(helper, args);
 },
 stat: fsStub.stat,
 write: function(name, content) {
  if (name.indexOf('/var/run/ikev2-manager-client-') === 0)
   savedPayloads.push(content);
  if (name.indexOf('/var/run/ikev2-manager-tdns-') === 0)
   tdnsPayloads.push(content);
  return Promise.resolve();
 }
};
const saveCommon = loadModule('shared.js', null, saveFs);
const saveView = loadModule('client.js', saveCommon, saveFs);
const savePage = saveView.render(data);
const saveFields = {};
walkFields(savePage, saveFields);
const saveCountries = findNodesByClass(saveFields.server, 'ikev2-country-btn', []);
saveCountries.find(btn => btn.attrs['data-country'] === 'DE').listeners.click();
const saveCities = findNodesByClass(saveFields.server, 'ikev2-city-btn', []);
saveCities[1].listeners.click();
const chosenSaveHost = saveCities[1].attrs['data-host'];
const saveApplyBtn = findNodesByClass(savePage, 'cbi-button-apply', []).find(btn => hasNodeText(btn, 'Save and connect'));
if (!saveApplyBtn)
 fail('Save and connect button is missing');
const serverSaveTest = Promise.resolve(saveApplyBtn.listeners.click()).then(function() {
 if (!savedPayloads.length)
  fail('Save did not write a client payload');
 const lines = savedPayloads[0].split('\n');
 if (lines[2] !== chosenSaveHost || lines[3] !== chosenSaveHost)
  fail('saving Windscribe server did not populate both remote_address and remote_id: ' + JSON.stringify(lines.slice(0, 5)));
 // Switch to Custom server mode and verify custom address/identity save cleanly.
 const customModeBtn = findNodesByClass(saveFields.server, 'ikev2-seg-btn', []).find(btn => hasNodeText(btn, 'Custom server'));
 if (!customModeBtn) fail('Custom server toggle button is missing');
 customModeBtn.listeners.click();
 const customInputs = findNodesByClass(saveFields.server, 'ikev2-custom-server-grid', [])[0];
 const customAddr = customInputs.children[0].children[1];
 const customId = customInputs.children[1].children[1];
 customAddr.value = 'custom.vpn.example';
 customId.value = 'id.vpn.example';
 return Promise.resolve(saveApplyBtn.listeners.click()).then(function() {
  const customLines = savedPayloads[1].split('\n');
  if (customLines[2] !== 'custom.vpn.example' || customLines[3] !== 'id.vpn.example')
   fail('Custom server mode did not save custom address and identity');
 });
});
const tdnsApplyBtn = findNodesByClass(savePage, 'cbi-button-action', []).find(btn => hasNodeText(btn, 'Apply tunnel DNS'));
if (!tdnsApplyBtn) fail('Apply tunnel DNS button is missing');
const tdnsApplyTest = Promise.resolve(tdnsApplyBtn.listeners.click()).then(function() {
 if (!tdnsPayloads.length || !tdnsExecs.length)
  fail('Apply tunnel DNS did not use decoupled tunnel-dns-start flow');
});
const childStart = source.indexOf('function installedOutboundChild(');
const childEnd = source.indexOf('function connectionField(', childStart);
const checkChild = new Function('sa', source.slice(childStart, childEnd) + '\nreturn installedOutboundChild(sa);');
for (const state of ['INSTALLED', 'REKEYING', 'INSTALLING']) {
 const child = checkChild({state:'ESTABLISHED', 'child-sas':{current:{name:'proxy4',state}}});
 if (Boolean(child) !== (state === 'INSTALLED')) fail('incorrect live connection state: ' + state);
}
if (checkChild({state:'CONNECTING','child-sas':{}})) fail('connecting SA reported as connected');

// Custom configuration must not hide the actual live connection state.
const liveData = data.slice(); liveData.ready = true;
liveData[2] = {stdout:'1'};
liveData[1] = {stdout:JSON.stringify({data:[{'proxy-out':{state:'ESTABLISHED',established:900,'child-sas':{proxy4:{name:'proxy4',state:'INSTALLED'}}}}]})};
const livePage = view.render(liveData);
function hasText(node, text) {
 if (typeof node === 'string') return node === text;
 return Boolean(node && typeof node === 'object' &&
  (node.textContent === text || (node.children || []).some(child => hasText(child, text))));
}
if (!hasText(livePage, 'Connected')) fail('custom mode obscures the live connection status');

// Every literal bootstrap preset must satisfy the rule the runtime enforces:
// a bare IPv4 authority, or an encrypted endpoint whose host is one. A preset
// that fails it would be offered by the page and refused on save.
const providerStart = source.indexOf('var dnsProviders = [');
const providerBlock = source.slice(providerStart,
	source.indexOf('\n];', providerStart));
const literalPresets = (providerBlock.match(/bootstrap_(?:doh|dot): '([^']*)'/g) || [])
	.map(function(line) { return line.replace(/^[^']*'|'$/g, ''); })
	.join(' ').split(/\s+/).filter(Boolean);
if (literalPresets.length < 8)
	fail('the bootstrap group offers almost no literal-address presets');
literalPresets.forEach(function(endpoint) {
	const authority = endpoint.slice(endpoint.indexOf('://') + 3).split('/')[0];
	const host = authority.split(':')[0];
	if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(host))
		fail('bootstrap preset ' + endpoint + ' does not use a literal IPv4 host');
	if (!/^(https|tls|quic):\/\//.test(endpoint))
		fail('bootstrap preset ' + endpoint + ' uses a scheme the runtime refuses');
});

// The protocol is chosen per endpoint, not once for a whole group. A group
// select would contradict the row selects the moment the two disagreed, and
// dnsproxy parses each upstream by its own scheme anyway.
if (/\bdnsProtocol\b/.test(source))
	fail('the router resolver still picks one protocol for the whole group');
if (/common\.fieldLabel\(_\('Protocol'\)\)/.test(source))
	fail('a segment still picks one protocol for its whole group');
if ((source.match(/\{ choosable: true \}/g) || []).length < 4)
	fail('not every editable group offers a per-row protocol select');
if (source.indexOf('function segmentProtocol()') < 0)
	fail('the stored segment protocol is no longer derived from its endpoints');
// doh3 renders the same https:// string as doh, so a per-row picker offering
// both cannot round-trip through the stored endpoint.
if (/id: 'doh3'/.test(source))
	fail('the protocol list still offers a choice it cannot store');

// Every endpoint row must carry its own provider select, and picking a
// provider must fill the editable field rather than replace it.
function firstWithClass(node, name, out) {
	if (!node || typeof node !== 'object') return out;
	if (node.attrs && typeof node.attrs['class'] === 'string' &&
		node.attrs['class'].split(/\s+/).indexOf(name) >= 0) out.push(node);
	(node.children || []).forEach(function(child) { firstWithClass(child, name, out); });
	return out;
}
// The controls are direct children of the row: a wrapper around the selects
// sized every row by its own longest option label, so columns stopped lining
// up between rows of one list.
const endpointRows = firstWithClass(page, 'ikev2-dns-endpoint', []);
if (!endpointRows.length)
	fail('no endpoint row offers a protocol/provider picker');
const rowShapes = {};
endpointRows.forEach(function(row) {
	const selects = row.children.filter(function(child) {
		return child && child.tagName === 'SELECT';
	});
	if (!selects.length)
		fail('an endpoint row rendered without a select');
	if (!selects[selects.length - 1].children.length)
		fail('the provider select rendered with no options');
	if (!row.children.some(function(child) {
		return child && child.tagName === 'INPUT';
	}))
		fail('an endpoint row rendered without its editable field');
	rowShapes[String(selects.length)] = true;
});
// Router DNS and segment rows remain editable; tunnel DNS offers the 4 preset logo buttons.
const dnsProviderBtns = firstWithClass(page, 'ikev2-dns-provider-btn', []);
if (dnsProviderBtns.length !== 4)
	fail('expected 4 Tunnel DNS provider buttons, got ' + dnsProviderBtns.length);
const dnsLabels = dnsProviderBtns.map(btn => btn.children[1].children[0]);
if (dnsLabels.join(',') !== 'Cloudflare,Google,Quad9,OpenDNS')
	fail('unexpected Tunnel DNS provider labels: ' + dnsLabels.join(','));
dnsProviderBtns.forEach(function(btn) {
	if (!btn.children[0] || !btn.children[0].children.length)
		fail('Tunnel DNS provider button missing logo icon: ' + btn.attrs['data-provider']);
});
// Selecting Quad9 updates aria-checked and the displayed DoH endpoint.
const quad9Btn = dnsProviderBtns.filter(btn => btn.attrs['data-provider'] === 'quad9')[0];
quad9Btn.listeners.click();
if (quad9Btn.attrs['aria-checked'] !== 'true')
	fail('clicking Quad9 did not mark it selected');
const dnsValuesNodes = firstWithClass(page, 'ikev2-tunnel-dns-values', []);
const dnsCodes = [];
(function visit(n) {
	if (!n || typeof n !== 'object') return;
	if (String(n.tagName || '').toUpperCase() === 'CODE') dnsCodes.push(n);
	(n.children || []).forEach(visit);
})(dnsValuesNodes[0]);
if (!dnsCodes.length || dnsCodes[0].textContent !== 'https://dns.quad9.net/dns-query')
	fail('selecting Quad9 did not update displayed DoH server');
if (!dnsCodes[1] || dnsCodes[1].textContent.indexOf('9.9.9.9:53') < 0)
	fail('selecting Quad9 did not update displayed bootstrap DNS');
// Restore Cloudflare default for downstream checks.
dnsProviderBtns[0].listeners.click();
// The fallback line under a segment must not repeat a list the fields above it
// already show; it exists to spell out what an empty field inherits.
if (source.indexOf('var fallbackEffective = !inherits') < 0)
	fail('the segment fallback still restates an explicitly configured list');

// Segments are edited as one block per segment, not through a picker that
// opens on an empty creation form. A configured segment must be on screen
// without a click, and the add button must append another block.
function walk(node, out) {
	if (!node || typeof node !== 'object') return out;
	if (node.attrs && typeof node.attrs['class'] === 'string') out.push(node);
	(node.children || []).forEach(function(child) { walk(child, out); });
	return out;
}
function countClass(name) {
	return walk(page, []).filter(function(node) {
		return node.attrs['class'].split(/\s+/).indexOf(name) >= 0;
	}).length;
}
if (source.indexOf('segmentSelect') >= 0)
	fail('DNS segments are still edited through a segment picker');
if (countClass('ikev2-segment-block') !== 1)
	fail('expected one rendered block for the one configured segment, got ' +
		countClass('ikev2-segment-block'));
const addButton = walk(page, []).find(function(node) {
	return node.attrs['class'].indexOf('ikev2-wide-button') >= 0;
});
if (!addButton) fail('there is no full-width button to add a DNS segment');
addButton.listeners.click();
if (countClass('ikev2-segment-block') !== 2)
	fail('the add button did not append another segment block');

// A busy button must show that the action was accepted, not just go grey.
const probe = makeNode('button', {});
probe.textContent = 'Apply';
common.setBusy(probe, true, 'Applying...');
if (!probe.disabled)
	fail('setBusy did not disable the button');
if (!probe.children.some(function(child) {
	return child.attrs && child.attrs['class'] === 'ikev2-spin';
}))
	fail('setBusy did not render a spinner');
common.setBusy(probe, false);
if (probe.disabled)
	fail('setBusy did not restore the button');

// The overview page owns the pause control, so it is rendered here too: a
// control referenced before its declaration parses cleanly and only fails in
// the browser.
const setupValue = [
	'configured=1', 'routing_paused=1', 'wan_interface=wan', 'wan_zone=wan',
	'source_interfaces=lan', 'source_zones=lan', 'dns_enforce=1', 'block_dot=1',
	'source_include_vpn=1', 'zapret_installed=0', 'engine=fakeip', 'service=running',
	'healthy=yes', 'state=active'
].join('\n');
const doctorOut = [ 'diagnostic_status=ok', 'dependencies_ok=yes', 'readiness=ok' ].join('\n');
const setupView = loadModule('setup.js', common);
if (typeof setupView.render !== 'function')
	fail('setup.js does not return a view with render()');
let setupPage;
try {
	setupPage = setupView.render([
		{ stdout: setupValue }, { stdout: doctorOut }, { stdout: '' },
		{ stdout: 'addr=192.168.1.50 mode=exclude\n' },
		{ stdout: '192.168.1.50\tlaptop\t02:00:00:00:00:50\t0\n' },
		{ stdout: '' }
	]);
} catch (error) {
	fail('setup.js render() threw: ' + (error && error.stack ? error.stack : error));
}
if (!setupPage || !setupPage.children || !setupPage.children.length)
	fail('setup.js render() produced an empty page');
if (hasText(setupPage, 'Zapret'))
	fail('Zapret column rendered even when zapret_installed=0');
if (!hasText(setupPage, 'Pin IP'))
	fail('Pin IP control missing for dynamic DHCP client');

// A slow dependency probe must not keep the whole overview behind a spinner.
let finishDoctor;
let doctorCalls = 0;
const delayedDoctor = new Promise(function(resolve) { finishDoctor = resolve; });
const deferredSetup = loadModule('setup.js', common, {
	exec: function(helper, args) {
		if (args[0] === 'doctor-ui') {
			doctorCalls++;
			return delayedDoctor;
		}
		return Promise.resolve({ stdout: args[0] === 'get' ? setupValue : '' });
	}
});
let loadTimeout;
const setupLoadTest = Promise.race([
	deferredSetup.load(),
	new Promise(function(resolve, reject) {
		loadTimeout = setTimeout(function() { reject(new Error('overview waited for diagnostics')); }, 1000);
	})
]).then(function(data) {
	clearTimeout(loadTimeout);
	if (doctorCalls !== 0 || !data[1].pending)
		fail('overview load must defer diagnostics until rendering');
	const rendered = deferredSetup.render(data);
	if (!rendered.children.length || doctorCalls !== 1)
		fail('overview did not render while diagnostics were pending');
	finishDoctor({ stdout: doctorOut });
});

const setupSource = fs.readFileSync(path.join(root, 'luci-ikev2-manager', 'setup.js'), 'utf8');
if (setupSource.indexOf("common.section(_('Tunnel routing')") < 0)
	fail('overview has no tunnel routing section');
if (setupSource.indexOf("'routing-resume-async'") < 0)
	fail('overview cannot resume routing');

// The policy editor lives in its own application and had no render coverage at
// all, which is where the raw status dump survived unnoticed.
function loadEditor() {
	const src = fs.readFileSync(path.join(root, 'luci-ikev2-domains', 'editor.js'), 'utf8');
	const names = [ 'window', 'document', 'L', 'baseclass', 'E', 'fs', 'ui', 'uci',
		'view', 'poll', 'common' ];
	const values = [ windowStub, documentStub, L, baseclass, E, fsStub, uiStub, {},
		{ extend: function(o) { return o; } }, pollStub, common ];
	return new Function(names.join(','), src).apply(null, values);
}
const editor = loadEditor();
if (typeof editor.render !== 'function')
	fail('editor.js does not return a view with render()');
const policyStatus = [
	'state=ok', 'updated=2026-08-30 11:58:52 +0300', 'services=16',
	'domains=121', 'cidrs=14', 'custom_cidrs=0', 'selected=openai,telegram'
].join('\n');
const editorSources = [
	'now=1789300000', 'stale_after=604800', 'refresh_interval=86400',
	'refresh_last_attempt=1789290000', 'refresh_last_success=1789280000',
	'refresh_last_error=1789290000', 'refresh_due=0',
	'---service---', 'service=zoom', 'label=zoom',
	'domains_origin=bundled', 'domains_bundled=5',
	'networks_origin=vendor', 'networks_url=https://assets.zoom.us/docs/ipranges/ZoomMeetings.txt',
	'networks_bundled=49', 'networks_entries=49', 'networks_fetched=1788000000',
	'networks_changed=1787000000', 'networks_added=2', 'networks_removed=1',
	'networks_sha256=' + '0123456789abcdef'.repeat(4), 'networks_stale=1',
	'networks_failed=1789290000', 'networks_error=download failed',
	'---service---', 'service=telegram', 'label=telegram',
	'domains_origin=community', 'domains_url=https://lists.invalid/telegram.lst',
	'domains_entries=20', 'domains_fetched=1789280000'
].join('\n');
let editorPage;
try {
	editorPage = editor.render([
		'example.com\n', 'openai telegram', policyStatus,
		{ code: 0, stdout: '' }, 'example.com\n',
		{ code: 0, stdout: 'engine=fakeip\nservice=running\nnft=active\nrule=active\nrouting_mode=split' },
		'203.0.113.10\n',
		{ code: 0, stdout: editorSources }
	]);
} catch (error) {
	fail('editor.js render() threw: ' + (error && error.stack ? error.stack : error));
}
if (!editorPage || !editorPage.children || !editorPage.children.length)
	fail('editor.js render() produced an empty page');

const editorSource = fs.readFileSync(path.join(root, 'luci-ikev2-domains', 'editor.js'), 'utf8');
// The policy state is reported by the header pill and the save result. The page
// must not grow a status readout of its own again: the last one was a raw
// key=value dump that duplicated the chips beside it.
if (editorSource.indexOf('ikev2-status-line') >= 0)
	fail('the policy page has a status readout again');
if (/lines\.push\('selected=' \+ st\.selected\)/.test(editorSource))
	fail('the policy page still dumps raw status keys');
if (editorSource.indexOf("common.setPill(policyPill") < 0)
	fail('the policy page no longer reports its state at all');
// Service presets and list sources live inside a collapsed disclosure by default.
const presetDisclosures = firstWithClass(editorPage, 'ikev2-dns-disclosure', []);
if (!presetDisclosures.length || presetDisclosures[0].attrs.open != null)
	fail('service presets disclosure must start collapsed');
const originalWrite = fsStub.write;
const originalExec = fsStub.exec;
let preservedServices = null;
fsStub.write = function(name, value) {
 if (name.startsWith('/tmp/ikev2-domains-input-')) {
  if (name.endsWith('.services')) preservedServices = value;
  return Promise.resolve();
 }
 return originalWrite.apply(null, arguments);
};
fsStub.exec = function(helper, args) {
 if (args[0] === 'schedule') return Promise.resolve({code:0,stdout:'action_id=preserve-test\n'});
 if (args[0] === 'status') return Promise.resolve({code:0,stdout:'action_id=preserve-test\nstate=ok\n'});
 return originalExec(helper,args);
};
documentStub.querySelector = function(selector) {
 return selector === '#ikev2-domain-list' ? {value:'example.com\n'} :
  selector === '#ikev2-address-list' ? {value:''} : null;
};
// The empty-state rendering test must not replace the saved selection first.
const preservationTest = editor.doSave({err:fail,busy(){},ok(){},warn:fail},function(){}).then(function() {
 if (preservedServices !== 'openai\ntelegram\n') fail('Save erased hidden service selections');
 fsStub.write = originalWrite; fsStub.exec = originalExec;
});

if (source.indexOf('common.advancedPanel(') < 0)
	fail('client connection advanced controls are missing');
const sharedSource = fs.readFileSync(path.join(root, 'luci-ikev2-manager', 'shared.js'), 'utf8');
if (sharedSource.indexOf('.ikev2-page .ikev2-domain-editor {') < 0)
	fail('the domain editor height is set by a selector the textarea floor outranks');
if (sharedSource.indexOf('.ikev2-page .ikev2-domain-editor {') >
	sharedSource.indexOf('.ikev2-page .ikev2-domain-editor-small {'))
	fail('the small editor override is declared before the rule it narrows');

if (typeof common.advancedPanel !== 'function')
	fail('shared.js does not export advancedPanel');
const advanced = common.advancedPanel(makeNode('div', {}), 'Advanced');
if (advanced.panel.style.display !== 'none')
	fail('the advanced panel starts open');
advanced.toggle.listeners.click({});
if (advanced.panel.style.display === 'none')
	fail('the advanced toggle did not open the panel');
advanced.toggle.listeners.click({});
if (advanced.panel.style.display !== 'none')
	fail('the advanced toggle did not close the panel again');

// All three PEM path fields (client cert, client key, server CA) must have a
// real local-file picker. Choosing a file uploads PEM bytes and fills the router path.
function visit(node, found) {
	if (!node || typeof node !== 'object') return;
	if (node.attrs && node.attrs['class'] === 'ikev2-file-picker') found.push(node);
	(node.children || []).forEach(function(child) { visit(child, found); });
}
const pickers = [];
visit(page, pickers);
if (pickers.length !== 3)
	fail('expected certificate, private-key, and server-CA path fields with browse buttons, got ' + pickers.length);
global.FileReader = class {
	readAsText(file) {
		this.result = file.content;
		this.onload();
	}
};
// Failed get RPC must keep Apply and managed toggle disabled even after doctor-ui returns ready.
const failedGetFs = {
	exec: function(helper, args) {
		if (args[0] === 'doctor-ui')
			return Promise.resolve({ stdout: doctorOut });
		return Promise.resolve({ stdout: '' });
	}
};
const failedGetView = loadModule('setup.js', common, failedGetFs);
const failedGetTest = failedGetView.load().then(function(failedData) {
	const failedPage = failedGetView.render(failedData);
	return new Promise(function(resolve) { setTimeout(resolve, 20); }).then(function() {
		const applyBtn = findNodesByClass(failedPage, 'cbi-button-apply', [])[0];
		const switches = walk(failedPage, []).filter(n => n.tagName === 'INPUT' && n.attrs.type === 'checkbox');
		if (!applyBtn || !applyBtn.disabled)
			fail('setup.js unlocked Apply when initial get RPC failed');
		if (!switches.length || !switches[0].disabled)
			fail('setup.js unlocked Managed mode toggle when initial get RPC failed');
	});
});

// Unchecking managed mode on a configured router must prompt confirm; cancel restores checkbox.
let setAsyncCalls = 0;
let lastSetAsyncArgs = null;
let confirmCalls = 0;
const prevConfirm = windowStub.confirm;
const confirmFs = {
	exec: function(helper, args) {
		if (args[0] === 'set-async') {
			setAsyncCalls++;
			lastSetAsyncArgs = args.slice();
			return Promise.resolve({ code: 0, stdout: 'action_id=setup-test\n' });
		}
		if (args[0] === 'action-status')
			return Promise.resolve({ code: 0, stdout: 'action_id=setup-test\nstate=ok\n' });
		if (args[0] === 'get')
			return Promise.resolve({ code: 0, stdout: setupValue });
		if (args[0] === 'doctor-ui')
			return Promise.resolve({ code: 0, stdout: doctorOut });
		return Promise.resolve({ code: 0, stdout: '' });
	}
};
const confirmCommon = loadModule('shared.js', null, confirmFs);
const confirmView = loadModule('setup.js', confirmCommon, confirmFs);
const confirmPage = confirmView.render([
	{ stdout: setupValue + '\nblock_dot=0\nblock_doh=1\nblock_doh_hosts=1\nfilter_aaaa=1\nipv4_only=1' }, { stdout: doctorOut }, { stdout: '' },
	{ stdout: '' }, { stdout: '' }, { stdout: '' }
]);
if (!hasText(confirmPage, 'Block DNS-over-HTTPS') ||
    !hasText(confirmPage, 'Block known DoH hostnames') ||
    !hasText(confirmPage, 'Enable DNS-over-TLS blocking as well to close port 853 on protected networks.') ||
    !hasText(confirmPage, 'Filter AAAA records') ||
    !hasText(confirmPage, 'IPv4-only routing'))
	fail('setup.js missing Block DNS-over-HTTPS, Filter AAAA records, or IPv4-only routing toggle');
const confirmSwitches = walk(confirmPage, []).filter(n => n.tagName === 'INPUT' && n.attrs.type === 'checkbox');
const confirmApplyBtn = findNodesByClass(confirmPage, 'cbi-button-apply', [])[0];
windowStub.confirm = function() { confirmCalls++; return false; };
confirmSwitches[0].checked = false;
confirmApplyBtn.listeners.click();
windowStub.confirm = prevConfirm;
if (confirmCalls !== 1 || setAsyncCalls !== 0 || !confirmSwitches[0].checked)
	fail('canceling managed-mode disable did not abort set-async and restore the toggle');
// Submitting with managed mode still enabled forwards block_doh, filter_aaaa, ipv4_only, and block_doh_hosts.
const setupArgsTest = Promise.resolve(confirmApplyBtn.listeners.click()).then(function() {
	if (!lastSetAsyncArgs || lastSetAsyncArgs.length !== 11 ||
	    lastSetAsyncArgs[7] !== '1' || lastSetAsyncArgs[8] !== '1' || lastSetAsyncArgs[9] !== '1' ||
	    lastSetAsyncArgs[10] !== '1')
		fail('setup.js set-async did not forward block_doh, filter_aaaa, ipv4_only, and block_doh_hosts: ' + JSON.stringify(lastSetAsyncArgs));
	// Unchecking Block DoH disables the hostname sub-toggle and submits 0 for block_doh_hosts.
	confirmSwitches[3].checked = false;
	confirmSwitches[3].listeners.change();
	if (!confirmSwitches[4].disabled)
		fail('unchecking blockDoh did not disable blockDohHosts');
	return confirmApplyBtn.listeners.click();
}).then(function() {
	if (!lastSetAsyncArgs || lastSetAsyncArgs.length !== 11 ||
	    lastSetAsyncArgs[7] !== '0' || lastSetAsyncArgs[10] !== '0')
		fail('setup.js set-async did not clear block_doh_hosts when block_doh is unchecked: ' + JSON.stringify(lastSetAsyncArgs));
});

// Use fastest button probes all country servers in batches of <=10, selects the lowest-RTT host even past index 10, and fills backup servers.
const probedBatches = [];
let probedCount = 0;
let fastestExpectedHost = '';
const fastestFs = {
	exec: function(helper, args) {
		if (args && args[0] === 'probe-servers') {
			const hosts = String(args[1] || '').split(',').filter(Boolean);
			if (hosts.length > 10)
				fail('probe-servers batch exceeded backend cap of 10: ' + hosts.length);
			probedBatches.push(hosts.length);
			const lines = hosts.map(function(h) {
				const globalIdx = probedCount++;
				let rtt = 60 + (globalIdx % 40);
				if (globalIdx === 35) {
					rtt = 14;
					fastestExpectedHost = h;
				} else if (globalIdx === 12) {
					rtt = 21;
				} else if (globalIdx === 24) {
					rtt = 25;
				} else if (globalIdx === 48) {
					rtt = 29;
				}
				return 'host=' + h + '\tok=1\trtt=' + rtt + '\tip=198.51.100.' + ((globalIdx % 200) + 1);
			});
			return Promise.resolve({ code: 0, stdout: lines.join('\n') + '\n' });
		}
		return Promise.resolve({ code: 0, stdout: '' });
	},
	stat: function() { return Promise.resolve({}); },
	write: function() { return Promise.resolve(); }
};
const fastestCommon = loadModule('shared.js', null, fastestFs);
const fastestView = loadModule('client.js', fastestCommon, fastestFs);
const fastestClientGet = clientGet + '\ntunnel_dns_mode=standard\ntunnel_dns_effective=1.1.1.1@ipsec-out 1.0.0.1@ipsec-out\ntunnel_dns_peer_bootstrap=pdx-302-ike.whiskergalaxy.com\n';
const fastestData = [
	{ stdout: fastestClientGet }, { stdout: '' }, { stdout: '0\n' },
	{ stdout: '' }, { stdout: dnsGet }, { stdout: '' }
];
fastestData.ready = true;
const fastestPage = fastestView.render(fastestData);
function walkAll(node, out) {
	if (!node || typeof node !== 'object') return out;
	out.push(node);
	(node.children || []).forEach(function(child) { walkAll(child, out); });
	return out;
}
const allFastestNodes = walkAll(fastestPage, []);
const livePathNode = allFastestNodes.filter(n => n.attrs && n.attrs['data-role'] === 'tunnel-dns-path')[0];
const peerBootNode = allFastestNodes.filter(n => n.attrs && n.attrs['data-role'] === 'tunnel-dns-peer')[0];
if (!livePathNode || livePathNode.textContent.indexOf('1.1.1.1@ipsec-out') < 0)
	fail('Tunnel DNS live active path was not rendered');
if (!peerBootNode || peerBootNode.textContent.indexOf('pdx-302-ike.whiskergalaxy.com') < 0)
	fail('Tunnel DNS peer bootstrap hostname was not rendered');
const usBtn = allFastestNodes.filter(n => n.attrs && n.attrs['data-country'] === 'US')[0];
if (!usBtn) fail('US country button missing for Use fastest test');
usBtn.listeners.click();
const useFastestBtn = walkAll(fastestPage, []).filter(n => n.attrs && n.attrs['data-action'] === 'use-fastest')[0];
if (!useFastestBtn) fail('Use fastest button missing in city panel');
const backupInput = allFastestNodes.filter(n => n.tagName === 'INPUT' && n.attrs && n.attrs.placeholder === 'nl.windscribe.com de.windscribe.com')[0];
if (!backupInput) fail('backup servers input missing for Use fastest test');
const fastestTest = useFastestBtn.listeners.click().then(function() {
	if (probedCount !== 52 || probedBatches.length !== 6)
		fail('Use fastest did not probe all 52 US servers in 6 batches: count=' + probedCount + ' batches=' + JSON.stringify(probedBatches));
	const selectedCity = walkAll(fastestPage, []).filter(n => n.attrs && n.attrs['data-host'] === fastestExpectedHost && n.attrs['aria-pressed'] === 'true')[0];
	if (!selectedCity)
		fail('Use fastest did not select fastest server past index 10: ' + fastestExpectedHost);
	const backups = (backupInput.value || '').trim().split(/\s+/).filter(Boolean);
	if (backups.length !== 3)
		fail('Use fastest did not populate 3 backup servers, got: ' + backupInput.value);
	// Repeat click should reuse cached RTTs without issuing extra probe-servers calls.
	return useFastestBtn.listeners.click();
}).then(function() {
	if (probedBatches.length !== 6)
		fail('Use fastest re-probed already-cached servers: batches=' + JSON.stringify(probedBatches));
});

const expectedKinds = [ 'cert', 'key', 'ca' ];
Promise.all([ setupLoadTest, failedGetTest, preservationTest, serverSaveTest, tdnsApplyTest, setupArgsTest, fastestTest ].concat(pickers.map(function(picker, index) {
	const field = picker.children[0];
	const button = picker.children[1];
	const chooser = picker.children[2];
	if (button.tagName !== 'BUTTON' || chooser.attrs.type !== 'file')
		fail('path field lacks a browse button and local file input');
	chooser.files = [ { size: 64, content: 'PEM CONTENT ' + expectedKinds[index] } ];
	return chooser.listeners.change().then(function() {
		if (field.value !== '/etc/ikev2-manager/client-imported-' +
			expectedKinds[index] + '.pem')
			fail('uploaded router path was not written into the matching field');
	});
}))).then(function() {
	if (materialWrites.length !== 3 || materialImports.length !== 3)
		fail('the local files were not uploaded through the restricted helper');
	if (!materialWrites.every(function(entry) { return entry[2] === 384; }))
		fail('uploaded PEM input did not request mode 0600');
	process.stdout.write('client UI render and file picker tests OK\n');
}).catch(function(error) { fail(error.stack || String(error)); });
JS
