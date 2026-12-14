// -----------------------------------------------------------------------------
// A complete test world: the SDK's fake Gladys, fake switches listening on
// 127.0.0.1 and a manual clock, with the integration wired on top through
// registerHandlers. No timer runs unless `timers: true` (with node:test mock
// timers): the tests read the switches with `world.hub.pollAll()`.
// -----------------------------------------------------------------------------

import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../../src/app.js';
import { FakeSwitch, PASSWORD, USERNAME } from './fakeSwitch.js';

// The integration logs every change; keep the test output readable.
process.env.LOG_LEVEL ??= 'silent';

export { FakeSwitch, PASSWORD, USERNAME };

// The time of the tests: 2026-12-07 10:00 UTC.
export const START_TIME = Date.UTC(2026, 11, 7, 10, 0, 0);

/** A manual clock, shared by the hub and the tests. */
export function createClock(start = START_TIME) {
  const clock = {
    time: start,
    now: () => clock.time,
    advance(ms) {
      clock.time += ms;
    },
  };
  return clock;
}

export const configFor = (switches, extra = {}) => ({
  hosts: switches.map((s) => s.address).join(', '),
  username: USERNAME,
  password: PASSWORD,
  language: 'en',
  ...extra,
});

/**
 * @param {object} [options]
 * @param {string[]} [options.models] fake switches to start
 * @param {object} [options.config] raw integration config (default: every switch)
 * @param {Array} [options.devices] devices already created in Gladys
 */
export async function createWorld({
  models = ['TL-SG108PE'],
  clock = createClock(),
  config,
  extraConfig = {},
  devices = [],
  connect = true,
  timings = {},
  timers = false,
} = {}) {
  const switches = await Promise.all(models.map((model) => new FakeSwitch({ model }).listen()));
  const gladys = createFakeGladys({ config: config ?? configFor(switches, extraConfig), devices });
  // No real pause between the two halves of a PoE restart.
  const sleeps = [];
  const seams = { sleep: async (ms) => sleeps.push(ms) };
  const app = registerHandlers(gladys, { timers, timings, now: clock.now, seams });
  if (connect) {
    await gladys.connect();
    await app.ready;
  }
  const world = {
    gladys,
    fake: gladys.fake,
    switches,
    switch: switches[0],
    app,
    hub: app.hub,
    clock,
    sleeps,
    async close() {
      await app.stop();
      await Promise.all(switches.map((s) => s.close()));
    },
  };
  return world;
}

/** Add the discovered devices in Gladys, as the user would. */
export async function createAll(world, filter = () => true) {
  for (const device of world.fake.discoveredDevices.filter(filter)) {
    await world.fake.deviceCreated(device);
  }
}

/** The MAC addresses of the fake switches (anonymized, 00:00:5E:00:53:xx). */
export const MACS = {
  'TL-SG108E': '00005e005308',
  'TL-SG108PE': '00005e005310',
};

export const ids = (gladys, model = 'TL-SG108PE') => gladys.externalIds('switch', MACS[model]);
export const portIdsOf = (gladys, port, model = 'TL-SG108PE') =>
  gladys.externalIds('port', `${MACS[model]}_${port}`);

/** One reading `minutes` later. */
export async function later(world, minutes = 1) {
  world.clock.advance(minutes * 60_000);
  await world.hub.pollAll();
}
