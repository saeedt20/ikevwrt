// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Nikitid
'use strict';
'require view';
'require fs';
'require poll';
'require ikev2-manager.shared-v26 as common';

// Shadow the global _() with the project translator for this module only;
// see the note in shared.js about not replacing window._.
var _ = common.t;

var helper = '/usr/libexec/ikev2-manager';
var systemHelper = '/usr/libexec/ikev2-manager-system';

var dnsProtocols = [
	{ id: 'udp', label: 'DNS over UDP' },
	{ id: 'tcp', label: 'DNS over TCP' },
	{ id: 'dot', label: 'DNS over TLS (DoT)' },
	{ id: 'doh', label: 'DNS over HTTPS (DoH)' },
	{ id: 'h3', label: 'DoH over HTTP/3 only' },
	{ id: 'doq', label: 'DNS over QUIC (DoQ)' },
	{ id: 'dnscrypt', label: 'DNSCrypt' }
];

var dnsProviders = [
	{
		id: 'cloudflare', label: 'Cloudflare',
		udp: 'udp://1.1.1.1:53 udp://1.0.0.1:53',
		tcp: 'tcp://1.1.1.1:53 tcp://1.0.0.1:53',
		dot: 'tls://one.one.one.one',
		doh: 'https://dns.cloudflare.com/dns-query',
		doh3: 'https://dns.cloudflare.com/dns-query',
		h3: 'h3://dns.cloudflare.com/dns-query',
		bootstrap_doh: 'https://1.1.1.1/dns-query https://1.0.0.1/dns-query',
		bootstrap_dot: 'tls://1.1.1.1 tls://1.0.0.1',
		bootstrap: '1.1.1.1:53 1.0.0.1:53'
	},
	{
		id: 'google', label: 'Google Public DNS',
		udp: 'udp://8.8.8.8:53 udp://8.8.4.4:53',
		tcp: 'tcp://8.8.8.8:53 tcp://8.8.4.4:53',
		dot: 'tls://dns.google',
		doh: 'https://dns.google/dns-query',
		doh3: 'https://dns.google/dns-query',
		h3: 'h3://dns.google/dns-query',
		bootstrap_doh: 'https://8.8.8.8/dns-query https://8.8.4.4/dns-query',
		bootstrap_dot: 'tls://8.8.8.8 tls://8.8.4.4',
		bootstrap: '8.8.8.8:53 8.8.4.4:53'
	},
	{
		id: 'quad9', label: 'Quad9 Security',
		udp: 'udp://9.9.9.9:53 udp://149.112.112.112:53',
		tcp: 'tcp://9.9.9.9:53 tcp://149.112.112.112:53',
		dot: 'tls://dns.quad9.net',
		doh: 'https://dns.quad9.net/dns-query',
		bootstrap_doh: 'https://9.9.9.9/dns-query https://149.112.112.112/dns-query',
		bootstrap_dot: 'tls://9.9.9.9 tls://149.112.112.112',
		bootstrap: '9.9.9.9:53 149.112.112.112:53'
	},
	{
		id: 'adguard', label: 'AdGuard DNS',
		udp: 'udp://94.140.14.14:53 udp://94.140.15.15:53',
		tcp: 'tcp://94.140.14.14:53 tcp://94.140.15.15:53',
		dot: 'tls://dns.adguard-dns.com',
		doh: 'https://dns.adguard-dns.com/dns-query',
		doh3: 'https://dns.adguard-dns.com/dns-query',
		doq: 'quic://dns.adguard-dns.com',
		dnscrypt: 'sdns://AQMAAAAAAAAAETk0LjE0MC4xNC4xNDo1NDQzINErR_JS3PLCu_iZEIbq95zkSV2LFsigxDIuUso_OQhzIjIuZG5zY3J5cHQuZGVmYXVsdC5uczEuYWRndWFyZC5jb20',
		bootstrap_doh: 'https://94.140.14.14/dns-query https://94.140.15.15/dns-query',
		bootstrap_dot: 'tls://94.140.14.14 tls://94.140.15.15',
		bootstrap: '94.140.14.14:53 94.140.15.15:53'
	},
	{
		id: 'adguard_unfiltered', label: 'AdGuard DNS — unfiltered',
		udp: 'udp://94.140.14.140:53 udp://94.140.14.141:53',
		tcp: 'tcp://94.140.14.140:53 tcp://94.140.14.141:53',
		dot: 'tls://unfiltered.adguard-dns.com',
		doh: 'https://unfiltered.adguard-dns.com/dns-query',
		doh3: 'https://unfiltered.adguard-dns.com/dns-query',
		doq: 'quic://unfiltered.adguard-dns.com',
		dnscrypt: 'sdns://AQMAAAAAAAAAEjk0LjE0MC4xNC4xNDA6NTQ0MyC16ETWuDo-PhJo62gfvqcN48X6aNvWiBQdvy7AZrLa-iUyLmRuc2NyeXB0LnVuZmlsdGVyZWQubnMxLmFkZ3VhcmQuY29t',
		bootstrap: '94.140.14.140:53 94.140.14.141:53'
	},
	{
		id: 'controld', label: 'Control D — unfiltered',
		udp: 'udp://76.76.2.0:53 udp://76.76.10.0:53',
		tcp: 'tcp://76.76.2.0:53 tcp://76.76.10.0:53',
		dot: 'tls://p0.freedns.controld.com',
		doh: 'https://freedns.controld.com/p0',
		doq: 'quic://p0.freedns.controld.com',
		bootstrap: '76.76.2.0:53 76.76.10.0:53'
	},
	{
		id: 'mullvad', label: 'Mullvad DNS',
		dot: 'tls://dns.mullvad.net',
		doh: 'https://dns.mullvad.net/dns-query',
		bootstrap: '194.242.2.2:53'
	},
	{
		id: 'yandex', label: 'Yandex DNS',
		udp: 'udp://77.88.8.8:53 udp://77.88.8.1:53',
		tcp: 'tcp://77.88.8.8:53 tcp://77.88.8.1:53',
		dot: 'tls://common.dot.dns.yandex.net',
		doh: 'https://common.dot.dns.yandex.net/dns-query',
		bootstrap_doh: 'https://77.88.8.8/dns-query https://77.88.8.1/dns-query',
		bootstrap_dot: 'tls://77.88.8.8 tls://77.88.8.1',
		bootstrap: '77.88.8.8:53 77.88.8.1:53'
	}
];

function input(type, value, attrs) {
	return E('input', Object.assign({
		'type': type,
		'class': type === 'checkbox' ? 'cbi-input-checkbox' : 'cbi-input-text',
		'value': type === 'checkbox' ? null : (value || ''),
		'checked': type === 'checkbox' && value === '1' ? '' : null
	}, attrs || {}));
}

function splitDnsList(value) {
	return (value || '').trim().split(/\s+/).filter(Boolean);
}

function configuredDnsValue(values, key, currentKey, defaultValue) {
	if (Object.prototype.hasOwnProperty.call(values, key))
		return values[key] || '';
	if (currentKey && Object.prototype.hasOwnProperty.call(values, currentKey))
		return values[currentKey] || '';
	return defaultValue || '';
}

function parseDnsSegments(stdout) {
	return (stdout || '').replace(/\r/g, '').split('\n').filter(Boolean).map(function(line) {
		var out = {};
		line.split('\t').forEach(function(field) {
			var eq = field.indexOf('=');
			if (eq > 0) out[field.slice(0, eq)] = field.slice(eq + 1);
		});
		return out.id ? out : null;
	}).filter(Boolean);
}

function dnsEndpointProtocol(value) {
	if (value.indexOf('udp://') === 0) return 'udp';
	if (value.indexOf('tcp://') === 0) return 'tcp';
	if (value.indexOf('tls://') === 0) return 'dot';
	if (value.indexOf('https://') === 0) return 'doh';
	if (value.indexOf('h3://') === 0) return 'h3';
	if (value.indexOf('quic://') === 0) return 'doq';
	if (value.indexOf('sdns://') === 0) return 'dnscrypt';
	return 'unknown';
}

function dnsProtocolById(id) {
	if (id === 'plain')
		return { id: 'plain', label: 'Plain DNS (IPv4:port)' };
	return dnsProtocols.filter(function(entry) { return entry.id === id; })[0] || null;
}

// A bootstrap entry is either a bare IPv4 authority or an encrypted endpoint
// whose host is one, so its scheme is read the same way with plain as a case of
// its own.
function dnsBootstrapProtocol(value) {
	if (/^\d+\.\d+\.\d+\.\d+:\d+$/.test(value))
		return 'plain';
	return dnsEndpointProtocol(value);
}

function validDnsEndpoint(protocol, value) {
	var accepted = {
		udp: 'udp://', tcp: 'tcp://', dot: 'tls://', doh: 'https://',
		doh3: 'https://', h3: 'h3://', doq: 'quic://', dnscrypt: 'sdns://'
	};
	var prefix = accepted[protocol];
	if (!prefix || value.indexOf(prefix) !== 0 || value.length > 2048)
		return false;
	var remainder = value.slice(prefix.length);
	if (protocol === 'dnscrypt')
		return remainder.length >= 8 && /^[A-Za-z0-9_-]+$/.test(remainder);
	var path = '';
	if (protocol === 'doh' || protocol === 'doh3' || protocol === 'h3') {
		var slash = remainder.indexOf('/');
		if (slash <= 0)
			return false;
		path = remainder.slice(slash);
		remainder = remainder.slice(0, slash);
		if (path === '/' || !/^\/[A-Za-z0-9._~:/?%+=,&;@-]+$/.test(path))
			return false;
	}
	if (!remainder || /[\/?#@\[\]]/.test(remainder))
		return false;
	var parts = remainder.split(':');
	if (parts.length > 2)
		return false;
	if (parts.length === 2) {
		if (!/^\d+$/.test(parts[1]))
			return false;
		var port = Number(parts[1]);
		if (port < 1 || port > 65535)
			return false;
	}
	var host = parts[0];
	if (/^\d+(?:\.\d+){3}$/.test(host)) {
		var octets = host.split('.');
		return octets.every(function(octet) { return Number(octet) <= 255; });
	}
	if (/^[0-9.]+$/.test(host) || host.length > 253)
		return false;
	return host.split('.').every(function(label) {
		return label.length >= 1 && label.length <= 63 &&
			/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(label);
	});
}

// Mirrors the runtime: the primary group may mix transports, so each endpoint
// is checked against the protocol its own scheme names rather than against one
// protocol chosen for the whole group.
function validDnsEndpointAny(value) {
	var protocol = dnsEndpointProtocol(value);
	return protocol !== 'unknown' && validDnsEndpoint(protocol, value);
}

function validBootstrapEndpoint(value) {
	var match = value.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+):(\d+)$/);
	if (match) {
		for (var i = 1; i <= 4; i++)
			if (Number(match[i]) > 255)
				return false;
		var port = Number(match[5]);
		return port >= 1 && port <= 65535;
	}
	// An encrypted bootstrap entry must not need a resolver of its own, so only
	// a literal IPv4 authority qualifies. This is what keeps the whole ladder
	// off plaintext UDP/53 when that is the thing being dropped.
	var protocol = dnsEndpointProtocol(value);
	if (protocol !== 'doh' && protocol !== 'dot' && protocol !== 'doq')
		return false;
	if (!validDnsEndpoint(protocol, value))
		return false;
	var authority = value.slice(value.indexOf('://') + 3).split('/')[0];
	var host = authority.split(':')[0];
	if (!/^\d+(?:\.\d+){3}$/.test(host))
		return false;
	return host.split('.').every(function(octet) { return Number(octet) <= 255; });
}

// Presets used to live in a separate row with their own picker, then in a flat
// datalist hanging off the field. Neither let you say "give me Quad9 over DoT":
// the picker belonged to a different field, and a datalist cannot be grouped -
// the HTML spec has no optgroup inside one. Each row now names the protocol and
// the provider, and the endpoint they resolve to stays an editable text field,
// so the two selects are a shortcut rather than a gate.
//
// options.protocol   - fixed protocol for the whole editor (no protocol select)
// options.choosable   - one protocol select per row
// options.protocols   - restrict that select to these protocol ids
// options.bootstrap   - literal IPv4 authorities, encrypted or plain
function dnsEndpointEditor(value, placeholder, addLabel, emptyLabel, options) {
	options = options || {};
	var groupProtocol = options.protocol || (options.bootstrap ? 'plain' : 'doh');
	var offered = (options.protocols || dnsProtocols.map(function(entry) {
		return entry.id;
	})).map(function(id) {
		return dnsProtocolById(id);
	}).filter(Boolean);
	var list = E('div', { 'class': 'ikev2-dns-endpoints' });
	var add = E('button', {
		'class': 'cbi-button cbi-button-action',
		'type': 'button'
	}, [ addLabel ]);
	var rows = [];

	// A provider entry is a space-separated list; a row holds one endpoint, so
	// offering the whole list would overwrite the row with several addresses.
	function providerEndpoints(provider, protocol) {
		if (!options.bootstrap)
			return splitDnsList(provider[protocol]);
		// A bootstrap authority must be a literal IPv4 address, so it comes from
		// the provider's verified literal endpoints rather than its named ones.
		if (protocol === 'plain')
			return splitDnsList(provider.bootstrap);
		return splitDnsList(provider['bootstrap_' + protocol]);
	}

	function providerFor(endpoint, protocol) {
		for (var i = 0; i < dnsProviders.length; i++)
			if (providerEndpoints(dnsProviders[i], protocol).indexOf(endpoint) >= 0)
				return dnsProviders[i];
		return null;
	}

	function makeRow(item) {
		var row = { protocol: groupProtocol };
		var field = input('text', item, { 'placeholder': placeholder });
		var provider = E('select', { 'class': 'cbi-input-select' });
		var protocol = options.choosable ?
			E('select', { 'class': 'cbi-input-select' },
				offered.map(function(entry) {
					return E('option', { 'value': entry.id }, [ _(entry.label) ]);
				})) : null;

		// The list is rebuilt for the active protocol, so a provider that does
		// not publish it never appears - the grouping the flat list could not do.
		function fillProviders() {
			provider.replaceChildren(E('option', { 'value': '' }, [ _('Custom') ]));
			dnsProviders.forEach(function(entry) {
				if (!providerEndpoints(entry, row.protocol).length)
					return;
				provider.appendChild(E('option', { 'value': entry.id }, [ entry.label ]));
			});
		}

		// Typing is the source of truth: the selects follow the text, and fall
		// back to Custom when it stops matching anything known.
		function syncFromField() {
			var current = field.value.trim();
			if (options.choosable && current) {
				var detected = options.bootstrap ?
					dnsBootstrapProtocol(current) : dnsEndpointProtocol(current);
				if (detected !== 'unknown' && detected !== row.protocol) {
					row.protocol = detected;
					protocol.value = detected;
					fillProviders();
				}
			}
			var match = current ? providerFor(current, row.protocol) : null;
			provider.value = match ? match.id : '';
		}

		// Prefer an address of that provider the editor is not already using, so
		// picking the same provider twice gives the secondary rather than a
		// duplicate of the primary.
		function applyProvider() {
			var entry = dnsProviders.filter(function(candidate) {
				return candidate.id === provider.value;
			})[0];
			if (!entry)
				return;
			var used = values();
			var endpoints = providerEndpoints(entry, row.protocol);
			var free = endpoints.filter(function(endpoint) {
				return used.indexOf(endpoint) < 0;
			});
			field.value = (free.length ? free : endpoints)[0] || '';
		}

		if (protocol) {
			protocol.value = row.protocol;
			protocol.addEventListener('change', function() {
				row.protocol = protocol.value;
				fillProviders();
				applyProvider();
			});
		}
		provider.addEventListener('change', applyProvider);
		field.addEventListener('input', syncFromField);
		field.addEventListener('change', syncFromField);

		var remove = E('button', {
			'class': 'cbi-button cbi-button-remove',
			'type': 'button',
			'title': _('Remove'),
			'aria-label': _('Remove')
		}, [ '×' ]);
		remove.addEventListener('click', function() {
			rows = rows.filter(function(entry) { return entry !== row; });
			row.node.remove();
			if (!rows.length)
				render([]);
		});

		fillProviders();
		row.field = field;
		row.protocolSelect = protocol;
		row.providerSelect = provider;
		row.setProtocol = function(next) {
			if (protocol || row.protocol === next)
				return;
			row.protocol = next;
			fillProviders();
			syncFromField();
		};
		// Flat, so the row is one grid: nesting the controls in wrappers sized
		// every row by its own longest option label, and the columns stopped
		// lining up between rows of the same list.
		row.node = E('div', { 'class': 'ikev2-dns-endpoint' },
			(protocol ? [ protocol ] : []).concat([ provider, field, remove ]));
		syncFromField();
		return row;
	}

	function values() {
		return rows.map(function(row) {
			return row.field.value.trim();
		}).filter(Boolean);
	}

	function render(items) {
		rows = [];
		list.replaceChildren();
		if (!items.length) {
			list.appendChild(E('div', { 'class': 'ikev2-dns-empty' }, [ emptyLabel ]));
			return;
		}
		items.forEach(function(item) {
			var row = makeRow(item);
			rows.push(row);
			list.appendChild(row.node);
		});
	}

	function append(items) {
		var next = values();
		splitDnsList(items).forEach(function(item) {
			if (next.indexOf(item) < 0)
				next.push(item);
		});
		render(next);
	}

	add.addEventListener('click', function() {
		render(values().concat(''));
		if (rows.length)
			rows[rows.length - 1].field.focus();
	});

	render(splitDnsList(value));
	return {
		node: E('div', {
			'class': 'ikev2-dns-editor' +
				(options.choosable ? ' ikev2-dns-editor-choosable' : '')
		}, [
			list,
			E('div', { 'class': 'ikev2-dns-editor-actions' }, [ add ])
		]),
		values: values,
		append: append,
		set: function(items) { render(splitDnsList(items)); },
		setProtocol: function(next) {
			groupProtocol = next;
			rows.forEach(function(row) { row.setProtocol(next); });
		}
	};
}

