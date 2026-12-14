// -----------------------------------------------------------------------------
// Readers of the pages of the web interface of a TP-Link Easy Smart switch.
//
// Every page starts with a <script> block that declares its data as
// JavaScript variables (`var max_port_num = 8;`, `var all_info = {...};`,
// `var logonInfo = new Array(1,0,0);`), then the HTML that draws them. The
// block is read here with a small tokenizer of JavaScript literals (numbers,
// strings, arrays, objects, `new Array(...)`), never evaluated: the device
// description is chosen by the user and may hold quotes or semicolons.
//
// Formats (vmakeev/hass_tplink_easy_smart, pages captured on a TL-SG108E v3
// and documented by ebenezer-isaac/tplink-easysmart-mcp, both MIT):
//   - SystemInfoRpm.htm: info_ds = { descriStr: ["…"], macStr, ipStr,
//     firmwareStr, hardwareStr… }, one-element arrays;
//   - PortStatisticsRpm.htm: max_port_num, all_info = { state, link_status,
//     pkts }, arrays padded with 2 entries; pkts holds tx good, tx bad, rx
//     good, rx bad per port;
//   - PoeConfigRpm.htm: poe_port_num, portConfig = { state, priority,
//     powerlimit, power, current, voltage, pdclass, powerstatus } (tenths of
//     watt and volt), globalConfig = { system_power_limit, …_consumption,
//     …_remain } (tenths of watt);
//   - login page and answer of /logon.cgi: logonInfo, its first value the
//     error of the last login (0 none, 1 wrong password, 2 user not allowed,
//     3 and 4 too many users, 5 session timeout, 6 password to change).
// -----------------------------------------------------------------------------

// The most ports an Easy Smart switch has (TL-SG1024DE): a larger count is
// not a page of these switches, and would only make the readers loop.
export const MAX_PORTS = 52;

// link_status / spd_act: 0 link down, 1 auto, 2 10 half, 3 10 full, 4 100
// half, 5 100 full, 6 1000 full, 7 unknown.
const SPEEDS = { 2: 10, 3: 10, 4: 100, 5: 100, 6: 1000 };
const HALF_DUPLEX = new Set([2, 4]);

// powerlimit / pdclass of the PoE page, in tenths of watt: the classes.
export const POE_LIMIT_AUTO = 330;
export const POE_CLASSES = { 40: 1, 70: 2, 154: 3, 300: 4, 330: 0 };

// powerstatus of the PoE page.
export const POE_STATUS = [
  'off',
  'turning_on',
  'on',
  'overload',
  'short',
  'non_standard_pd',
  'voltage_high',
  'voltage_low',
  'hardware_fault',
  'overtemperature',
];

class LiteralError extends Error {}

/** A reader of JavaScript literals over `text`, from `at`. */
class Reader {
  constructor(text, at) {
    this.text = text;
    this.at = at;
  }

  skip() {
    for (;;) {
      const rest = this.text.slice(this.at, this.at + 2);
      if (/^\s/.test(rest)) {
        this.at += 1;
      } else if (rest === '//') {
        const end = this.text.indexOf('\n', this.at);
        this.at = end === -1 ? this.text.length : end + 1;
      } else if (rest === '/*') {
        const end = this.text.indexOf('*/', this.at + 2);
        if (end === -1) {
          throw new LiteralError('comment not closed');
        }
        this.at = end + 2;
      } else {
        return;
      }
    }
  }

  peek() {
    this.skip();
    return this.text[this.at];
  }

  expect(char) {
    if (this.peek() !== char) {
      throw new LiteralError(`"${char}" expected at ${this.at}`);
    }
    this.at += 1;
  }

  word() {
    this.skip();
    const match = /^[A-Za-z_$][\w$]*/.exec(this.text.slice(this.at, this.at + 64));
    if (!match) {
      throw new LiteralError(`name expected at ${this.at}`);
    }
    this.at += match[0].length;
    return match[0];
  }

