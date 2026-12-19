import assert from 'node:assert/strict'
import { test } from 'node:test'
import { referencesFor, sourceIds, sourceOptions } from '../src/client/sources.ts'

const user = (seq, messageId, referenceLabels) => ({ kind: 'user', data: { seq, messageId, referenceLabels } })
const recall = (seq, ...references) => ({ kind: 'context', data: { seq, source: { kind: 'session-reference', references } } })
const ref = sessionId => ({ label: '同名讨论', sessionId })
const ids = (nodes, messageId = 'msg') => sourceIds(referencesFor(nodes, messageId) ?? [], 'current')

test('message IDs distinguish identical labels regardless of node order or shared label objects', () => {
  const labels = ['同名讨论']
  const nodes = [recall(10, ref('b')), user(1, 'one', labels), user(9, 'two', labels), recall(2, ref('a'))]
  assert.deepEqual(ids(nodes, 'one'), ['a'])
  assert.deepEqual(ids(nodes, 'two'), ['b'])
  assert.deepEqual(ids(nodes, 'missing'), [])
})

test('replacing a window with equivalent labels does not lose or reuse a previous destination', () => {
  const nodes = [user(4, 'msg', ['同名讨论']), recall(5, ref('a'))]
  assert.deepEqual(ids(nodes), ['a'])
  const refreshed = structuredClone(nodes)
  assert.deepEqual(ids(refreshed), ['a'])
  assert.deepEqual(ids([refreshed[0], recall(5, ref('b'))]), ['b'])
  assert.deepEqual(ids([refreshed[0]]), [])
})

test('a later publication can supply the recall without any inline label or title matching', () => {
  const message = user(1, 'msg')
  const context = recall(2, ref('one'), ref('other'), ref('one'))
  assert.deepEqual(ids([message]), [])
  const nodes = [message, context]
  assert.deepEqual(ids(nodes), ['one', 'other'])
  assert.equal(referencesFor(nodes, 'msg'), context.data.source.references)
})

test('unrelated contexts, missing IDs and plain mentions do not provide a destination', () => {
  const message = user(2, 'msg', ['同名讨论'])
  for (const node of [recall(2, ref('wrong')), recall(4, ref('wrong')), { kind: 'context', data: { seq: 3 } },
    { kind: 'context', data: { seq: 3, source: { kind: 'other', references: [ref('wrong')] } } },
    { kind: 'context', data: { seq: 3, source: { kind: 'session-reference', references: 'bad' } } }]) {
    assert.deepEqual(ids([message, node]), [])
  }
  assert.deepEqual(ids([user(2), recall(3, ref('wrong'))]), [])
  assert.deepEqual(ids([{ ...message, kind: 'steering' }, recall(3, ref('wrong'))]), [])
})

test('ignore malformed and self references without disturbing valid source order', () => {
  assert.deepEqual(ids([user(1, 'msg'), recall(2, null, {}, ref(''), ref(4), ref('x'), ref(' '), ref('current'), ref('y'))]), ['x', 'y'])
})

test('only duplicate current titles show their reference positions, even with an unavailable source', () => {
  const titles = { a: '同名', b: '计划', c: '同名' }
  const options = () => sourceOptions(['a', 'archived', 'b', 'c'], id => titles[id])
  assert.deepEqual(options(), [{ id: 'a', title: '1 · 同名' }, { id: 'b', title: '计划' }, { id: 'c', title: '4 · 同名' }])
  titles.a = '记录'
  assert.deepEqual(options().map(option => option.title), ['记录', '计划', '同名'])
})
