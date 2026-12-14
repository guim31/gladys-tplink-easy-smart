// -----------------------------------------------------------------------------
// Dashboard widget (manifest `widgets`, Gladys 5.2+ for the button form):
//
//   - `switch`: one switch (chosen in the settings, else the first one): its
//     name, the ports up, the total PoE power, then a row per port (speed,
//     PoE power), the connected ports only unless "All the ports" is chosen.
//     When "Allow PoE control" is ticked, a "Restart a PoE port" button opens
//     a form to choose the port, then cuts its PoE for a moment (confirmed).
//
// Every figure is sent as a value, not bound to a device feature: the widget
// works before the switch is added to Gladys. Budget of the core: 8
// components, 2 texts; a status list shows 10 rows.
// -----------------------------------------------------------------------------

import { WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { TplinkHub, WIDGET_KEYS } from './hub.js';
import { ERROR_KINDS } from './tplink/errors.js';
import { ActionFailure, ERROR_TEXT, inEvery, pick } from './texts.js';

const MAX_ROWS = 10;

export const WIDGET_ACTIONS = Object.freeze({ POWER_CYCLE: 'power_cycle' });

export const TEXT = {
  noSwitch: {
    en: 'Enter the address and the password of your switches in the configuration of the integration.',
    fr: "Saisissez l'adresse et le mot de passe de vos switchs dans la configuration de l'intégration.",
    de: 'Gib die Adresse und das Passwort deiner Switches in der Konfiguration der Integration ein.',
    es: 'Introduzca la dirección y la contraseña de sus switches en la configuración de la integración.',
  },
  unknownSwitch: {
    en: 'This switch is no longer in the configuration of the integration.',
    fr: "Ce switch n'est plus dans la configuration de l'intégration.",
    de: 'Dieser Switch ist nicht mehr in der Konfiguration der Integration.',
    es: 'Este switch ya no está en la configuración de la integración.',
  },
  waiting: {
    en: 'Waiting for the first reading of the switch…',
    fr: 'En attente de la première lecture du switch…',
    de: 'Warte auf die erste Abfrage des Switches…',
    es: 'Esperando la primera lectura del switch…',
  },
  noPortUp: {
    en: 'No port connected.',
    fr: 'Aucun port connecté.',
    de: 'Kein Port verbunden.',
    es: 'Ningún puerto conectado.',
  },
  portsUp: { en: 'Ports up', fr: 'Ports actifs', de: 'Ports aktiv', es: 'Puertos activos' },
  poe: { en: 'PoE', fr: 'PoE', de: 'PoE', es: 'PoE' },
  port: { en: 'Port', fr: 'Port', de: 'Port', es: 'Puerto' },
  down: { en: 'Down', fr: 'Déconnecté', de: 'Getrennt', es: 'Desconectado' },
  poeOff: { en: 'PoE off', fr: 'PoE coupé', de: 'PoE aus', es: 'PoE apagado' },
  more: { en: 'more ports', fr: 'autres ports', de: 'weitere Ports', es: 'puertos más' },
  unreachable: { en: 'Unreachable', fr: 'Injoignable', de: 'Nicht erreichbar', es: 'Inaccesible' },
  error: { en: 'Error', fr: 'Erreur', de: 'Fehler', es: 'Error' },
  restart: {
    en: 'Restart a PoE port',
    fr: 'Redémarrer un port PoE',
    de: 'PoE-Port neu starten',
    es: 'Reiniciar un puerto PoE',
  },
  restartPort: {
    en: 'Port to restart',
    fr: 'Port à redémarrer',
    de: 'Neu zu startender Port',
    es: 'Puerto que reiniciar',
  },
  unknownAction: {
    en: 'Unknown action',
    fr: 'Action inconnue',
    de: 'Unbekannte Aktion',
    es: 'Acción desconocida',
  },
  noPort: {
    en: 'Choose the port to restart.',
    fr: 'Choisissez le port à redémarrer.',
    de: 'Wähle den Port, der neu gestartet werden soll.',
    es: 'Elija el puerto que reiniciar.',
  },
};

const t = (text, language) => pick(text, language);
export const fit = (text, max) =>
  text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;

function message(text, language, ttl = 300) {
  return {
    ttl_seconds: ttl,
    components: [{ type: 'text', variant: 'body', text: t(text, language) }],
  };
}

const ttlOf = (hub) => Math.max(10, Math.min(3600, Math.round(hub.config.pollIntervalMs / 1000)));

const isOff = (value) => value === false || value === 'false';

/** The switch of the widget: the one chosen, else the first of the configuration. */
function stateOf(hub, settings) {
  if (settings?.switch) {
    return hub.stateOfDevice(settings.switch);
  }
  return [...hub.switches.values()][0] ?? null;
}

/** "Port 3 · nas", or "Port 3". */
const portLabel = (port, language) => fit(`${t(TEXT.port, language)} ${port.port}`, 40);

function portRow(port, showPoe, language) {
  const poe = showPoe && port.poe;
  const watts = poe && port.poe.enabled ? ` · ${(port.poe.powerW ?? 0).toFixed(1)} W` : '';
  if (port.link) {
    return {
      label: portLabel(port, language),
      icon: 'check-circle',
      value: fit(`${port.speedMbps} Mbit/s${watts}`, 40),
      color: WIDGET_COLORS.SUCCESS,
    };
  }
  return {
    label: portLabel(port, language),
    icon: 'minus-circle',
    value: poe && !port.poe.enabled ? t(TEXT.poeOff, language) : t(TEXT.down, language),
    color: WIDGET_COLORS.NEUTRAL,
  };
}

async function getSwitch(hub, { settings = {}, language = 'en' }) {
  if (!hub.configured()) {
    return message(TEXT.noSwitch, language);
  }
  const state = stateOf(hub, settings);
  if (!state) {
    return message(TEXT.unknownSwitch, language);
  }
  if (state.reachable === null) {
    return message(TEXT.waiting, language, 30);
  }
  const heading = { type: 'text', variant: 'heading', text: fit(hub.nameOf(state), 40) };
  if (!state.reachable || !state.reading) {
    const kind = state.error?.kind ?? ERROR_KINDS.UNREACHABLE;
    return {
      ttl_seconds: ttlOf(hub),
      components: [
        heading,
        { type: 'text', variant: 'body', text: fit(t(ERROR_TEXT[kind], language), 300) },
        {
          type: 'status',
          items: [
            {
              label: fit(state.target.label, 40),
              icon: 'alert-triangle',
              value: t(kind === ERROR_KINDS.UNREACHABLE ? TEXT.unreachable : TEXT.error, language),
              color: WIDGET_COLORS.DANGER,
            },
          ],
        },
      ],
    };
  }

  const { reading } = state;
  const showPoe = !isOff(settings.show_poe);
  const poePorts = reading.ports.filter((port) => port.poe);
  const up = reading.ports.filter((port) => port.link).length;
  const components = [
    heading,
    {
      type: 'value',
      value: `${up} / ${reading.ports.length}`,
      label: t(TEXT.portsUp, language),
      icon: 'git-merge',
      color: up > 0 ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.NEUTRAL,
    },
  ];
  if (showPoe && poePorts.length > 0) {
    components.push({
      type: 'value',
      value: TplinkHub.poeTotal(reading),
      unit: 'W',
      label: t(TEXT.poe, language),
      icon: 'zap',
      color: WIDGET_COLORS.INFO,
    });
  }
  const rows = reading.ports.filter((port) => settings.ports === 'all' || port.link);
  if (rows.length === 0) {
    components.push({ type: 'text', variant: 'caption', text: t(TEXT.noPortUp, language) });
  } else {
    components.push({
      type: 'status',
      items: rows.slice(0, MAX_ROWS).map((port) => portRow(port, showPoe, language)),
    });
    if (rows.length > MAX_ROWS) {
      components.push({
        type: 'text',
        variant: 'caption',
        text: `+${rows.length - MAX_ROWS} ${t(TEXT.more, language)}`,
      });
    }
  }
  if (hub.config.allowPoeControl && poePorts.length > 0 && !isOff(settings.show_restart)) {
    components.push({
      type: 'button',
      label: t(TEXT.restart, language),
      icon: 'refresh-cw',
      style: 'secondary',
      action: {
        key: WIDGET_ACTIONS.POWER_CYCLE,
        params: { switch: hub.deviceIdOf(state) },
        confirm: true,
        fields: [
          {
            key: 'port',
            type: 'select',
            required: true,
            // Form texts are multi-language objects (the core picks the language).
            label: TEXT.restartPort,
            options: poePorts.map((port) => ({
              value: String(port.port),
              label: inEvery((lang) => portLabel(port, lang)),
            })),
          },
        ],
      },
    });
  }
  return { ttl_seconds: ttlOf(hub), components };
}

async function switchAction(hub, { actionKey, params = {}, values }) {
  if (actionKey !== WIDGET_ACTIONS.POWER_CYCLE) {
    throw new ActionFailure(TEXT.unknownAction);
  }
  if (!values?.port) {
    // An older core drops the form and sends the action without values.
    throw new ActionFailure(TEXT.noPort);
  }
  return hub.cyclePoe(params.switch, values.port);
}

export const WIDGETS = {
  [WIDGET_KEYS.SWITCH]: { get: getSwitch, action: switchAction },
};