function findOutbound(sas) {
	for (var i = 0; i < sas.length; i++) {
		if (sas[i]['proxy-out'])
			return sas[i]['proxy-out'];
	}
	return null;
}

function installedOutboundChild(sa) {
	return sa && sa.state === 'ESTABLISHED' ?
		Object.values(sa['child-sas'] || {}).find(function(item) {
			return item.name === 'proxy4' && item.state === 'INSTALLED';
		}) : null;
}

function connectionField(name, title, control, help, content) {
	control.id = 'ikev2-client-' + name;
	var label = common.fieldLabel(title, help);
	label.htmlFor = control.id;
	return E('div', { 'class': 'ikev2-connection-field', 'data-field': name }, [
		label, content || control
	]);
}

function dnsDisclosure(title, description, content, status) {
	return E('details', { 'class': 'ikev2-dns-disclosure' }, [
		E('summary', {}, [ E('span', {}, [ title ]), status ]),
		E('div', { 'class': 'ikev2-dns-disclosure-body' }, [
			E('p', { 'class': 'ikev2-panel-note' }, [ description ]), content
		])
	]);
}

function writeProfileInput(value) {
	var token = common.inputToken();
	return fs.write('/var/run/ikev2-manager-profile-' + token + '.in', value, 384)
		.then(function() { return token; });
}

function runManagerJob(button, result, args, busy, success, failure, timeout, onSuccess) {
	return common.runJob({
		button: button,
		result: result,
		busy: busy,
		success: success,
		failure: failure,
		startPath: helper,
		startArgs: args,
		statusPath: helper,
		statusArgs: [ 'action-status' ],
		timeout: timeout || 120000,
		allowImmediate: true,
		timeoutMessage: _('The operation continues in the background. You can use the button again.'),
		onSuccess: onSuccess
	});
}

var WINDSCRIBE_HOST_SUFFIX = '-ike.whiskergalaxy.com';
var WINDSCRIBE_COUNTRIES = [
	['AL',"Albania",[["Tirana","Besa","tia-283"],["Tirana","Fergese","tia-423"]]],
	['AQ',"Antarctica",[["Troll","Station","wfr-332"]]],
	['AR',"Argentina",[["Buenos Aires","Tango","eze-278"],["Buenos Aires","Yerba Mate","eze-451"]]],
	['AU',"Australia",[["Adelaide","Lofty","adl-354"],["Adelaide","Oval","adl-319"],["Brisbane","Bad Koala","bne-225"],["Brisbane","Good Koala","bne-357"],["Melbourne","Port Phillip","mel-356"],["Melbourne","Yarra","mel-224"],["Perth","Herdsman","per-355"],["Perth","Kings Park","per-223"],["Sydney","Eshay","syd-226"],["Sydney","Squidney","syd-243"]]],
	['AT',"Austria",[["Vienna","Couch of Freud","vie-308"],["Vienna","Hofburg","vie-87"]]],
	['BE',"Belgium",[["Brussels","Funfrites","bru-431"],["Brussels","Guildhouse","bru-99"]]],
	['BA',"Bosnia & Herzegovina",[["Novi Travnik","Pisanica","sjj-410"],["Sarajevo","Burek","sjj-286"]]],
	['BR',"Brazil",[["Sao Paulo","Mercadao","gru-231"],["Sao Paulo","Pinacoteca","gru-165"]]],
	['BG',"Bulgaria",[["Sofia","Nevski","sof-100"],["Sofia","Vitoshka","sof-437"]]],
	['CA',"Canada",[["Calgary","Chinook","yyc-439"],["Calgary","Saddledome","yyc-470"],["Halifax","Crosby","yhz-386"],["Montreal","Bagel Poutine","yul-316"],["Montreal","Expo 67","yul-359"],["Toronto","Comfort Zone","yyz-197"],["Toronto","Maple Leaks","yyz-72"],["Toronto","Spydome","yyz-489"],["Vancouver","Stanley","yvr-124"],["Vancouver","Vansterdam","yvr-311"],["Winnipeg","The Forks","ywg-465"]]],
	['CL',"Chile",[["Santiago","Cueca","scl-373"]]],
	['CO',"Colombia",[["Bogota","Rololandia","bog-360"]]],
	['HR',"Croatia",[["Zagreb","Tkalciceva","zag-252"]]],
	['CY',"Cyprus",[["Limassol","Amathusia","qli-432"],["Nicosia","Blue Lagoon","lca-320"]]],
	['CZ',"Czech Republic",[["Prague","Staromak","prg-88"],["Prague","Vltava","prg-338"]]],
	['DK',"Denmark",[["Copenhagen","Hyggenhagen","cph-429"],["Copenhagen","LEGO","cph-153"]]],
	['EC',"Ecuador",[["Quito","Cuy","uio-385"]]],
	['SV',"El Salvador",[["San Salvador","HODL","sal-448"]]],
	['EE',"Estonia",[["Tallinn","Digital Bromad","tll-299"]]],
	['FI',"Finland",[["Helsinki","Sauna","hel-98"],["Helsinki","Tram","hel-186"]]],
	['FR',"France",[["Bordeaux","Cite du Vin","bod-462"],["Marseille","La Marseillaise","mrs-411"],["Paris","Jardin","cdg-342"],["Paris","Seine","cdg-103"]]],
	['GE',"Georgia",[["Tbilisi","Ghvino","tbs-387"]]],
	['DE',"Germany",[["Berlin","Berghain","ber-449"],["Frankfurt","Sausage Party","fra-113"],["Frankfurt","Wurstchen","fra-228"]]],
	['GR',"Greece",[["Athens","Odeon","ath-247"]]],
	['GT',"Guatemala",[["Guatemala City","Pepian","gua-446"]]],
	['HK',"Hong Kong",[["Hong Kong","Phooey","hkg-189"],["Hong Kong","Victoria","hkg-26"]]],
	['HU',"Hungary",[["Budapest","Danube","bud-90"],["Budapest","Goulash","bud-438"]]],
	['IS',"Iceland",[["Reykjavik","Fuzzy Pony","kef-121"],["Reykjavik","Reyka","kef-344"]]],
	['IN',"India",[["Fake Mumbai","Mayanagri","bom-457"],["Mumbai","Old Spice","bom-372"]]],
	['ID',"Indonesia",[["Bali","Pulau Dewata","dps-464"],["Jakarta","Ancol","cgk-416"],["Jakarta","Indomie","cgk-484"],["Jakarta","Old Town","cgk-391"],["Surabaya","Nasi Goreng","sub-454"]]],
	['IE',"Ireland",[["Dublin","Dullahan","dub-370"],["Dublin","Grafton","dub-400"]]],
	['IL',"Israel",[["Ashdod","Yam Park","tlv-218"],["Tel Aviv","Jaffa","tlv-475"]]],
	['IT',"Italy",[["Milan","Duomo","mxp-318"],["Milan","Galleria","mxp-110"],["Palermo","Sicilicious","pmo-428"]]],
	['JP',"Japan",[["Tokyo","Shinkansen","hnd-148"],["Tokyo","Wabi-sabi","hnd-287"]]],
	['KE',"Kenya",[["Nairobi","Matatu","nbo-474"]]],
	['LV',"Latvia",[["Riga","Saeima","rix-398"]]],
	['LT',"Lithuania",[["Vilnius","Neris","vno-378"]]],
	['LU',"Luxembourg",[["Luxembourg","Tax Shelter","lux-152"]]],
	['MY',"Malaysia",[["Kuala Lumpur","Perdana","kul-270"]]],
	['MX',"Mexico",[["Queretaro","Aqueduct","qro-420"]]],
	['MD',"Moldova",[["Chisinau","Dendrarium","kiv-210"]]],
	['NL',"Netherlands",[["Amsterdam","Stolen Cheese","ams-466"],["Amsterdam","Stroopwafel","ams-120"],["Amsterdam","Tulip","ams-193"]]],
	['NZ',"New Zealand",[["Auckland","Hauraki","akl-352"],["Auckland","Parnell","akl-251"]]],
	['NG',"Nigeria",[["Lagos","Lekki","los-435"]]],
	['MK',"North Macedonia",[["Skopje","Ajvar","skp-477"],["Skopje","Vardar","skp-339"]]],
	['NO',"Norway",[["Oslo","Fjord","osl-169"],["Oslo","Rakfisk","osl-433"]]],
	['PA',"Panama",[["Panama City","Papers","pty-358"]]],
	['PY',"Paraguay",[["Asuncion","Chipa","asu-447"]]],
	['PE',"Peru",[["Lima","Amaru","lim-367"]]],
	['PH',"Philippines",[["Manila","Hotdog","mnl-365"]]],
	['PL',"Poland",[["Gdansk","Motlawa","waw-85"],["Warsaw","Curie","waw-237"],["Warsaw","Vistula","waw-309"]]],
	['PT',"Portugal",[["Lisbon","Bairro","lis-249"]]],
	['RO',"Romania",[["Bucharest","No Vampires","otp-105"],["Bucharest","Noctropolis","otp-430"]]],
	['RU',"Russia",[["Fake St Petersburg","Hermitage","led-265"]]],
	['RS',"Serbia",[["Belgrade","Rakia","beg-288"]]],
	['SG',"Singapore",[["Singapore","Laksa","sin-170"],["Singapore","Marina Bay","sin-235"],["Singapore","SMRT","sin-241"]]],
	['SK',"Slovakia",[["Bratislava","Devin Castle","bts-213"]]],
	['SI',"Slovenia",[["Ljubljana","Melania","lju-441"]]],
	['ZA',"South Africa",[["Johannesburg","District 69","jnb-164"],["Johannesburg","Lindfield","jnb-232"],["Johannesburg","Springbok","jnb-409"]]],
	['KR',"South Korea",[["Seoul","Hangang","icn-362"],["Seoul","Namsan","icn-399"]]],
	['ES',"Spain",[["Barcelona","Batllo","bcn-239"],["Madrid","Plaza Mayor","mad-427"],["Madrid","Prado","mad-115"]]],
	['SE',"Sweden",[["Stockholm","Djurgarden","arn-234"],["Stockholm","Fika","arn-476"],["Stockholm","Ikea","arn-159"],["Stockholm","Syndrome","arn-30"]]],
	['CH',"Switzerland",[["Zurich","Alphorn","zrh-112"],["Zurich","Altstadt","zrh-264"],["Zurich","Lindenhof","zrh-317"]]],
	['TW',"Taiwan",[["Taipei","Datong","tpe-314"],["Taipei","Tianlong","tpe-483"]]],
	['TH',"Thailand",[["Bangkok","Happy Ending","bkk-245"],["Bangkok","Lumphini","bkk-415"],["Bangkok","Wat Pho","bkk-137"]]],
	['TR',"Turkey",[["Istanbul","Lygos","ist-405"]]],
	['UA',"Ukraine",[["Kyiv","Slava","kbp-383"]]],
	['AE',"United Arab Emirates",[["Dubai","Khalifa","dxb-304"]]],
	['GB',"United Kingdom",[["Edinburgh","Keeper Willie","edi-369"],["London","1984","lhr-341"],["London","Biscuits","lhr-335"],["London","Crumpets","lhr-171"],["Manchester","City","man-450"],["Manchester","United","man-126"]]],
	['US',"United States",[["Ashburn","Bles Park","iad-481"],["Ashburn","Cloud City","iad-459"],["Atlanta","Magic City","atl-109"],["Atlanta","Peachtree","atl-156"],["Atlanta","Piedmont","atl-331"],["Bend","Oregon Trail","pdx-302"],["Boston","Harvard","bos-408"],["Boston","MIT","bos-298"],["Buffalo","Bill","buf-281"],["Charlotte","Moonshine Run","clt-303"],["Chicago","Bulls","ord-472"],["Chicago","Cub","ord-63"],["Chicago","Green Mill","ord-479"],["Chicago","Wrigley","ord-323"],["Cleveland","King James","cle-146"],["Dallas","BBQ","dfw-192"],["Dallas","Grassy Knoll","dfw-414"],["Dallas","Ranch","dfw-86"],["Denver","Mile High","den-145"],["Denver","Nuggets","den-452"],["Detroit","Coney Dog","dtw-368"],["Houston","Space City","iah-424"],["Kansas City","Barbecue","mci-444"],["Kansas City","Glinda","mci-371"],["Las Vegas","Casino","las-183"],["Los Angeles","Cube","lax-321"],["Los Angeles","Dogg","lax-107"],["Los Angeles","Lamar","lax-310"],["Miami","Florida Man","mia-326"],["Miami","Snow","mia-206"],["Miami","Vice","mia-140"],["Monticello","Butter Cow","mxo-488"],["New Jersey","Situation","ewr-181"],["New York","Big Apple","jfk-480"],["New York","Empire","jfk-106"],["New York","Inside Job","jfk-384"],["New York","Insomnia","jfk-330"],["Philadelphia","Fresh Prince","phl-348"],["Philadelphia","Sunny","phl-413"],["Phoenix","Copper Cactus","phx-325"],["Raleigh","Belt Buckle","rdu-460"],["Salt Lake City","Missionary","slc-442"],["San Francisco","Sanitation","sfo-329"],["San Jose","Santana","sjc-337"],["Santa Clara","Vaporware","sjc-333"],["Seattle","Cobain","sea-290"],["Seattle","Cornell","sea-221"],["Seattle","Hendrix","sea-182"],["South Bend","Hawkins","sbn-388"],["Tampa","Big Guava","tpa-468"],["Tampa","Cuban Sandwich","tpa-349"],["Washington DC","Trade War","was-324"]]],
	['UY',"Uruguay",[["Montevideo","Gaucho","mvd-469"]]],
	['VN',"Vietnam",[["Hanoi","Red River","han-122"],["Hanoi","Train Street","han-458"]]],
];

function flagH(a, b, c) {
	return c ?
		'<rect width="24" height="5.4" fill="' + a + '"/><rect y="5.3" width="24" height="5.4" fill="' + b + '"/><rect y="10.6" width="24" height="5.4" fill="' + c + '"/>' :
		'<rect width="24" height="8" fill="' + a + '"/><rect y="8" width="24" height="8" fill="' + b + '"/>';
}

function flagV(a, b, c) {
	return '<rect width="8" height="16" fill="' + a + '"/><rect x="8" width="8" height="16" fill="' + b + '"/><rect x="16" width="8" height="16" fill="' + c + '"/>';
}

