// -----------------------------------------------------------------------------
// The hub against fake switches and the SDK's fake Gladys: discovery (the
// switch and its ports), states and packet rates, the scene triggers, the
// connection status, the PoE commands (refused unless allowed), the scene
// actions, the widget and the connection test.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { configFor, createAll, createWorld, ids, later, portIdsOf } from './helpers/world.js';

async function world(t, options) {
  const w = await createWorld(options);
  t.after(() => w.close());
  return w;
}

const deviceOf = (w, externalId) =>
  w.fake.discoveredDevices.find((d) => d.external_id === externalId);

const poeFeature = (w, port) => {
  const device = deviceOf(w, portIdsOf(w.gladys, port).device);
  return { device, feature: device.features.find((f) => f.external_id.endsWith(':poe')) };
};

test('the switch and one device per port, their states published once added', async (t) => {
  const w = await world(t);
  const devices = w.fake.discoveredDevices;
  assert.equal(devices.length, 9);
  const sw = deviceOf(w, ids(w.gladys).device);
  assert.equal(sw.name, 'Garage');
  assert.equal(sw.model, 'TP-Link TL-SG108PE 5.0');
  assert.equal(sw.should_poll, false);
  assert.deepEqual(sw.params, [
    { name: 'SWITCH_ADDRESS', value: w.switch.address },
    { name: 'MAC_ADDRESS', value: '00:00:5E:00:53:10' },
    { name: 'FIRMWARE', value: '1.0.0 Build 20230218 Rel.50633' },
  ]);
  assert.deepEqual(
    sw.features.map((f) => f.name),
    ['Online', 'Ports up', 'PoE power (total)'],
  );
  const port1 = deviceOf(w, portIdsOf(w.gladys, 1).device);
  assert.equal(port1.name, 'Garage port 1');
  assert.deepEqual(
    port1.features.map((f) => f.external_id.split(':').at(-1)),
    ['link', 'speed', 'rx_packets', 'tx_packets', 'errors', 'poe', 'poe_power'],
  );
  assert.equal(deviceOf(w, portIdsOf(w.gladys, 5).device).features.length, 5, 'no PoE on port 5');
  assert.equal(w.fake.states.length, 0, 'nothing published before the devices are added');

  await createAll(w);
  const s = ids(w.gladys);
  const p = (port) => portIdsOf(w.gladys, port);
  assert.equal(w.fake.lastState(s.feature('online')), 1);
  assert.equal(w.fake.lastState(s.feature('ports_up')), 4);
  assert.equal(w.fake.lastState(s.feature('poe_power')), 10.3);
  assert.equal(w.fake.lastState(p(1).feature('link')), 1);
  assert.equal(w.fake.lastState(p(1).feature('speed')), 100);
  assert.equal(w.fake.lastState(p(3).feature('speed')), 1000);
  assert.equal(w.fake.lastState(p(4).feature('link')), 0);
  assert.equal(w.fake.lastState(p(4).feature('poe')), 0);
  assert.equal(w.fake.lastState(p(2).feature('poe_power')), 6.2);
  assert.equal(w.fake.lastState(p(3).feature('errors')), 0);
  assert.equal(w.fake.lastState(p(1).feature('rx_packets')), undefined, 'two readings needed');

  // The second capture of the counters, one minute later: packets per second.
  w.switch.capture = 1;
  await later(w, 1);
  assert.equal(w.fake.lastState(p(1).feature('tx_packets')), 50);
  assert.equal(w.fake.lastState(p(1).feature('rx_packets')), 25);
  assert.equal(w.fake.lastState(p(4).feature('rx_packets')), 0);
  assert.equal(w.fake.lastState(p(3).feature('errors')), 3);
  // Nothing changed but the rates (now 0): only those are published again.
  const count = w.fake.states.length;
  await later(w, 1);
  const again = w.fake.states.slice(count);
  assert.ok(again.length > 0 && again.length <= 8, `${again.length} states`);
});

test('only the ports followed get a device; the switch still counts every port', async (t) => {
  const w = await world(t, { extraConfig: { ports: '1-2, 5' } });
  assert.deepEqual(
    w.fake.discoveredDevices.map((d) => d.name),
    ['Garage', 'Garage port 1', 'Garage port 2', 'Garage port 5'],
  );
  await createAll(w);
  assert.equal(w.fake.lastState(ids(w.gladys).feature('ports_up')), 4);
});

test('the states are published again when a device is added after its first reading', async (t) => {
  const w = await world(t);
  await later(w, 1);
  await w.fake.deviceCreated(deviceOf(w, portIdsOf(w.gladys, 1).device));
  assert.equal(w.fake.lastState(portIdsOf(w.gladys, 1).feature('link')), 1);
  assert.ok(w.fake.widgetRefreshes.includes('switch'));
});

