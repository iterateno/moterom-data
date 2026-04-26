/**
 * @typedef Request
 * @augments {import("node:http").IncomingMessage}
 * @property {AbortSignal} signal - The abort signal associated with this request.
 * @property {Record<string, string>} pathParams - Matched path parameters.
 */
