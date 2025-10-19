import { createLibp2p } from 'libp2p'
import { tcp } from '@libp2p/tcp'
import { mdns } from '@libp2p/mdns'
import { noise } from '@chainsafe/libp2p-noise'
import { yamux } from '@chainsafe/libp2p-yamux'
import { gossipsub } from '@chainsafe/libp2p-gossipsub'
import { identify } from '@libp2p/identify'

import { createHelia } from 'helia'
import { createOrbitDB } from '@orbitdb/core'

import { LevelBlockstore } from 'blockstore-level'
import { LevelDatastore } from 'datastore-level'

import fs from 'node:fs/promises'
import path from 'node:path'
import { logger } from '../utils/logger.js'
import * as dagCbor from '@ipld/dag-cbor'
import { sha256 } from 'multiformats/hashes/sha2'
import { CID } from 'multiformats/cid'

function isIterable (value) {
  return value != null && typeof value[Symbol.iterator] === 'function'
}

function isAsyncIterable (value) {
  return value != null && typeof value[Symbol.asyncIterator] === 'function'
}

async function toUint8Array (data) {
  if (data == null) return data
  if (data instanceof Uint8Array) return data

  if (typeof data.then === 'function') {
    return toUint8Array(await data)
  }

  if (isAsyncIterable(data)) {
    const chunks = []
    for await (const chunk of data) {
      chunks.push(await toUint8Array(chunk))
    }
    return concatChunks(chunks)
  }

  if (isIterable(data)) {
    const chunks = []
    for (const chunk of data) {
      chunks.push(chunk instanceof Uint8Array ? chunk : Uint8Array.from(chunk))
    }
    return concatChunks(chunks)
  }

  throw new Error('Unsupported block data type')
}

function concatChunks (chunks) {
  if (!chunks || chunks.length === 0) {
    return new Uint8Array(0)
  }
  if (chunks.length === 1) {
    return chunks[0]
  }
  const total = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
}

export async function createNode () {
  const normalizedStores = new WeakSet()

  const normalizeBlockstore = (store) => {
    if (!store || normalizedStores.has(store)) return
    normalizedStores.add(store)

    if (typeof store.get === 'function') {
      const rawGet = store.get.bind(store)
      store.get = async (cid, options) => {
        const result = await rawGet(cid, options)
        return toUint8Array(result)
      }
    }

    if (typeof store.getMany === 'function') {
      const rawGetMany = store.getMany.bind(store)
      store.getMany = async function * (source, options) {
        for await (const entry of rawGetMany(source, options)) {
          yield {
            cid: entry.cid,
            bytes: await toUint8Array(entry.bytes)
          }
        }
      }
    }

    if (typeof store.getAll === 'function') {
      const rawGetAll = store.getAll.bind(store)
      store.getAll = async function * (options) {
        for await (const entry of rawGetAll(options)) {
          yield {
            cid: entry.cid,
            bytes: await toUint8Array(entry.bytes)
          }
        }
      }
    }

    if (typeof store.unwrap === 'function') {
      const child = store.unwrap()
      if (child && child !== store) {
        normalizeBlockstore(child)
      }
    } else if (store.child && store.child !== store) {
      normalizeBlockstore(store.child)
    }
  }

  try {
    logger.info('🚀 Iniciando stack Libp2p (sin WebRTC)...')

    const rawListen = (process.env.LIBP2P_LISTEN_ADDR || '/ip4/0.0.0.0/tcp/4004')
      .split(',')
      .map((addr) => addr.trim())
      .filter(Boolean)

    const seenPorts = new Set()
    const listenAddrs = []
    for (const addr of rawListen) {
      const portMatch = addr.match(/\/tcp\/(\d+)/)
      const portKey = portMatch ? portMatch[1] : addr
      if (seenPorts.has(portKey)) {
        logger.warn(`⚠️  Dirección de escucha duplicada para puerto ${portKey}, se omite: ${addr}`)
        continue
      }
      seenPorts.add(portKey)
      listenAddrs.push(addr)
    }

    if (listenAddrs.length === 0) {
      listenAddrs.push('/ip4/0.0.0.0/tcp/4004')
    }

    const libp2p = await createLibp2p({
      addresses: { listen: listenAddrs },
      transports: [tcp()],
      connectionEncrypters: [noise()],
      streamMuxers: [yamux()],
      peerDiscovery: [mdns()],
      services: {
        identify: identify(),
        pubsub: gossipsub({ allowPublishToZeroPeers: true, emitSelf: true })
      }
    })

    logger.info(`✅ Libp2p inicializado — PeerID: ${libp2p.peerId.toString()}`, { listenAddrs })

    // 2) Rutas persistentes
    const ipfsRoot = path.resolve(process.env.IPFS_DATA_PATH || './ipfs')
    const orbitRoot = path.resolve(process.env.ORBITDB_DIRECTORY || './orbitdb')
    const blockstorePath = path.resolve(process.env.IPFS_BLOCKSTORE_PATH || path.join(ipfsRoot, 'blocks'))
    const datastorePath = path.resolve(process.env.IPFS_DATASTORE_PATH || path.join(ipfsRoot, 'datastore'))

    await fs.mkdir(ipfsRoot, { recursive: true })
    await fs.mkdir(orbitRoot, { recursive: true })
    await fs.mkdir(blockstorePath, { recursive: true })
    await fs.mkdir(datastorePath, { recursive: true })

    logger.info('📁 Rutas de datos preparadas', { ipfsRoot, orbitRoot, blockstorePath, datastorePath })

    // 3) Blockstore/Datastore persistentes — ¡ABRIRLOS!
    const blockstore = new LevelBlockstore(blockstorePath)
    const datastore  = new LevelDatastore(datastorePath)
    await blockstore.open()
    await datastore.open()
    logger.info('🗃️ Stores persistentes abiertos correctamente')

    // 4) Helia con los mismos stores
    const ipfs = await createHelia({
      libp2p,
      blockstore,
      datastore,
      codecs: [dagCbor],
      hashers: [sha256]
    })
    logger.info('✅ Helia (IPFS persistente) inicializado correctamente')

    normalizeBlockstore(ipfs.blockstore)

    try {
      const obj = { ping: 'pong', t: Date.now() }
      const bytes = dagCbor.encode(obj)
      const digest = await sha256.digest(bytes)
      const cid = CID.createV1(dagCbor.code, digest)
      await ipfs.blockstore.put(cid, bytes)
      const back = await ipfs.blockstore.get(cid)
      const got = dagCbor.decode(back)
      if (!got || got.ping !== 'pong') {
        throw new Error('Roundtrip CBOR falló')
      }
      logger.info('🧪 DAG-CBOR OK (roundtrip en blockstore)')
    } catch (e) {
      logger.warn(`⚠️ Smoke test CBOR falló: ${e.message}`)
    }

    // 5) OrbitDB SOLO con ipfs + directory (como la guía oficial)
    const orbitdb = await createOrbitDB({ ipfs, directory: orbitRoot })
    logger.info('✅ OrbitDB inicializado correctamente')

    return { orbitdb, ipfs, libp2p }
  } catch (err) {
    logger.error(`❌ Error al crear nodo OrbitDB: ${err.message}`, {
      stack: err?.stack,
      cause: err?.cause
    })
    throw err
  }
}
