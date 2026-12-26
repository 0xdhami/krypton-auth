# Krypton Auth

[Open Krypton Auth](https://kryptonauth.vercel.app/)

Krypton Auth is an adaptation of the New API web console at commit
`4ad62ad84f00b8cefd7634b31d5367b698616291`. It reuses New API's theme and card
components, follows the console's inset layout and overview, and replaces
its gateway views with application, license, device, activity, and integration
views. The application uses JavaScript, React, Vite, CSS, SQL, and a small
set of TypeScript components inherited from New API.

Frontend design and development by New API contributors.
[Original project](https://github.com/QuantumNous/new-api).
See LICENSE and NOTICE for terms and attribution. This program is available
under AGPLv3 and comes without warranty.

The UI uses Geist Sans, subset and converted to WOFF2 for local serving.
Font Awesome 7.3.0 icons were selected from the
[ff0l icon library](https://github.com/ff0l/ff0l-icon-library) at
`9940204d6d5b818a3d875e6d885196317d9f43cd`. The selected outlines match the
Free solid release and are served as SVG symbols under [CC BY 4.0](public/font-awesome-license.txt).
The text face retains the [SIL Open Font License](public/geist-license.txt).

## Repository layout

| Path | Purpose |
| --- | --- |
| `src/` | React console, shared UI, and customer and reseller portal features |
| `worker/` | Licensing, sessions, accounts, files, and integrations |
| `api/` and `server/` | Vercel API, owner login, and storage adapters |
| `db/` and `drizzle/` | Postgres schema and Cloudflare D1 migrations |
| `public/` | Fonts, icons, and asset licenses |
| `scripts/` and `tests/` | Build tools, owner credential generation, and backend tests |

## Deploy on Vercel

1. In [Vercel New Project](https://vercel.com/new), import
   [0xdhami/krypton-auth](https://github.com/0xdhami/krypton-auth). Set the project
   name to `krypton-auth`, leave Root Directory at the repository root, and
   use the **Other** framework preset. The repo config sets the build
   command and output directory.
2. Create a [Neon Postgres database](https://vercel.com/marketplace/neon/neon).
   Run [db/vercel.sql](db/vercel.sql) in its SQL Editor, then connect the
   database to the Vercel project or add its connection URL as `DATABASE_URL`.
3. In a local clone, run `node scripts/owner-credentials.mjs`. Save the
   generated owner password in a password manager. Add these **Production**
   environment variables in Vercel and deploy.

   | Variable | Value |
   | --- | --- |
   | `DATABASE_URL` | Neon connection URL from step 2 |
   | `LICENSIFY_OWNER_EMAIL` | Your email for the console account and audit records |
   | `LICENSIFY_OWNER_PASSWORD_HASH` | Generated salt and password hash, including the colon |
   | `CONSOLE_VAULT_KEY` | Generated vault key. Keep it stable across deployments |

4. Open `/admin` on the production URL and sign in with the generated owner
   password. The public home page links to `/signup` and `/login` for
   workspace accounts. Each account has a separate dashboard, licenses,
   customers, and API base under `/api/w/<workspace-id>`. The global owner
   password and existing owner data stay under `/admin`.

The first workspace account request provisions the account and session
tables using the configured database connection. New accounts use email
and password. Email verification and password reset are currently unavailable.
Customer and reseller portals use separate credentials. Team sign-in and
Sites MCP require the Sites deployment. A new Postgres database starts
empty. Existing Sites licenses, customers, and files require a separate
migration.

For private releases, protected files, and support attachments, configure
a private [Cloudflare R2 bucket](https://developers.cloudflare.com/r2/examples/aws/aws-sdk-js-v3/)
with `R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, and
`R2_SECRET_ACCESS_KEY`. Krypton Auth caps uploads through Vercel at 4 MiB.

## Build for Sites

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
workspace grants. An optional `CONSOLE_OWNER_SITE_ID` secret binds owner
access to a specific authenticated Sites account and takes precedence over
the email setting. Access refusals show the caller their account reference
so a Sites owner can confirm and bind the correct account. Viewers receive masked license keys, managers can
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
and either `key` or `username` plus `password`. Accounts with an authenticator
also pass a current authenticator or recovery `code`. If an app secret is
configured, send its bearer credential from a trusted backend. Use the
returned session bearer for `heartbeat`, `content`, and `end` under
`/api/v1/`. Content also lists entitled release and file IDs. Call
`POST /api/v1/download` with `releaseId` or `POST /api/v1/file` with
`fileId` to stream the corresponding attachment. End client access on a
refusal, and heartbeat every 30 seconds.
Legacy `/api/activate` and `/api/check` continue to work. Scoped developer
tokens can read the resources shown in Developer credentials.

Sandbox provides `/api/sandbox/activate`, `/api/sandbox/check`, and
`/api/sandbox/v1/` for sign-in, heartbeat, content, and end. Generate an
app secret in Sandbox before testing a request from outside the console.
The Program API and SDK pages show the correct URLs for the selected
workspace, including the workspace ID for registered accounts. Live and
Sandbox license data and session tokens are separate.

### SDK workflow comparison

| Feature | PWF Auth | Krypton Auth |
| --- | --- | --- |
| Distribution | Official packages for .NET, Python, and Node.js, plus a C++ release and downloadable generated clients. | Copyable and downloadable REST examples in 12 choices, including separate Kotlin/Android, Lua, and cURL examples. |
| Sign-in | Packaged clients support license keys and customer accounts. | The API supports both. SDK examples use license keys for the shortest flow. |
| Device binding | Packaged SDKs handle machine identification. | The app supplies a stable installation ID. The examples collect no hardware details. |
| Heartbeat | Packaged SDKs can schedule checks and notify the app when access ends. | The runnable examples check once. The integrating app schedules checks every 30 seconds and stops access on failure. |
| Session end | The SDK exposes logout. | The examples call `end` with the session token. |
| Transport and credential handling | HTTPS with an application-level protocol and signed responses. | HTTPS with JSON and bearer credentials. Keep any app secret on a trusted server. |
| Content and updates | SDKs expose additional API features. | Use the Program API for content, releases, and protected files when needed. |

PWF Auth behavior is based on its [SDK catalog](https://pwfauth.com/sdks),
[SDK generator guide](https://pwfauth.com/docs?p=sdk-generator), and
[API reference](https://pwfauth.com/docs/api-reference).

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

Use **Stores** to create one signed mapping per product and variant. Enter
the exact unit cost in minor units and use the endpoint shown for that mapping.

- [Stripe Checkout](https://docs.stripe.com/checkout/fulfillment) uses
  `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
  and `charge.refunded`. Set `license_product`, `license_quantity` and,
  when used, `license_variant` in server-created Checkout Session metadata.
  The ledger holds the issued keys for staff delivery.
- [SellAuth](https://docs.sellauth.com/developers/dynamic-delivery) and
  [Shoppex](https://docs.shoppex.io/developers/dynamic-delivery) return issued
  keys directly through their dynamic delivery callbacks. A separate SellAuth
  notification signing secret enables refund and chargeback events.
- [Sell.app](https://sell.app/docs/api/webhooks) uses the standard
  `order.completed` subscription and a store-scoped read credential for
  order verification. Staff deliver the recorded keys. Use **Check refund**
  for Sell.app or Shoppex orders with a configured read credential. The
  check reads provider state and revokes keys for confirmed full refunds.

In **Bots**, set the app, bot credential, authorized staff IDs and chat or
server. **Register** sets the Telegram webhook and commands. For Discord,
set the displayed Interactions Endpoint URL in the Discord Developer Portal
and use **Register** to publish the app's guild-scoped `/license` command.
The bot activity list records accepted and refused commands. Telegram key
creation goes to a private chat and Discord replies are ephemeral. See the
[Telegram Bot API](https://core.telegram.org/bots/api#setwebhook) and
[Discord interaction docs](https://docs.discord.com/developers/interactions/receiving-and-responding).

Outgoing webhooks accept Discord webhooks or exact HTTPS hosts added to the
server-side comma-separated `CONSOLE_WEBHOOK_HOSTS` allowlist. Never approve
a host controlled by a tenant or customer. Verify the hexadecimal
HMAC-SHA256 in `X-License-Signature` over
`X-License-Timestamp + "." + rawBody`, using the displayed signing secret.
Reject stale timestamps and deduplicate by `X-License-Event`.
Deliveries use a bounded queue with backoff, claimed attempts and response
codes. Live console activity and the owner-only `process_due_webhooks`
assistant tool both process due work. `dryRun: true` checks for queued work
without sending. An unattended deployment needs a scheduled trigger with
owner access.

Assistant tools read application totals and queue changes for an explicit,
expiring review. Connect through the Sites personal plugin. Releases,
protected files, and support images use private R2 storage. Marked file
downloads include the original bytes and a trace reference in a ZIP.
Support uploads accept PNG or JPEG files up to 5 MiB.

### Current coverage and follow-up

Provider connections need a real account configuration and a provider test
delivery. Fixture tests cover signature verification, activation rules,
deduplication, refund handling, authenticator and recovery codes, access
isolation and file entitlements. Customer and reseller security includes
authenticator setup, password changes, browser sign-out, and account deletion.
The owner console uses Sites identity. Google sign-in and Telegram sign-in
approval remain open. App deletion is available for empty applications.
Applications with licensing history can be disabled. Sharing indicators
use retained activity and device IDs supplied by client software.
