export default class ServerShutdownError extends Error {
    /**
     * @param {string} reason
     */
    constructor(reason) {
        super(reason);
    }
}