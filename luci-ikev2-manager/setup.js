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

var helper = '/usr/libexec/ikev2-manager-system';
var devicesHelper = '/usr/libexec/ikev2-devices';
var depsStatusFile = '/tmp/ikev2-manager-deps.status';

function parseStatus(text) {
	var out = {};
	(text || '').replace(/\r/g, '').split('\n').forEach(function(line) {
		var eq = line.indexOf('=');
		if (eq > 0) out[line.slice(0, eq)] = line.slice(eq + 1);
	});
	return out;
}

function dependenciesReady(doctor) {
	return doctor && doctor.dependencies_ok === '1';
}

function dependenciesKnown(doctor) {
	return doctor && (doctor.dependencies_ok === '1' || doctor.dependencies_ok === '0');
}

// install-deps detaches and reports through depsStatusFile; poll until the
// run after `prev` finishes (state ok/error) or the deadline passes.
function pollDeps(actionId, deadline, result) {
	return L.resolveDefault(fs.read(depsStatusFile), '').then(function(txt) {
		var st = parseStatus(txt);
		if (st.action_id === actionId && st.message)
			result.busy(_(st.message));
		if ((st.state === 'ok' || st.state === 'error') && st.action_id === actionId)
			return st;
		if (Date.now() >= deadline)
			return null;
		return new Promise(function(r) { window.setTimeout(r, 2000); }).then(function() {
			return pollDeps(actionId, deadline, result);
		});
	});
}

function runDepsJob(button, cmd, result, doneMsg, refresh) {
	return common.runAction({
		button: button,
		result: result,
		busy: _('Working...'),
		run: function() {
			return common.execChecked(helper, [ cmd ], _('Operation failed')).then(function(response) {
				var actionId = parseStatus(response.stdout || '').action_id;
				if (!actionId)
					throw new Error(_('Action did not start'));
				return pollDeps(actionId, Date.now() + 300000, result);
			}).then(function(st) {
				if (!st) {
					result.warn(_('The operation continues in the background. You can use the button again.'));
				}
				else if (st.state === 'error') {
					throw new Error(st.message ? _(st.message) : _('Operation failed'));
				}
				else {
					result.ok(doneMsg);
					return refresh();
				}
			});
		}
	});
}

function input(type, value, attrs) {
	return E('input', Object.assign({
		'type': type,
		'class': type === 'checkbox' ? 'cbi-input-checkbox' : 'cbi-input-text',
		'value': type === 'checkbox' ? null : (value || ''),
		'checked': type === 'checkbox' && value === '1' ? '' : null
	}, attrs || {}));
}

// "name=192.168.2.0/24" lines from `ikev2-devices networks`
function parseNetworks(stdout) {
	return (stdout || '').replace(/\r/g, '').split('\n').map(function(line) {
		var eq = line.indexOf('=');
		return eq > 0 ? { name: line.slice(0, eq), cidr: line.slice(eq + 1) } : null;
	}).filter(Boolean);
}

function parseDeviceDump(stdout) {
	var entries = [];
	(stdout || '').replace(/\r/g, '').split('\n').forEach(function(line) {
		line = line.trim();
		if (!line) return;
		var entry = {};
		line.split(' ').forEach(function(part) {
			var eq = part.indexOf('=');
			if (eq > 0) entry[part.slice(0, eq)] = part.slice(eq + 1);
		});
		if (entry.addr && entry.mode) entries.push(entry);
	});
	return entries;
}

function parseClients(stdout) {
	return (stdout || '').replace(/\r/g, '').split('\n').map(function(line) {
		var fields = line.split('\t');
		if (!fields[0]) return null;
		return {
			addr: fields[0],
			name: fields[1] || '',
			mac: fields[2] || '',
			isStatic: fields[3] === '1'
		};
	}).filter(Boolean);
}

function parseDeviceStats(stdout) {
	var stats = {};
	(stdout || '').replace(/\r/g, '').split('\n').forEach(function(line) {
		var item = {};
		line.split(' ').forEach(function(field) {
			var eq = field.indexOf('=');
			if (eq > 0) item[field.slice(0, eq)] = field.slice(eq + 1);
		});
		if (item.addr && item.kind)
			stats[item.kind + ':' + item.addr] = item;
	});
	return stats;
}

function validateAddr(addr) {
	return addr.length > 0 && addr.length < 50 &&
		/^[0-9.]+(\/[0-9]{1,2})?$/.test(addr);
}

function domainRuntimeStatus(value) {
	if (value.domain_engine !== 'fakeip') {
		return {
			label: _('Standard mode active'),
			tone: 'neutral',
			detail: _('PBR currently classifies selected services by their resolved public IP addresses. Configure the engine on the Policy Routing page.')
		};
	}
	if (value.domain_healthy === 'yes') {
		return {
			label: _('Reliable mode active'), tone: 'good',
			detail: _('sing-box FakeIP and nftables TProxy classify selected services. Configure the engine on the Policy Routing page.')
		};
	}
	var detail;
	if (value.domain_state === 'running')
		detail = _('Reliable domain routing is still updating.');
	else if (value.domain_service !== 'running')
		detail = _('The reliable domain-router service is stopped.');
	else if (value.domain_dnsmasq_upstream !== '127.0.0.42')
		detail = _('dnsmasq is not using the FakeIP resolver.');
	else if (value.domain_dnsmasq_cache !== '0')
		detail = _('dnsmasq caching is still enabled in reliable mode.');
	else if (value.domain_nft !== 'active')
		detail = _('Reliable-mode nftables rules are missing.');
	else if (value.domain_rule !== 'active')
		detail = _('Reliable-mode policy routing rule is missing.');
	else
		detail = value.domain_message ? _(value.domain_message) :
			_('Reliable domain routing failed a runtime health check.');
	return { label: _('Reliable mode degraded'), tone: 'bad', detail: detail };
}

