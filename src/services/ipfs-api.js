import { create as createKuboClient } from 'kubo-rpc-client'
import dotenv from 'dotenv'
import { logger } from '../utils/logger.js'

dotenv.config()

/**
 * Crea un cliente HTTP hacia el nodo Kubo remoto (IPFS)
 * usando las credenciales y URL del archivo .env
 */
export function connectIPFSAPI() {
  const apiUrl = process.env.IPFS_API_URL || 'https://ipfs.ecolatam.com/api/v0'
  const username = process.env.IPFS_API_USER || process.env.IPFS_USER
  const password = process.env.IPFS_API_PASS || process.env.IPFS_PASS

  if (!username || !password) {
    logger.warn('⚠️  No se definieron credenciales para Kubo RPC, se usará acceso público (si permitido)')
  } else {
    logger.info('🔐 Utilizando autenticación básica para Kubo RPC')
  }

  const authHeader = username && password
    ? 'Basic ' + Buffer.from(`${username}:${password}`).toString('base64')
    : null

  const client = createKuboClient({
    url: apiUrl,
    headers: authHeader ? { Authorization: authHeader } : {},
    timeout: 60000 // 60 segundos
  })

  logger.info(`🌐 Cliente Kubo RPC conectado a ${apiUrl}`)
  return client
}

/**
 * Sube un archivo o buffer al nodo IPFS remoto
 */
export async function uploadToIPFS(client, content, options = {}) {
  try {
    const { cid } = await client.add(content, options)
    logger.info(`📦 Archivo agregado a IPFS con CID: ${cid}`)
    return cid.toString()
  } catch (err) {
    logger.error(`❌ Error al subir a IPFS: ${err.message}`)
    throw err
  }
}

/**
 * Fija (pin) un CID en el nodo remoto para mantenerlo disponible
 */
export async function pinToKubo(client, cid) {
  try {
    const result = await client.pin.add(cid)
    logger.info(`📌 CID fijado en nodo remoto: ${result}`)
    return result
  } catch (err) {
    logger.error(`❌ Error al fijar CID en nodo remoto: ${err.message}`)
    throw err
  }
}

/**
 * Descarga un archivo desde IPFS por su CID
 */
export async function downloadFromIPFS(client, cid) {
  try {
    const chunks = []
    for await (const chunk of client.cat(cid)) {
      chunks.push(chunk)
    }
    const buffer = Buffer.concat(chunks)
    logger.info(`⬇️  Archivo descargado desde IPFS (CID: ${cid})`)
    return buffer
  } catch (err) {
    logger.error(`❌ Error al descargar desde IPFS: ${err.message}`)
    throw err
  }
}
