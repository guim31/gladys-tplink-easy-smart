// -----------------------------------------------------------------------------
// The Gladys devices of a switch (category/type couples of the core table, see
// test/gladys-rules.test.js):
//
//   - the switch: online (input/binary), ports up (counter-sensor/integer),
//     total PoE power (energy-sensor/power, W) on a PoE model;
//   - one device per port followed: link (input/binary, 1 = link up), speed
//     (datarate/rate, Mbit/s, 0 without link), packets received and sent per
//     second (counter-sensor/integer, from the counters of two readings),
//     errors (counter-sensor/integer, bad packets since the counters were
//     cleared); on a PoE port, PoE (switch/binary) and the power it
//     delivers (W). The PoE is always published controllable: Gladys does not
//     offer "Update" for a change of read_only alone, so a feature added read
//     only would stay so. The hub refuses the command (in red) unless "Allow
//     PoE control" is ticked.
//
// Identity (external ids, permanent): the MAC address of the switch, never
// the address typed in the configuration; a port adds its number.
// Published with should_poll: false: the integration reads the switches on
// its own timer (src/hub.js).
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_UNITS,
} from '@gladysassistant/integration-sdk';

export const SWITCH_TYPE = 'switch';
export const PORT_TYPE = 'port';

// Display bounds: an Easy Smart port is gigabit at most, a PoE+ port delivers
// 30 W at most, no Easy Smart switch more than 250 W.
export const MAX_SPEED_MBPS = 1000;
// 1 Gbit/s of the smallest frames: about 1.5 million packets per second.
export const MAX_PACKET_RATE = 1_500_000;
// The counters of the switch: two 32-bit counters added.
export const MAX_ERRORS = 2 * 4_294_967_295;
export const MAX_PORT_POWER_W = 30;
export const MAX_TOTAL_POWER_W = 250;

// Feature keys: permanent once published.
export const SWITCH_FEATURES = Object.freeze({
  ONLINE: 'online',
  PORTS_UP: 'ports_up',
  POE_TOTAL: 'poe_power',
});

export const PORT_FEATURES = Object.freeze({
  LINK: 'link',
  SPEED: 'speed',
  RX: 'rx_packets',
  TX: 'tx_packets',
  ERRORS: 'errors',
  POE: 'poe',
  POE_POWER: 'poe_power',
});

// Names, in the language chosen in the configuration (Gladys does not tell a
// device integration the user's language). Frozen at creation.
export const NAMES = {
  en: {
    online: 'Online',
    portsUp: 'Ports up',
    poeTotal: 'PoE power (total)',
    link: 'Link',
    speed: 'Speed',
    rx: 'Packets received per second',
    tx: 'Packets sent per second',
    errors: 'Errors',
    poe: 'PoE',
    poePower: 'PoE power',
    port: (switchName, port) => `${switchName} port ${port}`,
  },
  fr: {
    online: 'En ligne',
    portsUp: 'Ports actifs',
    poeTotal: 'Puissance PoE (totale)',
    link: 'Lien',
    speed: 'Vitesse',
    rx: 'Paquets reçus par seconde',
    tx: 'Paquets envoyés par seconde',
    errors: 'Erreurs',
    poe: 'PoE',
    poePower: 'Puissance PoE',
    port: (switchName, port) => `${switchName} port ${port}`,
  },
  de: {
    online: 'Online',
    portsUp: 'Aktive Ports',
    poeTotal: 'PoE-Leistung (gesamt)',
    link: 'Verbindung',
    speed: 'Geschwindigkeit',
    rx: 'Empfangene Pakete pro Sekunde',
    tx: 'Gesendete Pakete pro Sekunde',
    errors: 'Fehler',
    poe: 'PoE',
    poePower: 'PoE-Leistung',
    port: (switchName, port) => `${switchName} Port ${port}`,
  },
  es: {
    online: 'En línea',
    portsUp: 'Puertos activos',
    poeTotal: 'Potencia PoE (total)',
    link: 'Enlace',
    speed: 'Velocidad',
    rx: 'Paquetes recibidos por segundo',
    tx: 'Paquetes enviados por segundo',
    errors: 'Errores',
    poe: 'PoE',
    poePower: 'Potencia PoE',
    port: (switchName, port) => `${switchName} puerto ${port}`,
  },
};

export const names = (language) => NAMES[language] ?? NAMES.en;

/** The platform id of a switch: its MAC address, 12 lowercase hex digits. */
export function switchPlatformId(mac) {
  const hex = String(mac ?? '')
    .toLowerCase()
    .replace(/[^0-9a-f]/g, '');
  return hex.length === 12 ? hex : null;
}

export const switchIds = (gladys, id) => gladys.externalIds(SWITCH_TYPE, id);
export const portIds = (gladys, id, port) => gladys.externalIds(PORT_TYPE, `${id}_${port}`);

/**
 * What a device external id points at: { id, port } (port null for the
 * switch), or null when it is not a device of this integration.
 */
export function parseDeviceId(gladys, externalId) {
  if (typeof externalId !== 'string') {
    return null;
  }
  const switchPrefix = gladys.externalIds(SWITCH_TYPE, '').device;
  if (externalId.startsWith(switchPrefix)) {
    const id = externalId.slice(switchPrefix.length);
    return /^[0-9a-f]{12}$/.test(id) ? { id, port: null } : null;
  }
  const portPrefix = gladys.externalIds(PORT_TYPE, '').device;
  if (externalId.startsWith(portPrefix)) {
    const match = /^([0-9a-f]{12})_(\d{1,2})$/.exec(externalId.slice(portPrefix.length));
    return match ? { id: match[1], port: Number(match[2]) } : null;
  }
  return null;
}

