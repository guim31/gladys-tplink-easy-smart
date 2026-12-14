// -----------------------------------------------------------------------------
// One HTTP request to the web interface of a switch, with node:http: no
// redirection followed (a redirection to the login page is a signal), the
// cookies of the answer returned as they come, a time limit and a size limit
// (the pages of an Easy Smart switch weigh a few KB). These switches serve
// their interface in plain HTTP only.
// -----------------------------------------------------------------------------

import http from 'node:http';
import { ERROR_KINDS, TplinkError, fromNetworkError } from './errors.js';

const MAX_BYTES = 1_000_000;

/**
 * @param {object} options
 * @param {string} options.host
 * @param {number} options.port
 * @param {string} options.path with its query
 * @param {'GET'|'POST'} [options.method]
 * @param {Record<string, string>} [options.headers]
 * @param {string|null} [options.body] form-encoded body of a POST
 * @param {number} [options.timeoutMs]
 * @returns {Promise<{ status: number, setCookies: string[], text: string }>}
 */
export function httpRequest({
  host,
  port,
  path,
  method = 'GET',
  headers = {},
  body = null,
  timeoutMs = 10_000,
}) {
  return new Promise((resolve, reject) => {
    const payload = body === null ? null : Buffer.from(body, 'utf8');
    const request = http.request(
      {
        host,
        port,
        path,
        method,
        // One connection per request: the embedded web server of these
        // switches handles very few connections at once.
        agent: false,
        headers: {
          Accept: 'text/html,*/*',
          ...(payload
            ? {
                'Content-Type': 'application/x-www-form-urlencoded',
                'Content-Length': payload.length,
              }
            : {}),
          ...headers,
        },
      },
      (response) => {
        const chunks = [];
        let size = 0;
        response.on('data', (chunk) => {
          size += chunk.length;
          if (size > MAX_BYTES) {
            request.destroy(new TplinkError(ERROR_KINDS.PROTOCOL, 'page too large'));
            return;
          }
          chunks.push(chunk);
        });
        response.on('end', () => {
          const cookies = response.headers['set-cookie'];
          resolve({
            status: response.statusCode ?? 0,
            setCookies: Array.isArray(cookies) ? cookies : cookies ? [cookies] : [],
            text: Buffer.concat(chunks).toString('utf8'),
          });
        });
        response.on('error', (err) => reject(fromNetworkError(err)));
      },
    );
    request.setTimeout(timeoutMs, () => {
      request.destroy(new TplinkError(ERROR_KINDS.UNREACHABLE, 'timeout'));
    });
    request.on('error', (err) => reject(fromNetworkError(err)));
    if (payload) {
      request.write(payload);
    }
    request.end();
  });
}
