import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sourceOf as resolve, sourceRule, sourcesOf } from '../src/client/sources.ts'

const match = (text, labels, from = 0) => sourceRule.match(text, from, { read(key) {
  assert.equal(key, 'sessionLabels')
  return labels
} })
const message = (seq, referenceLabels, kind = 'user') => ({ kind, data: { seq, referenceLabels } })
const recall = (seq, ...references) => ({ kind: 'context', data: { seq, source: { kind: 'session-reference', references } } })
const store = (...nodes) => ({ values: () => nodes })
const sourceOf = (chat, mention) => resolve(sourcesOf(chat, mention.labels), mention)

test('only confirmed mentions compete with the native session rule, using the longest matching label', () => {
  const labels = ['设计', '设计 @甲']
  assert.equal(match('@设计', undefined), undefined)
  assert.equal(match('@[设计](dsh-session:abc)', undefined), undefined)
  assert.equal(match('@unknown', labels), undefined)
  const text = '🙂 @设计 @甲 和 @设计'
  const first = match(text, labels)
  assert.equal(first.data.first, true)
  assert.equal(text.slice(first.start, first.end), '@设计 @甲')
  const last = match(text, labels, first.end)
  assert.equal(last.data.first, false)
  assert.equal(text.slice(last.start, last.end), '@设计')
  assert.equal(match(text, labels, last.end), undefined)
})

test('identical labels in separate messages resolve through their own adjacent recall, including steering', () => {
  const a = ['方案'], b = ['方案']
  const chat = store(message(1, a), message(9, b, 'steering'),
    recall(10, { label: '方案', sessionId: 'second' }), recall(2, { label: '方案', sessionId: 'first' }))
  assert.equal(sourceOf(chat, match('@方案', a).data), 'first')
  assert.equal(sourceOf(chat, match('@方案', b).data), 'second')
  assert.equal(sourceOf(chat, match('@方案', ['方案']).data), undefined)
})

test('one summary arrow lists only the confirmed sources of the matching message in order', () => {
  const labels = ['甲', '乙']
  const chat = store(message(1, labels), recall(2, { label: '甲', sessionId: 'a' }, { label: '乙', sessionId: 'b' }),
    message(3, ['甲']), recall(4, { label: '甲', sessionId: 'c' }))
  assert.deepEqual(sourcesOf(chat, labels), [{ id: 'a', label: '甲' }, { id: 'b', label: '乙' }])
  assert.deepEqual(sourcesOf(chat, ['甲', '乙']), [])
  const text = '@甲 @乙 @甲'
  assert.deepEqual([0, 3, 6].map(from => match(text, labels, from).data.first), [true, false, false])
})

test('same-title sessions in one message follow reference order, declining ambiguous repetitions', () => {
  const labels = ['甲', '乙']
  const chat = store(message(4, labels), recall(5, { label: '甲', sessionId: 'one' },
    { label: '乙', sessionId: 'other' }, { label: '甲', sessionId: 'two' }))
  const text = '@甲 @乙 @甲'
  assert.equal(sourceOf(chat, match(text, labels).data), 'one')
  assert.equal(sourceOf(chat, match(text, labels, 3).data), 'other')
  assert.equal(sourceOf(chat, match(text, labels, 6).data), 'two')
  assert.equal(sourceOf(chat, match('@甲 @甲 @甲', labels).data), undefined)
})

test('missing, malformed or unrelated recall never produces a link', () => {
  const labels = ['甲']
  const data = match('@甲', labels).data
  for (const node of [recall(3, { label: '甲', sessionId: 'wrong' }), recall(2, { label: '乙', sessionId: 'wrong' }),
    recall(2, null, { label: '甲', sessionId: 4 }), { kind: 'context', data: { seq: 2, source: { kind: 'other' } } }]) {
    assert.equal(sourceOf(store(message(1, labels), node), data), undefined)
  }
})
