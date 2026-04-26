/**
 * Sends a plain-text response
 * @param {number} status - Plain text response
 * @param {import("node:buffer").Buffer} body - Plain text response
 * @returns {(
 *   _r: unknown,
 *   res: import("node:http").ServerResponse,
 * ) => void}}
 */
export default (status, body) => (_r, res) => {
  res.writeHead(status, {
    "Content-Type": "text/plain; charset=utf8",
    "Cache-Control": "no-store",
    "Content-Length": body.length,
  });
  res.end(body);
};