/** The name of the switch: its description (set in its web interface), else its model. */
export function switchName(info) {
  const model = info.model ? `TP-Link ${info.model}` : 'TP-Link';
  const description = String(info.description ?? '').trim();
  return (description && description !== info.model ? description : model).slice(0, 50);
}

const sensor = (definition) => ({
  read_only: true,
  has_feedback: false,
  keep_history: true,
  ...definition,
});

function featureMakers(ids) {
  const feature = (key, name, definition) => ({
    ...definition,
    name,
    external_id: ids.feature(key),
  });
  return {
    binary: (key, name) =>
      feature(
        key,
        name,
        sensor({
          category: DEVICE_FEATURE_CATEGORIES.INPUT,
          type: DEVICE_FEATURE_TYPES.SENSOR.BINARY,
          min: 0,
          max: 1,
        }),
      ),
    counter: (key, name, max) =>
      feature(
        key,
        name,
        sensor({
          category: DEVICE_FEATURE_CATEGORIES.COUNTER_SENSOR,
          type: DEVICE_FEATURE_TYPES.SENSOR.INTEGER,
          min: 0,
          max,
        }),
      ),
    power: (key, name, max) =>
      feature(
        key,
        name,
        sensor({
          category: DEVICE_FEATURE_CATEGORIES.ENERGY_SENSOR,
          type: DEVICE_FEATURE_TYPES.ENERGY_SENSOR.POWER,
          unit: DEVICE_FEATURE_UNITS.WATT,
          min: 0,
          max,
        }),
      ),
    feature,
  };
}

const modelOf = (info) => (info.hardware ? `TP-Link ${info.hardware}`.slice(0, 60) : undefined);

/**
 * The discovery payload of a switch.
 * @param {object} gladys
 * @param {object} info { id, model, hardware, description, firmware, mac, address, ports: [{ port, poe }] }
 * @param {object} options { language }
 */
export function buildSwitchDevice(gladys, info, { language }) {
  const ids = switchIds(gladys, info.id);
  const n = names(language);
  const make = featureMakers(ids);
  const features = [
    make.binary(SWITCH_FEATURES.ONLINE, n.online),
    make.counter(SWITCH_FEATURES.PORTS_UP, n.portsUp, info.ports.length),
  ];
  if (info.ports.some((port) => port.poe)) {
    features.push(make.power(SWITCH_FEATURES.POE_TOTAL, n.poeTotal, MAX_TOTAL_POWER_W));
  }
  return {
    name: switchName(info),
    external_id: ids.device,
    model: modelOf(info),
    should_poll: false,
    params: [
      { name: 'SWITCH_ADDRESS', value: info.address },
      { name: 'MAC_ADDRESS', value: info.mac },
      ...(info.firmware ? [{ name: 'FIRMWARE', value: info.firmware.slice(0, 60) }] : []),
    ],
    features,
  };
}

/**
 * The discovery payload of a port of a switch.
 * @param {object} options { language }
 */
export function buildPortDevice(gladys, info, { port, poe }, { language }) {
  const ids = portIds(gladys, info.id, port);
  const n = names(language);
  const make = featureMakers(ids);
  const features = [
    make.binary(PORT_FEATURES.LINK, n.link),
    make.feature(
      PORT_FEATURES.SPEED,
      n.speed,
      sensor({
        category: DEVICE_FEATURE_CATEGORIES.DATARATE,
        type: DEVICE_FEATURE_TYPES.DATARATE.RATE,
        unit: DEVICE_FEATURE_UNITS.MEGABITS_PER_SECOND,
        min: 0,
        max: MAX_SPEED_MBPS,
      }),
    ),
    make.counter(PORT_FEATURES.RX, n.rx, MAX_PACKET_RATE),
    make.counter(PORT_FEATURES.TX, n.tx, MAX_PACKET_RATE),
    make.counter(PORT_FEATURES.ERRORS, n.errors, MAX_ERRORS),
  ];
  if (poe) {
    features.push(
      make.feature(PORT_FEATURES.POE, n.poe, {
        category: DEVICE_FEATURE_CATEGORIES.SWITCH,
        type: DEVICE_FEATURE_TYPES.SWITCH.BINARY,
        min: 0,
        max: 1,
        read_only: false,
        has_feedback: true,
        keep_history: true,
      }),
      make.power(PORT_FEATURES.POE_POWER, n.poePower, MAX_PORT_POWER_W),
    );
  }
  return {
    name: n.port(switchName(info), port).slice(0, 60),
    external_id: ids.device,
    model: modelOf(info),
    should_poll: false,
    params: [
      { name: 'SWITCH_ADDRESS', value: info.address },
      { name: 'PORT', value: String(port) },
    ],
    features,
  };
}

/** The feature key of a feature external id of a device, or null. */
export function featureKeyOf(deviceExternalId, featureExternalId) {
  const prefix = `${deviceExternalId}:`;
  return typeof featureExternalId === 'string' && featureExternalId.startsWith(prefix)
    ? featureExternalId.slice(prefix.length)
    : null;
}
