// -----------------------------------------------------------------------------
// A fake TP-Link Easy Smart switch: a real HTTP server on 127.0.0.1 that
// serves pages shaped like the real ones (test/fixtures/switches/: the
// TL-SG108E pages were captured on a real switch and published by
// Jitsusama/core.nix, MIT; the login and PoE pages follow
// ebenezer-isaac/tplink-easysmart-mcp and vmakeev/hass_tplink_easy_smart, MIT)
// and plays the login protocol of the two firmware generations:
//
//   - "ip" (older firmware, TL-SG108E here): the session is bound to the
//     client address, no cookie; a PoE command may drop the connection
//     instead of answering;
//   - "cookie" (recent firmware, TL-SG108PE here): GET / sets H_P_SSID, a
//     login without it is silently ignored, and every page wants the cookie
//     and a Referer of the switch.
//
// One session at a time, as the interface of these switches: a browser that
// logs in takes it. The tests change what the pages say (a port down, the PoE
// of a port), refuse logins, or take the switch off the network.
// -----------------------------------------------------------------------------

import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';

const FIXTURES = new URL('../fixtures/switches/', import.meta.url);

export const USERNAME = 'admin';
export const PASSWORD = 'Sw1tch-Pa55';

const GENERATIONS = { 'TL-SG108E': 'ip', 'TL-SG108PE': 'cookie' };

const PAGES = {
  '/SystemInfoRpm.htm': 'SystemInfoRpm.htm',
  '/PortStatisticsRpm.htm': 'PortStatisticsRpm.htm',
  '/PoeConfigRpm.htm': 'PoeConfigRpm.htm',
};

const readBody = (request) =>
  new Promise((resolve) => {
    const chunks = [];
    request.on('data', (chunk) => chunks.push(chunk));
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });

/** Replace the array `key:[…]` of a page by `fn(values)`. */
function editArray(html, key, fn) {
  return html.replace(new RegExp(`(\\b${key}:\\[)([^\\]]*)(\\])`), (all, open, values, close) => {
    const list = values.split(',').map((v) => Number(v.trim()));
    return `${open}${fn(list).join(',')}${close}`;
  });
}

export class FakeSwitch {
  /**
   * @param {object} [options]
   * @param {'TL-SG108E'|'TL-SG108PE'} [options.model]
   */
  constructor({ model = 'TL-SG108PE', username = USERNAME, password = PASSWORD } = {}) {
    this.model = model;
    this.generation = GENERATIONS[model];
    this.username = username;
    this.password = password;
    this.capture = 0; // which capture of the counters: 0, then 1
    this.portsDown = new Set();
    this.poe = new Map(); // port → enabled, overriding the page
    this.session = null; // the one session: cookie value ("ip": "ip")
    this.pending = new Set(); // H_P_SSID given by GET /, not logged in yet
    this.refuseSessions = false;
    this.passwordChange = false;
    this.ignorePoe = false; // a PoE command answered but not applied
    this.resetAfterPost = this.generation === 'ip';
    this.offline = false;
    this.requests = [];
    this.posts = [];
    this.logins = 0;
    this.server = http.createServer((request, response) => {
      this.handle(request, response).catch((err) => {
        response.writeHead(500);
        response.end(String(err));
      });
    });
    this.sockets = new Set();
    this.server.on('connection', (socket) => {
      this.sockets.add(socket);
      socket.on('close', () => this.sockets.delete(socket));
    });
  }