test('"port down" fires once per transition, with the names given in Gladys', async (t) => {
  const w = await world(t);
  const port = deviceOf(w, portIdsOf(w.gladys, 3).device);
  await w.fake.deviceCreated({ ...port, name: 'NAS' });
  w.switch.setPortDown(3);
  await later(w, 1);
  await later(w, 1);
  const events = w.fake.sceneEvents.filter((e) => e.key === 'port_down');
  assert.equal(events.length, 1);
  assert.deepEqual(events[0].data, {
    switch: ids(w.gladys).device,
    switch_name: 'Garage',
    port: 3,
    port_name: 'NAS',
  });
  w.switch.setPortDown(3, false);
  await later(w, 1);
  assert.equal(w.fake.sceneEvents.filter((e) => e.key === 'port_down').length, 1);
});

test('"switch unreachable" after two readings without answer, then "switch reachable again"', async (t) => {
  const w = await world(t);
  await createAll(w);
  w.switch.offline = true;
  await later(w, 1);
  assert.equal(w.fake.sceneEvents.length, 0, 'one missed reading is not an outage');
  await later(w, 1);
  const down = w.fake.sceneEvents.filter((e) => e.key === 'switch_unreachable');
  assert.equal(down.length, 1);
  assert.equal(down[0].data.switch, ids(w.gladys).device);
  assert.equal(w.fake.lastState(ids(w.gladys).feature('online')), 0);
  const unreachable = w.fake.transports.flat().filter((e) => e.transport === 'unreachable');
  assert.equal(unreachable.length, 9, 'the switch and its 8 ports');
  w.switch.offline = false;
  await later(w, 10);
  const back = w.fake.sceneEvents.filter((e) => e.key === 'switch_back');
  assert.equal(back.length, 1);
  assert.equal(back[0].data.down_minutes, 11);
  assert.equal(w.fake.lastState(ids(w.gladys).feature('online')), 1);
  assert.equal(w.fake.connectionStatus.connected, true);
});

test('connection status: what is missing, in the four languages', async (t) => {
  const empty = await world(t, { config: {} });
  assert.equal(empty.fake.connectionStatus.connected, false);
  assert.match(empty.fake.connectionStatus.message.fr, /adresse et le mot de passe/);
  const invalid = await world(t, { config: { hosts: 'https://bad host', password: 'x' } });
  assert.match(invalid.fake.connectionStatus.message.en, /not understood/);
  const noPassword = await world(t, { config: { hosts: '192.0.2.5' } });
  assert.match(noPassword.fake.connectionStatus.message.de, /Passwort der Weboberfläche/);
  const ports = await world(t, { extraConfig: { ports: '1-3, 9-4' } });
  assert.match(ports.fake.connectionStatus.message.es, /Puertos no válidos: 9-4/);
});

test('a refused password is shown, not retried at every reading', async (t) => {
  const w = await world(t, { extraConfig: { password: 'wrong' } });
  const status = w.fake.connectionStatus;
  assert.equal(status.connected, false);
  assert.deepEqual(Object.keys(status.message).sort(), ['de', 'en', 'es', 'fr']);
  assert.match(status.message.fr, /mot de passe refusé/);
  const logins = w.switch.logins;
  await later(w, 1);
  await later(w, 1);
  assert.equal(w.switch.logins, logins, 'no new attempt before the retry delay');
  await later(w, 5);
  assert.equal(w.switch.logins, logins + 1);
});

test('a switch after a reset asks for a new password: said, and never sent', async (t) => {
  const w = await world(t, { connect: false });
  w.switch.passwordChange = true;
  await w.gladys.connect();
  await w.app.ready;
  assert.match(w.fake.connectionStatus.message.en, /asks for a new password/);
  assert.equal(w.switch.passwordSet, undefined);
});

test('PoE control off (the default): every command is refused in red', async (t) => {
  const w = await world(t);
  await createAll(w);
  const { device, feature } = poeFeature(w, 1);
  assert.equal(feature.read_only, false, 'published controllable, refused by the hub');
  const ack = await w.fake.setValue(device, feature, 0);
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /Autoriser la commande du PoE/);
  const sw = ids(w.gladys).device;
  for (const [key, fields] of [
    ['set_poe_port', { switch: sw, port: 1, state: 'off' }],
    ['power_cycle_poe_port', { switch: sw, port: 1 }],
  ]) {
    const sceneAck = await w.fake.sceneAction(key, fields);
    assert.equal(sceneAck.success, false, key);
    assert.match(sceneAck.error.fr, /commande du PoE est désactivée/, key);
  }
  assert.equal(w.switch.posts.length, 0, 'nothing reached the switch');
});

