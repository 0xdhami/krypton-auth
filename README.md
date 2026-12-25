# License Console

License Console is an adaptation of the New API web console at commit
`4ad62ad84f00b8cefd7634b31d5367b698616291`. It reuses New API's theme and card
components, follows the console's inset layout and overview, and replaces
its gateway views with application, license, device, activity, and integration
views. The new implementation uses React, Vite,
Cloudflare Workers, and D1.

Frontend design and development by New API contributors.
[Original project](https://github.com/QuantumNous/new-api).
See LICENSE and NOTICE for terms and attribution. This program is available
under AGPLv3 and comes without warranty.

The UI uses the supplied Inter 4.001 Book and Semibold faces, converted to
WOFF2. Additional glyphs fall back to the same Inter release with broader
language coverage. Font Awesome 7.3.0 icons were selected from the
[ff0l icon library](https://github.com/ff0l/ff0l-icon-library) at
`9940204d6d5b818a3d875e6d885196317d9f43cd`. The selected outlines match the
Free solid release and are served as SVG symbols under [CC BY 4.0](public/font-awesome-license.txt).
The text faces retain the [SIL Open Font License](public/inter-license.txt).

## Build

Run `npm ci` and `npm run build`. Supply a Sites hosting manifest at
`.openai/hosting.json` with the project's ID, D1 binding `DB`, R2 binding
`BUCKET`, and the Sites MCP capability if desired. Apply the SQL migrations
in `drizzle/` in order. The Worker entry is `dist/server/index.js`. With
Node 24 or later, run `node --test tests/platform.test.mjs` after building.

### Access

Set `CONSOLE_OWNER_EMAIL` to the verified email address of the Sites owner
and `CONSOLE_VAULT_KEY` to a separately generated 32-byte random key in
hexadecimal. Store both in Sites environment settings. Do not put values
in source. Console access uses Sites identity plus application-scoped
workspace grants. Viewers receive masked license keys, managers can
operate their granted apps, and owner-only operations require the owner.

Customers and resellers authenticate separately with scoped, expiring
HTTP-only cookies. Customer portal links are `/?portal=customer&app=APP_ID`
and reseller links are `/?portal=reseller`. The owner can create accounts
or allow registration per app. Live records are kept separately from
Sandbox fixtures. A CAS transaction on the D1 workspace revision keeps
license issuance, order processing, key redemption and reseller credit
updates consistent. The aggregate is intentionally bounded. High-volume
production use needs per-entity storage and a retention policy.

### Program API

Clients use `POST /api/v1/sign-in` with `appId`, `deviceId`, `version`
and either `key` or `username` plus `password`. If an app secret is
configured, send its bearer credential from a trusted backend. Use the
returned session bearer for `heartbeat`, `content`, and `end` under
`/api/v1/`. End client access on a refusal, and heartbeat every 30 seconds.
Legacy `/api/activate` and `/api/check` continue to work. Scoped developer
tokens can read the resources shown in Developer credentials.

### Integrations

For a custom store, register a product, exact unit price in minor units,
currency and Ed25519 public key. Send JSON to the mapping's events endpoint.
The envelope has an integer epoch-second `timestamp`, an `event` string
containing JSON, and a hexadecimal `signature`. Sign the UTF-8 concatenation
`mappingId + "." + timestamp + "." + event`. A paid event supplies
`type`, `eventId`, `orderId`, `product`, `quantity`, `currency` and
`amountMinor`. Refunds use `type: "refund"` and the original order ID.
Use the same event and order IDs when retrying a delivery. Store order
credentials remain with the signer.

Outgoing webhooks accept Discord webhooks or exact HTTPS hosts added to the
server-side comma-separated `CONSOLE_WEBHOOK_HOSTS` allowlist. Never approve
a host controlled by a tenant or customer. Verify the hexadecimal
HMAC-SHA256 in `X-License-Signature` over
`X-License-Timestamp + "." + rawBody`, using the displayed signing secret.
Reject stale timestamps and deduplicate by `X-License-Event`.
Deliveries use a bounded queue with exponential-style backoff, claimed
attempts and response codes. The current deployment processes due work
on Live console activity. An unattended worker schedule needs a separate
trusted trigger.

Assistant tools read application totals and queue changes for an explicit,
expiring review. Connect through the Sites personal plugin. Releases use a
private R2 binding, with eligible members retrieving ZIPs from the portal.
The ZIP check enforces length and signature. It is not a malware scanner.

### Current coverage and follow-up

Live provider-specific store adapters, bot commands, external identity
providers, account 2FA and browser-session administration are not connected.
Additional SDK languages, protected app files beyond release ZIPs, file
watermarks, support attachments, custom response templates, app deletion,
and finer per-action team permissions are still open. Staged releases,
sample metrics and the sharing review are based on this console's retained
records. The app uses device identifiers supplied by clients and does not
claim hardware attestation or independent security certification.
