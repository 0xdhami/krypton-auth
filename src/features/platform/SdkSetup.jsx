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
  const [restLanguage, setRestLanguage] = useState('cURL')
  const [application, setApplication] = useState('')
  const appId = applications.find(item => item.id === application)?.id || applications[0]?.id || 'APP_ID'
  const endpoint = location.origin + programPath(workspace, '/v1/')
  const client = clients[language]
  const rest = sdkExamples(endpoint, appId)
  const generated = client?.source(endpoint, appId)
  const source = client ? (showSource ? generated : client.setup()) : rest[restLanguage]()
  const grammar = client?.grammar || clients[restLanguage]?.grammar
  const file = (showSource ? client?.file : client?.example) || (restLanguage === 'Java' ? 'LicenseClient' : 'license-example') + '.' + sdkExtensions[restLanguage]

  return <div className="page-content sdk-page">
    <div className="sdk-settings">
      <div className="sdk-picker" role="group" aria-label="Integration type">
        {[...Object.keys(clients), 'REST API'].map(item => (
          <button key={item} type="button" aria-pressed={language === item} onClick={() => setLanguage(item)}>{item}</button>
        ))}
      </div>
      <label className="field sdk-app"><span>Application</span>
        <select className="control" value={appId} onChange={event => setApplication(event.target.value)}>
          {applications.length
            ? applications.map(item => <option key={item.id} value={item.id}>{item.name}</option>)
            : <option value="APP_ID">Application ID placeholder</option>}
        </select>
      </label>
    </div>
    <Card className="panel sdk-card">
      <header className="sdk-card-heading">
        <div>
          <h2>{client ? language + ' SDK' : 'REST API examples'}</h2>
          <p>{client ? client.runtime + ' · No dependencies' : 'HTTPS and JSON · Manage heartbeats in your app'}</p>
        </div>
        {client && <button className="btn btn-primary" type="button" onClick={() => downloadExample(generated, client.file)}>Download SDK</button>}
      </header>
      <div className="sdk-body">
        <p className="sdk-endpoint">API URL <code>{endpoint}</code></p>
        {client ? <>
          <p>Save <code>{client.file}</code> next to your app. Set <code>LICENSE_KEY</code>, <code>DEVICE_ID</code> to a stable installation ID, and <code>APP_VERSION</code>.</p>
          <p>{language === 'Node.js'
            ? 'Pass the signal to your app and stop licensed work when it aborts. Check signal.throwIfAborted() before starting protected work.'
            : 'Provide the app functions shown below. Stop licensed work in the revocation callback and use the session state to gate new work.'}</p>
          <p>The SDK checks in every 30 seconds. A failed check disables the session.</p>
        </> : <label className="field sdk-app"><span>Example language</span>
          <select className="control" value={restLanguage} onChange={event => setRestLanguage(event.target.value)}>
            {Object.keys(rest).map(item => <option key={item}>{item}</option>)}
          </select>
        </label>}
        <p>{workspace === 'sample' ? 'Set APP_SECRET to your Sandbox app secret.' : 'Set APP_SECRET if your app requires it.'} Keep it on a trusted server.</p>
        {!client && <p>Supply the license key, stable installation ID, and app version. Repeat heartbeat every 30 seconds while access is active and stop access on failure.</p>}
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
        {!client && <div><button className="btn btn-outline" type="button" onClick={() => downloadExample(source, file)}>Download example</button></div>}
      </div>
    </Card>
  </div>
}
