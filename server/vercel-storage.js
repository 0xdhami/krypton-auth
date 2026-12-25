import { neon } from '@neondatabase/serverless'
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'

export function database(url) {
  const sql = neon(url)
  return {
    query: (statement, values) => sql.query(statement, values),
    prepare(statement) {
      let parameter = 0
      const query = statement.replaceAll('?', () => '$' + ++parameter)
      return { bind(...values) {
        return {
          first: async () => (await sql.query(query, values))[0],
          run: async () => {
            const result = await sql.query(query, values, { fullResults: true })
            return { meta: { changes: result.rowCount } }
          },
        }
      } }
    },
  }
}

export function objectStorage(env) {
  const { R2_ACCOUNT_ID, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY } = env
  if (!R2_ACCOUNT_ID || !R2_BUCKET || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY) return undefined
  if (!/^[a-f0-9]{32}$/i.test(R2_ACCOUNT_ID)) throw new Error('Invalid R2 account ID.')
  const client = new S3Client({
    region: 'auto',
    endpoint: 'https://' + R2_ACCOUNT_ID + '.r2.cloudflarestorage.com',
    credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY },
  })
  const object = Key => ({ Bucket: R2_BUCKET, Key })
  return {
    async get(key) {
      try {
        const result = await client.send(new GetObjectCommand(object(key)))
        const body = result.Body.transformToWebStream()
        return { body, size: result.ContentLength, arrayBuffer: () => new Response(body).arrayBuffer() }
      } catch (error) {
        if (error.$metadata?.httpStatusCode === 404) return null
        throw error
      }
    },
    async put(key, body) {
      const bytes = body instanceof Uint8Array ? body : new Uint8Array(await new Response(body).arrayBuffer())
      await client.send(new PutObjectCommand({ ...object(key), Body: bytes }))
    },
    async delete(key) { await client.send(new DeleteObjectCommand(object(key))) },
  }
}