  async listen() {
    await new Promise((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    this.port = this.server.address().port;
    return this;
  }

  async close() {
    for (const socket of this.sockets) {
      socket.destroy();
    }
    await new Promise((resolve) => this.server.close(resolve));
  }

  /** The address to type in the configuration. */
  get address() {
    return `127.0.0.1:${this.port}`;
  }

  fixture(name) {
    const second = new URL(`${this.model}/1/${name}`, FIXTURES);
    const first = new URL(`${this.model}/${name}`, FIXTURES);
    return readFileSync(this.capture >= 1 && existsSync(second) ? second : first, 'utf8');
  }

  has(name) {
    return existsSync(new URL(`${this.model}/${name}`, FIXTURES));
  }

  loginPage(error = 0) {
    return this.fixture('logon.htm').replace(
      /var logonInfo = new Array\(\n?\d+,/,
      `var logonInfo = new Array(\n${error},`,
    );
  }

  setPortDown(port, down = true) {
    if (down) {
      this.portsDown.add(port);
    } else {
      this.portsDown.delete(port);
    }
  }

  setPoe(port, on) {
    this.poe.set(port, on);
  }

  /** A browser logs in: it takes the only session. */
  browserLogin() {
    this.session = 'browser';
  }

  /** The page as the switch would show it now (ports down, PoE changed). */
  render(name) {
    let html = this.fixture(name);
    if (name === 'PortStatisticsRpm.htm') {
      html = editArray(html, 'link_status', (values) =>
        values.map((v, i) => (this.portsDown.has(i + 1) ? 0 : v)),
      );
    }
    if (name === 'PoeConfigRpm.htm') {
      const on = (i, v) => (this.poe.has(i + 1) ? (this.poe.get(i + 1) ? 1 : 0) : v);
      html = editArray(html, 'state', (values) => values.map((v, i) => on(i, v)));
      html = editArray(html, 'power', (values) =>
        values.map((v, i) => (this.poe.get(i + 1) === false ? 0 : v)),
      );
    }
    return html;
  }

  send(response, status, body, headers = {}) {
    response.writeHead(status, { 'Content-Type': 'text/html', ...headers });
    response.end(body);
  }

  /** Whether a request belongs to the session of the integration. */
  authenticated(request) {
    if (this.generation === 'ip') {
      return this.session === 'ip';
    }
    const cookie = /H_P_SSID=([^;\s]+)/.exec(request.headers.cookie ?? '')?.[1];
    const referer = String(request.headers.referer ?? '');
    return Boolean(cookie) && cookie === this.session && referer.startsWith('http://127.0.0.1');
  }

  async handle(request, response) {
    if (this.offline) {
      request.socket.destroy();
      return;
    }
    const url = new URL(request.url, 'http://switch');
    const body = request.method === 'POST' ? await readBody(request) : '';
    this.requests.push({
      method: request.method,
      path: url.pathname,
      body,
      referer: request.headers.referer ?? null,
      cookie: request.headers.cookie ?? null,
    });
    const form = new URLSearchParams(body);

    if (url.pathname === '/' && request.method === 'GET') {
      if (this.generation === 'ip' && this.session === 'ip') {
        // Logged in from this address: "/" is the interface itself.
        return this.send(response, 200, '<html><frameset><frame src="menu.htm"></frameset></html>');
      }
      const headers = {};
      if (this.generation === 'cookie') {
        const id = `S${Math.random().toString(36).slice(2, 12)}`;
        this.pending.add(id);
        headers['Set-Cookie'] = `H_P_SSID=${id}; Path=/; HttpOnly`;
      }
      return this.send(response, 200, this.loginPage(this.passwordChange ? 6 : 0), headers);
    }
    if (url.pathname === '/logon.cgi' && request.method === 'POST') {
      return this.logon(request, response, form);
    }
    if (url.pathname === '/Logout.htm') {
      if (this.authenticated(request)) {
        this.session = null;
      }
      return this.send(response, 200, this.loginPage());
    }
    if (url.pathname === '/poe_port_config.cgi' && request.method === 'POST') {
      if (!this.has('PoeConfigRpm.htm')) {
        return this.send(response, 404, 'Not Found');
      }
      if (!this.authenticated(request)) {
        return this.send(response, 200, this.loginPage());
      }
      const fields = Object.fromEntries(form);
      this.posts.push(fields);
      const port = Number(
        Object.keys(fields)
          .find((k) => /^sel_\d+$/.test(k))
          ?.slice(4),
      );
      if (!this.ignorePoe && port) {
        this.setPoe(port, fields.name_pstate === '2');
      }
      if (this.resetAfterPost) {
        request.socket.destroy();
        return undefined;
      }
      return this.send(response, 200, this.render('PoeConfigRpm.htm'));
    }
    const page = PAGES[url.pathname];
    if (!page || !this.has(page)) {
      return this.send(response, 404, 'Not Found');
    }
    if (!this.authenticated(request)) {
      return this.send(response, 200, this.loginPage());
    }
    return this.send(response, 200, this.render(page));
  }

  logon(request, response, form) {
    this.logins += 1;
    if (this.passwordChange) {
      // The real switch would take the password as the new one.
      this.passwordSet = form.get('password');
      return this.send(response, 200, this.loginPage(0));
    }
    let cookie = null;
    if (this.generation === 'cookie') {
      cookie = /H_P_SSID=([^;\s]+)/.exec(request.headers.cookie ?? '')?.[1];
      if (!cookie || !this.pending.has(cookie)) {
        // Recent firmware: a login without the cookie of the login page is ignored.
        return this.send(response, 200, this.loginPage(0));
      }
    }
    if (form.get('username') !== this.username || form.get('password') !== this.password) {
      return this.send(response, 200, this.loginPage(1));
    }
    if (this.refuseSessions) {
      return this.send(response, 200, this.loginPage(4));
    }
    this.session = this.generation === 'cookie' ? cookie : 'ip';
    return this.send(response, 200, this.loginPage(0));
  }
}
