import * as process from "node:process"
import * as crypto from "node:crypto"
import * as fs from "node:fs/promises"
import {Buffer} from "node:buffer"
import assert from "node:assert"

/**
 * @typedef {"type" | "project_id" | "private_key_id" | "private_key" | "client_email" | "client_id" | "auth_uri" | "token_uri" | "auth_provider_x509_cert_url" | "client_x509_cert_url" | "universe_domain"} ServiceAccountKeyProps
 */

/**
 * @typedef {Record<ServiceAccountKeyProps, string>} ServiceAccountKey
 */

/**
 * @typedef {{
 *  iss: string
 *  scope: string
 *  aud: string
 *  exp: number
 *  iat: number
 *  sub?: string
 * }} AccessTokenRequestClaims
 */

/**
 * GoogleCredentials manages Google Credentials.
 * It negotiates access tokens from [service account access keys]{@link https://docs.cloud.google.com/iam/docs/service-account-creds#key-types},
 * and caches the result for re-use as long as possible.
 *
 * Use {@link GoogleCredentials.client} to get a [`fetch`]{@link fetch} that automatically adds credentials to requests.
*/
export default class GoogleCredentials {
    /**
     * @private
     * @readonly
     * @type {string}
     */
    rawKey

    /**
     * @private
     * @readonly
     * @type {string | undefined}
     */
    impersonate

    /**
     * @private
     * @type {{
     *     raw: string,
     *     expiresAt: Date,
     * } | undefined}
     */
    token

    /**
     *
     * @param {string} rawKey
     * @param {string | undefined} impersonate
     */
    constructor (rawKey, impersonate) {
        this.rawKey = rawKey
        this.impersonate = impersonate
    }

    /**
     * @type {ServiceAccountKey}
     */
    get key() {
        return JSON.parse(this.rawKey)
    }

    /**
     * @return {Promise<import("node:crypto").webcrypto.CryptoKey>}
     */
    async privateKey() {
        const keyData = Buffer.from(this.key.private_key, 'utf8')

        // See https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/importKey#pkcs_8_import
        // fetch the part of the PEM string between header and footer
        const pemHeader = "-----BEGIN PRIVATE KEY-----";
        const pemFooter = "-----END PRIVATE KEY-----";

        // Read the slice of data containing the key without the header and footer.
        const pemContents = keyData.subarray(
            pemHeader.length,
            keyData.length - pemFooter.length - 1,
        ).toString("utf8");

        // Base64-decode the key into a new buffer that can be imported.
        const decodedData = Buffer.from(pemContents, "base64")

        try {
            const key = await crypto.webcrypto.subtle.importKey(
                "pkcs8",
                decodedData,
                {
                    name: "RSASSA-PKCS1-v1_5",
                    hash: "SHA-256",
                },
                true,
                ["sign"]
            )
            return key
        } catch (e) {
            const e2 = new Error("failed to import private key")
            e2.cause = e
            throw e
        }
    }

    /**
     * @param {Headers} headers
     * @return {Promise<void>}
     */
    async addAuthentication(headers) {
        headers.set("Authorization", `Bearer ${await this.accessToken()}`)
    }

    /**
     * @private
     * @returns {{alg: "RS256", typ:"JWT", kid: string}}
     */
    jwtHeader() {
        return {alg: "RS256", typ: "JWT", kid: this.key.private_key_id}
    }

    /**
     * @private
     * @template T1
     * @template T2
     * @returns {AccessTokenRequestClaims}
     */
    jwtClaims() {
        const iat = Math.floor((new Date().getTime() / 1000))
        /** @type {AccessTokenRequestClaims} claims */
        const claims = {
            iss: this.key.client_email,
            scope:  "https://www.googleapis.com/auth/calendar",
            aud: this.key.token_uri,
            exp: iat + 600,
            iat,
        }

        if (this.impersonate) {
            Object.assign(claims, {sub: this.impersonate})
        }
        return claims
    }

    /**
     * @private
     * @return {Promise<string>}
     */
    async accessTokenRequestData() {
        // See https://developers.google.com/identity/protocols/oauth2/service-account#authorizingrequests
        // for a step-by-step guide to this process:

        // "Construct the JWT header":
        const header = Buffer.from(JSON.stringify(this.jwtHeader()), "utf8")

        // "Construct the JWT claim set"
        const claims = Buffer.from(JSON.stringify(this.jwtClaims()), "utf8")

        // "Compute the signature":
        const encodedToken = Buffer.from(`${header.toString('base64url')}.${claims.toString('base64url')}`, 'utf8')
        const privateKey = await this.privateKey()
        const signature = Buffer.from(await crypto.subtle.sign(
            {name: "RSASSA-PKCS1-v1_5"},
            privateKey,
            encodedToken
        ))
        return `${encodedToken.toString("utf8")}.${signature.toString("base64url")}`
    }

    async accessToken() {
        let token = this.token
        // Check if the token expires in less than a minute.
        if (!token || ((token.expiresAt.getTime() - (60 * 1000)) < Date.now())) {
            if (token) {
                console.debug("access token must be rotated", {"expires": token.expiresAt.toISOString()})
            } else {
                console.debug("no active access token")
            }
            token = await this.fetchAccessToken()
            console.debug("successfully fetched access token", {expires: token.expiresAt.toISOString()})
            this.token = token
        }

        assert(typeof token !== "undefined")
        assert(typeof token.raw == "string")

        return token.raw

    }

    /**
     * @private
     * @return {Promise<{raw: string, expiresAt: Date}>}
     */
    async fetchAccessToken() {
        // See https://developers.google.com/identity/protocols/oauth2/service-account#authorizingrequests
        // for a step-by-step guide to this process:

        // "Request an access token":
        const body = new URLSearchParams({
            assertion: await this.accessTokenRequestData(),
            grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        })

        const res = await fetch(this.key.token_uri, {
            method: "POST",
            headers: {
                ContentType: "application/x-www-form-urlencoded",
            },
            body,
        })

        if (res.status >= 400) {
            throw new Error(`fetching access token: ${await res.text()}`)
        }

        /**
         * @type {{access_token: string, expires_in: number, token_type: "Bearer"}}
         */
        const token = await res.json()
        return {
            raw: token.access_token,
            expiresAt: new Date(Math.floor(Date.now() + (token.expires_in * 1000)))
        }
    }

    /**
     * @returns {Promise<GoogleCredentials>}
     */
    static async fromEnv() {
        const appCreds = process.env["GOOGLE_APPLICATION_CREDENTIALS"]
        if (!appCreds) {
            throw new Error("missing application default credentials")
        }

        const key = await fs.readFile(appCreds, {encoding: "utf-8"})
        const impersonate = process.env["CLOUDSDK_AUTH_IMPERSONATE_SERVICE_ACCOUNT"]

        return new GoogleCredentials(key, impersonate)
    }

    /**
     * @type {typeof global.fetch}
     */
    get client() {
        return async (a, b) => {
            if (a instanceof Request) {
                await this.addAuthentication(a.headers)
            } else {
                if (typeof b === "undefined") {
                    b = {}
                }
                if (typeof b.headers === "undefined" || !(b.headers instanceof Headers)) {
                    b.headers = new Headers(b.headers ?? {})
                }
                await this.addAuthentication(b.headers)
            }

            return fetch(a, b)
        }
    }
}