function flagNordic(bg, outer, inner) {
	return '<rect width="24" height="16" fill="' + bg + '"/>' +
		'<rect x="6.5" width="4" height="16" fill="' + outer + '"/><rect y="6" width="24" height="4" fill="' + outer + '"/>' +
		(inner ? '<rect x="7.5" width="2" height="16" fill="' + inner + '"/><rect y="7" width="24" height="2" fill="' + inner + '"/>' : '');
}

function flagUnionCanton(bg, extra) {
	return '<rect width="24" height="16" fill="' + bg + '"/>' +
		'<g><rect width="12" height="8" fill="#012169"/>' +
		'<path d="M0 0L12 8M12 0L0 8" stroke="#fff" stroke-width="1.8"/>' +
		'<path d="M0 0L12 8M12 0L0 8" stroke="#c8102e" stroke-width=".8"/>' +
		'<path d="M6 0V8M0 4H12" stroke="#fff" stroke-width="2.6"/>' +
		'<path d="M6 0V8M0 4H12" stroke="#c8102e" stroke-width="1.4"/></g>' + extra;
}

// Inline geometric SVG flags render consistently on every OS, including Windows
// browsers where regional-indicator flag emojis degrade to two-letter codes.
var FLAG_SVG = {
	AE: flagH('#00732f', '#fff', '#111') + '<rect width="6" height="16" fill="#ff0000"/>',
	AL: '<rect width="24" height="16" fill="#e41e20"/><path d="M12 3.6l1.1 1.4 1.8-.3-.8 1.6 1.5 1.1-1.7.7.6 1.6-1.4-.4-1.1 3-1.1-3-1.4.4.6-1.6-1.7-.7 1.5-1.1-.8-1.6 1.8.3z" fill="#111"/>',
	AQ: '<rect width="24" height="16" fill="#1b5ea8"/><path d="M9.5 4.2l3.8.5 2.5 2.7-.5 3.6-3.2 1.8-3.4-1.4-.8-3.2 1.2-1.8z" fill="#fff"/>',
	AR: flagH('#74acdf', '#fff', '#74acdf') + '<circle cx="12" cy="8" r="2" fill="#f6b40e"/>',
	AT: flagH('#ed2939', '#fff', '#ed2939'),
	AU: flagUnionCanton('#00008b', '<circle cx="6" cy="12" r="1.4" fill="#fff"/><circle cx="18" cy="4" r=".9" fill="#fff"/><circle cx="20.5" cy="7.5" r=".9" fill="#fff"/><circle cx="18" cy="11.5" r=".9" fill="#fff"/><circle cx="15.5" cy="8.2" r=".9" fill="#fff"/><circle cx="19.2" cy="9.2" r=".5" fill="#fff"/>'),
	BA: '<rect width="24" height="16" fill="#002395"/><polygon points="5,0 21,0 21,16" fill="#fecb00"/><g fill="#fff"><circle cx="6" cy="2" r=".7"/><circle cx="8" cy="4" r=".7"/><circle cx="10" cy="6" r=".7"/><circle cx="12" cy="8" r=".7"/><circle cx="14" cy="10" r=".7"/><circle cx="16" cy="12" r=".7"/><circle cx="18" cy="14" r=".7"/></g>',
	BE: flagV('#111', '#fdda24', '#ef3340'),
	BG: flagH('#fff', '#00966e', '#d62612'),
	BR: '<rect width="24" height="16" fill="#009c3b"/><polygon points="12,2 21.5,8 12,14 2.5,8" fill="#ffdf00"/><circle cx="12" cy="8" r="3.2" fill="#002776"/><path d="M9 7.3q3 1.4 6 .2" fill="none" stroke="#fff" stroke-width=".8"/>',
	CA: '<rect width="24" height="16" fill="#fff"/><rect width="6" height="16" fill="#ff0000"/><rect x="18" width="6" height="16" fill="#ff0000"/><path d="M12 3.2l.9 2.3 1.8-.4-.8 2 1.8.8-.7.9.3 1.2-2.2-.3-.1 1.7-.7.1v1.7h-.6v-1.7l-.7-.1-.1-1.7-2.2.3.3-1.2-.7-.9 1.8-.8-.8-2 1.8.4z" fill="#ff0000"/>',
	CH: '<rect width="24" height="16" fill="#d52b1e"/><rect x="10.2" y="3" width="3.6" height="10" fill="#fff"/><rect x="7" y="6.2" width="10" height="3.6" fill="#fff"/>',
	CL: flagH('#fff', '#d52b1e') + '<rect width="8" height="8" fill="#0039a6"/><polygon points="4,1.7 4.7,3.6 6.7,3.6 5.1,4.8 5.7,6.7 4,5.5 2.3,6.7 2.9,4.8 1.3,3.6 3.3,3.6" fill="#fff"/>',
	CO: '<rect width="24" height="8" fill="#fcd116"/><rect y="8" width="24" height="4" fill="#003893"/><rect y="12" width="24" height="4" fill="#ce1126"/>',
	CY: '<rect width="24" height="16" fill="#fff"/><path d="M7.5 8.5l2.5-1.2 3.2-1 2.2-1.8 1.1.3-1.4 2.2-1.6 1.5-2.6.8-2.8-.2z" fill="#d57800"/><path d="M8.5 11.5q3.5 1.8 7 0" fill="none" stroke="#4e5b31" stroke-width="1"/>',
	CZ: flagH('#fff', '#d7141a') + '<polygon points="0,0 12,8 0,16" fill="#11457e"/>',
	DE: flagH('#111', '#dd0000', '#ffce00'),
	DK: flagNordic('#c8102e', '#fff'),
	EC: '<rect width="24" height="8" fill="#ffdd00"/><rect y="8" width="24" height="4" fill="#034ea2"/><rect y="12" width="24" height="4" fill="#ed1c24"/><circle cx="12" cy="8" r="1.7" fill="#c9a227"/>',
	EE: flagH('#0072ce', '#111', '#fff'),
	ES: '<rect width="24" height="16" fill="#aa151b"/><rect y="4" width="24" height="8" fill="#f1bf00"/><rect x="5.5" y="6.2" width="2.4" height="3.6" rx=".6" fill="#aa151b"/>',
	FI: flagNordic('#fff', '#003580'),
	FR: flagV('#002395', '#fff', '#ed2939'),
	GB: '<rect width="24" height="16" fill="#012169"/><path d="M0 0L24 16M24 0L0 16" stroke="#fff" stroke-width="3.2"/><path d="M0 0L24 16M24 0L0 16" stroke="#c8102e" stroke-width="1.4"/><path d="M12 0V16M0 8H24" stroke="#fff" stroke-width="5"/><path d="M12 0V16M0 8H24" stroke="#c8102e" stroke-width="2.8"/>',
	GE: '<rect width="24" height="16" fill="#fff"/><path d="M12 0V16M0 8H24" stroke="#ff0000" stroke-width="3"/><g fill="#ff0000"><rect x="4.6" y="2.2" width="1.2" height="3.2"/><rect x="3.6" y="3.2" width="3.2" height="1.2"/><rect x="18.2" y="2.2" width="1.2" height="3.2"/><rect x="17.2" y="3.2" width="3.2" height="1.2"/><rect x="4.6" y="10.6" width="1.2" height="3.2"/><rect x="3.6" y="11.6" width="3.2" height="1.2"/><rect x="18.2" y="10.6" width="1.2" height="3.2"/><rect x="17.2" y="11.6" width="3.2" height="1.2"/></g>',
	GR: '<rect width="24" height="16" fill="#0d5eaf"/><g fill="#fff"><rect y="1.8" width="24" height="1.8"/><rect y="5.4" width="24" height="1.8"/><rect y="9" width="24" height="1.8"/><rect y="12.6" width="24" height="1.8"/></g><rect width="9" height="9" fill="#0d5eaf"/><rect x="3.6" width="1.8" height="9" fill="#fff"/><rect y="3.6" width="9" height="1.8" fill="#fff"/>',
	GT: flagV('#4997d0', '#fff', '#4997d0') + '<circle cx="12" cy="8" r="1.7" fill="#77a35a"/>',
	HK: '<rect width="24" height="16" fill="#de2910"/><g fill="#fff"><circle cx="12" cy="5.5" r="1.8"/><circle cx="14.4" cy="7.3" r="1.8"/><circle cx="13.5" cy="10.1" r="1.8"/><circle cx="10.5" cy="10.1" r="1.8"/><circle cx="9.6" cy="7.3" r="1.8"/></g><circle cx="12" cy="8" r="1.3" fill="#de2910"/>',
	HR: flagH('#ff0000', '#fff', '#171796') + '<rect x="10" y="5.2" width="4" height="4.8" fill="#ff0000"/><rect x="11.3" y="5.2" width="1.4" height="1.6" fill="#fff"/><rect x="10" y="6.8" width="1.3" height="1.6" fill="#fff"/><rect x="12.7" y="6.8" width="1.3" height="1.6" fill="#fff"/><rect x="11.3" y="8.4" width="1.4" height="1.6" fill="#fff"/>',
	HU: flagH('#cd2a3e', '#fff', '#436f4d'),
	ID: flagH('#ff0000', '#fff'),
	IE: flagV('#169b62', '#fff', '#ff883e'),
	IL: '<rect width="24" height="16" fill="#fff"/><rect y="1.6" width="24" height="2.2" fill="#0038b8"/><rect y="12.2" width="24" height="2.2" fill="#0038b8"/><polygon points="12,5 14.6,9.5 9.4,9.5" fill="none" stroke="#0038b8" stroke-width=".9"/><polygon points="12,11 14.6,6.5 9.4,6.5" fill="none" stroke="#0038b8" stroke-width=".9"/>',
	IN: flagH('#ff9933', '#fff', '#138808') + '<circle cx="12" cy="8" r="1.9" fill="none" stroke="#000080" stroke-width=".7"/><circle cx="12" cy="8" r=".5" fill="#000080"/>',
	IS: flagNordic('#02529c', '#fff', '#dc1e35'),
	IT: flagV('#009246', '#fff', '#ce2b37'),
	JP: '<rect width="24" height="16" fill="#fff"/><circle cx="12" cy="8" r="4.5" fill="#bc002d"/>',
	KE: flagH('#111', '#bb0000', '#006600') + '<rect y="5" width="24" height=".9" fill="#fff"/><rect y="10.1" width="24" height=".9" fill="#fff"/><ellipse cx="12" cy="8" rx="1.6" ry="3.2" fill="#bb0000" stroke="#111" stroke-width=".5"/>',
	KR: '<rect width="24" height="16" fill="#fff"/><path d="M12 4a4 4 0 0 1 0 8 2 2 0 0 1 0-4 2 2 0 0 0 0-4z" fill="#cd2e3a"/><path d="M12 12a4 4 0 0 1 0-8 2 2 0 0 1 0 4 2 2 0 0 0 0 4z" fill="#0047a0"/><g stroke="#111" stroke-width=".8"><path d="M4 3l2.2 1.5M4.8 2l2.2 1.5M17.8 4.5L20 3M17 3.5L19.2 2M4 13l2.2-1.5M4.8 14l2.2-1.5M17.8 11.5L20 13M17 12.5L19.2 14"/></g>',
	LT: flagH('#fdb913', '#006a44', '#c1272d'),
	LU: flagH('#ea141d', '#fff', '#00a3e0'),
	LV: '<rect width="24" height="16" fill="#9e3039"/><rect y="6.4" width="24" height="3.2" fill="#fff"/>',
	MD: flagV('#003da5', '#ffd100', '#cc092f') + '<rect x="10.8" y="6" width="2.4" height="3.8" rx=".5" fill="#7a4b1f"/>',
	MK: '<rect width="24" height="16" fill="#d20000"/><g fill="#ffe600"><polygon points="0,0 3.5,0 12,8"/><polygon points="20.5,0 24,0 12,8"/><polygon points="0,16 3.5,16 12,8"/><polygon points="20.5,16 24,16 12,8"/><polygon points="10.6,0 13.4,0 12,8"/><polygon points="10.6,16 13.4,16 12,8"/><polygon points="0,6.6 0,9.4 12,8"/><polygon points="24,6.6 24,9.4 12,8"/><circle cx="12" cy="8" r="2.7" stroke="#d20000" stroke-width=".9"/></g>',
	MX: flagV('#006847', '#fff', '#ce1126') + '<circle cx="12" cy="8" r="1.7" fill="#9a6b32"/>',
	MY: '<rect width="24" height="16" fill="#cc0001"/><g fill="#fff"><rect y="2" width="24" height="1.5"/><rect y="5" width="24" height="1.5"/><rect y="8" width="24" height="1.5"/><rect y="11" width="24" height="1.5"/><rect y="14" width="24" height="1.5"/></g><rect width="12" height="8.5" fill="#010066"/><circle cx="5" cy="4.2" r="2.3" fill="#ffcc00"/><circle cx="5.8" cy="4.2" r="1.9" fill="#010066"/><circle cx="7.8" cy="4.2" r="1.1" fill="#ffcc00"/>',
	NG: flagV('#008751', '#fff', '#008751'),
	NL: flagH('#ae1c28', '#fff', '#21468b'),
	NO: flagNordic('#ba0c2f', '#fff', '#00205b'),
	NZ: flagUnionCanton('#00247d', '<circle cx="18.2" cy="3.6" r=".9" fill="#cc142b" stroke="#fff" stroke-width=".35"/><circle cx="20.6" cy="7" r=".9" fill="#cc142b" stroke="#fff" stroke-width=".35"/><circle cx="18.2" cy="12" r="1" fill="#cc142b" stroke="#fff" stroke-width=".35"/><circle cx="15.8" cy="7.5" r=".8" fill="#cc142b" stroke="#fff" stroke-width=".35"/>'),
	PA: '<rect width="24" height="16" fill="#fff"/><rect x="12" width="12" height="8" fill="#d21034"/><rect y="8" width="12" height="8" fill="#005293"/><polygon points="6,2.2 6.5,3.7 8.1,3.7 6.8,4.6 7.3,6.1 6,5.2 4.7,6.1 5.2,4.6 3.9,3.7 5.5,3.7" fill="#005293"/><polygon points="18,10.2 18.5,11.7 20.1,11.7 18.8,12.6 19.3,14.1 18,13.2 16.7,14.1 17.2,12.6 15.9,11.7 17.5,11.7" fill="#d21034"/>',
	PE: flagV('#d91023', '#fff', '#d91023'),
	PH: flagH('#0038a8', '#ce1126') + '<polygon points="0,0 10.5,8 0,16" fill="#fff"/><circle cx="3.8" cy="8" r="1.8" fill="#fcd116"/>',
	PL: flagH('#fff', '#dc143c'),
	PT: '<rect width="9.6" height="16" fill="#006600"/><rect x="9.6" width="14.4" height="16" fill="#ff0000"/><circle cx="9.6" cy="8" r="2.7" fill="#ffdf00"/><rect x="8.6" y="6.8" width="2" height="2.4" rx=".4" fill="#d91023"/>',
	PY: flagH('#d52b1e', '#fff', '#0038a8') + '<circle cx="12" cy="8" r="1.5" fill="none" stroke="#f6b40e" stroke-width=".8"/>',
	RO: flagV('#002b7f', '#fcd116', '#ce1126'),
	RS: flagH('#c6363c', '#0c4076', '#fff') + '<rect x="6" y="4.5" width="3.2" height="4.8" rx=".8" fill="#c6363c" stroke="#f6b40e" stroke-width=".5"/>',
	RU: flagH('#fff', '#0039a6', '#d52b1e'),
	SE: flagNordic('#006aa7', '#fecc00'),
	SG: flagH('#ed2939', '#fff') + '<circle cx="5.2" cy="4" r="2.4" fill="#fff"/><circle cx="6.2" cy="4" r="2.1" fill="#ed2939"/><circle cx="8.2" cy="2.8" r=".45" fill="#fff"/><circle cx="9.6" cy="4" r=".45" fill="#fff"/><circle cx="8.2" cy="5.4" r=".45" fill="#fff"/>',
	SI: flagH('#fff', '#005ce6', '#ed1c24') + '<rect x="4.5" y="3.5" width="2.6" height="3.2" rx=".6" fill="#005ce6" stroke="#fff" stroke-width=".4"/>',
	SK: flagH('#fff', '#0b4ea2', '#ee1c25') + '<path d="M5 4.8h4v3.4c0 1.8-2 2.9-2 2.9s-2-1.1-2-2.9z" fill="#ee1c25" stroke="#fff" stroke-width=".5"/><path d="M7 5.6v3.8M5.8 7h2.4" stroke="#fff" stroke-width=".6"/>',
	SV: flagH('#0f47af', '#fff', '#0f47af') + '<circle cx="12" cy="8" r="1.5" fill="#c9a227"/>',
	TH: '<rect width="24" height="16" fill="#a51931"/><rect y="2.7" width="24" height="10.6" fill="#f4f5f8"/><rect y="5.3" width="24" height="5.4" fill="#2d2a4a"/>',
	TR: '<rect width="24" height="16" fill="#e30a17"/><circle cx="9.5" cy="8" r="4" fill="#fff"/><circle cx="10.6" cy="8" r="3.2" fill="#e30a17"/><polygon points="15.2,6.2 15.8,7.6 17.3,7.6 16.1,8.5 16.5,9.9 15.2,9 13.9,9.9 14.3,8.5 13.1,7.6 14.6,7.6" fill="#fff"/>',
	TW: '<rect width="24" height="16" fill="#fe0000"/><rect width="12" height="8" fill="#000095"/><circle cx="6" cy="4" r="2.2" fill="#fff"/>',
	UA: flagH('#0057b7', '#ffd700'),
	US: '<rect width="24" height="16" fill="#b22234"/><g fill="#fff"><rect y="1.23" width="24" height="1.23"/><rect y="3.69" width="24" height="1.23"/><rect y="6.15" width="24" height="1.23"/><rect y="8.62" width="24" height="1.23"/><rect y="11.08" width="24" height="1.23"/><rect y="13.54" width="24" height="1.23"/></g><rect width="10.2" height="8.62" fill="#3c3b6e"/><g fill="#fff"><circle cx="2" cy="1.8" r=".55"/><circle cx="4.2" cy="1.8" r=".55"/><circle cx="6.4" cy="1.8" r=".55"/><circle cx="8.6" cy="1.8" r=".55"/><circle cx="3.1" cy="3.6" r=".55"/><circle cx="5.3" cy="3.6" r=".55"/><circle cx="7.5" cy="3.6" r=".55"/><circle cx="2" cy="5.4" r=".55"/><circle cx="4.2" cy="5.4" r=".55"/><circle cx="6.4" cy="5.4" r=".55"/><circle cx="8.6" cy="5.4" r=".55"/><circle cx="3.1" cy="7.2" r=".55"/><circle cx="5.3" cy="7.2" r=".55"/><circle cx="7.5" cy="7.2" r=".55"/></g>',
	UY: '<rect width="24" height="16" fill="#fff"/><g fill="#0038a8"><rect y="1.8" width="24" height="1.8"/><rect y="5.4" width="24" height="1.8"/><rect y="9" width="24" height="1.8"/><rect y="12.6" width="24" height="1.8"/></g><rect width="9" height="8.4" fill="#fff"/><circle cx="4.5" cy="4.2" r="2.2" fill="#fcd116"/>',
	VN: '<rect width="24" height="16" fill="#da251d"/><polygon points="12,3.4 13.1,6.8 16.6,6.8 13.8,8.9 14.8,12.2 12,10.2 9.2,12.2 10.2,8.9 7.4,6.8 10.9,6.8" fill="#ffff00"/>',
	ZA: '<rect width="24" height="8" fill="#de3831"/><rect y="8" width="24" height="8" fill="#002395"/><path d="M0 0L10.5 8L0 16M10.5 8H24" fill="none" stroke="#fff" stroke-width="5.2"/><path d="M0 0L10.5 8L0 16M10.5 8H24" fill="none" stroke="#007a4d" stroke-width="3.2"/><polygon points="0,2 7.2,8 0,14" fill="#111" stroke="#ffb612" stroke-width="1.2"/>'
};

