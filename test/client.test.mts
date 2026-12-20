import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import vm from 'node:vm'
import { formatSessionReferenceMention } from '@deepseek-ai/dsh-session-reference/grammar'
import { mentionMode } from '../src/client/mention.ts'

const ns = 'dsh-session-mention'
const slot = 'conversation.chat.assistant-actions'
const tail = 'conversation.chat.turnTail'
const userActions = 'conversation.chat.user-actions'
const requests = []
const require = createRequire(import.meta.url)
let entry
vm.runInNewContext(await readFile(new URL('../client.js', import.meta.url), 'utf8'), {
  window: { __ModuleLoader__: { load(value) { entry = value } }, addEventListener() {} },
  document: { baseURI: 'http://localhost/' }, URL, AbortController, AbortSignal, TextEncoder, btoa,
  async fetch(url, options) {
    assert.equal(url.pathname, '/api/session-mention')
    if (options.body) requests.push(JSON.parse(options.body))
    return new Response('[]')
  },
})
assert.equal(entry.id, `@miorin/${ns}`)
const plugin = entry.factory(id => {
  assert.ok(['react', 'react/jsx-runtime'].includes(id))
  return require(id)
})

function fixture() {
  const source = '源/1'
  const summary = { id: source, title: '标题 ] \\ [甲]' }
  const byId = { [source]: summary, blank: { id: 'blank', blank: true, retainedBy: {} } }
  const occurrences = []
  const notices = []
  const effects = []
  const positions = []
  const scope = { bail(event, edit) {
    assert.equal(event, 'slash/input-insert-text')
    assert.equal(edit.text, '')
    positions.push({ ...edit.span })
    return true
  } }
  const target = {
    state: { getSnapshot: () => ({ draft: '', draftRev: 1, occurrences }) },
    canInsertReferences: () => true,
    addReferences([chip]) { occurrences.push(chip); return true },
    notify: (...args) => targetNotices.push(args),
  }
  const targetNotices = []
  const archived = []
  const original = { notify: (...args) => notices.push(args) }
  let labels, row, footer, forward, selected = source, held = 0
  const listeners = new Set()
  const publish = () => listeners.forEach(fn => fn())
  const ctx = {
    effect(install) { effects.push(install()) },
    locale: { register(id, value) {
      assert.equal(id, ns)
      labels = value
      return () => { labels = undefined }
    } },
    slots: {
      inject(name, install) { assert.ok([slot, tail, userActions].includes(name)); return install() },
      register(options) {
        if (options.name === userActions) { forward = options; return () => { forward = undefined } }
        if (options.name === tail) { footer = options; return () => { footer = undefined } }
        row = options; return () => { row = undefined }
      },
    },
    sessions: {
      list: { getSnapshot: () => ({ byId }), subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) } },
      binding: id => ({ ctx: id === source ? id : scope }),
      retain(id, options) {
        assert.equal(id, 'blank')
        assert.equal(options.connection, false)
        held++
        return { release() { held-- } }
      },
    },
    conversation: { input: { for: id => id === source ? original : target } },
    uiWorkspace: {
      openSession(id) { selected = id },
      async archiveSession(id) { archived.push({ id, selected }) },
      async connectWorkspace(id) { assert.equal(id, 'project'); return 'blank' },
      async openWorkspace(id, prepare) {
        assert.equal(id, 'project')
        prepare('blank')
        selected = 'blank'
        byId.blank.retainedBy.mainView = 1
        publish()
      },
    },
  }
  plugin.apply(ctx)
  const { mention } = row.inject()
  return {
    ctx, source, summary, target, occurrences, notices, targetNotices, archived, byId, positions, scope,
    run: (mode = 'open', id = source, message = 'reply') => mention(id, 'project', mode, 'failed', message, 'archiveFailed'),
    unload: () => effects.reverse().forEach(dispose => dispose()),
    state: () => ({ labels, row, footer, forward, selected, held, subscriptions: listeners.size }),
  }
}

