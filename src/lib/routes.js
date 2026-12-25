export const tenantId = location.pathname.match(/^\/w\/([a-f0-9-]{36})\/?$/)?.[1]
export const apiPath = path => (tenantId ? '/api/w/' + tenantId : '/api') + path
export const programPath = (workspace, path) => apiPath((workspace === 'sample' ? '/sandbox' : '') + path)
export const portalPath = (kind, app) => (tenantId ? '/w/' + tenantId : '/') + '?' +
  new URLSearchParams({ portal: kind, ...(app && { app }) })
