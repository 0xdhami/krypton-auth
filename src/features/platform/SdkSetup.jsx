import { useState } from 'react'
import hljs from 'highlight.js/lib/core'
import javascript from 'highlight.js/lib/languages/javascript'
import python from 'highlight.js/lib/languages/python'
import csharp from 'highlight.js/lib/languages/csharp'
import vbnet from 'highlight.js/lib/languages/vbnet'
import java from 'highlight.js/lib/languages/java'
import kotlin from 'highlight.js/lib/languages/kotlin'
import php from 'highlight.js/lib/languages/php'
import dart from 'highlight.js/lib/languages/dart'
import cpp from 'highlight.js/lib/languages/cpp'
import delphi from 'highlight.js/lib/languages/delphi'
import lua from 'highlight.js/lib/languages/lua'
import bash from 'highlight.js/lib/languages/bash'
import nodeSource from '../../../sdk/krypton-sdk.mjs?raw'
import pythonSource from '../../../sdk/krypton_sdk.py?raw'
import { ArrowDownToLine, CodeXml, Copy } from '../../icons'
import { Card } from '../../upstream/card'
import { programPath } from '../../lib/routes'
import { sdkExamples, sdkExtensions } from './sdk-examples'

const languages = {
  'Node.js': { grammar: javascript, id: 'javascript', indent: 2, hue: 142 },
  Python: { grammar: python, id: 'python', indent: 4, hue: 212 },
  'C#': { grammar: csharp, id: 'csharp', indent: 4, hue: 282 },
  'VB.NET': { grammar: vbnet, id: 'vbnet', indent: 4, hue: 255 },
  Java: { grammar: java, id: 'java', indent: 2, hue: 22 },
  'Kotlin / Android': { grammar: kotlin, id: 'kotlin', indent: 4, hue: 320 },
  PHP: { grammar: php, id: 'php', indent: 4, hue: 242 },
  Dart: { grammar: dart, id: 'dart', indent: 2, hue: 188 },
  'C++': { grammar: cpp, id: 'cpp', indent: 2, hue: 227 },
  Delphi: { grammar: delphi, id: 'delphi', indent: 2, hue: 2 },
  Lua: { grammar: lua, id: 'lua', indent: 2, hue: 263 },
  cURL: { grammar: bash, id: 'bash', indent: 2, hue: 161 },
}

for (const { grammar, id } of Object.values(languages)) {
  hljs.registerLanguage(id, grammar)
}

const clients = {
  'Node.js': {
    file: 'krypton-sdk.mjs',
    example: 'app.mjs',
    source: (endpoint, appId) => `export const settings = {
  endpoint: ${JSON.stringify(endpoint)},
  appId: ${JSON.stringify(appId)},
}

${nodeSource}`,
    setup: () => `import { openSession, settings } from './krypton-sdk.mjs';

const session = await openSession({
  ...settings,
  appSecret: process.env.APP_SECRET,
  key: process.env.LICENSE_KEY,
  deviceId: process.env.DEVICE_ID,
  version: process.env.APP_VERSION,
});

try {
  await runLicensedApp(session.signal);
} finally {
  await session.close();
}`,
  },
  Python: {
    file: 'krypton_sdk.py',
    example: 'app.py',
    source: (endpoint, appId) => `${pythonSource.trimEnd()}


SETTINGS = {
    "endpoint": ${JSON.stringify(endpoint)},
    "app_id": ${JSON.stringify(appId)},
}
`,
    setup: () => `from os import environ
from krypton_sdk import LicenseSession, SETTINGS

with LicenseSession(
    app_secret=environ.get("APP_SECRET"),
    key=environ["LICENSE_KEY"],
    device_id=environ["DEVICE_ID"],
    version=environ["APP_VERSION"],
    on_revoked=stop_licensed_app,
    **SETTINGS,
) as session:
    run_licensed_app(lambda: session.active)`,
  },
}

function IndentGuides({ source, indent }) {
  const guides = source.split('\n').flatMap((line, row) => {
    const spaces = line.match(/^ */)[0].length
    return Array.from({ length: Math.floor(spaces / indent) }, (_, depth) => {
      const column = depth * indent
      return <span key={row + ':' + column} className="sdk-indent-guide"
        style={{ insetBlockStart: row + 'lh', insetInlineStart: column + 'ch' }} />
    })
  })
  return <span className="sdk-indent-guides" aria-hidden="true">{guides}</span>
}