test('registers localized user and assistant actions without owning user text and releases both on unload', async () => {
  const f = fixture()
  const { row, labels } = f.state()
  assert.equal(row.id, ns)
  assert.equal(row.name, slot)
  assert.equal(row.locale, ns)
  assert.ok(row.order > 20)
  assert.equal(f.state().footer.name, tail)
  assert.equal(f.state().footer.locale, ns)
  assert.equal(f.state().forward.name, userActions)
  assert.equal(f.state().forward.id, ns)
  assert.equal(f.state().forward.locale, ns)
  assert.equal(Object.keys(labels).length, 8)
  for (const [language, messages] of Object.entries(labels)) {
    const { meta } = JSON.parse(await readFile(new URL(`../locale/${language}.json`, import.meta.url), 'utf8'))
    assert.ok(messages.action && messages.hint.startsWith('{key} ') && messages.archiveHint.startsWith('{key} ') && messages.done && messages.failed && messages.archiveFailed && meta.title && meta.description)
    assert.ok(messages.referenced && messages.choose && messages.more.includes('{count}') && messages.less)
    assert.ok(messages.openSource.includes('{title}'))
    assert.equal(meta.detail, `docs/DETAIL.${language}.md`)
    const detail = await readFile(new URL(`../${meta.detail}`, import.meta.url), 'utf8')
    assert.ok(detail.includes('⌘') && /Ctrl|Strg/.test(detail) && detail.includes('⌥') && detail.includes('Alt'))
  }
  f.unload()
  assert.equal(f.state().labels, undefined)
  assert.equal(f.state().row, undefined)
  assert.equal(f.state().footer, undefined)
  assert.equal(f.state().forward, undefined)
  assert.equal(f.state().subscriptions, 0)
})

test('returning from a mention only reveals the matching backlink once', async () => {
  const f = fixture()
  await f.run()
  const { forward, footer } = f.state()
  forward.inject().openSource(f.source, 'blank')
  assert.equal(f.state().selected, f.source)
  const { reveal } = footer.inject().backlinks
  let calls = 0
  const anchor = { scrollIntoView(options) { assert.equal(options.block, 'center'); calls++ } }
  reveal('other', [{ target: 'blank' }], anchor)
  reveal(f.source, [{ target: 'elsewhere' }], anchor)
  assert.equal(calls, 0)
  reveal(f.source, [{ target: 'blank' }], anchor)
  reveal(f.source, [{ target: 'blank' }], anchor)
  assert.equal(calls, 1)
  f.unload()
})

test('only new inserts remember their own reply, never duplicates, failed edits or draft contents', async () => {
  const f = fixture()
  requests.length = 0
  await f.run('stay', f.source, 'first')
  await f.run('open', f.source, 'another')
  f.occurrences.length = 0
  f.target.canInsertReferences = () => false
  await f.run('stay')
  assert.deepEqual(requests, [{ source: f.source, target: 'blank', message: 'first' }])
  f.target.canInsertReferences = () => true
  await f.run('open', f.source, 'replacement')
  assert.equal(requests.at(-1).message, 'replacement')
  f.unload()
})

test('collects two different sessions into the same blank, then opens it without duplicates', async () => {
  const f = fixture()
  f.byId.second = { id: 'second', title: '乙' }
  assert.equal(await f.run('stay'), true)
  assert.equal(await f.run('stay', 'second'), true)
  assert.equal(f.state().selected, f.source)
  assert.equal(f.state().held, 1)
  await f.run()
  assert.deepEqual(f.occurrences.map(item => item.label), [f.summary.title, '乙'])
  assert.equal(f.state().selected, 'blank')
  assert.equal(f.state().held, 0)
  assert.deepEqual(f.archived, [])
})

test('appends after text, a command, a quote and a reference using the live revision', async () => {
  const f = fixture()
  f.target.draftSnapshot = { quotes: [{ length: 6 }] }
  f.target.state.getSnapshot = () => ({
    draft: '/cmd > 你好啊！ text @file', draftRev: 7, claim: { token: '/cmd ' }, occurrences: [{ length: 5 }],
  })
  await f.run('stay')
  assert.deepEqual(f.positions, [{ start: 10, end: 10, draftRev: 7 }])
  assert.equal(f.occurrences.length, 1)
  f.unload()
  assert.equal(f.state().held, 0)
})

test('failed background preparations do not navigate, retain a session or alter a draft', async () => {
  for (const reason of ['stale', 'blocked', 'connection']) {
    const f = fixture()
    f.target.state.getSnapshot = () => ({ draft: 'text', draftRev: 2, occurrences: [] })
    if (reason === 'stale') f.scope.bail = () => undefined
    if (reason === 'blocked') f.target.canInsertReferences = () => false
    if (reason === 'connection') f.ctx.uiWorkspace.connectWorkspace = async () => { throw new Error('offline') }
    assert.equal(await f.run('stay'), false)
    assert.equal(f.state().held, 0)
    assert.equal(f.state().selected, f.source)
    assert.equal(f.occurrences.length, 0)
    assert.deepEqual(f.notices, [['error', 'failed']])
  }
})

