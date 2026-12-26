import '@fontsource/jetbrains-mono/latin-400.css'
import { useState } from 'react'
import hljs from 'highlight.js/lib/core'
import javascript from 'highlight.js/lib/languages/javascript'
import python from 'highlight.js/lib/languages/python'
import nodeSource from '../../../sdk/krypton-sdk.mjs?raw'
import pythonSource from '../../../sdk/krypton_sdk.py?raw'
import { Card } from '../../upstream/card'
import { programPath } from '../../lib/routes'
import { sdkExamples, sdkExtensions } from './sdk-examples'

hljs.registerLanguage('javascript', javascript)
hljs.registerLanguage('python', python)

const clients = {
  'Node.js': {
    runtime: 'Node.js 18+',
    file: 'krypton-sdk.mjs',
    example: 'app.mjs',
    grammar: 'javascript',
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
    runtime: 'Python 3.9+',
    file: 'krypton_sdk.py',
    example: 'app.py',
    grammar: 'python',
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
  const grammar = client?.grammar
  const file = client
    ? (showSource ? client.file : client.example)
    : (language === 'Java' ? 'LicenseClient' : 'license-example') + '.' + sdkExtensions[language]

  return <div className="page-content sdk-page">
    <Card className="panel sdk-card">
      <div className="sdk-picker" role="group" aria-label="Language">
        {Object.keys(sdkExtensions).map(item => (
          <button key={item} type="button" aria-pressed={language === item} onClick={() => {
            setLanguage(item)
            setShowSource(false)
          }}>{item}</button>
        ))}
      </div>
      <header className="sdk-card-heading">
        <div>
          <h2>{language} {client ? 'SDK' : 'example'}</h2>
          <p>{client ? client.runtime + ' · No dependencies' : 'HTTPS and JSON'}</p>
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
            {client ? 'Download SDK' : 'Download example'}
          </button>
        </div>
      </header>
      <div className="sdk-body">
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
        <div className="sdk-source">
          <div className="sdk-source-heading">
            <span>{file}</span>
            <div className="actions">
              {client && <button className="btn btn-outline" type="button" onClick={() => setShowSource(!showSource)}>{showSource ? 'Show quickstart' : 'Show SDK source'}</button>}
              <button className="btn btn-outline" type="button" onClick={() => copy(source)}>Copy code</button>
            </div>
          </div>
          <pre className="code-block" tabIndex={0} aria-label={file}><code>{grammar
            ? <span dangerouslySetInnerHTML={{ __html: hljs.highlight(source, { language: grammar }).value }} />
            : source}</code></pre>
        </div>
      </div>
    </Card>
  </div>
}
