import GoogleCredentials from "./GoogleCredentials.js";
import FreeBusyMonitor from "./FreeBusyMonitor.js";
import ServerShutdownError from "./ServerShutdownError.js";
import * as http from "node:http";
import { Buffer } from "node:buffer";
import process from "node:process";
import Server from "./server/Server.js";
import healthHandler from "./server/handlers/health.js";

/**
 * Application entrypoint
 * @returns {Promise<void>} - Resolves when the server shuts down.
 */
export async function main() {
  const ctrl = new AbortController();
  const server = new Server(http.createServer());
  server.signal = ctrl.signal;

  process.addListener("SIGTERM", () =>
    ctrl.abort(new ServerShutdownError("received SIGTERM")),
  );
  process.addListener("SIGINT", () =>
    ctrl.abort(new ServerShutdownError("received SIGINT")),
  );

  const credentials = await GoogleCredentials.fromEnv();
  const rooms = process.env["ROOM_IDS"];
  if (typeof rooms !== "string") {
    throw new Error("ROOM_IDS must be set");
  }
  const status = new FreeBusyMonitor(
    credentials.client,
    rooms
      .split(",")
      .map((v) => v.trim())
      .filter((v) => v.length > 0),
  );

  server.add(/^\/health$/i, healthHandler);
  server.add(/^\/(?<room_id>[^/]+)/, roomHandler(status));

  const port = Number.parseInt(process.env["PORT"] ?? "8080");
  try {
    await Promise.all([status.watch(ctrl.signal), server.serve(port)]);
  } catch (err) {
    if (err instanceof ServerShutdownError) {
      console.warn("server shutdown");
    }
  }
}

/**
 * @param {FreeBusyMonitor} monitor - FreeBusy state monitor.
 * @returns {import("./server/Server.js").RequestHandler} - The HTTP handler.
 */
const roomHandler = (monitor) => async (req, res) => {
  if (!req.pathParams.room_id) {
    throw new Error("no room ID in path parameters");
  }
  const requestedRoomId = req.pathParams.room_id;
  if (!requestedRoomId) {
    res.writeHead(404, {
      "Cache-Control": "no-store",
      "Content-Type": "text/plain; charset=utf-8",
    });
    res.end("not found");
    return;
  }

  const events = await monitor.room(requestedRoomId, req.signal);
  const roomEvents = events.map((event) => ({
    start: event.start.toISOString(),
    end: event.end.toISOString(),
  }));
  const body = Buffer.from(JSON.stringify(roomEvents), "utf8");

  res.writeHead(200, {
    "Content-Type": "application/json",
    "Content-Length": body.length,
  });
  res.end(body);
};
