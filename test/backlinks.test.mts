import assert from 'node:assert/strict'
import { test } from 'node:test'
import { apply } from '../index.js'

const url = 'http://localhost/api/session-mention'
const anchor = { target: 'new', source: 'old', message: 'reply-1' }
const reference = (ids, time = 10) => ({
  type: 'user/message', surfaceOp: 'append', time,
  data: { source: { kind: 'session-reference', references: ids.map(sessionId => ({ sessionId })) } },
})
const end = { type: 'step/end', time: 20 }

async function fixture(rows = new Map(), history = new Map()) {
  const disposers = []
  const released = []
  let route, observe, closed = false
  await apply({
    logger: { warn: (...args) => assert.fail(args.join(' ')) },
    effect: install => disposers.push(install()),
    on(name, handler) { assert.equal(name, 'session/event'); observe = handler },
    storageDomain: { async open(spec) {
      const table = {
        get size() { return rows.size },
        get: key => rows.get(key), entries: () => [...rows.entries()],
        async put(key, value) { rows.set(key, spec.tables.targets.valueSchema.parse(value)) },
        async delete(key) { rows.delete(key) },
      }
      return { table: () => table, close() { closed = true } }
    } },
    sessionQuery: {
      async listSessions() { return [...history.keys()].map(id => ({ header: { id } })) },
      async observeSession(id) {
        const events = history.get(id) ?? []
        return {
          data: { seq: events.length, async readEvents(a, b) { return events.slice(a, b) } },
          [Symbol.dispose]() { released.push(id) },
        }
      },
    },
    connection: { fetch: { register(entry) { route = entry; return () => { route = undefined } } } },
  })
  assert.equal(route.path, new URL(url).pathname)
  return {
    rows, released,
    post: (value = anchor, type = 'application/json') => route.fetch(new Request(url, {
      method: 'POST', headers: { 'Content-Type': type }, body: JSON.stringify(value),
    })),
    async links(source = 'old') {
      const response = await route.fetch(new Request(url + '?source=' + source))
      assert.equal(response.headers.get('Cache-Control'), 'no-store')
      return response.json()
    },
    emit: (event, id = 'new') => observe({ id }, event),
    async unload() { for (const dispose of disposers.reverse()) await dispose(); assert.equal(closed, true) },
  }
}

test('only the references DSH resolved in the sent message become links', async () => {
  const f = await fixture()
  await Promise.all([f.post(), f.post({ ...anchor, source: 'other' }), f.post({ ...anchor, source: 'removed' })])
  assert.deepEqual(await f.links(), [])
  f.emit({ type: 'user/message', surfaceOp: 'append', data: { source: { kind: 'user' } } })
  f.emit({ ...reference(['old']), surfaceOp: { op: 'replace' } })
  f.emit(reference(['old']), 'unrelated')
  assert.deepEqual(await f.links(), [])
  f.emit(reference(['old', 'other', 'other', 'manual']))
  f.emit(end)
  assert.deepEqual(await f.links(), [{ target: 'new', message: 'reply-1', time: 10 }])
  assert.deepEqual(await f.links('other'), await f.links())
  assert.deepEqual(await f.links('manual'), [])
  assert.deepEqual(await f.links('removed'), [])
  await f.unload()
})

test('submitting without the chip retires its anchor even if a later message cites the source', async () => {
  const f = await fixture()
  await f.post()
  f.emit(end)
  f.emit(reference(['old']))
  assert.deepEqual(await f.links(), [])
  assert.equal(f.rows.size, 0)
  await f.unload()
})

test('reinsertions update the reply only before sending, multiple targets follow creation order', async () => {
  const f = await fixture()
  await f.post()
  await f.post({ ...anchor, message: 'reply-2' })
  f.emit(reference(['old']))
  await f.post({ ...anchor, message: 'reply-3' })
  await f.post({ ...anchor, target: 'third' })
  f.emit(reference(['old'], 25), 'third')
  await f.post({ ...anchor, target: 'second' })
  f.emit(reference(['old'], 25), 'second')
  await f.post({ ...anchor, target: 'earliest' })
  f.emit(reference(['old'], 5), 'earliest')
  assert.deepEqual(await f.links(), [
    { target: 'earliest', message: 'reply-1', time: 5 },
    { target: 'new', message: 'reply-2', time: 10 },
    { target: 'second', message: 'reply-1', time: 25 },
    { target: 'third', message: 'reply-1', time: 25 },
  ])
  await f.unload()
})

test('reopening recovers missed sends, skips confirmed histories and prunes deleted endpoints', async () => {
  const f = await fixture()
  await f.post()
  await f.post({ ...anchor, target: 'sent' })
  f.emit(reference(['old'], 1), 'sent')
  await f.post({ ...anchor, target: 'deleted' })
  await f.post({ ...anchor, target: 'still-here', source: 'deleted' })
  await f.unload()
  const g = await fixture(f.rows, new Map([['old', []], ['sent', []], ['new', [reference(['old']), end]], ['still-here', []]]))
  assert.deepEqual((await g.links()).map(link => link.target), ['sent', 'new'])
  assert.deepEqual(g.released, ['new'])
  assert.equal(g.rows.size, 2)
  await g.unload()
})

test('a fast send can overtake multiple locations without accepting an unrelated one', async () => {
  const f = await fixture(new Map(), new Map([['new', [reference(['old', 'other']), end]]]))
  await f.post()
  await f.post({ ...anchor, source: 'other' })
  await f.post({ ...anchor, source: 'absent' })
  assert.deepEqual(await f.links('other'), [{ message: 'reply-1', target: 'new', time: 10 }])
  assert.deepEqual(await f.links('old'), await f.links('other'))
  assert.deepEqual(await f.links('absent'), [])
  await f.unload()
})

test('rejects malformed and self-referencing locations without writing', async () => {
  const f = await fixture()
  for (const invalid of [null, {}, { ...anchor, source: 'new' }, { ...anchor, message: ' ' }, { ...anchor, target: 9 }]) {
    assert.equal((await f.post(invalid)).status, 400)
  }
  assert.equal((await f.post(anchor, 'text/plain')).status, 415)
  assert.equal(f.rows.size, 0)
  await f.unload()
})
