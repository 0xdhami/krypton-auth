import { HttpError, equal, hex, integer, parseObject, short } from './http.js'
import { encoder, hmac, seal, unseal } from './vault.js'

export const storeProviders = ['Custom', 'Stripe', 'SellAuth', 'Shoppex', 'Sell.app']

export async function prepareStore(payload, env) {
  if (payload.action !== 'store-save') return payload
  const provider = storeProviders.includes(payload.provider) ? payload.provider : 'Custom'
  if (provider === 'Custom') return { ...payload, provider }
  const signing = short(payload.signingSecret, 500)
  const account = short(payload.providerAccount, 100)
  const apiKey = short(payload.providerApiKey, 500)
  const secondary = short(payload.refundSecret, 500)
  if (signing.length < 12 || (provider === 'Stripe' && !signing.startsWith('whsec_'))
    || (['SellAuth', 'Shoppex', 'Sell.app'].includes(provider) && !account)
    || (provider === 'Sell.app' && !apiKey)) throw new HttpError(400, 'Enter the provider signing secret and required account details.')
  if (provider === 'Sell.app' && !/^[A-Za-z0-9_-]{1,80}$/.test(account)) throw new HttpError(400, 'Enter the Sell.app store slug.')
  const { signingSecret, providerApiKey, refundSecret, ...safe } = payload
  return {
    ...safe, provider, providerAccount: account,
    signingVault: await seal(env, signing), apiVault: apiKey ? await seal(env, apiKey) : null,
    refundVault: secondary ? await seal(env, secondary) : null,
  }
}

function recent(timestamp) {
  return /^\d{9,12}$/.test(timestamp || '') && Math.abs(Date.now() / 1000 - Number(timestamp)) <= 300
}

function signedEqual(signature, expected) {
  return /^[a-f0-9]{64}$/i.test(signature || '') && equal(signature.toLowerCase(), expected)
}

async function standardWebhook(headers, raw, secret) {
  const id = short(headers.get('webhook-id'), 180)
  const timestamp = headers.get('webhook-timestamp')
  const signature = headers.get('webhook-signature') || ''
  if (!id || !recent(timestamp)) throw new HttpError(403, 'Webhook signature was not accepted.')
  let keyBytes
  try {
    keyBytes = secret.startsWith('whsec_') ? Uint8Array.from(atob(secret.slice(6)), char => char.charCodeAt(0)) : encoder.encode(secret)
  } catch { throw new HttpError(400, 'The webhook signing secret is not valid.') }
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const value = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(id + '.' + timestamp + '.' + raw)))
  const expected = btoa(String.fromCharCode(...value))
  if (!signature.split(/\s+/).some(entry => equal(entry, 'v1,' + expected))) throw new HttpError(403, 'Webhook signature was not accepted.')
  return id
}

function matchAccount(store, actual) {
  if (String(actual ?? '') !== store.providerAccount) throw new HttpError(403, 'The event belongs to a different store.')
}

function mapProduct(store, product, variant) {
  if (String(product ?? '') !== store.product || (store.variant && String(variant ?? '') !== store.variant)) {
    throw new HttpError(400, 'The paid line item does not match this product and variant.')
  }
}

