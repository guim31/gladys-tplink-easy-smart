// -----------------------------------------------------------------------------
// The readers of the pages and the client of one switch, against the fake
// switch (both firmware generations): login, expired or stolen session,
// wrong password, too many users, password to change after a reset, PoE
// commands confirmed by the state read back.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SwitchClient, looksPoe } from '../src/tplink/client.js';
import { ERROR_KINDS } from '../src/tplink/errors.js';
import {
  parseLoginPage,
  parsePoeConfig,
  parsePortStatistics,
  parseSystemInfo,
  readVariables,
} from '../src/tplink/parse.js';
import { FakeSwitch, PASSWORD, USERNAME } from './helpers/fakeSwitch.js';

process.env.LOG_LEVEL ??= 'silent';

const page = (path) =>
  readFileSync(new URL(`./fixtures/switches/${path}`, import.meta.url), 'utf8');

async function start(t, model, options = {}) {
  const fake = await new FakeSwitch({ model, ...options }).listen();
  t.after(() => fake.close());
  const client = new SwitchClient({
    target: { host: '127.0.0.1', port: fake.port, label: fake.address },
    username: USERNAME,
    password: PASSWORD,
    timeoutMs: 2000,
    sleep: async () => {},
  });
  return { fake, client };
}

test('the system page of a real TL-SG108E', () => {
  assert.deepEqual(parseSystemInfo(page('TL-SG108E/SystemInfoRpm.htm')), {
    description: 'TL-SG108E',
    mac: '00:00:5E:00:53:08',
    ip: '192.0.2.30',
    firmware: '1.0.0 Build 20170717 Rel.42042(Beta)',
    hardware: 'TL-SG108E 3.0',
    model: 'TL-SG108E',
  });
});

test('the port statistics: link, speed and the four counters of each port', () => {
  const ports = parsePortStatistics(page('TL-SG108E/PortStatisticsRpm.htm'));
  assert.equal(ports.length, 8);
  assert.deepEqual(ports[0], {
    port: 1,
    enabled: true,
    link: true,
    speedMbps: 1000,
    halfDuplex: false,
    txGood: 812345,
    txBad: 0,
    rxGood: 654321,
    rxBad: 2,
  });
  assert.equal(ports[1].speedMbps, 100);
  assert.equal(ports[2].link, false);
  assert.equal(ports[7].rxGood, 6136738);
});

test('the PoE page: settings and measures per port, budget', () => {
  const poe = parsePoeConfig(page('TL-SG108PE/PoeConfigRpm.htm'));
  assert.equal(poe.ports.size, 4);
  assert.deepEqual(poe.ports.get(2), {
    port: 2,
    enabled: true,
    priority: 1,
    limit: 154,
    powerW: 6.2,
    voltageV: 52.2,
    currentMa: 119,
    status: 'on',
    pdClass: 2,
  });
  assert.equal(poe.ports.get(4).enabled, false);
  assert.deepEqual(poe.budget, { limitW: 64, consumptionW: 10.3, remainingW: 53.7 });
});

test('the variables are read, never evaluated, even from a hostile description', () => {
  const html = `<script>
var info_ds = {
descriStr:["lab;sw \\"q\\" var x=1; </script>"],
macStr:['00:00:5E:00:53:01'],
__proto__:[1]
};
var tip = "";
</script><script>var evil = 1;</script>`;
  const vars = readVariables(html);
  assert.equal(vars.info_ds.descriStr[0], 'lab;sw "q" var x=1; </script>');
  assert.equal(vars.tip, '');
  assert.equal(vars.evil, undefined, 'only the first block');
  assert.equal({}.polluted, undefined);
  assert.deepEqual(readVariables('<script>var n = new Array(\n1,\n0,0);</script>').n, [1, 0, 0]);
  assert.deepEqual({ ...readVariables('<html>no script</html>') }, {});
  assert.deepEqual({ ...readVariables('<script>var a = 1; var b = {broken</script>') }, { a: 1 });
  assert.deepEqual(parseLoginPage(page('TL-SG108E/logon.htm')), { error: 0 });
  assert.equal(parseLoginPage(page('TL-SG108E/SystemInfoRpm.htm')), null);
  assert.equal(parsePortStatistics('<script>var max_port_num = 5000000;</script>'), null);
});

test('PoE models are recognized by their name', () => {
  for (const model of ['TL-SG105PE', 'TL-SG108PE', 'TL-SG1016PE', 'TL-SG1210P']) {
    assert.ok(looksPoe(model), model);
  }
  for (const model of ['TL-SG105E', 'TL-SG108E', 'TL-SG116E', 'TL-SG1016DE', null]) {
    assert.ok(!looksPoe(model), model);
  }
});

