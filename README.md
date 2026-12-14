# TP-Link Easy Smart switches for Gladys Assistant

An external integration for [Gladys Assistant](https://gladysassistant.com)
that reads **TP-Link Easy Smart switches** (TL-SG105E, TL-SG108E, TL-SG108PE,
TL-SG116E, TL-SG1016DE…) through their web interface, over your local network:

- one device per switch: online, ports up, total PoE power;
- one device per port followed (every port, or a list such as `1-4, 8`): link,
  speed, packets received and sent per second, errors, and on a PoE port its
  PoE state and the power it delivers;
- **PoE control**, off by default: turn the PoE of a port on or off, restart
  it (off 5 seconds, then on), from the device, a scene or the widget; every
  command is confirmed by reading the switch again;
- **scene triggers**: switch port down, switch unreachable, switch reachable
  again; **scene actions**: turn the PoE of a port on or off, restart the PoE
  of a port;
- a **dashboard widget**: the ports of a switch, its PoE power, a button to
  restart the PoE of a port.

Both generations of firmware are handled: the older one binds the session to
the address of the client, the recent one (2020 onwards) uses a cookie and
checks the Referer. Smart (JetStream) and Omada switches use another interface
and are not supported (see
[guim31/gladys-omada](https://github.com/guim31/gladys-omada) for an Omada
controller).

> **Developed without the hardware: feedback welcome.** It was built and
> tested against a fake switch serving pages captured from a real TL-SG108E
> and pages shaped like those of the PoE models, playing the login of both
> firmware generations, not against a real switch. Please report what you see
> in the [issues](https://github.com/guim31/gladys-tplink-easy-smart/issues) or
> on the [Gladys forum](https://community.gladysassistant.com).

## Requirements

- Gladys Assistant 5.2.0 or later.
- Easy Smart switches reachable from Gladys in HTTP, with a fixed address, and
  the user name and password of their web interface.

## Installation

In Gladys: **Integrations → Install from GitHub**, with the address of this
repository: `https://github.com/guim31/gladys-tplink-easy-smart`. Then type the
addresses of the switches, the user name and the password, click **Test the
connection**, and add the switch and its ports from the **Discovery** tab. The
full documentation is in [docs/en.md](docs/en.md) (also in
[French](docs/fr.md), [German](docs/de.md) and [Spanish](docs/es.md)).

## Limits

- The web interface keeps very few sessions: logging in from a browser may log
  the integration out (it logs in again at the next reading), and the other
  way round.
- The web interface is plain HTTP: the password travels in clear, as with the
  browser.
- These switches count packets, not bytes: no traffic in Mbit/s.
- VLANs, port settings, QoS, the PoE budget and the reboot of the switch are
  not managed.

## Development

```bash
npm ci
npm run format:check && npm run lint && npm test
npx -y github:GladysAssistant/integration-store --skip-image-check .
```

The tests run against the fake Gladys of the SDK and a fake switch, a real
HTTP server on 127.0.0.1 (`test/helpers/fakeSwitch.js`) serving the pages in
`test/fixtures/switches/` (anonymized: addresses, MAC addresses, names).
Project rules: [CLAUDE.md](CLAUDE.md).

## Credits

- [hass_tplink_easy_smart](https://github.com/vmakeev/hass_tplink_easy_smart)
  (MIT), by Vladimir Makeev, the Home Assistant integration: the login, the
  pages and their variables, the PoE form.
- [Jitsusama/core.nix](https://github.com/Jitsusama/core.nix) (MIT): the pages
  captured on a TL-SG108E, used as test fixtures.
- [tplink-easysmart-mcp](https://github.com/ebenezer-isaac/tplink-easysmart-mcp)
  (MIT): the login and PoE pages the fixtures follow, the login error codes and
  the "restored account" trap.
- Cover: the TP-Link logo, from
  [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:TPLINK_Logo_2.svg)
  (public domain as a simple logo; a trademark of TP-Link).
- Started from the official
  [Gladys integration template](https://github.com/GladysAssistant/integration-template-js).

This integration is not affiliated with TP-Link. TP-Link and Easy Smart are
trademarks of TP-Link Systems Inc. or its affiliates.

## License

[Apache-2.0](LICENSE)