test('PoE control allowed: the feature, the scene actions and their failures', async (t) => {
  const w = await world(t, { extraConfig: { allow_poe_control: true } });
  await createAll(w);
  const { device, feature } = poeFeature(w, 2);
  assert.equal(feature.read_only, false);
  assert.equal(feature.has_feedback, true);
  let ack = await w.fake.setValue(device, feature, 0);
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  assert.equal(ack.data.fr, 'Garage : PoE du port 2 coupé.');
  assert.equal(w.fake.lastState(feature.external_id), 0, 'confirmed by the page read back');
  assert.equal(w.fake.lastState(portIdsOf(w.gladys, 2).feature('poe_power')), 0);
  await later(w, 1);
  assert.equal(w.fake.lastState(feature.external_id), 0);
  assert.equal(w.fake.sceneEvents.filter((e) => e.key === 'port_down').length, 0);

  const sw = ids(w.gladys).device;
  ack = await w.fake.sceneAction('set_poe_port', { switch: sw, port: 2, state: 'on' });
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  ack = await w.fake.sceneAction('power_cycle_poe_port', { switch: sw, port: 4 });
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  assert.deepEqual(
    w.switch.posts.slice(-2).map((post) => [post.sel_4, post.name_pstate]),
    [
      ['1', '1'],
      ['1', '2'],
    ],
  );
  assert.deepEqual(w.sleeps, [5000]);
  // A port device chosen instead of the switch: its own port, never another.
  ack = await w.fake.sceneAction('set_poe_port', {
    switch: portIdsOf(w.gladys, 1).device,
    port: 1,
    state: 'off',
  });
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  assert.equal(w.switch.posts.at(-1).sel_1, '1');
  const posts = w.switch.posts.length;
  ack = await w.fake.sceneAction('set_poe_port', {
    switch: portIdsOf(w.gladys, 1).device,
    port: 3,
    state: 'off',
  });
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /Cet appareil est le port 1, pas le port 3/);
  assert.equal(w.switch.posts.length, posts);

  // A port without PoE, an unknown switch, a read-only feature: refused in red.
  ack = await w.fake.sceneAction('power_cycle_poe_port', { switch: sw, port: 6 });
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /port 6 de ce switch n'a pas de PoE/);
  ack = await w.fake.sceneAction('power_cycle_poe_port', { switch: 'ext:other:switch:x', port: 1 });
  assert.equal(ack.success, false);
  assert.match(ack.error.en, /Switch not found/);
  const link = device.features.find((f) => f.external_id.endsWith(':link'));
  ack = await w.fake.setValue(device, link, 0);
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /Lecture seule/);

  // Not applied by the switch, or no answer: a red message naming the switch.
  w.switch.ignorePoe = true;
  ack = await w.fake.sceneAction('set_poe_port', { switch: sw, port: 2, state: 'off' });
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /^Garage : le switch n'a pas appliqué la commande/);
  w.switch.offline = true;
  ack = await w.fake.sceneAction('power_cycle_poe_port', { switch: sw, port: 1 });
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /ne répond pas/);
});

test('a PoE command never fires "port down" for its port (no scene loop)', async (t) => {
  const w = await world(t, { extraConfig: { allow_poe_control: true } });
  await createAll(w);
  await w.fake.sceneAction('power_cycle_poe_port', { switch: ids(w.gladys).device, port: 1 });
  w.switch.setPortDown(1);
  w.switch.setPortDown(2);
  await later(w, 1);
  const events = w.fake.sceneEvents.filter((e) => e.key === 'port_down');
  assert.deepEqual(
    events.map((e) => e.data.port),
    [2],
    'port 2 went down on its own, port 1 after the command',
  );
});

test('set_poe_port takes "on" or "off" only: anything else never cuts the power', async (t) => {
  const w = await world(t, { extraConfig: { allow_poe_control: true } });
  for (const state of ['', 'OFFF', '0', undefined]) {
    const ack = await w.fake.sceneAction('set_poe_port', {
      switch: ids(w.gladys).device,
      port: 1,
      state,
    });
    assert.equal(ack.success, false, String(state));
  }
  assert.equal(w.switch.posts.length, 0);
});

