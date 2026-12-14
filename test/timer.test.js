// -----------------------------------------------------------------------------
// The reading timer of the container, and what the integration writes at the
// default level. Gladys never polls a device published with should_poll:
// false (and does not reliably poll external devices, GladysAssistant/Gladys#3198):
// the switches must be read by the hub's own timer, with no onPoll at all.
// A normal reading writes nothing at info, never a password.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PASSWORD, createAll, createWorld, later, portIdsOf } from './helpers/world.js';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('the internal timer reads the switches without any onPoll from Gladys', async (t) => {
  const w = await createWorld({ timers: true });
  t.after(() => w.close());
  const polled = t.mock.method(w.hub, 'pollDevice');
  await createAll(w);
  for (const device of w.fake.discoveredDevices) {
    assert.equal(device.should_poll, false, 'Gladys is not asked to poll');
    assert.equal(device.poll_frequency, undefined);
  }
  const reads = () => w.switch.requests.filter((r) => r.path === '/PortStatisticsRpm.htm').length;
  // A short interval, so the real timer runs within the test.
  w.hub.config.pollIntervalMs = 40;
  w.hub.schedulePoll();
  w.switch.setPortDown(3);
  for (let i = 0; i < 100 && reads() < 3; i += 1) {
    await wait(20);
  }
  await w.hub.polling;
  assert.ok(reads() >= 3, 'readings by the timer');
  assert.equal(w.fake.lastState(portIdsOf(w.gladys, 3).feature('link')), 0);
  assert.equal(polled.mock.callCount(), 0, 'no onPoll involved');
});

test('the timer stops with the integration', async (t) => {
  const w = await createWorld({ timers: true });
  t.after(() => Promise.all(w.switches.map((s) => s.close())));
  w.hub.config.pollIntervalMs = 20;
  w.hub.schedulePoll();
  await w.app.stop();
  const before = w.switch.requests.length;
  await wait(150);
  // Only the logout after the stop.
  assert.deepEqual(
    w.switch.requests.slice(before).map((r) => r.path),
    [],
  );
});

/** Capture the lines of the SDK logger at the given LOG_LEVEL. */
function captureLogs(t, level = 'info') {
  const previous = process.env.LOG_LEVEL;
  process.env.LOG_LEVEL = level;
  t.after(() => {
    process.env.LOG_LEVEL = previous;
  });
  const lines = [];
  const record = (...args) =>
    lines.push(args.map((arg) => (arg instanceof Error ? arg.stack : String(arg))).join(' '));
  t.mock.method(console, 'log', record);
  t.mock.method(console, 'error', record);
  t.mock.method(console, 'warn', record);
  return { lines, clear: () => lines.splice(0) };
}

test('a normal reading cycle writes nothing at info; never the password', async (t) => {
  const logs = captureLogs(t);
  const w = await createWorld({ models: ['TL-SG108PE', 'TL-SG108E'] });
  t.after(() => w.close());
  assert.ok(
    logs.lines.some((line) =>
      /connected \(TL-SG108PE 5\.0, firmware 1\.0\.0 Build 20230218 Rel\.50633, 8 ports\)/.test(
        line,
      ),
    ),
    'the start is logged',
  );
  await createAll(w);
  logs.clear();
  for (let i = 0; i < 4; i += 1) {
    w.switches[0].capture = i % 2;
    w.switches[1].browserLogin(); // a new login now and then is routine
    await later(w, 1);
  }
  assert.deepEqual(logs.lines, []);
  // An outage: one line when it starts, one when it ends.
  w.switch.offline = true;
  await later(w, 1);
  await later(w, 1);
  w.switch.offline = false;
  await later(w, 1);
  assert.equal(logs.lines.length, 2, logs.lines.join('\n'));
  for (const line of logs.lines) {
    assert.ok(!line.includes(PASSWORD));
  }
});