test('inserts one native reference, preserves unrelated chips and deduplicates after rename', async () => {
  const f = fixture()
  const other = { source: 'reference', appearance: 'session', ref: formatSessionReferenceMention({ sessionId: 'other', label: f.summary.title }) }
  f.occurrences.push(other)
  await f.run()
  assert.equal(f.state().selected, 'blank')
  const ref = formatSessionReferenceMention({ sessionId: f.source, label: f.summary.title })
  assert.deepEqual({ ...f.occurrences[1] }, { source: 'reference', appearance: 'session', ref, label: f.summary.title, clipboardText: ref })
  f.summary.title = 'renamed'
  await f.run()
  assert.equal(f.occurrences.length, 2)
  assert.equal(f.occurrences[0], other)
  assert.deepEqual(f.notices, [])
})

test('uses the id when no title is available', async () => {
  const f = fixture()
  delete f.summary.title
  await f.run()
  assert.equal(f.occurrences[0].label, f.source)
})

for (const reason of ['locked', 'removed', 'self', 'superseded', 'unloaded', 'creation failed']) {
  test(`does not write, navigate or archive when ${reason}`, async () => {
    for (const mode of ['open', 'archive']) {
      const f = fixture()
      if (reason === 'locked') f.target.addReferences = () => false
      if (reason === 'removed') delete f.byId[f.source]
      if (reason === 'self') f.ctx.uiWorkspace.openWorkspace = async (_, prepare) => prepare(f.source)
      if (reason === 'superseded') f.ctx.uiWorkspace.openWorkspace = async () => {}
      if (reason === 'unloaded') f.ctx.uiWorkspace.openWorkspace = async (_, prepare) => { f.unload(); prepare('blank') }
      if (reason === 'creation failed') f.ctx.uiWorkspace.openWorkspace = async () => { throw new Error('native notice') }
      await f.run(mode)
      assert.equal(f.state().selected, f.source)
      assert.equal(f.occurrences.length, 0)
      assert.deepEqual(f.archived, [])
      assert.deepEqual(f.targetNotices, [])
      assert.deepEqual(f.notices, ['locked', 'removed', 'self'].includes(reason) ? [['error', 'failed']] : [])
    }
  })
}

test('resolves click modifiers by platform and archive permission', () => {
  const mods = (overrides = {}) => ({ metaKey: false, ctrlKey: false, altKey: false, ...overrides })
  assert.equal(mentionMode(mods(), true, true), 'open')
  assert.equal(mentionMode(mods({ metaKey: true }), true, true), 'stay')
  assert.equal(mentionMode(mods({ altKey: true }), true, true), 'archive')
  assert.equal(mentionMode(mods({ altKey: true }), true, false), 'open')
  assert.equal(mentionMode(mods({ metaKey: true, altKey: true }), true, true), 'stay')
  assert.equal(mentionMode(mods({ ctrlKey: true }), true, true), 'open')
  assert.equal(mentionMode(mods(), false, true), 'open')
  assert.equal(mentionMode(mods({ ctrlKey: true }), false, true), 'stay')
  assert.equal(mentionMode(mods({ altKey: true }), false, true), 'archive')
  assert.equal(mentionMode(mods({ altKey: true }), false, false), 'open')
  assert.equal(mentionMode(mods({ ctrlKey: true, altKey: true }), false, true), 'stay')
  assert.equal(mentionMode(mods({ altKey: true, getModifierState: key => key === 'AltGraph' }), false, true), 'open')
})

test('archive mode opens the new draft first, preserves deduplication and archives the source session', async () => {
  const f = fixture()
  requests.length = 0
  assert.equal(await f.run('stay', f.source, 'first'), true)
  assert.equal(await f.run('archive', f.source, 'second'), false)
  assert.equal(f.state().selected, 'blank')
  assert.equal(f.state().held, 0)
  assert.equal(f.occurrences.length, 1)
  assert.deepEqual(requests, [{ source: f.source, target: 'blank', message: 'first' }])
  assert.deepEqual(f.archived, [{ id: f.source, selected: 'blank' }])
  assert.deepEqual(f.notices, [])
  assert.deepEqual(f.targetNotices, [])
  f.unload()
})

test('archive mode reports archive failures in the opened draft unless unloaded', async () => {
  for (const unloaded of [false, true]) {
    const f = fixture()
    f.ctx.uiWorkspace.archiveSession = async () => {
      if (unloaded) f.unload()
      throw new Error('refused')
    }
    assert.equal(await f.run('archive'), false)
    assert.equal(f.state().selected, 'blank')
    assert.equal(f.occurrences.length, 1)
    assert.deepEqual(f.notices, [])
    assert.deepEqual(f.targetNotices, unloaded ? [] : [['error', 'archiveFailed']])
    f.unload()
  }
})