function renderFlag(code) {
	return E('<svg class="ikev2-flag" viewBox="0 0 24 16" width="24" height="16" aria-hidden="true" focusable="false">' +
		(FLAG_SVG[code] || '<rect width="24" height="16" fill="#64748b"/>') + '</svg>');
}

// Precompute hydrated server records, O(1) hostname lookup, and lowercase search text once.
var WINDSCRIBE_BY_HOST = {};
var WINDSCRIBE_LIST = WINDSCRIBE_COUNTRIES.map(function(entry) {
	var code = entry[0];
	var name = entry[1];
	var servers = entry[2].map(function(srv) {
		var host = srv[2] + WINDSCRIBE_HOST_SUFFIX;
		var record = {
			code: code,
			country: name,
			city: srv[0],
			nick: srv[1],
			label: srv[0] + ' — ' + srv[1],
			host: host
		};
		WINDSCRIBE_BY_HOST[host] = record;
		return record;
	});
	return {
		code: code,
		name: name,
		servers: servers,
		search: (code + ' ' + name + ' ' + servers.map(function(s) {
			return s.city + ' ' + s.nick + ' ' + s.host;
		}).join(' ')).toLowerCase()
	};
});

function lookupWindscribeServer(rawHost) {
	var first = String(rawHost || '').trim().split(/[\s,]+/)[0] || '';
	return first ? (WINDSCRIBE_BY_HOST[first.toLowerCase()] || null) : null;
}

function buildServerPicker(initialAddress, initialRemoteId, initialFavorites, onSaveFavorites, onApplyFastest) {
	var rawAddress = String(initialAddress || '').trim();
	var rawRemoteId = String(initialRemoteId || '').trim();
	var matched = lookupWindscribeServer(rawAddress);
	var selectedCode = matched ? matched.code : '';
	var selectedHost = matched ? matched.host : rawAddress;
	var selectedRemoteId = matched ? matched.host : (rawRemoteId || rawAddress);
	var isLegacy = !matched && rawAddress.length > 0;
	var mode = 'windscribe';
	var favorites = String(initialFavorites || '').trim().split(/[\s,]+/).filter(Boolean);
	var rttByHost = {};

	function isFavorite(host) {
		return favorites.indexOf(host) >= 0;
	}

	var modeWindscribe = E('button', {
		'type': 'button',
		'class': 'ikev2-seg-btn selected',
		'aria-pressed': 'true'
	}, [ _('Windscribe') ]);
	var modeCustom = E('button', {
		'type': 'button',
		'class': 'ikev2-seg-btn',
		'aria-pressed': 'false'
	}, [ _('Custom server') ]);
	var toolbar = E('div', { 'class': 'ikev2-server-toolbar' }, [
		E('div', { 'class': 'ikev2-segmented', 'role': 'group', 'aria-label': _('Server source') }, [
			modeWindscribe, modeCustom
		])
	]);

	var customAddr = input('text', rawAddress, {
		'placeholder': 'vpn.example.net',
		'autocomplete': 'off',
		'aria-label': _('Remote address')
	});
	var customId = input('text', rawRemoteId, {
		'placeholder': _('Same as address if blank'),
		'autocomplete': 'off',
		'aria-label': _('Remote identity')
	});
	var customPanel = E('div', {
		'class': 'ikev2-custom-server-grid',
		'style': 'display:none'
	}, [
		E('div', { 'class': 'ikev2-connection-field' }, [
			E('label', { 'class': 'ikev2-field-label' }, [ _('Remote address') ]),
			customAddr
		]),
		E('div', { 'class': 'ikev2-connection-field' }, [
			E('label', { 'class': 'ikev2-field-label' }, [ _('Remote identity') ]),
			customId
		])
	]);

	var summary = E('div', { 'class': 'ikev2-server-summary' });
	var favoritesRow = E('div', {
		'class': 'ikev2-favorites-row',
		'style': 'display:none',
		'aria-label': _('Pinned servers')
	});
	var searchInput = input('text', '', {
		'placeholder': _('Search country or city'),
		'autocomplete': 'off',
		'aria-label': _('Search Windscribe servers')
	});
	var clearBtn = E('button', {
		'type': 'button',
		'class': 'ikev2-server-clear',
		'title': _('Clear search'),
		'aria-label': _('Clear search'),
		'style': 'display:none'
	}, [ '×' ]);
	var countLabel = E('span', { 'class': 'ikev2-server-count' });
	var searchRow = E('div', { 'class': 'ikev2-server-search-row' }, [
		E('div', { 'class': 'ikev2-server-search-wrap' }, [ searchInput, clearBtn ]),
		countLabel
	]);
	var countryGrid = E('div', {
		'class': 'ikev2-country-grid',
		'role': 'group',
		'aria-label': _('Countries')
	});
	var emptyState = E('div', {
		'class': 'ikev2-server-empty',
		'style': 'display:none'
	}, [ _('No matching countries or cities') ]);
	var cityPanel = E('div', {
		'class': 'ikev2-city-panel',
		'style': 'display:none'
	});

	var countryButtons = {};
	var countryItems = [];
	var activeCountry = null;

	function findCountry(code) {
		for (var i = 0; i < WINDSCRIBE_LIST.length; i++)
			if (WINDSCRIBE_LIST[i].code === code)
				return WINDSCRIBE_LIST[i];
		return null;
	}

	function setMode(nextMode) {
		mode = nextMode === 'custom' ? 'custom' : 'windscribe';
		var isCust = mode === 'custom';
		modeWindscribe.classList.toggle('selected', !isCust);
		modeWindscribe.setAttribute('aria-pressed', !isCust ? 'true' : 'false');
		modeCustom.classList.toggle('selected', isCust);
		modeCustom.setAttribute('aria-pressed', isCust ? 'true' : 'false');
		if (isCust && !customAddr.value.trim() && selectedHost) {
			customAddr.value = selectedHost;
			customId.value = selectedRemoteId || selectedHost;
		}
		customPanel.style.display = isCust ? '' : 'none';
		summary.style.display = isCust ? 'none' : '';
		favoritesRow.style.display = !isCust && favorites.length ? '' : 'none';
		searchRow.style.display = isCust ? 'none' : '';
		countryGrid.style.display = isCust ? 'none' : '';
		cityPanel.style.display = !isCust && activeCountry ? '' : 'none';
	}

	modeWindscribe.addEventListener('click', function() { setMode('windscribe'); });
	modeCustom.addEventListener('click', function() { setMode('custom'); });

	function renderFavorites() {
		if (!favorites.length) {
			favoritesRow.style.display = 'none';
			favoritesRow.replaceChildren();
			return;
		}
		favoritesRow.style.display = mode === 'custom' ? 'none' : '';
		favoritesRow.replaceChildren.apply(favoritesRow, favorites.map(function(host) {
			var info = WINDSCRIBE_BY_HOST[host.toLowerCase()];
			var active = host === selectedHost;
			var chip = E('button', {
				'type': 'button',
				'class': 'ikev2-fav-chip' + (active ? ' selected' : ''),
				'title': host
			}, [
				info ? renderFlag(info.code) : '',
				E('span', {}, [ info ? info.label : host ])
			]);
			chip.addEventListener('click', function() {
				if (info) {
					selectedHost = info.host;
					selectedRemoteId = info.host;
					matched = info;
					isLegacy = false;
					selectCountry(findCountry(info.code));
				}
				else {
					customAddr.value = host;
					customId.value = host;
					setMode('custom');
				}
			});
			return chip;
		}));
	}

	function toggleFavorite(host) {
		var idx = favorites.indexOf(host);
		if (idx >= 0)
			favorites.splice(idx, 1);
		else if (favorites.length < 12)
			favorites.push(host);
		renderFavorites();
		if (onSaveFavorites)
			onSaveFavorites(favorites.slice());
	}

	function updateSummary() {
		var current = matched || (selectedHost ? WINDSCRIBE_BY_HOST[selectedHost.toLowerCase()] : null);
		if (current) {
			summary.className = 'ikev2-server-summary is-selected';
			summary.replaceChildren(
				E('div', { 'class': 'ikev2-server-summary-main' }, [
					renderFlag(current.code),
					E('span', {}, [ current.country ]),
					E('span', { 'class': 'ikev2-server-summary-sub' }, [ current.label ])
				]),
				E('code', {}, [ current.host ])
			);
			return;
		}
		if (isLegacy && selectedHost) {
			summary.className = 'ikev2-server-summary is-legacy';
			summary.replaceChildren(
				E('div', { 'class': 'ikev2-server-summary-main' }, [
					common.pill(_('Saved'), 'warn'),
					E('span', { 'class': 'ikev2-server-summary-sub' }, [
						_('Current server is outside the Windscribe list. Switch to Custom server to edit it.')
					])
				]),
				E('code', {}, [ selectedHost ])
			);
			return;
		}
		summary.className = 'ikev2-server-summary';
		summary.replaceChildren(
			E('div', { 'class': 'ikev2-server-summary-main' }, [
				E('span', { 'class': 'ikev2-server-summary-sub' }, [
					_('No server selected. Choose a country below.')
				])
			])
		);
	}

	function formatRttNode(node, entry) {
		if (!entry) {
			node.textContent = '';
			node.className = 'ikev2-rtt';
			return;
		}
		if (entry.ok !== '1' || !entry.rtt) {
			node.textContent = _('timeout');
			node.className = 'ikev2-rtt bad';
			return;
		}
		var ms = Number(entry.rtt);
		node.textContent = ms + ' ms';
		node.className = 'ikev2-rtt ' + (ms < 120 ? 'good' : (ms < 240 ? 'warn' : 'bad'));
	}

	function renderCityPanel(country) {
		activeCountry = country || null;
		if (!country) {
			cityPanel.style.display = 'none';
			cityPanel.replaceChildren();
			return;
		}
		var rttNodes = {};
		var cityButtons = [];
		var cityButtonsByHost = {};
		function selectServerRecord(srv) {
			selectedHost = srv.host;
			selectedRemoteId = srv.host;
			matched = srv;
			isLegacy = false;
			var target = cityButtonsByHost[srv.host];
			cityButtons.forEach(function(other) {
				var on = other === target;
				other.classList.toggle('selected', on);
				other.setAttribute('aria-pressed', on ? 'true' : 'false');
			});
			renderFavorites();
			updateSummary();
		}
		var cityItems = country.servers.map(function(srv) {
			var active = srv.host === selectedHost;
			var pinned = isFavorite(srv.host);
			var rttSpan = E('span', { 'class': 'ikev2-rtt' });
			formatRttNode(rttSpan, rttByHost[srv.host]);
			rttNodes[srv.host] = rttSpan;
			var btn = E('button', {
				'type': 'button',
				'class': 'ikev2-city-btn' + (active ? ' selected' : ''),
				'aria-pressed': active ? 'true' : 'false',
				'data-host': srv.host,
				'title': srv.host
			}, [
				E('span', { 'class': 'ikev2-city-top' }, [
					E('span', { 'class': 'ikev2-city-btn-name' }, [ srv.label ]),
					rttSpan
				]),
				E('span', { 'class': 'ikev2-city-btn-host' }, [ srv.host ])
			]);
			var starBtn = E('button', {
				'type': 'button',
				'class': 'ikev2-city-star' + (pinned ? ' pinned' : ''),
				'aria-label': pinned ? _('Unpin server') : _('Pin server'),
				'aria-pressed': pinned ? 'true' : 'false',
				'title': pinned ? _('Unpin server') : _('Pin server')
			}, [ pinned ? '★' : '☆' ]);
			starBtn.addEventListener('click', function() {
				toggleFavorite(srv.host);
				var nowPinned = isFavorite(srv.host);
				starBtn.classList.toggle('pinned', nowPinned);
				starBtn.setAttribute('aria-pressed', nowPinned ? 'true' : 'false');
				starBtn.textContent = nowPinned ? '★' : '☆';
				starBtn.title = nowPinned ? _('Unpin server') : _('Pin server');
			});
			btn.addEventListener('click', function() {
				selectServerRecord(srv);
			});
			cityButtons.push(btn);
			cityButtonsByHost[srv.host] = btn;
			return E('div', { 'class': 'ikev2-city-item' }, [ btn, starBtn ]);
		});

		var PROBE_BATCH_SIZE = 10;
		var probeResult = common.inlineResult();
		function probeCountryServers(hostsToProbe, onProgress) {
			var hosts = (hostsToProbe || country.servers.map(function(s) { return s.host; })).slice();
			var total = hosts.length;
			if (!total)
				return Promise.resolve(true);
			var done = 0;
			var idx = 0;
			function nextBatch() {
				if (activeCountry !== country)
					return Promise.resolve(false);
				if (idx >= total)
					return Promise.resolve(true);
				var batch = hosts.slice(idx, idx + PROBE_BATCH_SIZE);
				idx += batch.length;
				return common.execChecked(helper, [ 'probe-servers', batch.join(',') ],
					_('Latency test failed')).then(function(response) {
					((response && response.stdout) || '').replace(/\r/g, '').split('\n').forEach(function(line) {
						if (!line.trim()) return;
						var rec = {};
						line.split('\t').forEach(function(part) {
							var eq = part.indexOf('=');
							if (eq > 0) rec[part.slice(0, eq)] = part.slice(eq + 1);
						});
						if (rec.host) {
							rttByHost[rec.host] = rec;
							if (rttNodes[rec.host])
								formatRttNode(rttNodes[rec.host], rec);
						}
					});
					done += batch.length;
					if (activeCountry !== country)
						return false;
					if (onProgress && done < total)
						onProgress(done, total);
					return nextBatch();
				});
			}
			if (onProgress && total > PROBE_BATCH_SIZE)
				onProgress(0, total);
			return nextBatch();
		}
		var probeBtn = E('button', {
			'type': 'button',
			'class': 'cbi-button'
		}, [ _('Test latency') ]);
		var useFastestBtn = E('button', {
			'type': 'button',
			'class': 'cbi-button',
			'data-action': 'use-fastest'
		}, [ _('Use fastest') ]);
		probeBtn.addEventListener('click', function() {
			return common.runAction({
				button: probeBtn,
				result: probeResult,
				busy: _('Probing...'),
				failure: _('Probe failed'),
				run: function() {
					useFastestBtn.disabled = true;
					return probeCountryServers(null, function(done, total) {
						probeResult.busy(_('Probing %d/%d...').format(done, total));
					}).then(function(completed) {
						useFastestBtn.disabled = false;
						if (completed)
							probeResult.clear();
					}, function(err) {
						useFastestBtn.disabled = false;
						throw err;
					});
				}
			});
		});
		useFastestBtn.addEventListener('click', function() {
			var testable = country.servers;
			var missing = testable.filter(function(srv) { return !rttByHost[srv.host]; })
				.map(function(srv) { return srv.host; });
			return common.runAction({
				button: useFastestBtn,
				result: probeResult,
				busy: _('Finding fastest...'),
				failure: _('Probe failed'),
				run: function() {
					probeBtn.disabled = true;
					return (missing.length ? probeCountryServers(missing, function(done, total) {
						probeResult.busy(_('Finding fastest (%d/%d)...').format(done, total));
					}) : Promise.resolve(true)).then(function(completed) {
						probeBtn.disabled = false;
						if (!completed || activeCountry !== country)
							return;
						var ranked = testable.map(function(srv) {
							var rec = rttByHost[srv.host];
							var ms = rec && rec.ok === '1' && rec.rtt ? Number(rec.rtt) : NaN;
							return isNaN(ms) ? null : { srv: srv, rtt: ms };
						}).filter(Boolean).sort(function(a, b) {
							return a.rtt - b.rtt;
						});
						if (!ranked.length)
							throw new Error(_('No reachable servers in this country.'));
						var best = ranked[0];
						var backups = ranked.slice(1, 4).map(function(item) { return item.srv.host; });
						selectServerRecord(best.srv);
						if (onApplyFastest)
							onApplyFastest(best.srv.host, backups);
						if (backups.length)
							probeResult.ok(_('Selected %s (%d ms) with %d backups. Save to apply.')
								.format(best.srv.city, best.rtt, backups.length));
						else
							probeResult.ok(_('Selected %s (%d ms). Save to apply.')
								.format(best.srv.city, best.rtt));
					}, function(err) {
						probeBtn.disabled = false;
						throw err;
					});
				}
			});
		});

		cityPanel.style.display = mode === 'custom' ? 'none' : '';
		cityPanel.replaceChildren(
			E('div', { 'class': 'ikev2-city-panel-head' }, [
				E('span', { 'class': 'ikev2-city-panel-title' }, [
					renderFlag(country.code),
					E('span', {}, [ country.name ]),
					E('span', { 'class': 'ikev2-server-count' }, [
						country.servers.length === 1 ? _('1 server') :
							_('%d servers').format(country.servers.length)
					])
				]),
				E('span', { 'class': 'ikev2-city-panel-actions' }, [
					probeResult.node,
					probeBtn,
					useFastestBtn
				])
			]),
			E('div', { 'class': 'ikev2-city-grid' }, cityItems)
		);
	}

	function selectCountry(country) {
		if (!country)
			return;
		if (selectedCode && countryButtons[selectedCode]) {
			countryButtons[selectedCode].classList.remove('selected');
			countryButtons[selectedCode].setAttribute('aria-pressed', 'false');
		}
		selectedCode = country.code;
		countryButtons[selectedCode].classList.add('selected');
		countryButtons[selectedCode].setAttribute('aria-pressed', 'true');
		var existing = WINDSCRIBE_BY_HOST[selectedHost.toLowerCase()];
		if (!existing || existing.code !== country.code) {
			matched = country.servers[0];
			selectedHost = matched.host;
			selectedRemoteId = matched.host;
		}
		else {
			matched = existing;
		}
		isLegacy = false;
		renderCityPanel(country);
		renderFavorites();
		updateSummary();
	}

	function updateFilter() {
		var query = (searchInput.value || '').trim().toLowerCase();
		clearBtn.style.display = query ? '' : 'none';
		var visibleCountries = 0;
		var visibleServers = 0;
		countryItems.forEach(function(item) {
			var show = !query || item.country.search.indexOf(query) >= 0;
			item.button.style.display = show ? '' : 'none';
			if (show) {
				visibleCountries++;
				visibleServers += item.country.servers.length;
			}
		});
		emptyState.style.display = visibleCountries ? 'none' : '';
		countLabel.textContent = query ?
			_('%d matching').format(visibleCountries) :
			_('%d countries, %d servers').format(WINDSCRIBE_LIST.length, visibleServers);
	}

	WINDSCRIBE_LIST.forEach(function(country) {
		var isSelected = country.code === selectedCode;
		var btn = E('button', {
			'type': 'button',
			'class': 'ikev2-country-btn' + (isSelected ? ' selected' : ''),
			'data-country': country.code,
			'aria-pressed': isSelected ? 'true' : 'false',
			'title': country.name + ' (' + country.servers.length + ')'
		}, [
			renderFlag(country.code),
			E('span', { 'class': 'ikev2-country-name' }, [ country.name ]),
			E('span', { 'class': 'ikev2-country-count' }, [ String(country.servers.length) ])
		]);
		btn.addEventListener('click', function() { selectCountry(country); });
		countryButtons[country.code] = btn;
		countryItems.push({ country: country, button: btn });
		countryGrid.appendChild(btn);
	});
	countryGrid.appendChild(emptyState);

	searchInput.addEventListener('input', updateFilter);
	clearBtn.addEventListener('click', function() {
		searchInput.value = '';
		updateFilter();
		searchInput.focus();
	});

	updateFilter();
	renderCityPanel(selectedCode ? findCountry(selectedCode) : null);
	renderFavorites();
	updateSummary();

	return {
		input: searchInput,
		customAddressInput: customAddr,
		customIdentityInput: customId,
		modeCustomButton: modeCustom,
		modeWindscribeButton: modeWindscribe,
		node: E('div', { 'class': 'ikev2-server-picker' }, [
			toolbar,
			summary,
			favoritesRow,
			searchRow,
			countryGrid,
			cityPanel,
			customPanel
		]),
		address: function() {
			return mode === 'custom' ? customAddr.value.trim() : selectedHost;
		},
		remoteId: function() {
			if (mode === 'custom')
				return customId.value.trim() || customAddr.value.trim();
			return selectedRemoteId || selectedHost;
		},
		selectCountry: function(code) { selectCountry(findCountry(code)); }
	};
}