function checkRows(doctor) {
	var labels = {
		diagnostic_status: _('Readiness check'),
		firmware_source: _('Firmware source'),
		openwrt: _('OpenWrt release'),
		board_model: _('Router model'),
		target: _('OpenWrt target'),
		architecture: _('Architecture'),
		kernel: _('Kernel'),
		package_manager: _('Package manager'),
		package_feeds: _('Package feeds'),
		storage_free: _('Persistent storage free'),
		tmp_free: _('Temporary storage free'),
		memory_available: _('Available memory'),
		system_clock: _('System clock'),
		crypto_acceleration: _('Crypto acceleration'),
		flow_offloading: _('Flow offloading'),
		resource_conflict: _('Reserved resource conflicts'),
		upnp_ikev2_ports: _('UPnP reservation for IKEv2'),
		firewall4: _('firewall4'),
		firewall4_config: _('Firewall configuration'),
		dnsmasq_nftset: _('dnsmasq nftset support'),
		dnsproxy: _('Encrypted DNS proxy'),
		dns_segments: _('Destination DNS segments'),
		curl: _('HTTP client'),
		sing_box: _('sing-box domain router'),
		sing_box_fakeip: _('FakeIP allocator'),
		nft_tproxy: _('nftables TProxy support'),
		pbr_service: _('PBR service'),
		pbr_version: _('PBR version'),
		failclosed_route: _('Fail-closed route'),
		failclosed_ipv6_route: _('IPv6 fail-closed route'),
		xfrm_module: _('XFRM interface module'),
		xfrm_ifid_conflict: _('XFRM if_id conflict'),
		xfrm_name_conflict: _('XFRM name conflict'),
		swanctl: _('strongSwan swanctl'),
		swanmon: _('strongSwan monitoring'),
		strongswan_kernel_netlink: _('strongSwan kernel-netlink'),
		strongswan_vici: _('strongSwan VICI'),
		strongswan_openssl: _('strongSwan OpenSSL'),
		strongswan_eap_mschapv2: _('strongSwan EAP-MSCHAPv2'),
		strongswan_eap_client_security: _('Outbound EAP security'),
		strongswan_cohort: _('strongSwan package cohort'),
		strongswan_x509: _('strongSwan X.509'),
		device_policy_runtime: _('Device policy runtime')
	};
	var rows = [];
	Object.keys(labels).forEach(function(key) {
		if (doctor[key] == null)
			return;
		var value = doctor[key];
		var good = value === 'ok' || value === 'none' || value.indexOf('ok:') === 0;
		var warn = value.indexOf('warn:') === 0;
		var notice = value.indexOf('notice:') === 0;
		var shown = value.replace(/^(ok|warn|notice|invalid):/, '');
		if ((key === 'storage_free' || key === 'tmp_free' || key === 'memory_available') &&
		    /^\d+KiB$/.test(shown)) {
			shown = common.formatBytes(Number(shown.slice(0, -3)) * 1024);
		}
		else if (key === 'failclosed_ipv6_route' && shown === 'ipv4-only') {
			shown = 'Skipped (IPv4-only)';
		}
		else if (key === 'system_clock') {
			var clock = new Date(shown);
			if (!isNaN(clock.getTime()))
				shown = clock.toLocaleString();
		}
		rows.push({
			key: key,
			label: labels[key],
			value: common.pill(_(shown), good ? 'good' : (notice ? 'info' : (warn ? 'warn' : 'bad'))),
			tone: good ? 'good' : (notice ? 'info' : (warn ? 'warn' : 'bad'))
		});
	});
	return rows;
}

function rowPairs(rows) {
	return rows.map(function(row) { return [ row.label, row.value ]; });
}

function dependencyOverview(rows) {
	var useful = {
		diagnostic_status: true,
		openwrt: true,
		storage_free: true,
		memory_available: true,
		resource_conflict: true,
		upnp_ikev2_ports: true,
		firewall4_config: true,
		dnsproxy: true,
		dns_segments: true,
		sing_box: true,
		sing_box_fakeip: true,
		pbr_version: true,
		failclosed_route: true,
		xfrm_module: true,
		strongswan_eap_client_security: true,
		device_policy_runtime: true
	};
	var issues = rows.filter(function(row) {
		return row.tone === 'bad' || row.tone === 'warn';
	});
	var details = rows.filter(function(row) { return useful[row.key]; });
	var half = Math.ceil(details.length / 2);
	return E('div', {}, [
		issues.length ? E('div', { 'class': 'ikev2-dependency-issues' },
			issues.map(function(row) {
				return E('div', { 'class': 'ikev2-health-row' }, [
					E('strong', {}, [ row.label ]),
					row.value
				]);
			})) : '',
		E('details', { 'class': 'ikev2-diagnostics' }, [
			E('summary', {}, [ _('Technical details') ]),
			E('div', { 'class': 'ikev2-diagnostics-body' }, [
				E('div', { 'class': 'ikev2-two-col' }, [
					common.keyValueTable(rowPairs(details.slice(0, half))),
					common.keyValueTable(rowPairs(details.slice(half)))
				])
			])
		])
	]);
}

