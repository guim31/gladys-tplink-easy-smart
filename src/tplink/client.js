// -----------------------------------------------------------------------------
// The client of one TP-Link Easy Smart switch, through its web interface
// (these switches have no API; the "Easy Smart Configuration Utility" speaks
// an encrypted UDP broadcast protocol that the bridged network of the Gladys
// sandbox does not carry).
//
//   - Login: GET / (the login page; on recent firmware it sets the H_P_SSID
//     cookie, without which the login is silently ignored), then POST
//     /logon.cgi `username`, `password`, `logon=Login`. The answer is the login
//     page again, its `logonInfo[0]` the result (0 accepted).
//   - Two generations of firmware: the older ones bind the session to the IP
//     address of the client and set no cookie; the recent ones (2020 onwards)
//     set H_P_SSID and check the Referer of every request. The client sends
//     both always, and keeps whatever cookie the switch sets.
//   - An expired session (or one replaced by a browser login) answers any page
//     with the login page: the client logs in again, once.
//   - After a reset the switch asks for a new password (logonInfo[0] = 6): a
//     POST to /logon.cgi would then SET the password. Never sent.
//   - One request at a time per switch: its web server is tiny.
// -----------------------------------------------------------------------------

import { ERROR_KINDS, TplinkError } from './errors.js';
import { httpRequest } from './http.js';
import {
  POE_LIMIT_AUTO,
  parseLoginPage,
  parsePoeConfig,
  parsePortStatistics,
  parseSystemInfo,
  readVariables,
} from './parse.js';

export const PAGES = Object.freeze({
  login: '/',
  logon: '/logon.cgi',
  logout: '/Logout.htm',
  system: '/SystemInfoRpm.htm',
  statistics: '/PortStatisticsRpm.htm',
  poe: '/PoeConfigRpm.htm',
  poeSet: '/poe_port_config.cgi',
});

// The variable that proves a page carries its data (and not the login page).
const ANCHORS = {
  [PAGES.system]: 'info_ds',
  [PAGES.statistics]: 'all_info',
  [PAGES.poe]: 'portConfig',
};

// logonInfo[0] of the login answer.
const LOGIN_ERRORS = {
  1: [ERROR_KINDS.AUTH, 'user name or password refused'],
  2: [ERROR_KINDS.AUTH, 'this user is not allowed to log in'],
  3: [ERROR_KINDS.SESSIONS, 'too many users logged in'],
  4: [ERROR_KINDS.SESSIONS, 'too many sessions open'],
  5: [ERROR_KINDS.PROTOCOL, 'session timeout at login'],
  6: [ERROR_KINDS.PASSWORD_CHANGE, 'the switch asks for a new password (after a reset)'],
};

// The form of "PoE Config": priority read 0..2, sent 1..3; the limit sent as
// a choice (1 auto, 2..5 the classes, 6 manual) and, but for auto, a value.
const LIMIT_CHOICES = { 40: [2, '(4w)'], 70: [3, '(7w)'], 154: [4, '(15.4w)'], 300: [5, '(30w)'] };

// A TCP reset after a POST: some firmware closes the connection instead of
// answering a command. The change may have been applied: read it back.
const RESET_CODES = new Set(['ECONNRESET', 'EPIPE', 'HPE_INVALID_CONSTANT']);

const form = (fields) =>
  new URLSearchParams(Object.entries(fields).map(([k, v]) => [k, String(v)])).toString();

