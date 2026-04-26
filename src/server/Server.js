import notFound from "./handlers/not-found.js";

/**
 * @typedef {(
 *   req: import("./Request.js").Request,
 *   res: import("node:http").ServerResponse,
 *   next?: () => void
 * ) => (void | Promise<void>)} RequestHandler
 */

export default class Server {
  /**
   * @private
   * @type {import("node:http").Server}
   */
  server;

  /**
   * @private
   * @type {{pattern: RegExp, handler: RequestHandler}[]}
   */
  handlers = [];

  /**
   * @type {AbortSignal | undefined}
   */
  signal;

  /**
   * @param {import("node:http").Server} server - HTTP server to build on.
   */
  constructor(server) {
    this.server = server;
  }

  /**
   * @param {RegExp} pattern - Pattern to match.
   * @param {RequestHandler} handler - HTTP handler.
   */
  add(pattern, handler) {
    this.handlers.push({ pattern, handler });
  }

  /**
   * @param {number} port - Port to serve traffic on.
   * @returns {Promise<void>} - Resolves when the server stops.
   */
  serve(port) {
    return new Promise((resolve) => {
      this.server.listen(port);
      const onClose = () => {
        this.server.removeListener("request", onRequest);
        this.server.removeListener("close", onClose);
        this.signal?.removeEventListener("abort", onAbort);
        resolve();
      };
      const onAbort = () => {
        this.server.close();
      };
      const onRequest = (req, res) => this.handle(req, res);
      this.signal?.addEventListener("abort", onAbort);
      this.server.addListener("request", onRequest);
      this.server.addListener("close", onClose);
    });
  }

  /**
   *
   * @param {import("node:http").IncomingMessage} request - Incoming HTTP request.
   * @param {import("node:http").ServerResponse} response - Server response stream.
   */
  handle(request, response) {
    const controller = new AbortController();
    /** @type {import("./Request.js").Request} r2 */
    const r2 = {
      ...request,
      signal: controller.signal,
      pathParams: {},
    };

    let matched = false;
    for (const { pattern, handler } of this.handlers) {
      const match = request.url.match(pattern);
      if (match === null) {
        continue;
      }
      if (
        "groups" in match &&
        match.groups !== null &&
        match.groups !== undefined &&
        Object.keys(match.groups).length > 0
      ) {
        Object.assign(r2.pathParams, match.groups);
      }
      matched = true;

      handler(r2, response);
      break;
    }

    if (!matched) {
      notFound(r2, response);
    }
  }
}
