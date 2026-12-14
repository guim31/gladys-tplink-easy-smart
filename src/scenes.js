// -----------------------------------------------------------------------------
// Scene action handlers (manifest `scene_actions`, Gladys 5.1+). Both refuse
// (in red) unless "Allow PoE control" is ticked in the configuration:
//
//   - `set_poe_port`: turn the PoE of a port on or off (a camera at night, an
//     access point when nobody is home);
//   - `power_cycle_poe_port`: cut the PoE of a port for a moment, which
//     restarts the device it powers (a frozen camera or access point).
//
// No outputs. A command never fires "port down" for its port (no scene loop).
// -----------------------------------------------------------------------------

import { ACTION_TEXT, ActionFailure } from './texts.js';

export const SCENE_ACTIONS = {
  async set_poe_port(hub, { fields = {} }) {
    // Only "on" or "off": anything else (a scene variable gone wrong) never cuts the power.
    const state = String(fields.state ?? '')
      .trim()
      .toLowerCase();
    if (state !== 'on' && state !== 'off') {
      throw new ActionFailure(ACTION_TEXT.badState);
    }
    await hub.setPoe(fields.switch, fields.port, state === 'on');
  },
  async power_cycle_poe_port(hub, { fields = {} }) {
    await hub.cyclePoe(fields.switch, fields.port);
  },
};
