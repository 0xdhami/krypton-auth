# License Console

License Console is an adaptation of the New API web console at commit
`4ad62ad84f00b8cefd7634b31d5367b698616291`. It reuses New API's theme and card
components and replaces its gateway views with application, license, device,
activity, and integration views. The new implementation uses React, Vite,
Cloudflare Workers, and D1.

Frontend design and development by New API contributors.
[Original project](https://github.com/QuantumNous/new-api).
See LICENSE and NOTICE for terms and attribution. This program is available
under AGPLv3 and comes without warranty.

## Build

Run `npm ci` and `npm run build`. Supply a Sites hosting manifest at
`.openai/hosting.json` with the project's ID and the D1 binding `DB`.
Apply the SQL in `drizzle/` to the bound database. The Worker entry is
`dist/server/index.js`.

Sites authenticates console users and machine callers at the hosting layer.
Keep the Site owner-private. For client integration, a trusted application
backend forwards calls to the Site with its Sites service credential. Keep
that credential server-side. Send `appId`, `key`, and an app-generated
stable `deviceId` to `POST /api/activate` and `POST /api/check`.

The Sandbox has separate D1 state with reversible example license operations.
Both machine endpoints operate exclusively on Live licenses.