/** A PoE model: a "P" after the port count (TL-SG105PE, TL-SG108PE, TL-SG1016PE, TL-SG1210P). */
export const looksPoe = (model) => /\d+[a-z]*p/i.test(String(model ?? ''));

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class SwitchClient {
  /**
   * @param {object} options
   * @param {{ host: string, port: number, label: string }} options.target
   * @param {string} options.username
   * @param {string} options.password
   * @param {number} [options.timeoutMs]
   * @param {Function} [options.request] seam (tests): same contract as httpRequest
   * @param {Function} [options.sleep] seam (tests): the pause between the two halves of a restart
   */
  constructor({ target, username, password, timeoutMs = 10_000, request = httpRequest, sleep }) {
    this.target = target;
    this.username = username;
    this.password = password;
    this.timeoutMs = timeoutMs;
    this.request = request;
    this.sleep = sleep ?? wait;
    this.cookies = new Map();
    this.loggedIn = false;
    this.hasPoe = null; // unknown until probed
    this.chain = Promise.resolve();
  }

  /** Run `fn` after the request in progress: one exchange at a time with the switch. */
  exclusive(fn) {
    const run = this.chain.then(fn, fn);
    this.chain = run.catch(() => {});
    return run;
  }

  get base() {
    const host = this.target.host.includes(':') ? `[${this.target.host}]` : this.target.host;
    return `http://${host}${this.target.port === 80 ? '' : `:${this.target.port}`}`;
  }

  async send(path, { method = 'GET', fields = null, referer = '/' } = {}) {
    // Recent firmware refuses a request without the Referer of its own pages.
    const headers = { Referer: `${this.base}${referer}` };
    if (this.cookies.size > 0) {
      headers.Cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
    }
    const response = await this.request({
      host: this.target.host,
      port: this.target.port,
      path,
      method,
      headers,
      body: fields ? form(fields) : null,
      timeoutMs: this.timeoutMs,
    });
    for (const header of response.setCookies ?? []) {
      const match = /^\s*([^=;\s]+)=([^;]*)/.exec(header);
      if (match) {
        this.cookies.set(match[1], match[2]);
      }
    }
    return response;
  }

  /** Open a session. */
  async login() {
    this.loggedIn = false;
    this.cookies.clear();
    const page = await this.send(PAGES.login);
    const shown = page.status === 200 ? parseLoginPage(page.text) : null;
    if (!shown) {
      // Older firmware binds the session to the client address: after a
      // restart without logout, "/" serves the interface itself.
      const system = page.status === 200 ? await this.send(PAGES.system) : null;
      if (system?.status === 200 && readVariables(system.text).info_ds !== undefined) {
        this.loggedIn = true;
        return;
      }
      // Something else answers at this address: the credentials are never sent to it.
      throw new TplinkError(
        ERROR_KINDS.UNSUPPORTED,
        `no Easy Smart login page at this address (HTTP ${page.status})`,
        { status: page.status },
      );
    }
    if (shown.error === 6) {
      // A POST now would set the password of the switch.
      throw new TplinkError(ERROR_KINDS.PASSWORD_CHANGE, LOGIN_ERRORS[6][1]);
    }
    let answer;
    try {
      answer = await this.send(PAGES.logon, {
        method: 'POST',
        fields: { username: this.username, password: this.password, logon: 'Login' },
        referer: PAGES.logout,
      });
    } catch (err) {
      if (RESET_CODES.has(err.code)) {
        // Some firmware drops the connection after the login: the next page tells.
        this.loggedIn = true;
        return;
      }
      throw err;
    }
    const result = answer.status === 200 ? parseLoginPage(answer.text) : null;
    if (!result) {
      throw new TplinkError(ERROR_KINDS.PROTOCOL, `login answered HTTP ${answer.status}`, {
        status: answer.status,
      });
    }
    if (result.error === 0) {
      this.loggedIn = true;
      return;
    }
    const [kind, message] = LOGIN_ERRORS[result.error] ?? [
      ERROR_KINDS.PROTOCOL,
      `login refused (code ${result.error})`,
    ];
    throw new TplinkError(kind, message);
  }

  /**
   * The variables of a data page, the session opened again once if the switch
   * answers with its login page.
   */
  async page(path) {
    if (!this.loggedIn) {
      await this.login();
    }
    const anchor = ANCHORS[path];
    for (let attempt = 0; ; attempt += 1) {
      const response = await this.send(path);
      if (response.status !== 200) {
        throw new TplinkError(
          response.status === 404 ? ERROR_KINDS.UNSUPPORTED : ERROR_KINDS.PROTOCOL,
          `${path} answered HTTP ${response.status}`,
          { status: response.status },
        );
      }
      const variables = readVariables(response.text);
      if (variables[anchor] !== undefined) {
        return response.text;
      }
      if (attempt > 0) {
        this.loggedIn = false;
        throw new TplinkError(
          Array.isArray(variables.logonInfo) ? ERROR_KINDS.PROTOCOL : ERROR_KINDS.UNSUPPORTED,
          Array.isArray(variables.logonInfo)
            ? `${path}: session refused after a new login`
            : `${path}: no data on the page`,
          { code: 'NO_DATA' },
        );
      }
      // The login page: the session expired, or a browser took it.
      await this.login();
    }
  }

  /**
   * One reading of the switch: identity, ports (link, packets), PoE.
   * @returns {Promise<object>} { model, hardware, description, mac, ip, firmware, ports, poe }
   */
  read() {
    return this.exclusive(async () => {
      const info = parseSystemInfo(await this.page(PAGES.system));
      if (!info?.mac) {
        throw new TplinkError(ERROR_KINDS.UNSUPPORTED, 'no MAC address on the system page');
      }
      const ports = parsePortStatistics(await this.page(PAGES.statistics));
      if (!ports) {
        throw new TplinkError(ERROR_KINDS.UNSUPPORTED, 'no port on the statistics page');
      }
      const poe = await this.readPoe(info.model);
      return { ...info, ports, poe };
    });
  }

  /** The PoE page, when the switch has one (probed once on a PoE model). */
  async readPoe(model) {
    if (this.hasPoe === false) {
      return null;
    }
    if (this.hasPoe === null && !looksPoe(model)) {
      this.hasPoe = false;
      return null;
    }
    try {
      const poe = parsePoeConfig(await this.page(PAGES.poe));
      if (!poe) {
        throw new TplinkError(ERROR_KINDS.PROTOCOL, 'PoE page not understood');
      }
      this.hasPoe = true;
      return poe;
    } catch (err) {
      if (this.hasPoe === null && (err.status === 404 || err.code === 'NO_DATA')) {
        this.hasPoe = false;
        return null;
      }
      if (this.hasPoe === null && err.kind !== ERROR_KINDS.UNREACHABLE) {
        // Unknown this time: the next reading probes again.
        return { skipped: true };
      }
      throw err;
    }
  }

  /** The fields of the "PoE Config" form for one port, its other settings unchanged. */
  static poeFields(current, on) {
    if (current.priority === null || current.limit === null) {
      throw new TplinkError(
        ERROR_KINDS.SETTING_UNREAD,
        `priority or power limit of port ${current.port} not read, command not sent`,
      );
    }
    const fields = {
      name_pstate: on ? 2 : 1,
      name_ppriority: current.priority + 1,
    };
    if (current.limit === POE_LIMIT_AUTO) {
      fields.name_ppowerlimit = 1;
    } else if (LIMIT_CHOICES[current.limit]) {
      [fields.name_ppowerlimit, fields.name_ppowerlimit2] = LIMIT_CHOICES[current.limit];
    } else {
      fields.name_ppowerlimit = 6;
      fields.name_ppowerlimit2 = current.limit / 10;
    }
    // "applay": the real name of the button of the form.
    return { ...fields, [`sel_${current.port}`]: 1, applay: 'Apply' };
  }

  /** Send the PoE state of a port, then read it back: the command is confirmed or refused. */
  async postPoe(port, on) {
    const before = parsePoeConfig(await this.page(PAGES.poe));
    const current = before?.ports.get(port);
    if (!current) {
      throw new TplinkError(ERROR_KINDS.PROTOCOL, `port ${port} has no PoE`);
    }
    const fields = SwitchClient.poeFields(current, on);
    try {
      return await this.sendPoe(port, on, fields);
    } catch (err) {
      err.sent = true; // the command may have reached the switch
      throw err;
    }
  }

  async sendPoe(port, on, fields) {
    try {
      // Whatever the answer (a page, a redirection, an error), the PoE page
      // read back below tells whether the change was applied.
      await this.send(PAGES.poeSet, { method: 'POST', fields, referer: PAGES.poe });
    } catch (err) {
      if (!RESET_CODES.has(err.code)) {
        throw err;
      }
      // The connection dropped: whether it was applied is read below.
    }
    const after = parsePoeConfig(await this.page(PAGES.poe));
    const now = after?.ports.get(port);
    if (!now || now.enabled !== on) {
      throw new TplinkError(
        ERROR_KINDS.NOT_APPLIED,
        `PoE of port ${port} still ${now?.enabled ? 'on' : 'off'} after the command`,
      );
    }
    this.hasPoe = true;
    return after;
  }

  /** Turn the PoE of a port on or off; resolves with the PoE page read after. */
  setPoe(port, on) {
    return this.exclusive(() => this.postPoe(port, on));
  }

  /**
   * Cut the PoE of a port, wait, turn it on again (these switches have no
   * "power cycle"). Once the "off" may have reached the switch, the "on" is
   * always attempted, three times: a restart never leaves a camera unpowered
   * without saying so.
   */
  cyclePoe(port, pauseMs = 5000) {
    return this.exclusive(async () => {
      let offError = null;
      try {
        await this.postPoe(port, false);
      } catch (err) {
        if (!err.sent) {
          throw err; // nothing was sent: the port is as it was
        }
        offError = err;
      }
      await this.sleep(pauseMs);
      let lastError = null;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          const after = await this.postPoe(port, true);
          if (offError) {
            // On again, but the "off" was not confirmed: maybe no restart.
            throw offError;
          }
          return after;
        } catch (err) {
          if (err === offError) {
            throw err;
          }
          lastError = err;
          await this.sleep(pauseMs);
        }
      }
      throw new TplinkError(
        ERROR_KINDS.POE_LEFT_OFF,
        `PoE of port ${port} may be left off: ${lastError?.message ?? 'no answer'}`,
      );
    });
  }

  /** Close the session (best effort): the switch holds few. */
  logout() {
    return this.exclusive(async () => {
      if (!this.loggedIn) {
        return;
      }
      this.loggedIn = false;
      try {
        await this.send(PAGES.logout);
      } catch {
        // gone already
      }
      this.cookies.clear();
    });
  }
}