for (const model of ['TL-SG108E', 'TL-SG108PE']) {
  test(`${model}: a reading logs in once, then keeps the session`, async (t) => {
    const { fake, client } = await start(t, model);
    const first = await client.read();
    assert.equal(first.mac, model === 'TL-SG108E' ? '00:00:5E:00:53:08' : '00:00:5E:00:53:10');
    assert.equal(first.ports.length, 8);
    assert.equal(first.poe === null, model === 'TL-SG108E');
    await client.read();
    assert.equal(fake.logins, 1);
    const logon = fake.requests.find((r) => r.path === '/logon.cgi');
    assert.equal(logon.body, `username=${USERNAME}&password=${PASSWORD}&logon=Login`);
    for (const request of fake.requests) {
      assert.match(request.referer, /^http:\/\/127\.0\.0\.1:\d+\//, 'a Referer always');
    }
    // No PoE page asked of a switch without PoE.
    assert.equal(
      fake.requests.some((r) => r.path === '/PoeConfigRpm.htm'),
      model === 'TL-SG108PE',
    );
  });

  test(`${model}: a browser takes the session, the next reading logs in again`, async (t) => {
    const { fake, client } = await start(t, model);
    await client.read();
    fake.browserLogin();
    const again = await client.read();
    assert.equal(again.ports.length, 8);
    assert.equal(fake.logins, 2);
  });
}

test('recent firmware: the cookie of the login page is sent with the login', async (t) => {
  const { fake, client } = await start(t, 'TL-SG108PE');
  await client.read();
  const logon = fake.requests.find((r) => r.path === '/logon.cgi');
  assert.match(logon.cookie, /^H_P_SSID=S/);
  assert.match(logon.referer, /\/Logout\.htm$/);
});

test('wrong password, too many users, password to change: clear errors, nothing forced', async (t) => {
  const wrong = await start(t, 'TL-SG108PE', { password: 'other' });
  await assert.rejects(wrong.client.read(), { kind: ERROR_KINDS.AUTH });
  assert.equal(wrong.fake.logins, 1, 'one attempt only');

  const full = await start(t, 'TL-SG108E');
  full.fake.refuseSessions = true;
  await assert.rejects(full.client.read(), { kind: ERROR_KINDS.SESSIONS });

  const reset = await start(t, 'TL-SG108E');
  reset.fake.passwordChange = true;
  await assert.rejects(reset.client.read(), { kind: ERROR_KINDS.PASSWORD_CHANGE });
  assert.equal(reset.fake.logins, 0, 'never a POST that would set the password');
});

test('nothing at the address, or another web server', async (t) => {
  const client = new SwitchClient({
    target: { host: '127.0.0.1', port: 9, label: '127.0.0.1:9' },
    username: USERNAME,
    password: PASSWORD,
    timeoutMs: 1000,
  });
  await assert.rejects(client.read(), { kind: ERROR_KINDS.UNREACHABLE });

  const { fake, client: other } = await start(t, 'TL-SG108E');
  fake.loginPage = () => '<html><body>Some router</body></html>';
  await assert.rejects(other.read(), { kind: ERROR_KINDS.UNSUPPORTED });
  assert.equal(
    fake.requests.filter((r) => r.path === '/logon.cgi').length,
    0,
    'the credentials are never sent to another server',
  );
});

test('a login silently ignored ends in an error, not a loop', async (t) => {
  const { fake, client } = await start(t, 'TL-SG108PE');
  fake.logon = (request, response) => {
    fake.logins += 1;
    return fake.send(response, 200, fake.loginPage(0));
  };
  await assert.rejects(client.read(), { kind: ERROR_KINDS.PROTOCOL });
  assert.equal(fake.logins, 2);
});

test('PoE off then on: the settings of the port sent back, the result read back', async (t) => {
  const { fake, client } = await start(t, 'TL-SG108PE');
  await client.read();
  const after = await client.setPoe(2, false);
  assert.equal(after.ports.get(2).enabled, false);
  assert.deepEqual(fake.posts.at(-1), {
    name_pstate: '1',
    name_ppriority: '2',
    name_ppowerlimit: '4',
    name_ppowerlimit2: '(15.4w)',
    sel_2: '1',
    applay: 'Apply',
  });
  await client.setPoe(3, true);
  // A manual limit (25.5 W) is sent back as such.
  assert.equal(fake.posts.at(-1).name_ppowerlimit, '6');
  assert.equal(fake.posts.at(-1).name_ppowerlimit2, '25.5');
  await client.setPoe(1, true);
  assert.equal(fake.posts.at(-1).name_ppowerlimit, '1');
  assert.equal(fake.posts.at(-1).name_ppowerlimit2, undefined);
});

test('a PoE command the switch does not apply is reported, not assumed', async (t) => {
  const { fake, client } = await start(t, 'TL-SG108PE');
  fake.ignorePoe = true;
  await assert.rejects(client.setPoe(1, false), { kind: ERROR_KINDS.NOT_APPLIED });
  await assert.rejects(client.setPoe(4, true), { kind: ERROR_KINDS.NOT_APPLIED });
  await assert.rejects(client.setPoe(5, true), { kind: ERROR_KINDS.PROTOCOL });
});

test('older firmware drops the connection after a command: the state read back decides', async (t) => {
  const { fake, client } = await start(t, 'TL-SG108PE');
  fake.resetAfterPost = true;
  const after = await client.setPoe(1, false);
  assert.equal(after.ports.get(1).enabled, false);
  fake.ignorePoe = true;
  await assert.rejects(client.setPoe(1, true), { kind: ERROR_KINDS.NOT_APPLIED });
});

test('restart: off, a pause, on', async (t) => {
  const { fake, client } = await start(t, 'TL-SG108PE');
  const pauses = [];
  client.sleep = async (ms) => pauses.push(ms);
  await client.cyclePoe(2, 5000);
  assert.deepEqual(
    fake.posts.map((p) => p.name_pstate),
    ['1', '2'],
  );
  assert.deepEqual(pauses, [5000]);
});

test('older firmware, a session left open (restart without logout): used, no failure', async (t) => {
  const { fake, client } = await start(t, 'TL-SG108E');
  await client.read();
  const fresh = new SwitchClient({
    target: client.target,
    username: USERNAME,
    password: PASSWORD,
    timeoutMs: 2000,
  });
  const reading = await fresh.read();
  assert.equal(reading.ports.length, 8);
  assert.equal(fake.logins, 1, 'no new login needed');
});

test('a PoE command answered by a redirection: the state read back decides', async (t) => {
  const { fake, client } = await start(t, 'TL-SG108PE');
  const handle = fake.handle.bind(fake);
  fake.handle = async (request, response) => {
    if (request.url === '/poe_port_config.cgi') {
      const body = await new Promise((resolve) => {
        const chunks = [];
        request.on('data', (c) => chunks.push(c));
        request.on('end', () => resolve(Buffer.concat(chunks).toString()));
      });
      fake.setPoe(Number(/sel_(\d+)/.exec(body)[1]), /name_pstate=2/.test(body));
      response.writeHead(302, { Location: '/PoeConfigRpm.htm' });
      return response.end();
    }
    return handle(request, response);
  };
  const after = await client.setPoe(1, false);
  assert.equal(after.ports.get(1).enabled, false);
});

test('restart: the "on" is retried, and a port left off is said so', async (t) => {
  const { fake, client } = await start(t, 'TL-SG108PE');
  let refusals = 1;
  const setPoe = fake.setPoe.bind(fake);
  fake.setPoe = (port, on) => {
    if (on && refusals > 0) {
      refusals -= 1;
      return; // the first "on" is not applied
    }
    setPoe(port, on);
  };
  const after = await client.cyclePoe(2, 10);
  assert.equal(after.ports.get(2).enabled, true);
  assert.deepEqual(
    fake.posts.map((p) => p.name_pstate),
    ['1', '2', '2'],
  );

  refusals = 10;
  await assert.rejects(client.cyclePoe(1, 10), { kind: ERROR_KINDS.POE_LEFT_OFF });
  assert.deepEqual(
    fake.posts.slice(3).map((p) => p.name_pstate),
    ['1', '2', '2', '2'],
  );

  // The "off" read back fails (the switch went silent): the "on" is still tried.
  fake.setPoe = setPoe;
  fake.ignorePoe = true;
  await assert.rejects(client.cyclePoe(2, 10), { kind: ERROR_KINDS.NOT_APPLIED });
  assert.deepEqual(
    fake.posts.slice(7).map((p) => p.name_pstate),
    ['1', '2'],
  );
});

test('logout closes the session', async (t) => {
  const { fake, client } = await start(t, 'TL-SG108E');
  await client.read();
  await client.logout();
  assert.equal(fake.session, null);
  assert.equal(fake.requests.at(-1).path, '/Logout.htm');
});
