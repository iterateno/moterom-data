/**
 * @typedef {{id: string, start: Date, end: Date}} FreeBusyEvent
 */

/**
 * @typedef {{
 *   calendars: {
 *     string: {
 *       busy: {start: string, end: string}[]
 *      }
 *    }
 * }} FreeBusyResponse
 */

/**
 * Sleep asynchronously for the given amount of milliseconds.
 * @param {number} durationMs - Sleep duration in milliseconds.
 * @param {AbortSignal} signal - Abort signal that can be used to stop sleeping.
 * @returns {Promise<void>}
 */
const sleepMs = (durationMs, signal) =>
  new Promise((resolve, reject) => {
    const done = () => {
      signal?.removeEventListener("abort", abort);
      resolve("done");
    };
    const timeout = setTimeout(done, durationMs);
    const abort = () => {
      clearTimeout(timeout);
      reject(signal?.reason ?? "aborted");
    };
    signal?.addEventListener("abort", abort);
  });

export default class FreeBusyMonitor {
  /**
   * @type {typeof global.fetch}
   */
  fetch;

  /**
   * @readonly
   * @private
   * @type {string[]}
   */
  ids;

  /**
   * @private
   * @type {FreeBusyEvent[]}
   */
  events;

  /**
   * @private
   * @type {boolean}
   */
  watched;

  static FREE_BUSY_URL = "https://www.googleapis.com/calendar/v3/freeBusy";

  /**
   * @param {typeof global.fetch} fetch - Node.js fetch instance to use.
   * @param {string[]} ids - Room IDs to monitor.
   */
  constructor(fetch, ids) {
    this.fetch = fetch;
    this.ids = ids;
    this.watched = false;
    this.events = [];
  }

  /**
   * Keeps room events up-to-date.
   * @param {AbortSignal} signal - Signal used to stop watching rooms.
   * @returns {Promise<void>}
   */
  async watch(signal) {
    this.watched = true;
    signal.addEventListener("abort", () => {
      this.watched = false;
    });

    this.events = await this.freeBusyEvents(signal);
    console.debug("got initial room event list", {
      events: this.events.length,
    });

    while (await sleepMs(10000, signal)) {
      this.events = await this.freeBusyEvents(signal);
      console.debug("refreshed room event list", {
        events: this.events.length,
      });
    }
  }

  /**
   *
   * @param {string} id - Room ID to get data for.
   * @param {AbortSignal | undefined} signal - Optional signal that can be used to abort the room lookup.
   * @returns {Promise<FreeBusyEvent[]>} - List of FreeBusyEvents for the given room ID.
   */
  async room(id, signal) {
    if (this.watched) {
      return this.events.filter((event) => event.id === id);
    }

    const events = await this.freeBusyEvents(signal);
    return events.filter((event) => event.id === id);
  }

  /**
   * @param {AbortSignal | undefined} signal - Optional signal used to abort the request.
   * @returns {Promise<FreeBusyEvent[]>} - FreeBusyEvents for all rooms watched by this instance.
   */
  async freeBusyEvents(signal) {
    const hour = 60 * 60 * 1000;
    const res = await this.fetch(FreeBusyMonitor.FREE_BUSY_URL, {
      signal,
      method: "POST",
      body: JSON.stringify({
        timeMin: new Date(Date.now() - 2 * hour).toISOString(),
        timeMax: new Date(Date.now() + 12 * hour).toISOString(),
        items: this.ids.map((id) => ({ id })),
      }),
    });

    if (res.status >= 400) {
      throw new Error(`${res.statusText}: ${await res.text()}`);
    }

    const data = await res.json();
    if (!FreeBusyMonitor.isFreeBusyResponse(data)) {
      throw new Error(`unexpected response: ${JSON.stringify(data)}`);
    }

    /**
     * @type {FreeBusyEvent[]}
     */
    const out = [];
    for (const [calendarId, { busy }] of Object.entries(data.calendars)) {
      for (const { start, end } of busy) {
        out.push({
          id: calendarId,
          start: new Date(start),
          end: new Date(end),
        });
      }
    }

    return out;
  }

  /**
   * @param {unknown} v - The type to check.
   * @returns {v is FreeBusyResponse} True if v is a FreeBusyResponse.
   */
  static isFreeBusyResponse(v) {
    if (typeof v !== "object" || v === null) {
      return false;
    }
    if (!("calendars" in v)) {
      return false;
    }
    if (typeof v.calendars !== "object" || v.calendars === null) {
      return false;
    }

    for (const [k, v2] of Object.entries(v.calendars)) {
      if (typeof k !== "string") {
        return false;
      }
      if (!("busy" in v2)) {
        return false;
      }
      if (!Array.isArray(v2.busy)) {
        return false;
      }

      for (const event of v2.busy) {
        if (typeof event !== "object" || event === null) {
          return false;
        }
        if (!("start" in event) || typeof event.start !== "string") {
          return false;
        }
        if (!("end" in event) || typeof event.end !== "string") {
          return false;
        }
      }
    }

    return true;
  }
}
