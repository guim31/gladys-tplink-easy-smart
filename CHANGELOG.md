# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.0.0] - 2026-12-14

### Added

- TP-Link Easy Smart switches (TL-SG105E, TL-SG108E, TL-SG108PE, TL-SG116E,
  TL-SG1016DE…) read through their web interface, older and recent firmware,
  several switches sharing one user name and password.
- A device for each switch: online, ports up, total PoE power.
- A device for each port followed (all, or a list such as `1-4, 8`): link,
  speed, packets received and sent per second, errors, and on a PoE port its
  PoE and the power it delivers.
- PoE of a port turned on or off from Gladys, only when "Allow PoE control" is
  ticked, confirmed by reading the switch again.
- Scene triggers "Switch port down", "Switch unreachable" and "Switch
  reachable again"; scene actions "Turn the PoE of a port on or off" and
  "Restart the PoE of a port".
- A "TP-Link switch" dashboard widget: ports up, PoE power, the state of each
  port, a button to restart the PoE of a port.
- "Test the connection", and documentation in English, French, German and
  Spanish.

[Unreleased]: https://github.com/guim31/gladys-tplink-easy-smart/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/guim31/gladys-tplink-easy-smart/releases/tag/v1.0.0
