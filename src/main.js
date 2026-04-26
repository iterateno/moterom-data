import GoogleCredentials from "./GoogleCredentials.js"
import FreeBusyMonitor from "./FreeBusyMonitor.js"
import ServerShutdownError from "./ServerShutdownError.js";
import * as http from "node:http"
import {Buffer} from "node:buffer"
import process from "node:process"


export async function main() {
    const ctrl = new AbortController()
    const server = http.createServer()

    process.addListener("SIGTERM",() => ctrl.abort(new ServerShutdownError("received SIGTERM")))
    process.addListener("SIGINT", () => ctrl.abort(new ServerShutdownError("received SIGINT")))

    const credentials = await GoogleCredentials.fromEnv()
    const rooms = process.env["ROOM_IDS"]
    if (typeof rooms !== "string") {
        throw new Error("ROOM_IDS must be set")
    }
    const status = new FreeBusyMonitor(
        credentials.client,
        rooms.split(",")
            .map(v => v.trim())
            .filter(v => v.length > 0)
    )

    // Listen to the request event
    server.on('request', errorHandler(roomHandler(ctrl.signal, status)));

    const port = Number.parseInt(process.env["PORT"] ?? "8080")
    try {
        await Promise.all([
            status.watch(ctrl.signal),
            serve(ctrl.signal, server, port),
        ])
    } catch (err) {
        if (err instanceof ServerShutdownError) {
            console.warn("server shutdown")
        }
    }
}

/**
 * @param {AbortSignal} signal
 * @param {import("node:http").Server} server
 * @param {number} port
 * @return {Promise<void>}
 */
const serve = async (signal, server, port) => new Promise((resolve, reject) => {
    server.listen(port)
    signal.addEventListener("abort",
        () => server.close()
    )

    server.addListener('close', () => {
        console.log("HTTP server closed")
        resolve()
    })
})

/**
 * @param {AbortSignal} signal
 * @param {FreeBusyMonitor} status
 * @return {(req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse) => Promise<void>}
 */
const roomHandler = (signal, status) =>
    async (req, res) => {
        const requestedRoomId = getRoom(req.url)
        if (!requestedRoomId) {
            res.writeHead(404, {'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8'});
            res.end("not found")
            return
        }

        const events = await status.room(requestedRoomId, signal)
        const roomEvents = events.map(event => ({
            start: event.start.toISOString(),
            end: event.end.toISOString(),
        }))
        const body = Buffer.from(JSON.stringify(roomEvents), "utf8")

        res.writeHead(200, {
            'Content-Type': 'application/json',
            'Content-Length': body.length,
        });
        res.end(body);
    };

/**
 * Get the room ID to respond for.
 *
 * @param {string | undefined} path
 * @return {string | undefined}
 */
const getRoom = (path) => {
    if (!path) {
        return
    }
    const match = path.match(/^\/+([^\/]+)(?:\/.*)?/)
    if (!match) {
        return
    }

    return match[1]
};

/**
 * Wrap an HTTP handler in a try/catch block to give 500 internal server error messages instead of crashing.
 *
 * @param {(req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse) => void} handler
 * @return {(req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse) => void}
 */
const errorHandler = (handler) => (req, res) => (new Promise(resolve => resolve(handler(req, res)))).catch((err) => {
    console.error("HTTP handler threw an error", {url: req.url, error: err})

    res.writeHead(500, {
        'Content-Type': 'text/plain; charset=utf-8',
    })
    res.end("internal server error")
})