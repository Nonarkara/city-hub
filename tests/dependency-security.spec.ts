import { expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import { deleteApp, initializeApp } from 'firebase/app'
import { doc, getFirestore, terminate } from 'firebase/firestore'

test('Babel resolves the patched semver in its existing major line', () => {
  const require = createRequire(import.meta.url)
  const babelRequire = createRequire(require.resolve('@babel/core'))
  const targetsRequire = createRequire(babelRequire.resolve('@babel/helper-compilation-targets'))
  expect(babelRequire('semver/package.json').version).toBe('6.3.2')
  expect(targetsRequire('semver/package.json').version).toBe('6.3.2')
})

test('Firebase Database resolves the patched WebSocket driver through its Node client', () => {
  const require = createRequire(import.meta.url)
  const firebaseRequire = createRequire(require.resolve('firebase/database'))
  const databaseRequire = createRequire(firebaseRequire.resolve('@firebase/database'))
  const fayeRequire = createRequire(databaseRequire.resolve('faye-websocket'))
  expect(fayeRequire('websocket-driver/package.json').version).toBe('0.8.3')
  expect(typeof databaseRequire('faye-websocket').Client).toBe('function')
})

test('Firestore resolves the patched gRPC dependency', () => {
  const require = createRequire(import.meta.url)
  const firestoreRequire = createRequire(require.resolve('@firebase/firestore'))
  expect(firestoreRequire('@grpc/grpc-js/package.json').version).toBe('1.13.6')
  expect(typeof firestoreRequire('@grpc/grpc-js').credentials.createSsl).toBe('function')
})

test('Firestore can construct a local document without credentials or network writes', async () => {
  const app = initializeApp({ projectId: 'example-cityhub-offline' }, 'dependency-smoke')
  const db = getFirestore(app)
  try {
    expect(doc(db, 'smoke', 'offline').path).toBe('smoke/offline')
  } finally {
    await terminate(db)
    await deleteApp(app)
  }
})