return view.extend({
	load: function() {
		return L.resolveDefault(fs.stat('/usr/sbin/swanmon'), null).then(function(ready) {
			if (!ready)
				return { ready: false };
			return Promise.all([
				fs.exec(helper, [ 'client-get' ]),
				L.resolveDefault(fs.exec('/usr/sbin/swanmon', [ 'list-sas' ]), { stdout: '' }),
				fs.exec(helper, [ 'advanced-mode', 'outbound' ]),
				fs.exec(helper, [ 'advanced-read', 'outbound' ]),
				L.resolveDefault(fs.exec(systemHelper, [ 'dns-get' ]), { stdout: '' }),
				L.resolveDefault(fs.exec(systemHelper, [ 'dns-segments-get' ]), { stdout: '' })
			]).then(function(d) { d.ready = true; return d; });
		});
	},

	render: function(data) {
		if (!data.ready)
			return E([ common.styles(), common.gate(_('Outbound IKEv2 Tunnel'),
				_('The router uses this IPv4 IKEv2 tunnel for domains and devices selected on the Policy Routing page.')) ]);
		var value = common.parseKeyValues(data[0].stdout);
		var dnsValue = common.parseKeyValues((data[4] && data[4].stdout) || '');
		var dnsSegments = parseDnsSegments((data[5] && data[5].stdout) || '');
		var customMode = (data[2].stdout || '').trim() === '1';
		var outbound = findOutbound(common.parseSwanmon(data[1]));
		var child = installedOutboundChild(outbound);
		var statusPill = common.pill('', 'neutral');
		var rawModePill = common.pill('', 'neutral');

		function liveCard(label, extraClass) {
			var valueNode = E('div', { 'class': 'ikev2-card-value' });
			var detailNode = E('div', { 'class': 'ikev2-card-detail' });
			return {
				node: E('div', { 'class': 'ikev2-tunnel-stat ' + (extraClass || '') }, [
					E('div', { 'class': 'ikev2-tunnel-stat-label' }, [ label ]),
					valueNode,
					detailNode
				]),
				value: valueNode,
				detail: detailNode
			};
		}

		var gatewayFlag = E('div', { 'class': 'ikev2-gateway-flag', 'style': 'display:none' });
		var lastGatewayKey = '';
		var gatewayCard = liveCard(_('Remote gateway'));
		gatewayCard.node.insertBefore(gatewayFlag, gatewayCard.value);
		var exitCard = liveCard(_('Exit IP'));
		var virtualCard = liveCard(_('Virtual IPv4'));
		var trafficCard = liveCard(_('Current session'));
		var cipherDetail = E('div', { 'class': 'ikev2-card-detail' });
		var accumulatedTrafficCard = liveCard(_('Total tunnel traffic'));
		var tunnelDnsWarnPill = common.pill('', 'warn');
		tunnelDnsWarnPill.style.display = 'none';
		var tunnelDnsLivePath = E('code', { 'data-role': 'tunnel-dns-path' }, [ '-' ]);
		var tunnelDnsPeerBootstrap = E('code', { 'data-role': 'tunnel-dns-peer' }, [ '-' ]);

		function updateConnectionView() {
			var stalled = Boolean(child && value.health === 'degraded');
			common.setPill(statusPill,
				stalled ? _('Stalled') : (child ? _('Connected') : _('Disconnected')),
				stalled ? 'warn' : (child ? 'good' : 'bad'));
			common.setPill(rawModePill,
				customMode ? _('Override active') : _('Generated'),
				customMode ? 'warn' : 'good');
			var liveId = outbound ? (outbound['remote-id'] || '') : (value.remote_id || '');
			var liveHost = outbound ? (outbound['remote-host'] || '') : (value.remote_address || '');
			var liveServer = outbound ?
				(lookupWindscribeServer(liveId) || lookupWindscribeServer(liveHost)) :
				lookupWindscribeServer(value.remote_address || value.remote_id);
			var gatewayKey = liveServer ? liveServer.host : '';
			if (gatewayKey !== lastGatewayKey) {
				lastGatewayKey = gatewayKey;
				if (liveServer) {
					gatewayFlag.style.display = '';
					gatewayFlag.replaceChildren(
						renderFlag(liveServer.code),
						E('span', {}, [ liveServer.country + ', ' + liveServer.city ])
					);
				}
				else {
					gatewayFlag.style.display = 'none';
					gatewayFlag.replaceChildren();
				}
			}
			gatewayCard.value.textContent = outbound ? outbound['remote-host'] :
				(value.remote_address || '-');
			gatewayCard.detail.textContent = liveId;
			exitCard.value.textContent = child && value.exit_ip ? value.exit_ip : '-';
			exitCard.detail.textContent = child ?
				(stalled ? _('%d failed health probes').format(Number(value.probe_failures || 0)) :
					(value.exit_loc ? _('Country: %s').format(value.exit_loc) : _('Waiting for probe'))) :
				'';
			virtualCard.value.textContent = outbound && (outbound['local-vips'] || [])[0] || '-';
			virtualCard.detail.textContent = child ?
				_('Connected for %s').format(common.formatDuration(outbound.established)) : '';
			var down = child ? Number(child['bytes-in'] || 0) : 0;
			var up = child ? Number(child['bytes-out'] || 0) : 0;
			trafficCard.value.textContent = common.formatBytes(down + up);
			trafficCard.detail.textContent = child ?
				_('Down %s, up %s').format(common.formatBytes(down), common.formatBytes(up)) +
					', ' + _('Counter age: %s').format(common.formatDuration(child['install-time'])) :
				_('No active traffic SA');
			var cipherParts = [];
			if (child && child['encr-alg'])
				cipherParts.push('ESP ' + child['encr-alg'] + (child['encr-keysize'] ? '-' + child['encr-keysize'] : ''));
			else if (outbound && outbound['encr-alg'])
				cipherParts.push('IKE ' + outbound['encr-alg'] + (outbound['encr-keysize'] ? '-' + outbound['encr-keysize'] : ''));
			if (outbound && (outbound['nat-any'] === 'yes' || String(outbound['remote-port']) === '4500'))
				cipherParts.push('NAT-T');
			cipherDetail.textContent = cipherParts.join(', ');
			var interfacePresent = value.interface_present === '1';
			var totalDown = Number(value.interface_bytes_in || 0);
			var totalUp = Number(value.interface_bytes_out || 0);
			accumulatedTrafficCard.value.textContent = interfacePresent ?
				common.formatBytes(totalDown + totalUp) : '-';
			accumulatedTrafficCard.detail.textContent = interfacePresent ?
				_('Down %s, up %s').format(common.formatBytes(totalDown), common.formatBytes(totalUp)) +
					', ' + _('since ipsec-out was created') :
				_('ipsec-out is unavailable');
			var dnsFailures = Number(value.tunnel_dns_failures || 0);
			if (dnsFailures > 0) {
				tunnelDnsWarnPill.style.display = '';
				common.setPill(tunnelDnsWarnPill, _('%d probe failures').format(dnsFailures), 'warn');
			}
			else {
				tunnelDnsWarnPill.style.display = 'none';
			}
			var tdnsMode = value.tunnel_dns_mode || '';
			var tdnsEff = value.tunnel_dns_effective || value.tunnel_dns_active || '-';
			if (tdnsMode === 'standard')
				tunnelDnsLivePath.textContent = _('Standard') + ': ' + tdnsEff;
			else if (tdnsMode === 'fakeip')
				tunnelDnsLivePath.textContent = _('Reliable (all DNS)') + ': ' + tdnsEff;
			else if (tdnsMode === 'fakeip-selected')
				tunnelDnsLivePath.textContent = _('Reliable (selected)') + ': ' + tdnsEff;
			else
				tunnelDnsLivePath.textContent = _('Router DNS (tunnel DNS off)');
			var peerBoot = value.tunnel_dns_peer_bootstrap || '';
			tunnelDnsPeerBootstrap.textContent = (peerBoot && peerBoot !== 'none') ?
				peerBoot + ' (WAN)' : _('None (IP gateway)');
		}

		function refreshClientState() {
			return Promise.all([
				L.resolveDefault(fs.exec(helper, [ 'client-get' ]), { stdout: '' }),
				L.resolveDefault(fs.exec('/usr/sbin/swanmon', [ 'list-sas' ]), { stdout: '' })
			]).then(function(results) {
				value = common.parseKeyValues(results[0].stdout || '');
				outbound = findOutbound(common.parseSwanmon(results[1]));
				child = installedOutboundChild(outbound);
				updateConnectionView();
			});
		}
		updateConnectionView();
		poll.add(function() {
			if (document.hidden)
				return Promise.resolve();
			return refreshClientState();
		}, 5);
		var enabled = input('checkbox', value.enabled);
		var backupServers = input('text', value.backup_servers || '', {
			'placeholder': 'nl.windscribe.com de.windscribe.com',
			'autocomplete': 'off'
		});
		var serverPicker = buildServerPicker(value.remote_address, value.remote_id,
			value.favorite_servers, function(nextFavorites) {
				L.resolveDefault(fs.exec(helper, [
					'client-favorites', nextFavorites.length ? nextFavorites.join(',') : 'none'
				]), null);
			}, function(primary, backups) {
				backupServers.value = backups.join(' ');
			});
		var username = input('text', value.username, { 'autocomplete': 'off' });
		var authMethodSelect = E('select', { 'class': 'cbi-input-select' }, [
			E('option', { 'value': 'eap-mschapv2', 'selected': (value.auth_method || 'eap-mschapv2') === 'eap-mschapv2' ? '' : null }, [ 'EAP-MSCHAPv2' ]),
			E('option', { 'value': 'pubkey', 'selected': value.auth_method === 'pubkey' ? '' : null }, [ _('Certificate (X.509)') ]),
			E('option', { 'value': 'eap-tls', 'selected': value.auth_method === 'eap-tls' ? '' : null }, [ 'EAP-TLS' ])
		]);
		var clientCert = input('text', value.client_cert || '', {
			'placeholder': '/etc/ikev2-manager/client.pem'
		});
		var clientKey = input('text', value.client_key || '', {
			'placeholder': '/etc/ikev2-manager/client.key'
		});
		var serverCa = input('text', value.server_ca || '', {
			'placeholder': '/etc/ikev2-manager/ca.pem'
		});
		var autoRecover = input('checkbox', value.auto_recover || '0');
		function materialPicker(field, kind) {
			var chosen = E('input', {
				'type': 'file',
				'accept': '.pem,.crt,.cer,.key',
				'style': 'display:none'
			});
			var browse = E('button', {
				'class': 'cbi-button cbi-button-action',
				'type': 'button'
			}, [ _('Browse…') ]);
			var result = common.inlineResult();
			browse.addEventListener('click', function() { chosen.click(); });
			chosen.addEventListener('change', function() {
				var file = chosen.files && chosen.files[0];
				chosen.value = '';
				if (!file)
					return;
				if (!file.size || file.size > 65536) {
					result.err(_('Choose a PEM file no larger than 64 KiB.'));
					return;
				}
				common.setBusy(browse, true, _('Uploading...'));
				return new Promise(function(resolve, reject) {
					var reader = new FileReader();
					reader.onload = function() { resolve(reader.result); };
					reader.onerror = function() { reject(reader.error || new Error(_('Unable to read the selected file.'))); };
					reader.readAsText(file);
				}).then(function(content) {
					var token = common.inputToken();
					return fs.write('/var/run/ikev2-manager-material-' + token + '.in', content, 384)
						.then(function() {
							return common.execChecked(helper, [ 'client-material-import', kind, token ],
								_('Unable to upload the PEM file.'));
						});
				}).then(function(response) {
					var path = common.parseKeyValues(response.stdout || '').path;
					if (!path)
						throw new Error(_('The router did not return the uploaded file path.'));
					field.value = path;
					result.ok(_('File stored on the router. Save the connection settings to use it.'));
				}).catch(function(error) {
					result.err(error.message || _('Unable to upload the PEM file.'));
				}).then(function() {
					common.setBusy(browse, false);
				});
			});
			return E('div', { 'class': 'ikev2-file-picker' }, [
				field, browse, chosen, result.node
			]);
		}
		var clientCertPicker = materialPicker(clientCert, 'cert');
		var clientKeyPicker = materialPicker(clientKey, 'key');
		var serverCaPicker = materialPicker(serverCa, 'ca');
		var password = input('password', '', {
			'placeholder': _('Leave blank to keep the current password'),
			'autocomplete': 'new-password'
		});
		var serverField = connectionField('server', _('Server location'), serverPicker.input,
			'', serverPicker.node);
		serverField.classList.add('ikev2-connection-field-wide');
		var authField = connectionField('authentication', _('Authentication method'), authMethodSelect);
		authField.classList.add('ikev2-connection-field-wide');
		var usernameField = connectionField('username', _('EAP username'), username);
		var passwordField = connectionField('password', _('New EAP password'), password);
		var certField = connectionField('certificate', _('Client certificate path'), clientCert,
			'', clientCertPicker);
		var keyField = connectionField('key', _('Client private key path'), clientKey,
			'', clientKeyPicker);
		function updateAuthFields() {
			var method = authMethodSelect.value;
			var isEapMschap = method === 'eap-mschapv2';
			usernameField.style.display = method === 'pubkey' ? 'none' : '';
			passwordField.style.display = isEapMschap ? '' : 'none';
			certField.style.display = isEapMschap ? 'none' : '';
			keyField.style.display = isEapMschap ? 'none' : '';
		}
		authMethodSelect.addEventListener('change', updateAuthFields);
		updateAuthFields();
		var dpd = common.choiceWithCustom(value.dpd, [
			{ value: '30', label: '30 ' + _('seconds') + ' — ' + _('recommended') },
			{ value: '60', label: '60 ' + _('seconds') },
			{ value: '120', label: '120 ' + _('seconds') }
		], { type: 'number', attrs: { 'min': '10', 'max': '300' } });
		var mtu = common.choiceWithCustom(value.mtu, [
			{ value: '1400', label: '1400 — ' + _('recommended') },
			{ value: '1360', label: '1360 — ' + _('constrained networks') },
			{ value: '1280', label: '1280 — ' + _('minimum') },
			{ value: '1500', label: '1500 — ' + _('no reduction') }
		], { type: 'number', attrs: { 'min': '1280', 'max': '1500' } });
		var reconnectCooldown = common.choiceWithCustom(value.reconnect_cooldown || '15', [
			{ value: '15', label: '15 ' + _('seconds') + ' — ' + _('recommended') },
			{ value: '30', label: '30 ' + _('seconds') },
			{ value: '60', label: '60 ' + _('seconds') }
		], { type: 'number', attrs: { 'min': '15', 'max': '300' } });
		var save = E('button', { 'class': 'cbi-button cbi-button-apply' }, [
			_('Save and connect')
		]);
		var saveOnly = E('button', { 'class': 'cbi-button' }, [
			_('Save')
		]);
		var reconnect = E('button', { 'class': 'cbi-button cbi-button-neutral' }, [
			_('Reconnect')
		]);
		var TUNNEL_DNS_PROVIDERS = [
			{
				id: 'cloudflare',
				label: 'Cloudflare',
				desc: _('Fast privacy-first DNS'),
				doh: 'https://cloudflare-dns.com/dns-query',
				bootstrap: '1.1.1.1:53 1.0.0.1:53',
				svg: '<path fill="#f38020" d="M16.9 16.5H6.6a3.1 3.1 0 0 1-.4-6.2A4.4 4.4 0 0 1 14.6 9a2.8 2.8 0 0 1 2.3 1.4 2.9 2.9 0 0 1 0 6.1Z"/><path fill="#fbad41" d="M17.3 16.5h2.2a2.2 2.2 0 0 0 .1-4.4 2.9 2.9 0 0 0-2.7-1.7 3 3 0 0 1 .4 6.1Z"/>'
			},
			{
				id: 'google',
				label: 'Google',
				desc: _('Global public DNS'),
				doh: 'https://dns.google/dns-query',
				bootstrap: '8.8.8.8:53 8.8.4.4:53',
				svg: '<path fill="#ea4335" d="M12 6.8c1.5 0 2.8.5 3.8 1.4l2.4-2.4A9 9 0 0 0 3.9 8.1l2.8 2.2C7.4 8.2 9.5 6.8 12 6.8Z"/><path fill="#4285f4" d="M20.8 12.2c0-.6-.1-1.3-.2-1.8H12v3.4h4.9a4.2 4.2 0 0 1-1.8 2.7l2.8 2.2c1.7-1.6 2.9-3.9 2.9-6.5Z"/><path fill="#fbbc05" d="M6.7 13.7a5.4 5.4 0 0 1 0-3.4L3.9 8.1a9 9 0 0 0 0 7.8l2.8-2.2Z"/><path fill="#34a853" d="M12 21c2.4 0 4.5-.8 6-2.2l-2.8-2.2c-.8.5-1.9.9-3.2.9-2.5 0-4.6-1.7-5.3-3.9l-2.8 2.2A9 9 0 0 0 12 21Z"/>'
			},
			{
				id: 'quad9',
				label: 'Quad9',
				desc: _('Threat-blocking DNS'),
				doh: 'https://dns.quad9.net/dns-query',
				bootstrap: '9.9.9.9:53 149.112.112.112:53',
				svg: '<path fill="#2563eb" d="M12 2.5 4.5 5.4v5.8c0 4.8 3.2 9 7.5 10.3 4.3-1.3 7.5-5.5 7.5-10.3V5.4L12 2.5Z"/><circle cx="12" cy="9.9" r="2.6" fill="none" stroke="#ffffff" stroke-width="2"/><path d="M14.6 9.9v2.3a3 3 0 0 1-3 3h-1.4" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round"/>'
			},
			{
				id: 'opendns',
				label: 'OpenDNS',
				desc: _('Cisco home DNS'),
				doh: 'https://doh.opendns.com/dns-query',
				bootstrap: '208.67.222.222:53 208.67.220.220:53',
				svg: '<circle cx="12" cy="12" r="8" fill="none" stroke="#0284c7" stroke-width="2.4"/><path d="M12 6.8a5.2 5.2 0 1 1-4.5 7.8" fill="none" stroke="#38bdf8" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="12" r="2.2" fill="#0ea5e9"/>'
			}
		];
		function findTunnelDnsProvider(id) {
			for (var i = 0; i < TUNNEL_DNS_PROVIDERS.length; i++)
				if (TUNNEL_DNS_PROVIDERS[i].id === id)
					return TUNNEL_DNS_PROVIDERS[i];
			return TUNNEL_DNS_PROVIDERS[0];
		}
		var selectedTunnelDns = findTunnelDnsProvider(value.tunnel_dns_provider);
		var tunnelDnsUpstreamCode = E('code', {}, [ selectedTunnelDns.doh ]);
		var tunnelDnsBootstrapCode = E('code', {}, [ selectedTunnelDns.bootstrap.replace(/\s+/g, '  ') ]);
		var tunnelDnsButtons = {};
		function selectTunnelDnsProvider(id, moveFocus) {
			selectedTunnelDns = findTunnelDnsProvider(id);
			TUNNEL_DNS_PROVIDERS.forEach(function(item) {
				var active = item.id === selectedTunnelDns.id;
				var btn = tunnelDnsButtons[item.id];
				if (btn) {
					btn.classList.toggle('selected', active);
					btn.setAttribute('aria-checked', active ? 'true' : 'false');
					btn.setAttribute('tabindex', active ? '0' : '-1');
					if (active && moveFocus)
						btn.focus();
				}
			});
			tunnelDnsUpstreamCode.textContent = selectedTunnelDns.doh;
			tunnelDnsBootstrapCode.textContent = selectedTunnelDns.bootstrap.replace(/\s+/g, '  ');
		}
		var tunnelDnsGrid = E('div', {
			'class': 'ikev2-dns-provider-grid',
			'role': 'radiogroup',
			'aria-label': _('Tunnel DNS provider')
		}, TUNNEL_DNS_PROVIDERS.map(function(item, idx) {
			var active = item.id === selectedTunnelDns.id;
			var btn = E('button', {
				'type': 'button',
				'class': 'ikev2-dns-provider-btn' + (active ? ' selected' : ''),
				'role': 'radio',
				'aria-checked': active ? 'true' : 'false',
				'tabindex': active ? '0' : '-1',
				'data-provider': item.id,
				'title': item.desc
			}, [
				E('span', { 'class': 'ikev2-dns-logo', 'aria-hidden': 'true' }, [
					E('<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + item.svg + '</svg>')
				]),
				E('span', { 'class': 'ikev2-dns-provider-name' }, [ item.label ])
			]);
			btn.addEventListener('click', function() { selectTunnelDnsProvider(item.id, false); });
			btn.addEventListener('keydown', function(ev) {
				var step = 0;
				if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') step = 1;
				else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') step = -1;
				if (!step) return;
				if (ev.preventDefault) ev.preventDefault();
				var next = (idx + step + TUNNEL_DNS_PROVIDERS.length) % TUNNEL_DNS_PROVIDERS.length;
				selectTunnelDnsProvider(TUNNEL_DNS_PROVIDERS[next].id, true);
			});
			tunnelDnsButtons[item.id] = btn;
			return btn;
		}));
		var tunnelDnsUpstream = {
			node: tunnelDnsUpstreamCode,
			values: function() { return [ selectedTunnelDns.doh ]; }
		};
		var tunnelDnsBootstrap = {
			node: tunnelDnsBootstrapCode,
			values: function() { return selectedTunnelDns.bootstrap.split(/\s+/).filter(Boolean); }
		};
		var connectResult = common.inlineResult();
		var rawResult = common.inlineResult();
		var rawToggle = E('button', { 'class': 'cbi-button' }, [ _('Edit raw config') ]);
		var rawText = E('textarea', { 'class': 'ikev2-domain-editor' }, [
			data[3].stdout || ''
		]);
		var rawSave = E('button', { 'class': 'cbi-button cbi-button-action' }, [
			_('Save custom config')
		]);
		var rawReset = E('button', { 'class': 'cbi-button cbi-button-reset' }, [
			_('Reset to generated')
		]);
		var rawPanel = E('div', {
			'style': 'display:none;margin-top:16px'
		}, [
			E('div', { 'class': 'ikev2-note warn' }, [
				_('Custom mode replaces the generated outbound connection. Credentials remain managed separately by the EAP fields above.')
			]),
			rawText,
			E('div', { 'class': 'ikev2-actions end', 'style': 'margin-top:12px' }, [
				rawResult.node,
				rawReset,
				rawSave
			])
		]);

		rawToggle.addEventListener('click', function() {
			rawPanel.style.display = rawPanel.style.display === 'none' ? '' : 'none';
		});

		rawSave.addEventListener('click', function() {
			return writeProfileInput(rawText.value).then(function(token) {
				return runManagerJob(rawSave, rawResult,
					[ 'advanced-start', 'outbound', token ],
					_('Validating and reconnecting...'), _('Loaded'),
					_('Custom configuration was rejected'), 120000, function(st) {
						if (st && st.state !== 'timeout') {
							customMode = true;
							return refreshClientState();
						}
					});
			}).catch(function(error) {
				rawResult.err(error.message || error);
				});
		});

		rawReset.addEventListener('click', function() {
			return runManagerJob(rawReset, rawResult,
				[ 'advanced-reset-start', 'outbound' ],
				_('Restoring and reconnecting...'), _('Restored'), _('Reset failed'), 120000,
				function(st) {
					if (st && st.state !== 'timeout') {
						customMode = false;
						return refreshClientState();
					}
				});
		});

		function writeClientInput(mode) {
			var tunnelUpstream = tunnelDnsUpstream.values();
			var tunnelBootstrap = tunnelDnsBootstrap.values();
			if (!tunnelUpstream.length || !tunnelUpstream.every(function(endpoint) {
				return validDnsEndpoint('doh', endpoint);
			}))
				return Promise.reject(new Error(_('Tunnel DNS requires valid HTTPS endpoints.')));
			if (!tunnelBootstrap.length || !tunnelBootstrap.every(function(endpoint) {
				return validBootstrapEndpoint(endpoint) && /:53$/.test(endpoint);
			}))
				return Promise.reject(new Error(_('Tunnel DNS bootstrap requires IPv4 addresses on port 53.')));
			var selectedAddress = serverPicker.address();
			var selectedRemoteId = serverPicker.remoteId();
			if (enabled.checked && !selectedAddress)
				return Promise.reject(new Error(_('Select a server location or enter a custom server address first.')));
			var token = common.inputToken();
			var payload = [
				mode,
				enabled.checked ? '1' : '0',
				selectedAddress,
				selectedRemoteId,
				username.value.trim(),
				dpd.value(),
				mtu.value(),
				password.value,
				reconnectCooldown.value(),
				selectedTunnelDns.id,
				tunnelUpstream.join(' '),
				tunnelBootstrap.join(' '),
				authMethodSelect.value,
				clientCert.value.trim(),
				clientKey.value.trim(),
				serverCa.value.trim(),
				backupServers.value.trim(),
				autoRecover.checked ? '1' : '0'
			].join('\n') + '\n';
			return fs.write('/var/run/ikev2-manager-client-' + token + '.in', payload, 384 /* 0600 */)
				.then(function() { return token; });
		}

		function runClientInputJob(button, mode, busy, success, failure, timeout) {
				return writeClientInput(mode).then(function(token) {
					return runManagerJob(button, connectResult, [ 'client-input', token ],
					busy, success, failure, timeout, refreshClientState);
			}).catch(function(error) {
				connectResult.err(error.message || error);
			});
		}

		saveOnly.addEventListener('click', function() {
			return runClientInputJob(saveOnly, 'save',
				_('Saving...'), _('Saved'), _('Save failed'), 120000);
		});

		save.addEventListener('click', function() {
			return runClientInputJob(save, 'set',
				enabled.checked ? _('Saving and connecting...') : _('Saving and stopping...'),
				enabled.checked ? _('Saved and connected') : _('Saved and disabled'),
				_('Apply failed'), 150000);
		});

		// Reconnect the existing tunnel without changing saved settings.
		reconnect.addEventListener('click', function() {
			return runManagerJob(reconnect, connectResult, [ 'reconnect-client' ],
				_('Reconnecting...'), _('Reconnected'), _('Reconnect failed'), 90000,
				refreshClientState);
		});

		var dnsManaged = E('select', { 'class': 'cbi-input-select' }, [
			E('option', {
				'value': '0',
				'selected': dnsValue.managed !== '1' ? '' : null
			}, [ _('Keep existing router DNS') ]),
			E('option', {
				'value': '1',
				'selected': dnsValue.managed === '1' ? '' : null
			}, [ _('Manage DNS upstream') ])
		]);
		var initialProtocol = dnsValue.protocol || dnsValue.current_protocol || 'doh';
		if (!dnsProtocols.some(function(item) { return item.id === initialProtocol; }))
			initialProtocol = 'doh';
		var initialMode = dnsValue.upstream_mode || dnsValue.current_upstream_mode ||
			'load_balance';
		var dnsUpstreamMode = E('select', { 'class': 'cbi-input-select' }, [
			E('option', {
				'value': 'load_balance',
				'selected': initialMode === 'load_balance' ? '' : null
			}, [ _('Load balance') ]),
			E('option', {
				'value': 'parallel',
				'selected': initialMode === 'parallel' ? '' : null
			}, [ _('First response') ]),
			E('option', {
				'value': 'fastest_addr',
				'selected': initialMode === 'fastest_addr' ? '' : null
			}, [ _('Fastest address') ])
		]);
		var endpointPlaceholder = 'https://dns.example/dns-query';
		var dnsUpstream = dnsEndpointEditor(
			configuredDnsValue(dnsValue, 'upstream', 'current_upstream', ''),
			endpointPlaceholder, _('Add DNS server'), _('No DNS servers added'),
			{ choosable: true });
		var dnsBootstrap = dnsEndpointEditor(
			configuredDnsValue(dnsValue, 'bootstrap', 'current_bootstrap',
				'1.1.1.1:53 1.0.0.1:53'),
			'1.1.1.1:53', _('Add bootstrap server'), _('No bootstrap servers added'),
			{ bootstrap: true, choosable: true,
				protocols: [ 'plain', 'doh', 'dot', 'doq' ] });
		var dnsFallback = dnsEndpointEditor(
			configuredDnsValue(dnsValue, 'fallback', 'current_fallback', ''),
			endpointPlaceholder, _('Add fallback server'), _('No fallback servers added'),
			{ choosable: true });
		var dnsWanFallback = input('checkbox', '1');
		dnsWanFallback.checked = dnsValue.wan_fallback === '1';
		// Ordinary names normally resolve over WAN. Sending them through the
		// tunnel-bound resolver removes that exposure but leaves no fallback,
		// because sing-box does not fail over between DNS servers, so it is its
		// own control with its own confirmation rather than part of Apply DNS.
		var tunnelResolve = input('checkbox', '1');
		tunnelResolve.checked = dnsValue.tunnel_resolve === '1';
		var tunnelDnsResult = common.inlineResult();
		var tunnelDnsApply = E('button', {
			'class': 'cbi-button cbi-button-action',
			'type': 'button'
		}, [ _('Apply tunnel DNS') ]);
		// While the tunnel resolves everything, client queries never reach the
		// router resolver below. Saying so there keeps the next reader from
		// tuning a group that is not in the path.
		var routerDnsBypassNote = E('p', { 'class': 'ikev2-panel-note' }, [
			_('Client queries currently resolve through the tunnel and do not use this resolver. VPN server bootstrap names and Iran-direct names still resolve over WAN, and destination segments keep working independently.')
		]);
		routerDnsBypassNote.style.display = dnsValue.tunnel_resolve === '1' ? '' : 'none';
		var dnsResult = common.inlineResult();
		var dnsStatus = common.pill('', 'neutral');
		var dnsSave = E('button', {
			'class': 'cbi-button cbi-button-action',
			'type': 'button'
		}, [ _('Apply DNS') ]);
		var dnsRows = E('div', { 'class': 'ikev2-form-grid' }, [
			common.fieldLabel(_('Query strategy')),
			dnsUpstreamMode,
			common.fieldLabel(_('Primary DNS servers')),
			dnsUpstream.node,
			common.fieldLabel(_('Bootstrap DNS')),
			dnsBootstrap.node,
			common.fieldLabel(_('Fallback DNS servers')),
			dnsFallback.node,
			common.fieldLabel(_('WAN provider resolvers'),
				_('Adds the resolvers published by the WAN provider to the fallback group above. They are not a further tier: the group is used as a whole once the primary group fails, and the provider entries are selected on equal terms with the ones you configured.')),
			common.toggleRow(dnsWanFallback, _('Use WAN-provided DNS'),
				_('These queries are unencrypted and visible to the provider. They are never used for tunnel-routed destinations.'))
		]);
		var dnsManagedRows = E('div', { 'class': 'ikev2-dns-managed' }, [ dnsRows ]);
		var segmentStatus = common.pill('', 'neutral');
		// Segments are their own section rather than a disclosure inside the
		// router resolver: they resolve independently of it, and stay in the path
		// even when every other name is sent through the tunnel. Each configured
		// segment is its own block so the page opens on what exists instead of on
		// an empty creation form.
		var segmentList = E('div', { 'class': 'ikev2-segment-list' });
		var segmentAdd = E('button', {
			'class': 'cbi-button cbi-button-action ikev2-wide-button', 'type': 'button'
		}, [ _('Add DNS segment') ]);
		var segmentRows = E('div', {}, [ segmentList, segmentAdd ]);
		var segmentSeq = 0;

		// One block per segment. Everything a block needs - fields,
		// validation, result line, Save and Delete - lives in this closure, so
		// blocks never share state and a draft block is just a block without a
		// stored counterpart.
		function segmentBlock(item) {
			var seq = ++segmentSeq;
			var id = item ? item.id :
				common.inputToken().replace(/-/g, '').slice(0, 16);
			var name = input('text', item ? item.name : '', { 'placeholder': 'national' });
			var enabled = input('checkbox', '1');
			var httpsCompat = input('checkbox', '1');
			var domains = input('text', item ? item.domains : '',
				{ 'placeholder': 'ru su xn--p1ai' });
			var mode = E('select', { 'class': 'cbi-input-select' }, [
				E('option', { 'value': 'load_balance' }, [ _('Load balance') ]),
				E('option', { 'value': 'parallel' }, [ _('First response') ]),
				E('option', { 'value': 'fastest_addr' }, [ _('Fastest address') ])
			]);
			enabled.checked = !item || item.enabled === '1';
			httpsCompat.checked = !item || item.https_compat !== '0';
			mode.value = item ? item.mode : 'load_balance';
			var upstream = dnsEndpointEditor(item ? item.upstream : '',
				'udp://77.88.8.8:53', _('Add DNS server'), _('No DNS servers added'),
				{ choosable: true });
			var bootstrap = dnsEndpointEditor(item ? item.bootstrap : '',
				'77.88.8.8:53', _('Add bootstrap server'), _('No bootstrap servers added'),
				{ bootstrap: true, choosable: true,
					protocols: [ 'plain', 'doh', 'dot', 'doq' ] });
			var fallback = dnsEndpointEditor(item ? item.fallback : '',
				'https://dns.cloudflare.com/dns-query', _('Add fallback server'),
				_('Inherit global DNS servers'), { choosable: true });
			// An empty fallback field is not "no fallback": it inherits the global
			// fallback group and then the global primary group. When the WAN fallback
			// is enabled that inheritance includes the provider's plaintext resolver,
			// so the inherited list is spelled out. A configured list needs no such
			// line - it would only repeat the fields directly above it, which read
			// as the global group leaking in whenever the two happen to coincide.
			var inherits = !item || item.inherits_fallback === '1';
			var effective = item ? (item.fallback_effective || '') : '';
			var fallbackEffective = !inherits ? '' :
				E('div', { 'class': 'cbi-value-description' }, [
					effective ?
						_('Inherited from the global groups: ') +
							effective.split(' ').join(', ') :
						_('No fallback is available for this segment.')
				]);
			// The stored protocol summarises the group rather than constraining
			// it, exactly as it already does for the router resolver: dnsproxy
			// parses each upstream by its own scheme.
			function segmentProtocol() {
				var first = upstream.values()[0] || '';
				var detected = dnsEndpointProtocol(first);
				return detected === 'unknown' ?
					(item ? item.protocol : 'udp') : detected;
			}
			var result = common.inlineResult();
			var save = E('button', {
				'class': 'cbi-button cbi-button-action', 'type': 'button'
			}, [ _('Save segment') ]);
			var remove = E('button', {
				'class': 'cbi-button cbi-button-remove', 'type': 'button'
			}, [ item ? _('Delete segment') : _('Discard segment') ]);


			function runSegment(action, button) {
				var payload = [ action, id, name.value.trim(),
					enabled.checked ? '1' : '0', domains.value.trim(),
					segmentProtocol(), mode.value, upstream.values().join(' '),
					bootstrap.values().join(' '), fallback.values().join(' '),
					httpsCompat.checked ? '1' : '0' ].join('\n') + '\n';
				var token = common.inputToken();
				return fs.write('/tmp/ikev2-manager-dns-segment-' + token + '.in', payload, 384)
					.then(function() {
						return common.runJob({
							button: button, result: result,
							busy: _('Applying DNS segment...'), success: _('DNS segment applied.'),
							failure: _('DNS segment failed.'),
							startPath: systemHelper,
							startArgs: [ 'dns-segment-input', token ],
							statusPath: systemHelper, statusArgs: [ 'action-status' ],
							timeout: 120000,
							onSuccess: function() { return refreshSegments(); }
						});
					});
			}

			save.addEventListener('click', function() {
				var upstreams = upstream.values();
				var bootstraps = bootstrap.values();
				var fallbacks = fallback.values();
				if (!/^[A-Za-z0-9_]+$/.test(name.value.trim())) {
					result.err(_('Segment name may contain only letters, digits and underscores.'));
					return;
				}
				if (!domains.value.trim() || !upstreams.length || !bootstraps.length) {
					result.err(_('Domains, upstreams and bootstrap servers are required.'));
					return;
				}
				if (!upstreams.every(validDnsEndpointAny)) {
					result.err(_('Invalid DNS upstream'));
					return;
				}
				if (!bootstraps.every(validBootstrapEndpoint)) {
					result.err(_('Bootstrap DNS must contain IPv4:port entries'));
					return;
				}
				if (!fallbacks.every(function(value) {
					return validDnsEndpoint(dnsEndpointProtocol(value), value);
				})) {
					result.err(_('Invalid fallback DNS endpoint'));
					return;
				}
				return runSegment('set', save);
			});
			// A draft has nothing stored yet, so removing it is a local discard
			// rather than a transaction against the router.
			remove.addEventListener('click', function() {
				if (!item) {
					node.remove();
					renderSegments();
					return;
				}
				if (!window.confirm(_('Delete this DNS segment?'))) return;
				return runSegment('delete', remove);
			});

			var title = item ? (item.name || item.id) : _('New segment');
			var node = E('div', { 'class': 'ikev2-segment-block' }, [
				E('div', { 'class': 'ikev2-segment-title' }, [
					E('strong', {}, [ title ]),
					common.pill(item && item.enabled !== '1' ? _('Disabled') : _('Enabled'),
						item && item.enabled !== '1' ? 'neutral' : 'good')
				]),
				E('div', { 'class': 'ikev2-form-grid' }, [
					common.fieldLabel(_('Name')), name,
					common.fieldLabel(_('Enabled')), common.switchLabel(enabled),
					common.fieldLabel(_('Browser compatibility'),
						_('Return an empty successful HTTPS DNS response for this segment so browsers safely fall back to A and AAAA. Applies in Reliable mode.')),
					common.switchLabel(httpsCompat),
					common.fieldLabel(_('Domain suffixes'), _('Space-separated, for example: ru su')), domains,
					common.fieldLabel(_('Query strategy')), mode,
					common.fieldLabel(_('Primary DNS servers')), upstream.node,
					common.fieldLabel(_('Bootstrap DNS')), bootstrap.node,
					common.fieldLabel(_('Fallback DNS servers'),
						_('Empty inherits the global resolver group, providing an independent recovery path.')),
					fallback.node,
					fallbackEffective
				]),
				E('div', { 'class': 'ikev2-actions bar' }, [ result.node, remove, save ])
			]);
			return node;
		}

		function renderSegments() {
			segmentList.replaceChildren();
			if (!dnsSegments.length)
				segmentList.appendChild(E('div', { 'class': 'ikev2-dns-empty' }, [
					_('No DNS segments configured.')
				]));
			dnsSegments.forEach(function(item) {
				segmentList.appendChild(segmentBlock(item));
			});
		}
		segmentAdd.addEventListener('click', function() {
			var empty = segmentList.querySelector('.ikev2-dns-empty');
			if (empty) empty.remove();
			segmentList.appendChild(segmentBlock(null));
		});

		function refreshSegments() {
			return common.execChecked(systemHelper, [ 'dns-segments-get' ],
				_('Could not refresh DNS segments')).then(function(response) {
				dnsSegments = parseDnsSegments(response.stdout || '');
				renderSegments();
			});
		}




		function syncDnsVisibility() {
			var managed = dnsManaged.value === '1';
			dnsManagedRows.style.display = managed ? '' : 'none';
			// Segment workers only run under managed DNS, so the editor follows it.
			segmentRows.style.display = managed ? '' : 'none';
			common.setPill(segmentStatus, managed ? _('Independent') : _('Requires managed DNS'),
				managed ? 'good' : 'neutral');
		}

		function updateDnsState(next) {
			dnsValue = common.parseKeyValues((next && next.stdout) || '');
			if (dnsValue.managed === '1' && dnsValue.segment_health === 'degraded') {
				common.setPill(dnsStatus, _('Segment degraded'), 'bad');
			}
			else if (dnsValue.managed === '1') {
				common.setPill(dnsStatus,
					dnsValue.running === '1' ? _('Managed') : _('Stopped'),
					dnsValue.running === '1' ? 'good' : 'bad');
			}
			else {
				common.setPill(dnsStatus, _('Existing settings'), 'neutral');
			}
		}

		renderSegments();
		syncDnsVisibility();
		dnsManaged.addEventListener('change', syncDnsVisibility);

		// Tunnel DNS has its own decoupled async path: saving a provider never
		// touches VPN credentials or restarts the IKEv2 tunnel, and live probing
		// happens in a background job so LuCI RPC never times out.
		tunnelDnsApply.addEventListener('click', function() {
			var wanted = tunnelResolve.checked ? '1' : '0';
			var applied = dnsValue.tunnel_resolve === '1' ? '1' : '0';
			var tunnelUpstream = tunnelDnsUpstream.values();
			var tunnelBootstrap = tunnelDnsBootstrap.values();
			return common.runAction({
				button: tunnelDnsApply,
				result: tunnelDnsResult,
				busy: _('Verifying and applying tunnel DNS...'),
				failure: _('Could not apply tunnel DNS'),
				run: function() {
					var token = common.inputToken();
					var payload = [
						selectedTunnelDns.id,
						tunnelUpstream.join(' '),
						tunnelBootstrap.join(' ')
					].join('\n') + '\n';
					return fs.write('/var/run/ikev2-manager-tdns-' + token + '.in', payload, 384)
						.then(function() {
							return common.execChecked(helper, [ 'tunnel-dns-start', token ],
								_('Could not start tunnel DNS update'));
						})
						.then(function(response) {
							var started = common.parseKeyValues((response && response.stdout) || '');
							if (!started.action_id)
								throw new Error(_('Action did not start'));
							return common.pollAction(helper,
								[ 'action-status', started.action_id ], started.action_id, {
									timeout: 60000,
									interval: 1000,
									onProgress: function(st) {
										if (st.message)
											tunnelDnsResult.busy(_(st.message));
									}
								});
						})
						.then(function(st) {
							if (!st)
								throw new Error(_('Tunnel DNS update timed out'));
							if (st.state === 'error')
								throw new Error(st.message ? _(st.message) : _('Could not apply tunnel DNS'));
							if (wanted === applied)
								return st;
							return common.execChecked('/usr/libexec/ikev2-domain-router',
								[ 'tunnel-resolve', wanted ],
								_('Could not change the resolution path')).then(function() { return st; });
						});
				},
				onSuccess: function(st) {
					dnsValue.tunnel_resolve = wanted;
					routerDnsBypassNote.style.display = wanted === '1' ? '' : 'none';
					tunnelDnsResult.ok(wanted === applied ?
						((st && st.message) ? _(st.message) : _('Tunnel DNS updated.')) :
						(wanted === '1' ? _('Saved. All names now resolve through the tunnel.') :
							_('Saved. Ordinary names resolve over WAN again.')));
					return refreshClientState();
				},
				onError: function() {
					// The helper restores the previous setting on failure, so the
					// control must go back to what the router actually has.
					tunnelResolve.checked = applied === '1';
				}
			});
		});

		dnsSave.addEventListener('click', function() {
			return common.runAction({
				button: dnsSave,
				result: dnsResult,
				busy: _('Applying and testing DNS...'),
				failure: _('DNS apply failed'),
				run: function() {
					var upstream = dnsUpstream.values();
					var bootstrap = dnsBootstrap.values();
					var fallback = dnsFallback.values();
					if (dnsManaged.value === '1') {
						if (!upstream.length || !upstream.every(validDnsEndpointAny))
							throw new Error(_('Invalid DNS upstream'));
						if (!bootstrap.length || !bootstrap.every(validBootstrapEndpoint))
							throw new Error(_('Bootstrap DNS must contain IPv4:port entries or DoH/DoT/DoQ endpoints with a literal IPv4 address'));
						if (!fallback.every(function(value) {
							return validDnsEndpoint(dnsEndpointProtocol(value), value);
						}))
							throw new Error(_('Invalid fallback DNS endpoint'));
					}
						var token = common.inputToken();
						var payload = [
						dnsManaged.value,
						dnsEndpointProtocol(upstream[0] || '') === 'unknown' ?
							initialProtocol : dnsEndpointProtocol(upstream[0]),
						'custom',
						dnsUpstreamMode.value,
						upstream.join(' '),
						bootstrap.join(' '),
						fallback.join(' '),
						dnsWanFallback.checked ? '1' : '0'
					].join('\n') + '\n';
						return fs.write('/tmp/ikev2-manager-dns-' + token + '.in', payload, 384)
							.then(function() {
								return common.execChecked(systemHelper, [ 'dns-set-async', token ],
								_('DNS settings rejected'));
						})
						.then(function(response) {
							var started = common.parseKeyValues(response.stdout || '');
							if (!started.action_id)
								throw new Error(_('DNS apply did not start'));
							return common.pollAction(systemHelper,
								[ 'action-status', started.action_id ], started.action_id, {
									timeout: 90000,
									interval: 1000,
									onProgress: function(st) {
										if (st.message)
											dnsResult.busy(_(st.message));
									}
								});
						})
						.then(function(st) {
							if (!st)
								throw new Error(_('DNS apply timed out'));
							if (st.state === 'error')
								throw new Error(st.message || _('DNS apply failed'));
							dnsResult.ok(_('DNS is working'));
							return L.resolveDefault(fs.exec(systemHelper, [ 'dns-get' ]), { stdout: '' })
								.then(function(next) { updateDnsState(next); });
						});
				}
			});
		});

		updateDnsState({ stdout: (data[4] && data[4].stdout) || '' });

		// Self-test and sanitized logs live inside collapsed sidebar disclosures.
		var selfTestResult = common.inlineResult();
		var selfTestOutput = E('div', { 'class': 'ikev2-selftest-grid', 'style': 'display:none' });
		var selfTestBtn = E('button', {
			'type': 'button',
			'class': 'cbi-button cbi-button-action'
		}, [ _('Run self-test') ]);
		selfTestBtn.addEventListener('click', function() {
			return common.runAction({
				button: selfTestBtn,
				result: selfTestResult,
				busy: _('Testing...'),
				failure: _('Self-test failed'),
				run: function() {
					return common.execChecked(helper, [ 'self-test' ], _('Self-test failed'))
						.then(function(res) {
							var st = common.parseKeyValues((res && res.stdout) || '');
							function row(label, val, tone) {
								return E('div', { 'class': 'ikev2-selftest-row' }, [
									E('span', {}, [ label ]),
									tone ? common.pill(val, tone) : E('code', {}, [ val || '-' ])
								]);
							}
							var exitText = st.exit_ip ?
								st.exit_ip + (st.exit_loc ? ' (' + st.exit_loc + ')' : '') +
								(st.exit_rtt ? ' ' + st.exit_rtt + ' ms' : '') : '-';
							var tdnsTone = st.tunnel_dns_probe === 'ok' ? 'good' :
								(st.tunnel_dns_probe === 'fail' ? 'bad' : 'neutral');
							var tdnsVal = st.tunnel_dns_probe === 'ok' ? _('Reachable') :
								(st.tunnel_dns_probe === 'fail' ? _('Failed') : _('Not tested'));
							var rdnsTone = st.router_dns_tunnel === 'ok' ? 'good' :
								(st.router_dns_tunnel === 'fail' ? 'bad' : 'neutral');
							var rdnsVal = st.router_dns_tunnel === 'ok' ? _('OK') :
								(st.router_dns_tunnel === 'fail' ? _('Failed') :
									(st.router_dns_tunnel === 'off' ? _('Off') : _('Not tested')));
							var peerTone = st.peer_bootstrap_dns === 'ok' ? 'good' :
								(st.peer_bootstrap_dns === 'fail' ? 'bad' : 'neutral');
							var peerVal = st.peer_bootstrap_dns === 'ok' ? _('Reachable (WAN)') :
								(st.peer_bootstrap_dns === 'fail' ? _('Failed') :
									(st.peer_bootstrap_dns === 'na' ? _('Not needed') : _('Not tested')));
							var wanSyncTone = st.wan_dns_sync === 'ok' ? 'good' :
								(st.wan_dns_sync === 'drift' ? 'warn' : 'neutral');
							var wanSyncVal = st.wan_dns_sync === 'ok' ? _('In sync') :
								(st.wan_dns_sync === 'drift' ? _('Out of sync') : _('Not applicable'));
							selfTestOutput.style.display = '';
							selfTestOutput.replaceChildren(
								row(_('Tunnel SA'), st.tunnel_sa === 'up' ? _('Up') : _('Down'),
									st.tunnel_sa === 'up' ? 'good' : 'bad'),
								row(_('Exit IP'), exitText, null),
								row(_('Tunnel DNS'), tdnsVal, tdnsTone),
								row(_('Router tunnel DNS'), rdnsVal, rdnsTone),
								row(_('Peer bootstrap DNS'), peerVal, peerTone),
								row(_('WAN DNS sync'), wanSyncVal, wanSyncTone),
								row(_('Fail-closed'), st.failclosed === 'active' ? _('Active') : _('Missing'),
									st.failclosed === 'active' ? 'good' : 'bad'),
								row(_('Iran direct'), st.iran_direct === '1' ?
									_('%s domains').format(st.iran_domains || '0') : _('Off'),
									st.iran_direct === '1' ? 'good' : 'neutral'),
								row(_('Mode'), st.routing_mode === 'global' ? _('Global') : _('Split'), 'neutral')
							);
							selfTestResult.clear();
						});
				}
			});
		});

		var logsResult = common.inlineResult();
		var logsPre = E('pre', { 'class': 'ikev2-log-viewer', 'style': 'display:none' });
		var logsLoadBtn = E('button', {
			'type': 'button',
			'class': 'cbi-button cbi-button-action'
		}, [ _('Load logs') ]);
		var logsCopyBtn = E('button', {
			'type': 'button',
			'class': 'cbi-button',
			'style': 'display:none'
		}, [ _('Copy') ]);
		logsLoadBtn.addEventListener('click', function() {
			return common.runAction({
				button: logsLoadBtn,
				result: logsResult,
				busy: _('Loading...'),
				failure: _('Could not read logs'),
				run: function() {
					return common.execChecked(helper, [ 'logs' ], _('Could not read logs'))
						.then(function(res) {
							var txt = ((res && res.stdout) || '').trim();
							logsPre.textContent = txt || _('No recent IKEv2 log entries.');
							logsPre.style.display = '';
							logsCopyBtn.style.display = txt ? '' : 'none';
							logsResult.clear();
						});
				}
			});
		});
		logsCopyBtn.addEventListener('click', function() {
			common.copyText(logsPre.textContent || '').then(function() {
				logsResult.ok(_('Copied.'));
			}).catch(function() {
				logsResult.err(_('Could not copy logs.'));
			});
		});

		// Everything that qualifies the connection profile without being part of
		// setting it up: timers, MTU, failover, custom CA, and the generated swanctl config.
		var connectionAdvanced = common.advancedPanel(E('div', {}, [
			E('div', { 'class': 'ikev2-advanced-group' }, [
				E('h4', {}, [ _('Advanced connectivity') ]),
				E('div', { 'class': 'ikev2-form-grid' }, [
					common.fieldLabel(_('Server CA certificate'),
						_('Optional PEM CA certificate for private or self-signed IKEv2 gateways.')),
					serverCaPicker,
					common.fieldLabel(_('Backup servers'),
						_('Space- or comma-separated fallback hosts used when auto-recovery rotates a stalled or down tunnel.')),
					backupServers,
					common.fieldLabel(_('Auto-recover stalled tunnel'),
						_('Reconnects or rotates to backup servers after 3 consecutive stalled or down health checks.')),
					common.switchLabel(autoRecover),
					common.fieldLabel(_('DPD interval'),
						_('Dead peer detection in seconds.')),
					dpd.node,
					common.fieldLabel(_('XFRM MTU'),
						_('Keep 1400 unless PMTU diagnostics show a problem.')),
					mtu.node,
					common.fieldLabel(_('Reconnect cooldown'),
						_('Minimum delay between automatic connection attempts, in seconds.')),
					reconnectCooldown.node
				])
			]),
			E('div', { 'class': 'ikev2-advanced-group' }, [
				E('h4', {}, [ _('Advanced strongSwan configuration') ]),
				E('p', { 'class': 'ikev2-panel-note' }, [
					_('Inspect the generated swanctl connection or replace it with a manually maintained profile.')
				]),
				rawPanel,
				E('div', { 'class': 'ikev2-actions spread', 'style': 'margin-top:16px' }, [
					rawModePill, rawToggle
				])
			])
		]), _('Advanced connection settings'));

		connectionAdvanced.toggle.appendChild(document.createTextNode(_('Advanced')));

		return E([
			common.styles(),
			E('div', { 'class': 'ikev2-page ikev2-tunnel-page' }, [
				common.header(_('Outbound tunnel'), '', statusPill),
				E('div', { 'class': 'ikev2-tunnel-layout' }, [
					common.section(_('Connection settings'), '',
						E('div', {}, [
							common.toggleRow(enabled, _('Enable client'), ''),
							E('div', { 'class': 'ikev2-connection-fields' }, [
								serverField, authField,
								usernameField, passwordField, certField, keyField
							]),
							connectionAdvanced.panel,
							E('div', { 'class': 'ikev2-actions bar' }, [
								connectResult.node, reconnect, saveOnly, save
							])
						]), connectionAdvanced.toggle),
					E('aside', { 'aria-label': _('Live connection') }, [
						common.section(_('Live connection'), '', E('div', { 'class': 'ikev2-tunnel-stats' }, [
							gatewayCard.node, exitCard.node, virtualCard.node, accumulatedTrafficCard.node,
							E('details', { 'class': 'ikev2-session-details' }, [
								E('summary', {}, [ _('Current session traffic') ]),
								trafficCard.node,
								cipherDetail
							]),
							E('details', { 'class': 'ikev2-session-details' }, [
								E('summary', {}, [ _('Self-test') ]),
								E('div', { 'style': 'margin-top:10px' }, [
									E('div', { 'class': 'ikev2-actions' }, [ selfTestBtn, selfTestResult.node ]),
									selfTestOutput
								])
							]),
							E('details', { 'class': 'ikev2-session-details' }, [
								E('summary', {}, [ _('Logs') ]),
								E('div', { 'style': 'margin-top:10px' }, [
									E('div', { 'class': 'ikev2-actions' }, [ logsLoadBtn, logsCopyBtn, logsResult.node ]),
									logsPre
								])
							])
						]))
					])
				]),
				common.section(_('Tunnel DNS'),
					'',
					E('div', {}, [
						tunnelDnsGrid,
						E('dl', { 'class': 'ikev2-tunnel-dns-values' }, [
							E('dt', {}, [ _('DoH server') ]), E('dd', {}, [ tunnelDnsUpstream.node ]),
							E('dt', {}, [ _('Bootstrap DNS') ]), E('dd', {}, [ tunnelDnsBootstrap.node ]),
							E('dt', {}, [ _('Active path') ]), E('dd', {}, [ tunnelDnsLivePath ]),
							E('dt', {}, [ _('Peer bootstrap') ]), E('dd', {}, [ tunnelDnsPeerBootstrap ])
						]),
						common.toggleRow(tunnelResolve,
							_('Resolve all names through the tunnel'),
							_('Stops when the VPN is down; it also removes the fallback group.')),
						E('div', { 'class': 'ikev2-actions bar' }, [
							tunnelDnsResult.node, tunnelDnsApply
						])
					]), tunnelDnsWarnPill),
				dnsDisclosure(_('Router DNS upstream'),
					_('Choose the default resolver for names outside tunnel DNS and destination segments.'),
					E('div', {}, [
						E('div', { 'class': 'ikev2-form-grid' }, [
							common.fieldLabel(_('DNS management'),
								_('Existing settings are preserved until managed DNS is enabled.')), dnsManaged
						]),
						routerDnsBypassNote, dnsManagedRows,
						E('div', { 'class': 'ikev2-actions bar' }, [ dnsResult.node, dnsSave ])
					]), dnsStatus),
				dnsDisclosure(_('Destination DNS segments'),
					_('Give specific domain suffixes their own resolver group. Up to eight groups can be active; enabled suffixes cannot overlap.'),
					segmentRows, segmentStatus)
			])
		]);
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
