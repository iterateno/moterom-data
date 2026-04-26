export default class ServerShutdownError extends Error {
  /**
   * @param {string} reason The reason for the shutdown.
   */
  constructor(reason) {
    super(reason);
  }
}
