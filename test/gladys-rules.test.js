// -----------------------------------------------------------------------------
// Conformity with the Gladys core, on every device discovered from realistic
// fixtures (test/fixtures/switches/, pages shaped like the real ones): a
// TL-SG108PE (PoE, recent firmware) and a TL-SG108E (older firmware), in
// every feature-name language, with and without PoE control, every port or
// some, after the devices are added and read twice.
//
// The table (test/fixtures/gladys-feature-table.json) is extracted from the
// core code: a category/type couple missing there shows as "undefined" or
// without icon in Gladys, a poll frequency outside its list is a 400 on
// discovery, a feature without min/max is a 422 on "Add to Gladys".
// Do not loosen this test to make it pass: fix the integration.
// (Adapted from guim31/gladys-netgear-plus.)
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createAll, createWorld, later } from './helpers/world.js';

const table = JSON.parse(
  await readFile(new URL('./fixtures/gladys-feature-table.json', import.meta.url), 'utf8'),
);

const scenarios = [
  { label: 'TL-SG108PE, PoE', models: ['TL-SG108PE'], extra: {}, ports: 8 },
  { label: 'TL-SG108E, French names', models: ['TL-SG108E'], extra: { language: 'fr' }, ports: 8 },
  {
    label: 'two switches, ports 1-3, German names',
    models: ['TL-SG108PE', 'TL-SG108E'],
    extra: { language: 'de', ports: '1-3' },
    ports: 6,
  },
  {
    label: 'Spanish names, PoE control allowed',
    models: ['TL-SG108PE'],
    extra: { language: 'es', allow_poe_control: true },
    ports: 8,
  },
];
for (const scenario of scenarios) {
  test(`every discovered device follows the Gladys rules (${scenario.label})`, async () => {
    const w = await createWorld({ models: scenario.models, extraConfig: scenario.extra });
    try {
      await createAll(w);
      for (const s of w.switches) {
        s.capture = 1;
      }
      await later(w, 1);
      const devices = w.fake.discoveredDevices;
      assert.equal(devices.length, scenario.models.length + scenario.ports);
      const deviceIds = new Set();
      const allFeatureIds = new Set();

      for (const device of devices) {
        const where = device.name;
        assert.ok(!deviceIds.has(device.external_id), `${where}: duplicate device external_id`);
        deviceIds.add(device.external_id);

        // should_poll: true if and only if poll_frequency is provided, in ms.
        if (device.poll_frequency === undefined) {
          assert.notEqual(device.should_poll, true, `${where}: should_poll without poll_frequency`);
        } else {
          assert.equal(device.should_poll, true, `${where}: poll_frequency without should_poll`);
          assert.ok(
            table.poll_frequencies_ms.includes(device.poll_frequency),
            `${where}: poll_frequency ${device.poll_frequency} is not one of ${table.poll_frequencies_ms}`,
          );
        }

        assert.ok(device.features.length > 0, `${where}: no feature`);
        const names = new Set();
        for (const feature of device.features) {
          const at = `${where} / ${feature.name}`;
          const pair = table.pairs[`${feature.category}/${feature.type}`];
          assert.ok(
            pair,
            `${at}: ${feature.category}/${feature.type} is not a couple Gladys knows`,
          );
          assert.ok(
            pair.label_en && pair.label_fr && pair.icon,
            `${at}: couple without label or icon`,
          );

          assert.equal(typeof feature.min, 'number', `${at}: min must be a number`);
          assert.equal(typeof feature.max, 'number', `${at}: max must be a number`);
          assert.ok(
            Number.isFinite(feature.min) && Number.isFinite(feature.max),
            `${at}: finite min/max`,
          );
          assert.ok(feature.min <= feature.max, `${at}: min > max`);
          assert.equal(typeof feature.read_only, 'boolean', `${at}: read_only must be a boolean`);
          assert.equal(
            typeof feature.has_feedback,
            'boolean',
            `${at}: has_feedback must be a boolean`,
          );
          // Only the PoE of a port is controllable, always: Gladys offers no
          // "Update" for read_only alone, the hub refuses when not allowed.
          const controllable = feature.external_id.endsWith(':poe');
          assert.equal(feature.read_only, !controllable, `${at}: read_only`);
          assert.equal(feature.has_feedback, controllable, `${at}: has_feedback`);
          if (feature.unit !== undefined) {
            assert.ok(table.units.includes(feature.unit), `${at}: unknown unit ${feature.unit}`);
            const allowed = table.units_by_category[feature.category];
            if (allowed) {
              assert.ok(
                allowed.includes(feature.unit),
                `${at}: ${feature.unit} for ${feature.category}`,
              );
            }
          }

          assert.ok(!allFeatureIds.has(feature.external_id), `${at}: duplicate external_id`);
          allFeatureIds.add(feature.external_id);
          assert.ok(!names.has(feature.name), `${at}: duplicate feature name on the device`);
          names.add(feature.name);
          assert.ok(feature.name.length <= 60, `${at}: name too long`);

          // Every feature has received a value from the two readings, within its bounds.
          const value = w.fake.lastState(feature.external_id);
          assert.equal(typeof value, 'number', `${at}: ${value} is not a number`);
          assert.ok(value >= feature.min && value <= feature.max, `${at}: ${value} out of bounds`);
          if (feature.type === 'binary') {
            assert.ok(value === 0 || value === 1, `${at}: ${value} is not 0 or 1`);
          }
        }
      }
    } finally {
      await w.close();
    }
  });
}