function decimalMinor(value, currency) {
  const str = String(value ?? '')
  const decimals = new Set(['BIF', 'CLP', 'DJF', 'GNF', 'JPY', 'KMF', 'KRW', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF']).has(currency) ? 0 :
    new Set(['BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND']).has(currency) ? 3 : 2
  if (!/^\d{1,12}(\.\d{1,6})?$/.test(str)) throw new HttpError(400, 'The provider amount is not a valid decimal.')
  const [major, fraction = ''] = str.split('.')
  if (/[^0]/.test(fraction.slice(decimals))) throw new HttpError(400, 'The provider amount exceeds the currency precision.')
  const amount = Number(major) * 10 ** decimals + Number(fraction.slice(0, decimals).padEnd(decimals, '0'))
  return integer(amount, 1, 5_000_000_000, 'Paid amount')
}

function paid(store, { eventId, orderId, parentId, quantity, currency, amountMinor, delivery = 'Manual', buyer }) {
  return {
    type: 'paid', product: store.product, eventId: String(eventId || ''), orderId: String(orderId || ''),
    parentId: String(parentId || orderId || ''), quantity: integer(quantity, 1, 50, 'Quantity'),
    currency: String(currency || '').toUpperCase(), amountMinor: integer(amountMinor, 1, 5_000_000_000, 'Paid amount'),
    delivery, buyer: short(buyer, 254),
  }
}

async function stripe(store, headers, raw, env) {
  const entries = (headers.get('Stripe-Signature') || '').split(',').map(item => item.trim().split('='))
  const ts = entries.find(([key]) => key === 't')?.[1] || ''
  if (!recent(ts)) throw new HttpError(403, 'Stripe signature was not accepted.')
  const computed = await hmac(await unseal(env, store.signingVault), ts + '.' + raw)
  if (!entries.some(([key, value]) => key === 'v1' && signedEqual(value, computed))) throw new HttpError(403, 'Stripe signature was not accepted.')
  const event = parseObject(raw)
  if (store.providerAccount) matchAccount(store, event.account)
  const data = event.data?.object
  if (event.type === 'charge.refunded') {
    if (data?.refunded !== true || typeof data.payment_intent !== 'string') return null
    return { type: 'refund', eventId: event.id, parentId: data.payment_intent, orderId: data.payment_intent }
  }
  if (!['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type)
    || data?.mode !== 'payment' || data.payment_status !== 'paid') return null
  mapProduct(store, data.metadata?.license_product, data.metadata?.license_variant)
  if (!/^pi_[A-Za-z0-9_]+$/.test(data.payment_intent || '')) throw new HttpError(400, 'Stripe payment intent is required.')
  return paid(store, {
    eventId: event.id, orderId: data.payment_intent, quantity: data.metadata?.license_quantity ?? 1,
    currency: data.currency, amountMinor: data.amount_total, buyer: data.customer_details?.email,
  })
}

async function sellauth(store, headers, raw, env) {
  if (headers.has('webhook-signature')) {
    if (!store.refundVault) throw new HttpError(403, 'The SellAuth notification secret has not been configured.')
    const headerId = await standardWebhook(headers, raw, await unseal(env, store.refundVault))
    const body = parseObject(raw)
    if (body.id !== headerId) throw new HttpError(403, 'The notification identity does not match its signature.')
    const eventType = body.event || body.type
    if (!['invoice.refunded', 'invoice.charged_back'].includes(eventType)) return null
    const invoice = body.data?.invoice
    matchAccount(store, invoice?.shop_id || body.shop_id || body.data?.shop_id)
    if (!invoice?.unique_id) throw new HttpError(400, 'Missing authenticated invoice ID.')
    return { type: 'refund', eventId: headerId, orderId: String(invoice.unique_id), parentId: String(invoice.unique_id) }
  }
  const expected = await hmac(await unseal(env, store.signingVault), raw)
  if (!signedEqual(headers.get('X-Signature'), expected)) throw new HttpError(403, 'SellAuth signature was not accepted.')
  const order = parseObject(raw)
  matchAccount(store, order.shop_id)
  if (order.event !== 'INVOICE.ITEM.DELIVER-DYNAMIC') return null
  const item = order.item
  if (!['completed', 'partially_completed'].includes(order.status) || !order.unique_id || !item?.id) {
    throw new HttpError(400, 'The SellAuth invoice item is not ready for delivery.')
  }
  const currency = String(order.currency || '').toUpperCase()
  decimalMinor(order.paid, currency)
  mapProduct(store, item.product_id, item.variant_id)
  const id = order.unique_id + ':' + item.id
  return paid(store, {
    eventId: id, orderId: id, parentId: order.unique_id, quantity: item.quantity, currency,
    amountMinor: decimalMinor(item.total_price, currency), delivery: 'SellAuth', buyer: order.customer_email,
  })
}

async function shoppex(store, headers, raw, env) {
  const stamp = headers.get('X-Shoppex-Timestamp')
  const id = short(headers.get('X-Shoppex-Delivery-Id'), 180)
  const [version, ts, signature] = (headers.get('X-Shoppex-Signature-V2') || '').split(',')
  if (!id || !recent(stamp) || version !== 'v1' || ts !== 't=' + stamp) throw new HttpError(403, 'Shoppex signature was not accepted.')
  const expected = await hmac(await unseal(env, store.signingVault), id + '.' + stamp + '.' + raw)
  if (!signature?.startsWith('h=') || !signedEqual(signature.slice(2), expected)) throw new HttpError(403, 'Shoppex signature was not accepted.')
  const data = parseObject(raw)
  matchAccount(store, data.shop?.id)
  const invoice = data.invoice
  const item = data.line_item
  const itemId = item?.id
  if (invoice?.status !== 'COMPLETED' || !invoice?.uniqid || !itemId || data.product?.type !== 'DYNAMIC') {
    throw new HttpError(400, 'The Shoppex invoice item is not eligible for dynamic delivery.')
  }
  if (headers.has('X-Shoppex-Idempotency-Key') && headers.get('X-Shoppex-Idempotency-Key') !== id) {
    throw new HttpError(403, 'The Shoppex delivery identity does not match.')
  }
  const currency = String(invoice.currency || '').toUpperCase()
  mapProduct(store, item.product_id, item.variant_id)
  return paid(store, {
    eventId: invoice.uniqid + ':' + itemId, orderId: invoice.uniqid + ':' + itemId, parentId: invoice.uniqid,
    quantity: item.quantity, currency, amountMinor: decimalMinor(item.total, currency), delivery: 'Shoppex',
  })
}

async function sellapp(store, headers, raw, env) {
  const secret = await unseal(env, store.signingVault)
  if (headers.has('webhook-signature')) await standardWebhook(headers, raw, secret)
  else if (!signedEqual(headers.get('Signature'), await hmac(secret, raw))) throw new HttpError(403, 'Sell.app signature was not accepted.')
  const event = parseObject(raw)
  if (!['order.paid', 'order.completed'].includes(event.event || event.type)) return null
  const eventId = short(event.id, 100)
  if (!eventId) throw new HttpError(400, 'Missing Sell.app delivery ID.')
  const orderId = String(event.data?.id || '')
  const order = await sellAppOrder(store, orderId, env)
  if (sellAppRefunded(order)) return { type: 'refund', eventId, orderId, parentId: orderId }
  const matched = order.line_items.filter(item => String(item.product_id) === store.product && (!store.variant || String(item.product_variant_id) === store.variant))
  if (!['paid', 'completed'].includes(String(order.status).toLowerCase()) || !matched.length ||
      matched.some(item => !['paid', 'completed', 'delivered', 'fulfilled'].includes(String(item.status).toLowerCase()))) {
    throw new HttpError(409, 'The configured Sell.app line items are not paid.')
  }
  const currency = String(order.totals?.currency || matched[0]?.currency || '').toUpperCase()
  if (matched.some(item => String(item.currency || currency).toUpperCase() !== currency)) throw new HttpError(400, 'Sell.app line currencies do not match.')
  return paid(store, {
    eventId, orderId, parentId: orderId,
    quantity: matched.reduce((sum, item) => sum + Number(item.quantity), 0), currency,
    amountMinor: matched.reduce((sum, item) => sum + Number(item.total_cents), 0), buyer: order.customer?.email,
  })
}

async function sellAppOrder(store, orderId, env) {
  if (!/^\d{1,20}$/.test(orderId)) throw new HttpError(400, 'Missing Sell.app order ID.')
  const response = await fetch('https://sell.app/api/v2/orders/' + orderId, {
    headers: { Authorization: 'Bearer ' + await unseal(env, store.apiVault), 'X-STORE': store.providerAccount, Accept: 'application/json' },
    redirect: 'error', signal: AbortSignal.timeout(7000),
  })
  if (!response.ok) throw new HttpError(502, 'Sell.app order verification did not succeed.')
  const order = (await response.json()).data
  if (String(order?.id) !== orderId || !Array.isArray(order.line_items)) throw new HttpError(502, 'Unexpected Sell.app order data.')
  return order
}

function sellAppRefunded(order) {
  const { total_cents: total, refunded_total_cents: refunded, currency, refund_currency: refundCurrency } = order.totals || {}
  return Number.isSafeInteger(total) && total > 0 && Number.isSafeInteger(refunded) && refunded >= total && currency === refundCurrency
}

export async function reconcileRefund(store, order, env) {
  if (!store.apiVault || !['Shoppex', 'Sell.app'].includes(store.provider)) throw new HttpError(409, 'This store has no configured reconciliation credential.')
  const id = order.parentId || order.orderId
  if (store.provider === 'Sell.app') return sellAppRefunded(await sellAppOrder(store, id, env))
  if (!/^[a-z0-9_-]{1,80}$/i.test(id)) throw new HttpError(400, 'Invalid Shoppex invoice ID.')
  const response = await fetch('https://api.shoppex.io/dev/v1/invoices/' + id, {
    headers: { Authorization: 'Bearer ' + await unseal(env, store.apiVault), Accept: 'application/json' },
    redirect: 'error', signal: AbortSignal.timeout(7000),
  })
  if (!response.ok) throw new HttpError(502, 'Shoppex invoice verification did not succeed.')
  const invoice = (await response.json()).data
  if (invoice?.uniqid !== id || (invoice.shop_id != null && String(invoice.shop_id) !== store.providerAccount)) {
    throw new HttpError(502, 'Unexpected Shoppex invoice data.')
  }
  return ['REFUNDED', 'REVERSED'].includes(invoice.status)
}

export async function providerOrder(store, headers, raw, env) {
  const adapters = { Stripe: stripe, SellAuth: sellauth, Shoppex: shoppex, 'Sell.app': sellapp }
  const adapter = Object.hasOwn(adapters, store.provider) && adapters[store.provider]
  if (!adapter) throw new HttpError(400, 'Unknown provider.')
  return adapter(store, headers, raw, env)
}