function downloadExample(source, file) {
  const url = URL.createObjectURL(new Blob([source], { type: 'text/plain' }))
  const link = document.createElement('a')
  link.href = url
  link.download = file
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

export function SdkSetup({ applications, copy, workspace }) {
  const [language, setLanguage] = useState('Node.js')
  const [showSource, setShowSource] = useState(false)
  const [application, setApplication] = useState('')
  const appId = applications.find(item => item.id === application)?.id || applications[0]?.id || 'APP_ID'
  const endpoint = location.origin + programPath(workspace, '/v1/')
  const client = clients[language]
  const examples = sdkExamples(endpoint, appId)
  const generated = client?.source(endpoint, appId)
  const source = client ? (showSource ? generated : client.setup()) : examples[language]()
  const { indent, id } = languages[language]
  const file = client
    ? (showSource ? client.file : client.example)
    : (language === 'Java' ? 'LicenseClient' : 'license-example') + '.' + sdkExtensions[language]

  return <div className="page-content sdk-page">
    <Card className="panel sdk-card">
      <header className="sdk-toolbar">
        <div className="sdk-picker" role="group" aria-label="Language">
          {Object.entries(languages).map(([item, { hue }]) => (
            <button key={item} type="button" aria-pressed={language === item} style={{ '--language-hue': hue }} onClick={() => {
              setLanguage(item)
              setShowSource(false)
            }}>{item}</button>
          ))}
        </div>
        <div className="sdk-settings">
          <label className="field sdk-app"><span>Application</span>
            <select className="control" value={appId} onChange={event => setApplication(event.target.value)}>
              {applications.length
                ? applications.map(item => <option key={item.id} value={item.id}>{item.name}</option>)
                : <option value="APP_ID">Application ID placeholder</option>}
            </select>
          </label>
          <button className="btn btn-primary" type="button" onClick={() => downloadExample(client ? generated : source, client ? client.file : file)}>
            <ArrowDownToLine />{client ? 'Download SDK' : 'Download example'}
          </button>
        </div>
      </header>
      <div className="sdk-source-heading">
        <span>{file}</span>
        <div className="actions">
          {client && <button className="btn btn-outline" type="button" onClick={() => setShowSource(!showSource)}><CodeXml />{showSource ? 'Show quickstart' : 'Show SDK source'}</button>}
          <button className="btn btn-outline" type="button" onClick={() => copy(source)}><Copy />Copy code</button>
        </div>
      </div>
      <pre className="code-block sdk-code" tabIndex={0} aria-label={file}>
        <code><IndentGuides source={source} indent={indent} /><span dangerouslySetInnerHTML={{
          __html: hljs.highlight(source, { language: id }).value,
        }} /></code>
      </pre>
    </Card>
    <Card className="panel sdk-notes" aria-labelledby="sdk-notes-title">
      <h2 id="sdk-notes-title">Integration notes</h2>
      <div className="sdk-guide">
        <section>
          <h3>Configure your app</h3>
          <p>{client
            ? <>Save <code>{client.file}</code> next to your app. Set <code>LICENSE_KEY</code>, <code>DEVICE_ID</code> (a stable installation ID), and <code>APP_VERSION</code>.</>
            : 'Supply a license key, stable installation ID, and app version.'}
            {' '}{workspace === 'sample'
              ? <>Set <code>APP_SECRET</code> on your trusted server using your Sandbox app secret.</>
              : <>Set <code>APP_SECRET</code> on your trusted server if your app requires it.</>}
          </p>
        </section>
        <section>
          <h3>Heartbeat every 30 seconds</h3>
          <p>{client
            ? <>The SDK checks in automatically and disables the session on failure. {language === 'Node.js'
              ? <>Stop licensed work when the signal aborts. Call <code>signal.throwIfAborted()</code> before starting protected work.</>
              : 'Stop licensed work in the revocation callback and check the session state before starting more.'}</>
            : 'Send a heartbeat while access is active and stop licensed work if the check fails.'}</p>
        </section>
      </div>
      <div className="sdk-endpoint">
        <span>API URL</span>
        <code>{endpoint}</code>
        <button className="btn btn-outline" type="button" onClick={() => copy(endpoint)}>Copy URL</button>
      </div>
    </Card>
  </div>
}