  string() {
    const quote = this.text[this.at];
    let result = '';
    this.at += 1;
    while (this.at < this.text.length) {
      const char = this.text[this.at];
      this.at += 1;
      if (char === quote) {
        return result;
      }
      if (char === '\\') {
        const next = this.text[this.at] ?? '';
        this.at += 1;
        result += { n: '\n', t: '\t', r: '\r' }[next] ?? next;
      } else if (char === '\n') {
        throw new LiteralError('string not closed');
      } else {
        result += char;
      }
    }
    throw new LiteralError('string not closed');
  }

  number() {
    const match = /^-?(\d+(\.\d+)?|\.\d+)([eE][+-]?\d+)?/.exec(
      this.text.slice(this.at, this.at + 40),
    );
    if (!match) {
      throw new LiteralError(`number expected at ${this.at}`);
    }
    this.at += match[0].length;
    return Number(match[0]);
  }

  /** Items up to `close`, separated by commas (a trailing comma allowed). */
  list(close, item) {
    const items = [];
    for (;;) {
      if (this.peek() === close) {
        this.at += 1;
        return items;
      }
      items.push(item());
      if (items.length > 10_000) {
        throw new LiteralError('list too long');
      }
      const next = this.peek();
      if (next === ',') {
        this.at += 1;
      } else if (next !== close) {
        throw new LiteralError(`"," or "${close}" expected at ${this.at}`);
      }
    }
  }

  value(depth = 0) {
    if (depth > 8) {
      throw new LiteralError('too deep');
    }
    const char = this.peek();
    if (char === '"' || char === "'") {
      return this.string();
    }
    if (char === '[') {
      this.at += 1;
      return this.list(']', () => this.value(depth + 1));
    }
    if (char === '{') {
      this.at += 1;
      const entries = this.list('}', () => {
        const key = this.peek() === '"' || this.peek() === "'" ? this.string() : this.word();
        this.expect(':');
        return [key, this.value(depth + 1)];
      });
      // No prototype: a key named "__proto__" stays a plain key.
      return Object.assign(Object.create(null), Object.fromEntries(entries));
    }
    if (char === '-' || char === '.' || /\d/.test(char ?? '')) {
      return this.number();
    }
    const word = this.word();
    if (word === 'new') {
      if (this.word() !== 'Array') {
        throw new LiteralError('only "new Array" is read');
      }
      this.expect('(');
      return this.list(')', () => this.value(depth + 1));
    }
    if (word === 'true' || word === 'false') {
      return word === 'true';
    }
    if (word === 'null' || word === 'undefined') {
      return null;
    }
    throw new LiteralError(`unexpected "${word}"`);
  }
}

/**
 * The variables declared by the first <script> block of a page, read as
 * literals: `var a = 1; var b = {...};`. Reading stops at the end of the
 * block or at the first statement that is not such a declaration.
 * @returns {Record<string, unknown>}
 */
export function readVariables(html) {
  const text = String(html ?? '');
  const variables = Object.create(null);
  const open = /<script[^>]*>/i.exec(text);
  if (!open) {
    return variables;
  }
  const reader = new Reader(text, open.index + open[0].length);
  try {
    for (;;) {
      reader.skip();
      if (!text.startsWith('var', reader.at)) {
        break;
      }
      reader.word(); // var
      const name = reader.word();
      reader.expect('=');
      variables[name] = reader.value();
      const end = reader.peek();
      if (end === ';') {
        reader.at += 1;
      } else if (end !== '<') {
        break;
      }
    }
  } catch (err) {
    if (!(err instanceof LiteralError)) {
      throw err;
    }
    // What was read before the problem is kept.
  }
  return variables;
}

const isLoginVariables = (variables) => Array.isArray(variables.logonInfo);

/** A login page (session absent or expired), and the error it shows. */
export function parseLoginPage(html) {
  const variables = readVariables(html);
  if (!isLoginVariables(variables)) {
    return null;
  }
  const code = Number(variables.logonInfo[0]);
  return { error: Number.isInteger(code) ? code : null };
}

const integer = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.trunc(number) : null;
};

const count = (value) => {
  const number = integer(value);
  return number !== null && number > 0 && number <= MAX_PORTS ? number : null;
};

