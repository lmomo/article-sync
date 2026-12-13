import crypto from 'node:crypto'

export function sha256Hex(data: string | Buffer | Uint8Array): string {
  return crypto.createHash('sha256').update(data).digest('hex')
}

export function md5Hex(data: string | Buffer | Uint8Array): string {
  return crypto.createHash('md5').update(data).digest('hex')
}

export function hmacSha256Base64(message: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(message, 'utf8').digest('base64')
}

export function hmacSha256Buf(key: string | Buffer, message: string): Buffer {
  return crypto.createHmac('sha256', key).update(message, 'utf8').digest()
}

export function hmacSha256Hex(key: string | Buffer, message: string): string {
  return crypto.createHmac('sha256', key).update(message, 'utf8').digest('hex')
}

// Standard IEEE 802.3 CRC32 table
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let j = 0; j < 8; j++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[i] = c >>> 0
  }
  return table
})()

export function crc32Hex(data: Uint8Array): string {
  let crc = 0xffffffff
  for (let i = 0; i < data.length; i++) {
    crc = CRC32_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8)
  }
  return ((crc ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0')
}

export interface Aws4SignParams {
  method: string
  url: string
  accessKeyId: string
  secretAccessKey: string
  securityToken?: string
  region: string
  service: string
  body?: string
}

export function signAWS4(params: Aws4SignParams): { headers: Record<string, string> } {
  const parsedUrl = new URL(params.url)
  const method = params.method.toUpperCase()
  const host = parsedUrl.host
  const now = new Date()
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '')
  const dateStamp = amzDate.slice(0, 8)

  const payloadHash = sha256Hex(params.body || '')

  const headers: Record<string, string> = {
    host,
    'x-amz-date': amzDate,
    'x-amz-content-sha256': payloadHash,
  }
  if (params.securityToken) {
    headers['x-amz-security-token'] = params.securityToken
  }

  // Sort query params
  const sortedQuery = Array.from(parsedUrl.searchParams.entries())
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&')

  const sortedHeaderKeys = Object.keys(headers).sort()
  const canonicalHeaders = sortedHeaderKeys
    .map((k) => `${k.toLowerCase()}:${headers[k].trim()}\n`)
    .join('')
  const signedHeaders = sortedHeaderKeys.map((k) => k.toLowerCase()).join(';')

  const canonicalRequest = [
    method,
    parsedUrl.pathname || '/',
    sortedQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n')

  const credentialScope = `${dateStamp}/${params.region}/${params.service}/aws4_request`
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n')

  const kDate = hmacSha256Buf(`AWS4${params.secretAccessKey}`, dateStamp)
  const kRegion = hmacSha256Buf(kDate, params.region)
  const kService = hmacSha256Buf(kRegion, params.service)
  const kSigning = hmacSha256Buf(kService, 'aws4_request')
  const signature = hmacSha256Hex(kSigning, stringToSign)

  const authorization = `AWS4-HMAC-SHA256 Credential=${params.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`

  const resultHeaders: Record<string, string> = {
    'X-Amz-Date': amzDate,
    'X-Amz-Content-Sha256': payloadHash,
    Authorization: authorization,
  }
  if (params.securityToken) {
    resultHeaders['X-Amz-Security-Token'] = params.securityToken
  }

  return { headers: resultHeaders }
}
