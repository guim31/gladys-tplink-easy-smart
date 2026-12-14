// -----------------------------------------------------------------------------
// Normalization of the configuration: addresses, credentials, ports followed,
// interval, PoE control and language.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG, normalizeConfig, parseHost, parsePorts } from '../src/config.js';

test('addresses as typed', () => {
  assert.deepEqual(parseHost('192.0.2.10'), { host: '192.0.2.10', port: 80, label: '192.0.2.10' });
  assert.deepEqual(parseHost(' http://Switch.lan:8080/ '), {
    host: 'switch.lan',
    port: 8080,
    label: 'switch.lan:8080',
  });
  for (const bad of ['', 'https://192.0.2.10', 'admin:pw@192.0.2.10', '192.0.2.10/x', 'a b']) {
    assert.equal(parseHost(bad), null, bad);
  }
});

test('several switches sharing the credentials; duplicates and blanks handled', () => {
  const config = normalizeConfig({
    hosts: '192.0.2.10, 192.0.2.11;192.0.2.10\nnot/valid',
    username: ' admin2 ',
    password: ' secret ',
  });
  assert.deepEqual(
    config.switches.map((s) => [s.label, s.username, s.password]),
    [
      ['192.0.2.10', 'admin2', ' secret '],
      ['192.0.2.11', 'admin2', ' secret '],
    ],
  );
  assert.deepEqual(config.invalidHosts, ['not/valid']);
  const noPassword = normalizeConfig({ hosts: '192.0.2.10' });
  assert.equal(noPassword.noPassword, true);
  assert.deepEqual(noPassword.switches, [], 'never contacted without a password');
  assert.deepEqual(normalizeConfig({ hosts: 'admin:pw@192.0.2.10' }).invalidHosts, ['…@…']);
  assert.equal(normalizeConfig({ username: '  ' }).switches.length, 0);
});

test('ports followed: ranges, lists, empty for every port', () => {
  assert.deepEqual(parsePorts(''), { ports: null, invalid: [] });
  assert.deepEqual([...parsePorts('1-3, 8;5').ports], [1, 2, 3, 8, 5]);
  assert.deepEqual(parsePorts('0, 3-1, x, 99').invalid, ['0', '3-1', 'x', '99']);
  assert.equal(parsePorts('x').ports, null);
});

test('defaults, and values from older form engines', () => {
  const config = normalizeConfig({});
  assert.equal(config.pollIntervalMs, Number(DEFAULT_CONFIG.poll_interval) * 1000);
  assert.equal(config.allowPoeControl, false);
  assert.equal(config.language, 'fr');
  assert.equal(config.ports, null);
  assert.equal(
    normalizeConfig({ hosts: '192.0.2.1', password: 'x' }).switches[0].username,
    'admin',
  );
  assert.equal(normalizeConfig({ allow_poe_control: 'true' }).allowPoeControl, true);
  assert.equal(normalizeConfig({ poll_interval: '300' }).pollIntervalMs, 300_000);
  assert.equal(normalizeConfig({ poll_interval: '7' }).pollIntervalMs, 60_000);
  assert.equal(normalizeConfig({ language: 'it' }).language, 'fr');
});