/** First item of a one-element array (info_ds), trimmed. */
const first = (value) => {
  const item = Array.isArray(value) ? value[0] : value;
  return typeof item === 'string' && item.trim() ? item.trim() : null;
};

/** SystemInfoRpm.htm: identity of the switch, or null when absent. */
export function parseSystemInfo(html) {
  const info = readVariables(html).info_ds;
  if (!info || typeof info !== 'object') {
    return null;
  }
  const hardware = first(info.hardwareStr);
  return {
    description: first(info.descriStr),
    mac: first(info.macStr),
    ip: first(info.ipStr),
    firmware: first(info.firmwareStr),
    hardware,
    // "TL-SG108PE 3.0": the model, then the hardware version.
    model: hardware ? hardware.split(/\s+/)[0] : null,
  };
}

/** The speed of a link code, in Mbit/s (0 without link). */
export const speedOf = (code) => SPEEDS[code] ?? 0;

/**
 * PortStatisticsRpm.htm: per port, administrative state, link and the packet
 * counters. Null when the page does not have its data.
 * @returns {Array<{ port, enabled, link, speedMbps, halfDuplex, txGood, txBad, rxGood, rxBad }> | null}
 */
export function parsePortStatistics(html) {
  const variables = readVariables(html);
  const total = count(variables.max_port_num);
  const info = variables.all_info;
  if (!total || !info || typeof info !== 'object') {
    return null;
  }
  const { state, link_status: links, pkts } = info;
  if (!Array.isArray(state) || !Array.isArray(links) || state.length < total) {
    return null;
  }
  if (links.length < total) {
    return null;
  }
  const counter = (index) => {
    const value = Array.isArray(pkts) ? integer(pkts[index]) : null;
    return value !== null && value >= 0 ? value : null;
  };
  const ports = [];
  for (let index = 0; index < total; index += 1) {
    const code = integer(links[index]);
    ports.push({
      port: index + 1,
      enabled: integer(state[index]) === 1,
      link: speedOf(code) > 0,
      speedMbps: speedOf(code),
      halfDuplex: HALF_DUPLEX.has(code),
      txGood: counter(4 * index),
      txBad: counter(4 * index + 1),
      rxGood: counter(4 * index + 2),
      rxBad: counter(4 * index + 3),
    });
  }
  return ports;
}

const tenths = (value) => {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number / 10 : null;
};

/**
 * PoeConfigRpm.htm: the PoE settings and measures of each PoE port, and the
 * budget of the switch. Null when the page has no PoE data.
 */
export function parsePoeConfig(html) {
  const variables = readVariables(html);
  const total = count(variables.poe_port_num);
  const config = variables.portConfig;
  if (!total || !config || typeof config !== 'object' || !Array.isArray(config.state)) {
    return null;
  }
  const at = (key, index) => (Array.isArray(config[key]) ? config[key][index] : undefined);
  const ports = new Map();
  for (let index = 0; index < Math.min(total, config.state.length); index += 1) {
    const priority = integer(at('priority', index));
    const limit = integer(at('powerlimit', index));
    const status = integer(at('powerstatus', index));
    ports.set(index + 1, {
      port: index + 1,
      enabled: integer(at('state', index)) === 1,
      // Read 0 high, 1 middle, 2 low (the form takes 1, 2, 3).
      priority: priority !== null && priority >= 0 && priority <= 2 ? priority : null,
      // Tenths of watt: 330 auto, 40/70/154/300 the class limits, else manual.
      limit: limit !== null && limit > 0 ? limit : null,
      powerW: tenths(at('power', index)),
      voltageV: tenths(at('voltage', index)),
      currentMa: integer(at('current', index)),
      status: POE_STATUS[status] ?? null,
      pdClass: POE_CLASSES[integer(at('pdclass', index))] ?? null,
    });
  }
  const global = variables.globalConfig;
  const budget =
    global && typeof global === 'object'
      ? {
          limitW: tenths(global.system_power_limit),
          consumptionW: tenths(global.system_power_consumption),
          remainingW: tenths(global.system_power_remain),
        }
      : null;
  return { ports, budget };
}
