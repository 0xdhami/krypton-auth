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