test('the widget: valid content, the restart button only when PoE control is allowed', async (t) => {
  const off = await world(t);
  let ack = await off.fake.widgetGet('switch', { settings: {}, language: 'fr' });
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  assert.deepEqual(validateWidgetContent(ack.data.content), []);
  assert.equal(
    ack.data.content.components.some((c) => c.type === 'button'),
    false,
  );
  const status = ack.data.content.components.find((c) => c.type === 'status');
  assert.equal(status.items.length, 4, 'the connected ports');
  assert.equal(status.items[0].label, 'Port 1');
  assert.equal(status.items[0].value, '100 Mbit/s · 4.1 W');

  const on = await world(t, { extraConfig: { allow_poe_control: true } });
  ack = await on.fake.widgetGet('switch', { settings: { ports: 'all' }, language: 'en' });
  assert.deepEqual(validateWidgetContent(ack.data.content), []);
  assert.equal(ack.data.content.components.find((c) => c.type === 'status').items.length, 8);
  const button = ack.data.content.components.find((c) => c.type === 'button');
  assert.equal(button.action.confirm, true);
  assert.equal(button.action.fields[0].options.length, 4, 'the PoE ports');
  ack = await on.fake.widgetAction('switch', 'power_cycle', button.action.params, {
    settings: {},
    values: { port: '3' },
  });
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  assert.equal(on.switch.posts.at(-1).sel_3, '1');
  ack = await on.fake.widgetAction('switch', 'power_cycle', button.action.params, { settings: {} });
  assert.equal(ack.success, false, 'an older core sends no values');
  ack = await on.fake.widgetGet('switch', { settings: { show_restart: false }, language: 'en' });
  assert.equal(
    ack.data.content.components.some((c) => c.type === 'button'),
    false,
  );
});

test('the widget of a switch without PoE, and of an unreachable one', async (t) => {
  const w = await world(t, { models: ['TL-SG108E'] });
  let ack = await w.fake.widgetGet('switch', { settings: { ports: 'all' }, language: 'de' });
  assert.deepEqual(validateWidgetContent(ack.data.content), []);
  assert.equal(ack.data.content.components.find((c) => c.type === 'status').items.length, 8);
  w.switch.offline = true;
  await later(w, 1);
  ack = await w.fake.widgetGet('switch', { settings: {}, language: 'es' });
  assert.deepEqual(validateWidgetContent(ack.data.content), []);
  assert.ok(
    ack.data.content.components.some((c) => c.type === 'text' && /no responde/.test(c.text)),
  );
});

test('"Test the connection" reports every switch, and fails in red when one fails', async (t) => {
  const w = await world(t, { models: ['TL-SG108PE', 'TL-SG108E'] });
  let ack = await w.fake.action('test_connection', {});
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  assert.match(
    ack.data.message.fr,
    /Garage \(127\.0\.0\.1:\d+\) : TL-SG108PE 5\.0, firmware 1\.0\.0 Build 20230218 Rel\.50633, 4 ports actifs sur 8/,
  );
  assert.match(ack.data.message.fr, /PoE : 10\.3 W sur 4 ports/);
  assert.match(ack.data.message.en, /TP-Link TL-SG108E \(127\.0\.0\.1:\d+\): TL-SG108E 3\.0/);
  w.switches[1].password = 'changed';
  ack = await w.fake.action('test_connection', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.en, /password refused by the switch/);
});

test('a switch removed from the configuration is logged out', async (t) => {
  const w = await world(t, { models: ['TL-SG108PE', 'TL-SG108E'] });
  assert.equal(w.switches[1].session, 'ip');
  await w.fake.configUpdated(configFor([w.switches[0]], { language: 'en' }));
  assert.equal(w.switches[1].session, null);
  assert.equal(w.fake.discoveredDevices.length, 9);
});

test('no "port down" burst when a switch comes back from an outage', async (t) => {
  const w = await world(t);
  w.switch.offline = true;
  await later(w, 1);
  w.switch.setPortDown(1);
  w.switch.offline = false;
  await later(w, 1);
  await later(w, 1);
  assert.equal(w.fake.sceneEvents.filter((e) => e.key === 'port_down').length, 0);
});

test('PoE page failing at the first reading: nothing published without the PoE', async (t) => {
  const w = await world(t, { connect: false });
  const original = w.switch.render.bind(w.switch);
  w.switch.render = (name) =>
    name === 'PoeConfigRpm.htm' ? '<script>var x = 1;</script>' : original(name);
  await w.gladys.connect();
  await w.app.ready;
  // "no data" on the first probe: taken as a switch without PoE.
  assert.equal(w.fake.discoveredDevices.length, 9);
  assert.ok(
    w.fake.discoveredDevices.every((d) => !d.features.some((f) => f.external_id.endsWith(':poe'))),
  );
});

test('a packet rate going to 0 or leaving 0 is always published', async (t) => {
  const w = await world(t);
  await createAll(w);
  w.switch.capture = 1;
  await later(w, 1);
  const rx = portIdsOf(w.gladys, 1).feature('rx_packets');
  assert.equal(w.fake.lastState(rx), 25);
  await later(w, 1);
  assert.equal(w.fake.lastState(rx), 0);
});