return view.extend({
	load: function() {
		return Promise.all([
			L.resolveDefault(fs.exec(helper, [ 'get' ]), { stdout: '' }),
			Promise.resolve({ pending: true, stdout: 'diagnostic_status=pending\ndependencies_ok=unknown\n' }),
			L.resolveDefault(fs.exec(devicesHelper, [ 'networks' ]), { stdout: '' }),
			L.resolveDefault(fs.exec(devicesHelper, [ 'dump' ]), { stdout: '' }),
			L.resolveDefault(fs.exec(devicesHelper, [ 'clients' ]), { stdout: '' }),
			L.resolveDefault(fs.exec('/usr/libexec/ikev2-device-routing', [ 'stats' ]), { stdout: '' })
		]);
	},

	// Persist a device change, then refresh every device panel from one snapshot
	// without forcing a page reload or losing the user's scroll position.
	deviceAction: function(args, busyBtn, result, onSaved) {
		var self = this;
		return common.runJob({
			button: busyBtn,
			result: result,
			busy: _('Saving...'),
			success: _('Saved'),
			failure: _('Operation failed'),
			startPath: helper,
			startArgs: [ 'device-async' ].concat(args),
			statusPath: helper,
			statusArgs: [ 'action-status' ],
			timeout: 150000,
			timeoutMessage: _('The operation continues in the background. You can use the button again.'),
			onSuccess: function(st) {
				if (st && st.state !== 'timeout') {
					return Promise.all([
						common.execChecked(devicesHelper, [ 'dump' ],
							_('Could not refresh device rules')),
						L.resolveDefault(fs.exec(devicesHelper, [ 'clients' ]), { stdout: '' }),
						L.resolveDefault(fs.exec('/usr/libexec/ikev2-device-routing', [ 'stats' ]), { stdout: '' })
					]).then(function(responses) {
						(self.deviceRefreshers || []).forEach(function(refresh) {
							refresh(responses[0].stdout || '', responses[1].stdout || '', responses[2].stdout || '');
						});
						if (onSaved)
							onSaved(responses[0].stdout || '');
					});
				}
			}
		});
	},

	// Keep routing and independent PBR, DNS and optional Zapret opt-outs in one compact row.
	renderDevicePolicies: function(dumpStdout, clientsStdout, statsStdout) {
		var self = this;
		var showZapret = !!this.zapretInstalled;
		var clients = parseClients(clientsStdout);
		var clientsByAddr = {};
		function indexClients(nextStdout) {
			if (nextStdout != null)
				clients = parseClients(nextStdout);
			clientsByAddr = {};
			clients.forEach(function(client) { clientsByAddr[client.addr] = client; });
		}
		indexClients(null);
		var stats = parseDeviceStats(statsStdout);
		var trafficCells = {};
		var list = E('div', { 'class': 'ikev2-device-policy-scroll' }, []);
		var result = common.inlineResult();
		var lastDump = dumpStdout;

		function formatTraffic(hit) {
			return common.formatBytes(Number((hit && hit.bytes) || 0)) + ', ' +
				_('%d packets').format(Number((hit && hit.packets) || 0));
		}

		function policyCheck(entry, field, title, checks) {
			var checked = field === 'pbr' ? entry.mode === 'exclude' : entry[field] === '1';
			var control = E('input', {
				'type': 'checkbox',
				'checked': checked ? '' : null,
				'aria-label': title
			});
			var node = E('label', {
				'class': 'ikev2-policy-check',
				'title': title
			}, [ control, E('span', {}) ]);
			checks[field] = control;
			control.addEventListener('change', function() {
				var dpiVal = checks.dpi ? (checks.dpi.checked ? '1' : '0') : (entry.dpi === '1' ? '1' : '0');
				var values = [ 'set-exclusions', entry.addr,
					checks.pbr.checked ? '1' : '0',
					checks.dns.checked ? '1' : '0',
					dpiVal ];
				Object.keys(checks).forEach(function(key) { checks[key].disabled = true; });
				self.deviceAction(values, null, result).then(function(status) {
					if (!status)
						refreshList(lastDump);
				});
			});
			return node;
		}

		function refreshList(stdout, nextClients, nextStats) {
			lastDump = stdout;
			if (nextClients)
				indexClients(nextClients);
			if (nextStats)
				stats = parseDeviceStats(nextStats);
			trafficCells = {};
			var entries = parseDeviceDump(stdout).filter(function(entry) {
				return entry.mode === 'fullroute' || entry.mode === 'exclude' ||
					entry.dns === '1' || entry.dpi === '1';
			});
			if (!entries.length) {
				list.replaceChildren(E('div', { 'class': 'ikev2-empty' }, [
					E('strong', {}, [ _('No device rules') ]),
					E('div', { 'class': 'cbi-section-descr' }, [
						showZapret ?
							_('All devices use the default PBR, DNS and Zapret policies.') :
							_('All devices use the default PBR and DNS policies.') ])
				]));
				return;
			}

			var rowCls = 'ikev2-device-policy-row' + (showZapret ? '' : ' no-zapret');
			var headCols = [
				E('span', {}, [ _('Device / IP') ]),
				E('span', {}, [ _('Type') ]),
				E('span', {}, [ 'PBR' ]),
				E('span', {}, [ 'DNS' ])
			];
			if (showZapret)
				headCols.push(E('span', {}, [ 'Zapret' ]));
			headCols.push(E('span', {}, [ _('Matched traffic') ]), E('span', {}));

			list.replaceChildren(E('div', { 'class': 'ikev2-device-policy-table' }, [
				E('div', { 'class': rowCls + ' head' }, headCols)
			].concat(entries.map(function(entry) {
				var included = entry.mode === 'fullroute';
				var client = clientsByAddr[entry.addr];
				var statKey = (included ? 'fullroute' : 'exclude') + ':' + entry.addr;
				var hit = stats[statKey] || {};
				var modeToggle = E('button', {
					'type': 'button',
					'class': 'ikev2-inline-chip-btn ' + (included ? 'good' : 'warn'),
					'title': included ?
						_('Switch to Exclusion') : _('Switch to Inclusion (all traffic through VPN)')
				}, [ included ? _('Inclusion') : _('Exclusion') ]);
				modeToggle.addEventListener('click', function() {
					var args = included ?
						[ 'set-exclusions', entry.addr, '1', '0', '0' ] :
						[ 'set-included', entry.addr ];
					self.deviceAction(args, modeToggle, result);
				});
				var pinButton = '';
				if (client && client.mac && !client.isStatic) {
					pinButton = E('button', {
						'type': 'button',
						'class': 'ikev2-inline-chip-btn',
						'title': _('Dynamic DHCP lease. Click to pin this IP to %s.').format(client.mac)
					}, [ _('Pin IP') ]);
					pinButton.addEventListener('click', function() {
						self.deviceAction([ 'pin-lease', entry.addr, client.mac, client.name || '' ],
							pinButton, result);
					});
				}
				var remove = E('button', {
					'class': 'cbi-button cbi-button-remove ikev2-square-action',
					'type': 'button',
					'title': _('Remove'),
					'aria-label': _('Remove')
				}, [ common.icon('trash') ]);
				remove.addEventListener('click', function() {
					self.deviceAction([ 'clear-policy', entry.addr ], remove, result);
				});
				var trafficNode = E('span', { 'class': 'ikev2-device-policy-traffic' }, [
					formatTraffic(hit)
				]);
				trafficCells[statKey] = trafficNode;
				var checks = {};
				var cols = [
					E('span', { 'class': 'ikev2-device-policy-name' }, [
						client && client.name ? E('strong', {}, [ client.name ]) : '',
						E('span', { 'class': 'ikev2-device-policy-meta' }, [
							E('code', {}, [ entry.addr ]),
							pinButton
						])
					]),
					E('span', {}, [ modeToggle ]),
					included ? E('span', { 'class': 'ikev2-policy-na' }, [ '—' ]) :
						policyCheck(entry, 'pbr', _('Exclude from project PBR'), checks),
					included ? E('span', { 'class': 'ikev2-policy-na' }, [ '—' ]) :
						policyCheck(entry, 'dns', _('Use the device DNS without interception'), checks)
				];
				if (showZapret) {
					cols.push(included ? E('span', { 'class': 'ikev2-policy-na' }, [ '—' ]) :
						policyCheck(entry, 'dpi', _('Bypass Zapret processing'), checks));
				}
				cols.push(trafficNode, remove);
				return E('div', { 'class': rowCls }, cols);
			}))));
		}

		refreshList(dumpStdout);
		(this.deviceRefreshers || (this.deviceRefreshers = [])).push(refreshList);

		poll.add(function() {
			if (document.hidden || !Object.keys(trafficCells).length)
				return Promise.resolve();
			return L.resolveDefault(fs.exec('/usr/libexec/ikev2-device-routing', [ 'stats' ]), { stdout: '' })
				.then(function(res) {
					stats = parseDeviceStats((res && res.stdout) || '');
					Object.keys(trafficCells).forEach(function(key) {
						trafficCells[key].textContent = formatTraffic(stats[key]);
					});
				});
		}, 5);

		var choices = clients.map(function(client) {
			return {
				value: client.addr,
				label: (client.name || _('Connected device')) + ' — ' + client.addr +
					(client.mac ? ', ' + client.mac : '')
			};
		});
		var addr = common.choiceWithCustom(choices.length ? choices[0].value : '',
			choices, { placeholder: '192.168.2.55' });
		var clientFilter = '';
		if (clients.length > 6) {
			clientFilter = E('input', {
				'type': 'text',
				'class': 'cbi-input-text',
				'placeholder': _('Filter connected devices'),
				'aria-label': _('Filter connected devices'),
				'style': 'margin-bottom:8px;width:100%'
			});
			clientFilter.addEventListener('input', function() {
				var q = (clientFilter.value || '').trim().toLowerCase();
				var firstVisible = null;
				for (var i = 0; i < addr.select.options.length; i++) {
					var opt = addr.select.options[i];
					var keep = !q || opt.value === '__ikev2_custom__' ||
						(opt.textContent || '').toLowerCase().indexOf(q) >= 0;
					opt.hidden = !keep;
					if (keep && !firstVisible && opt.value !== '__ikev2_custom__')
						firstVisible = opt.value;
				}
				if (q && firstVisible)
					addr.setValue(firstVisible);
			});
		}
		var type = E('select', { 'class': 'cbi-input-select' }, [
			E('option', { 'value': 'exclude' }, [ _('Exclusion') ]),
			E('option', { 'value': 'include' }, [ _('Include — all traffic through VPN') ])
		]);
		var add = E('button', {
			'class': 'cbi-button cbi-button-action', 'type': 'button'
		}, [ _('Add') ]);
		add.addEventListener('click', function() {
			var value = addr.value();
			if (!validateAddr(value)) {
				result.err(_('Invalid address'));
				return;
			}
			var action = type.value === 'include' ?
				[ 'set-included', value ] : [ 'set-exclusions', value, '1', '0', '0' ];
			self.deviceAction(action, add, result, function() {
				addr.setValue(choices.length ? choices[0].value : '');
			});
		});

		return E('div', {}, [
			list,
			E('div', { 'class': 'ikev2-inline-form', 'style': 'margin-top:16px' }, [
				E('div', { 'class': 'ikev2-device-picker' }, [ clientFilter, addr.node ]),
				type, result.node, add
			])
		]);
	},

	render: function(data) {
		var self = this;
		this.deviceRefreshers = [];
		var value = common.parseKeyValues(data[0].stdout);
		var doctor = common.parseKeyValues(data[1].stdout);
		var netList = parseNetworks(data[2].stdout);
		var depRows = checkRows(doctor);
		var ready = dependenciesReady(doctor);
		this.zapretInstalled = value.zapret_installed === '1';

		var enabled = input('checkbox', value.configured);
		var dnsEnforce = input('checkbox', value.dns_enforce);
		var blockDot = input('checkbox', value.block_dot);
		var blockDoh = input('checkbox', value.block_doh);
		var blockDohHosts = input('checkbox', value.block_doh_hosts);
		var encryptedDnsHint = E('p', { 'role': 'status', 'class': 'ikev2-toggle-sub' });
		var filterAaaa = input('checkbox', value.filter_aaaa);
		var ipv4Only = input('checkbox', value.ipv4_only);
		var save = E('button', { 'class': 'cbi-button cbi-button-apply' }, [ _('Apply') ]);
		var applyResult = common.inlineResult();
		var installDeps = E('button', { 'class': 'cbi-button cbi-button-action' }, [
			_('Install runtime dependencies') ]);
		var removeDeps = E('button', { 'class': 'cbi-button cbi-button-remove' }, [
			_('Reset app and remove dependencies') ]);
		// Pause is the reversible counterpart of the reset below: nothing is
		// deleted, only the three things that put traffic into the tunnel stop.
		var routingPaused = value.routing_paused === '1';
		var pauseRouting = E('button', {
			'class': 'cbi-button cbi-button-action',
			'type': 'button'
		}, [ routingPaused ? _('Resume tunnel routing') : _('Pause tunnel routing') ]);
		var pauseResult = common.inlineResult();
		var pausePill = common.pill(routingPaused ? _('Paused') : _('Routing active'),
			routingPaused ? 'warn' : 'good');
		var pauseSection = common.section(_('Tunnel routing'),
			routingPaused ?
				_('Routing is paused. Selected destinations leave through WAN without fail-closed protection.') :
				_('Pause sends selected traffic over WAN and temporarily disables fail-closed protection.'),
			E('div', { 'class': 'ikev2-actions' }, [ pauseResult.node, pauseRouting ]),
			pausePill);
		var pauseDescription = pauseSection.querySelector('.ikev2-section-head p');
		var domainRuntime = domainRuntimeStatus(value);
		var headerPill = common.pill('', 'neutral');
		// Which build is installed, next to the state it produced.
		var versionPill = value.version ?
			E('span', { 'style': 'font-size:12px;color:var(--ikev2-muted);font-variant-numeric:tabular-nums' }, [ 'v' + value.version ]) : '';
		var managedDescription = E('p', {});
		var managedToggle = common.toggleRow(enabled, _('Let the app manage the router'), '');
		var domainDetail = E('span', { 'class': 'ikev2-toggle-sub' });
		var domainPill = common.pill('', 'neutral');
		var depsChecks = E('div', {});
		var depsResult = common.inlineResult();
		var depsPill = common.pill('', 'neutral');
		var ipv6FailfastPill = common.pill('', 'neutral');

		function renderDependencyChecks() {
			depRows = checkRows(doctor);
			depsChecks.replaceChildren(dependencyOverview(depRows));
		}

		var configLoaded = value.configured === '0' || value.configured === '1';

		function updateEncryptedDns() {
			blockDohHosts.disabled = !blockDoh.checked;
			encryptedDnsHint.textContent = blockDoh.checked && !blockDot.checked ?
				_('Enable DNS-over-TLS blocking as well to close port 853 on protected networks.') : '';
		}

		blockDoh.addEventListener('change', updateEncryptedDns);
		blockDot.addEventListener('change', updateEncryptedDns);

		function updateSetupState(syncFields) {
			ready = dependenciesReady(doctor);
			var known = dependenciesKnown(doctor);
			configLoaded = value.configured === '0' || value.configured === '1';
			routingPaused = value.routing_paused === '1';
			domainRuntime = domainRuntimeStatus(value);
			if (syncFields !== false) {
				enabled.checked = value.configured === '1';
				dnsEnforce.checked = value.dns_enforce === '1';
				blockDot.checked = value.block_dot === '1';
				blockDoh.checked = value.block_doh === '1';
				blockDohHosts.checked = value.block_doh_hosts === '1';
				filterAaaa.checked = value.filter_aaaa === '1';
				ipv4Only.checked = value.ipv4_only === '1';
			}
			updateEncryptedDns();
			// Disabling must always remain available for an already managed router,
			// even when a runtime check is degraded. Package readiness only gates a
			// fresh enable; runtime drift is repaired by Apply, not dependency install.
			// Never unlock Apply when the initial configuration read failed.
			enabled.disabled = !configLoaded || (value.configured !== '1' && !ready);
			save.disabled = !configLoaded || (value.configured !== '1' && !ready);
			managedDescription.textContent = !configLoaded ?
				_('Current configuration could not be loaded. Try again once the router is idle.') :
				(ready ?
					_('Master switch: lets the app create and own the router routing, firewall and PBR. Network and DNS changes are applied together by the button at the bottom.') :
					(known ? _('Install the runtime dependencies below first — then this switch becomes available.') :
						_('Runtime dependencies could not be checked. Reload the page and try again.')));
			var toggleSub = managedToggle.querySelector('.ikev2-toggle-sub');
			if (toggleSub)
				toggleSub.textContent = !configLoaded ?
					_('Unavailable until current router settings load.') :
					(ready ?
						_('Creates and owns routing, firewall and PBR on the router.') :
						(known ? _('Available after runtime dependencies are installed.') :
							_('Available after the runtime check succeeds.')));
			common.setPill(headerPill,
				!configLoaded ? _('Unavailable') :
					(value.configured === '1' ? _('Configured') : _('Not configured')),
				!configLoaded ? 'warn' : (value.configured === '1' ? 'good' : 'warn'));
			common.setPill(pausePill,
				routingPaused ? _('Paused') : _('Routing active'),
				routingPaused ? 'warn' : 'good');
			pauseRouting.textContent = routingPaused ?
				_('Resume tunnel routing') : _('Pause tunnel routing');
			if (pauseDescription) {
				pauseDescription.textContent = routingPaused ?
					_('Routing is paused. Selected destinations leave through WAN without fail-closed protection.') :
					_('Pause sends selected traffic over WAN and temporarily disables fail-closed protection.');
			}
			domainDetail.textContent = domainRuntime.detail;
			common.setPill(domainPill, domainRuntime.label, domainRuntime.tone);
			common.setPill(depsPill,
				ready ? _('Ready') : (known ? _('Dependencies missing') : _('Check unavailable')),
				ready ? 'good' : (known ? 'bad' : 'warn'));
			installDeps.style.display = known && !ready ? '' : 'none';
			removeDeps.style.display = ready ? '' : 'none';
			common.setPill(ipv6FailfastPill,
				value.ipv6_failfast === 'active' ? _('Active') :
					(value.ipv6_failfast === 'na' ? _('Not needed') : _('Off')),
				value.ipv6_failfast === 'active' ? 'good' : 'neutral');
			renderDependencyChecks();
		}

		function refreshSetupState() {
			return Promise.all([
				common.execChecked(helper, [ 'get' ], _('Unable to refresh configuration')),
				common.execChecked(helper, [ 'doctor-ui' ], _('Unable to refresh system readiness'))
			]).then(function(results) {
				value = common.parseKeyValues(results[0].stdout || '');
				doctor = common.parseKeyValues(results[1].stdout || '');
				updateSetupState();
			});
		}

		// ── Network selectors ────────────────────────────────────────────
		var wanField, protectedField;

		wanField = common.choiceWithCustom(value.wan_interface, netList.map(function(o) {
			return { value: o.name, label: o.name + ' — ' + o.cidr };
		}), { placeholder: 'wan' });
		protectedField = common.multiChoiceWithCustom(value.source_interfaces,
			netList.filter(function(o) { return o.name !== value.wan_interface; })
				.map(function(o) {
					return { value: o.name, name: o.name, meta: o.cidr };
				}),
			{
				placeholder: 'lan iot',
				customBelow: true
			});
		var protectedNode = protectedField.node;

		save.addEventListener('click', function() {
			if (!configLoaded)
				return;
			if (value.configured === '1' && !enabled.checked &&
			    !window.confirm(_('Disable managed mode? This removes IKEv2 routing, firewall, PBR rules and boot services. Use "Pause tunnel routing" instead to bypass the tunnel temporarily.'))) {
				enabled.checked = true;
				return;
			}
			var selectedWan = wanField.value();
			var protectedVal = protectedField.value().split(/\s+/).filter(function(name) {
				return name && name !== selectedWan;
			}).join(' ');
			var args = [
				'set-async',
				enabled.checked ? '1' : '0',
				selectedWan,
				protectedVal,
				dnsEnforce.checked ? '1' : '0',
				blockDot.checked ? '1' : '0',
				'0',
				blockDoh.checked ? '1' : '0',
				filterAaaa.checked ? '1' : '0',
				ipv4Only.checked ? '1' : '0',
				blockDoh.checked && blockDohHosts.checked ? '1' : '0'
			];
			return common.runJob({
				button: save,
				result: applyResult,
				busy: enabled.checked ? _('Applying configuration...') : _('Disabling...'),
				success: enabled.checked ? _('Applied') : _('Disabled'),
				failure: _('Apply failed'),
				startPath: helper,
				startArgs: args,
				statusPath: helper,
				statusArgs: [ 'action-status' ],
				timeout: 150000,
				timeoutMessage: _('The operation continues in the background. You can use the button again.'),
				onSuccess: function(st) {
					if (st && st.state !== 'timeout')
						return refreshSetupState();
				}
			});
		});

		installDeps.addEventListener('click', function() {
			if (!window.confirm(_('Install missing runtime packages now? DNS/DHCP may restart briefly while dnsmasq-full replaces dnsmasq.')))
				return;
			runDepsJob(installDeps, 'install-deps', depsResult,
				_('Dependencies installed. Rechecking...'), refreshSetupState);
		});

		pauseRouting.addEventListener('click', function() {
			var wasPaused = routingPaused;
			var verb = wasPaused ? 'routing-resume-async' : 'routing-pause-async';
			return common.runJob({
				button: pauseRouting,
				result: pauseResult,
				busy: wasPaused ? _('Resuming tunnel routing...') : _('Pausing tunnel routing...'),
				success: wasPaused ?
					_('Tunnel routing resumed.') :
					_('Tunnel routing paused; selected traffic uses WAN.'),
				failure: _('Operation failed'),
				startPath: helper,
				startArgs: [ verb ],
				statusPath: helper,
				statusArgs: [ 'action-status' ],
				timeout: 150000,
				timeoutMessage: _('The operation continues in the background. You can use the button again.'),
				onSuccess: function(st) {
					if (st && st.state !== 'timeout')
						return refreshSetupState();
				}
			});
		});

		removeDeps.addEventListener('click', function() {
			if (!window.confirm(_('Reset the app and prepare it for removal? All app functions stop; its settings, users, secrets, generated files and app-owned dependencies are removed. Pre-install DNS/DHCP is restored. Shared packages required by other software are kept.')))
				return;
			runDepsJob(removeDeps, 'remove-deps', depsResult,
				_('Application reset completed.'), refreshSetupState);
		});

		var backupResult = common.inlineResult();
		var backupExport = E('button', {
			'class': 'cbi-button cbi-button-action',
			'type': 'button'
		}, [ _('Export backup') ]);
		var backupFile = E('input', {
			'type': 'file',
			'accept': '.txt,.uci,.conf',
			'style': 'display:none'
		});
		var backupImport = E('button', {
			'class': 'cbi-button cbi-button-action',
			'type': 'button'
		}, [ _('Restore backup') ]);
		backupExport.addEventListener('click', function() {
			return common.runAction({
				button: backupExport,
				result: backupResult,
				busy: _('Exporting...'),
				failure: _('Export failed'),
				run: function() {
					return common.execChecked(helper, [ 'config-export' ], _('Export failed'))
						.then(function(response) {
							var text = (response && response.stdout) || '';
							if (!text.trim())
								throw new Error(_('Backup data is empty'));
							var blob = new Blob([ text ], { type: 'text/plain;charset=utf-8' });
							var url = URL.createObjectURL(blob);
							var link = E('a', { 'href': url, 'download': 'ikevwrt-backup.txt' });
							document.body.appendChild(link);
							link.click();
							link.remove();
							window.setTimeout(function() { URL.revokeObjectURL(url); }, 1000);
							backupResult.ok(_('Backup downloaded (credentials excluded).'));
						});
				}
			});
		});
		backupImport.addEventListener('click', function() { backupFile.click(); });
		backupFile.addEventListener('change', function() {
			var file = backupFile.files && backupFile.files[0];
			backupFile.value = '';
			if (!file)
				return;
			if (!file.size || file.size > 524288) {
				backupResult.err(_('Backup file must be 512 KiB or smaller.'));
				return;
			}
			if (!window.confirm(_('Restore settings from this backup? Existing routing, device, and domain rules will be replaced.')))
				return;
			return new Promise(function(resolve, reject) {
				var reader = new FileReader();
				reader.onload = function() { resolve(reader.result); };
				reader.onerror = function() { reject(reader.error || new Error(_('Unable to read backup file'))); };
				reader.readAsText(file);
			}).then(function(content) {
				var token = common.inputToken();
				return fs.write('/tmp/ikev2-manager-backup-' + token + '.in', content, 384).then(function() {
					return common.runJob({
						button: backupImport,
						result: backupResult,
						busy: _('Restoring backup...'),
						success: _('Backup restored.'),
						failure: _('Restore failed'),
						startPath: helper,
						startArgs: [ 'config-import-async', token ],
						statusPath: helper,
						statusArgs: [ 'action-status' ],
						timeout: 180000,
						onSuccess: function(st) {
							if (st && st.state !== 'timeout')
								return refreshSetupState();
						}
					});
				});
			}).catch(function(error) {
				backupResult.err(common.errorMessage(error, _('Restore failed')));
			});
		});

		updateSetupState();
		if (data[1].pending) {
			depsResult.busy(_('Checking runtime dependencies...'));
			var retryGet = configLoaded ? Promise.resolve(null) :
				L.resolveDefault(fs.exec(helper, [ 'get' ]), { stdout: '' });
			Promise.all([
				L.resolveDefault(fs.exec(helper, [ 'doctor-ui' ]), {
					stdout: 'diagnostic_status=unavailable\ndependencies_ok=unknown\n'
				}),
				retryGet
			]).then(function(responses) {
				doctor = common.parseKeyValues(responses[0].stdout || '');
				var reloaded = false;
				if (responses[1]) {
					var nextValue = common.parseKeyValues(responses[1].stdout || '');
					if (nextValue.configured === '0' || nextValue.configured === '1') {
						value = nextValue;
						reloaded = true;
					}
				}
				depsResult.clear();
				updateSetupState(reloaded);
			});
		}

		return E([
			common.styles(),
			E('div', { 'class': 'ikev2-page' }, [
				common.header(_('IKEv2 Manager Overview'),
					'',
					[ versionPill, headerPill ]),
				E('section', { 'class': 'ikev2-section' }, [
					E('div', { 'class': 'ikev2-section-head' }, [
						E('div', {}, [
							E('h3', {}, [ _('Managed mode') ]),
							managedDescription
						])
					]),
					managedToggle,
					E('div', { 'class': 'ikev2-health-row', 'style': 'margin-top:16px' }, [
						E('span', { 'class': 'ikev2-health-copy' }, [
							E('strong', {}, [ _('Domain routing engine') ]),
							domainDetail
						]),
						domainPill
					])
				]),
				pauseSection,
				common.section(_('Runtime dependencies'),
					'',
					E('div', {}, [
						depsChecks,
						E('div', { 'class': 'ikev2-actions end', 'style': 'margin-top:16px' }, [
							depsResult.node,
							installDeps,
							removeDeps
						])
					]),
					depsPill),
				common.section(_('Network integration'),
					'',
					E('div', {}, [
						E('div', { 'class': 'ikev2-form-grid' }, [
							common.fieldLabel(_('WAN network')),
							wanField.node
						]),
						E('div', { 'style': 'margin-top:20px' }, [
							common.fieldLabel(_('Protected networks')),
							E('div', { 'style': 'margin-top:8px' }, [ protectedNode ])
						])
					])),
				common.section(_('Device rules'),
					this.zapretInstalled ?
						_('Exclusions can bypass PBR, DNS interception and Zapret independently.') :
						_('Exclusions can bypass PBR and DNS interception independently.'),
					self.renderDevicePolicies(data[3].stdout, data[4].stdout, data[5].stdout)),
				common.section(_('DNS policy'),
					null,
					E('div', {}, [
						E('div', { 'class': 'ikev2-two-col' }, [
							common.toggleRow(dnsEnforce, _('Redirect plain DNS'),
								_('Port 53 to router')),
							common.toggleRow(blockDot, _('Block DNS-over-TLS'),
								_('Port 853 from protected networks')),
							common.toggleRow(blockDoh, _('Block DNS-over-HTTPS'),
								_('Known resolver IPs on port 443 from protected networks')),
							common.toggleRow(blockDohHosts, _('Block known DoH hostnames'),
								_('Blocks these names for every client using the router resolver')),
							common.toggleRow(filterAaaa, _('Filter AAAA records'),
								_('Drop IPv6 DNS answers on IPv4-only networks'))
						]),
						encryptedDnsHint,
						E('div', { 'style': 'margin-top:12px' }, [
							common.toggleRow(ipv4Only, _('IPv4-only routing'),
								_('Skip IPv6 PBR tables and sets when there is no IPv6 WAN'))
						]),
						E('div', { 'class': 'ikev2-health-row', 'style': 'margin-top:12px' }, [
							E('span', { 'class': 'ikev2-health-copy' }, [
								E('strong', {}, [ _('IPv6 fail-fast') ]),
								E('span', { 'class': 'ikev2-toggle-sub' }, [
									_('Drop to IPv4 when there is no IPv6 WAN') ])
							]),
							ipv6FailfastPill
						])
					])),
				E('details', { 'class': 'ikev2-dns-disclosure' }, [
					E('summary', {}, [ _('Backup and restore') ]),
					E('div', { 'class': 'ikev2-dns-disclosure-body' }, [
						E('p', { 'class': 'ikev2-panel-note' }, [
							_('Export settings, device rules, and custom lists without VPN credentials or private keys.')
						]),
						E('div', { 'class': 'ikev2-actions' }, [
							backupExport,
							backupImport,
							backupFile,
							backupResult.node
						])
					])
				]),
				E('div', { 'class': 'ikev2-actions end ikev2-save-bar' }, [
					applyResult.node,
					save
				])
			])
		]);
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
