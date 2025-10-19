import fs from 'fs'
import path from 'path'
import { logger } from '../utils/logger.js'

const STORES_PATH = process.env.ORBITDB_STORES_PATH || './src/orbitdb/stores'
const STORE_LIST_FILE = path.join(STORES_PATH, 'storeList.json')

// Mapas en memoria de instancias y metadatos
const openStores = new Map()
const storeMetadata = new Map()

/**
 * Carga el listado de stores conocidos desde el disco.
 */
export function loadStoreList() {
  try {
    if (!fs.existsSync(STORE_LIST_FILE)) return []
    const data = JSON.parse(fs.readFileSync(STORE_LIST_FILE))
    const list = Array.isArray(data) ? data : []
    logger.info(`🧾 storeList cargado (${list.length} stores)`, { path: STORE_LIST_FILE })
    return list
  } catch (err) {
    logger.error(`❌ Error al leer storeList.json: ${err.message}`)
    return []
  }
}

/**
 * Guarda el listado actualizado de stores en disco.
 */
export function saveStoreList(storeList) {
  try {
    fs.mkdirSync(STORES_PATH, { recursive: true })
    fs.writeFileSync(STORE_LIST_FILE, JSON.stringify(storeList, null, 2))
    logger.info(`💾 storeList.json actualizado (${storeList.length} stores)`)
  } catch (err) {
    logger.error(`❌ Error al guardar storeList.json: ${err.message}`)
  }
}

function recordMetadata(name, meta) {
  storeMetadata.set(name, meta)
}

function buildMetadata({ name, type, options = {}, config = {} }, store) {
  return {
    name,
    type,
    address: store?.address?.toString?.() ?? null,
    openedAt: new Date().toISOString(),
    options,
    config
  }
}

/**
 * Abre o crea un store OrbitDB según su tipo.
 * Admite keyvalue, docstore o feed.
 */
export async function openStore(orbitdb, name, type = 'keyvalue', options = {}, config = {}) {
  try {
    if (openStores.has(name)) {
      logger.info(`📂 Reutilizando store existente: ${name}`, { type })
      return openStores.get(name)
    }

    logger.info(`🪶 Abriendo store: ${name} (tipo: ${type})`, { options, config })

    const store = await orbitdb.open(name, { type, ...options })

    if (typeof store.open === 'function') {
      await store.open()
    }

    if (typeof store.load === 'function') {
      await store.load()
    }

    const metadata = buildMetadata({ name, type, options, config }, store)
    store.gatewayInfo = metadata

    openStores.set(name, store)
    recordMetadata(name, metadata)

    // Guardar en storeList.json si es nuevo
    const storeList = loadStoreList()
    if (!storeList.find((s) => s.name === name)) {
      storeList.push({ name, type, address: store.address.toString() })
      saveStoreList(storeList)
    }

    logger.info(`✅ Store listo: ${name}`, metadata)
    return store
  } catch (err) {
    logger.error(`❌ Error al abrir store "${name}": ${err.message}`)
    throw err
  }
}

/**
 * Cierra un store si está abierto.
 */
export async function closeStore(name) {
  const store = openStores.get(name)
  if (!store) return false
  await store.close()
  openStores.delete(name)
  storeMetadata.delete(name)
  logger.info(`📕 Store cerrado: ${name}`)
  return true
}

/**
 * Devuelve la lista actual de stores abiertos en memoria.
 */
export function listOpenStores() {
  return Array.from(openStores.entries()).map(([name, store]) => {
    const metadata = storeMetadata.get(name) || store.gatewayInfo || {}
    return {
      name,
      type: metadata.type || store.type,
      address: metadata.address || store.address?.toString?.(),
      openedAt: metadata.openedAt,
      options: metadata.options || {},
      config: metadata.config || {},
      heads: store._oplog ? store._oplog.heads?.length : undefined
    }
  })
}

/**
 * Recupera un store en memoria, si existe.
 */
export function getStore(name) {
  return openStores.get(name)
}

export function getStoreMetadata(name) {
  return storeMetadata.get(name)
}

export async function bootstrapStores(orbitdb) {
  const shouldBootstrap = (process.env.BOOTSTRAP_STORES_ON_START ?? 'true').toLowerCase() !== 'false'
  if (!shouldBootstrap) {
    logger.info('🚫 Bootstrap de stores deshabilitado (BOOTSTRAP_STORES_ON_START=false)')
    return
  }

  const storeList = loadStoreList()
  if (!storeList.length) {
    logger.warn('⚠️ storeList vacío, no hay stores para inicializar')
    return
  }

  logger.info(`🚚 Cargando stores desde configuración (${storeList.length})`)

  for (const entry of storeList) {
    const { name, type = 'keyvalue', indexBy, meta } = entry
    try {
      const options = {}
      if (indexBy) options.indexBy = indexBy
      if (meta) options.meta = meta

      await openStore(orbitdb, name, type, options, { ...entry, source: 'bootstrap' })
    } catch (err) {
      logger.error(`❌ No se pudo inicializar store "${name}": ${err.message}`, { stack: err.stack })
    }
  }
}
