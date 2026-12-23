import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import vm from 'node:vm'
import { Context } from '@deepseek-ai/cordis'
import { formatSessionReferenceMention } from '@deepseek-ai/dsh-session-reference/grammar'
import { linkDestination } from '../src/client/archives.ts'
import { mentionMode } from '../src/client/mention.ts'
import { sourceOptions } from '../src/client/sources.ts'

const ns = 'dsh-session-mention'
const slot = 'conversation.chat.assistant-actions'
const tail = 'conversation.chat.turnTail'
const userActions = 'conversation.chat.user-actions'
const viewer = 'miorinArchivedSessionViewer'
const read = 'session/events'
const follow = 'session/follow'
const requests = []
let responseLinks = []
const require = createRequire(import.meta.url)
let entry
vm.runInNewContext(await readFile(new URL('../client.js', import.meta.url), 'utf8'), {
  window: { __ModuleLoader__: { load(value) { entry = value } }, addEventListener() {} },
  document: { baseURI: 'http://localhost/' }, URL, AbortController, AbortSignal, TextEncoder, btoa,
  async fetch(url, options) {
    assert.equal(url.pathname, '/api/session-mention')
    if (options.body) requests.push(JSON.parse(options.body))
    return new Response(JSON.stringify(responseLinks))
  },
})
assert.equal(entry.id, `@miorin/${ns}`)
const plugin = entry.factory(id => {
  assert.ok(['react', 'react/jsx-runtime'].includes(id))
  return require(id)
})

function fixture(cordis) {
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
    inject(deps, install) {
      assert.deepEqual([...deps], [viewer])
      return cordis?.inject(deps, install)
    },
    get: key => cordis?.get(key),
    workspaces: { list: { getSnapshot: () => ({ phase: 'ready', archivedSessionIds: [] }) } },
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
    assert.ok(messages.referenced && messages.choose)
    assert.equal('more' in messages, false)
    assert.equal('less' in messages, false)
    assert.ok(messages.openSource.includes('{title}'))
    const detail = language === 'en' ? 'docs/DETAIL.md' : language === 'zh' ? 'docs/DETAIL.zh.md' : undefined
    assert.equal(meta.detail, detail, language)
    if (detail !== undefined) assert.ok((await readFile(new URL(`../${detail}`, import.meta.url), 'utf8')).trim(), language)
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
  const { backlinks } = forward.inject()
  backlinks.open(f.source, backlinks.observeArchives([]), 'blank')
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

test('renders all available backlinks in host order without folding and opens each clicked session', async t => {
  responseLinks = [
    { message: 'reply-1', target: 'first' },
    { message: 'reply-1', target: 'archived-hidden' },
    { message: 'reply-1', target: 'second' },
    { message: 'reply-1', target: 'third' },
    { message: 'other-reply', target: 'unrelated' },
  ]
  t.after(() => { responseLinks = [] })
  const hookReact = {
    ...require('react'),
    useCallback: fn => fn,
    useEffect: () => {},
    useId: () => 'id',
    useMemo: fn => fn(),
    useRef: initial => ({ current: initial }),
    useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}],
    useSyncExternalStore: (_subscribe, getSnapshot) => getSnapshot(),
  }
  const renderPlugin = entry.factory(id => (id === 'react' ? hookReact : require(id)))
  const opened = []
  const byId = {
    source: { id: 'source', displayTitle: '原会话' },
    first: { id: 'first', displayTitle: '最早分支' },
    'archived-hidden': { id: 'archived-hidden', displayTitle: '隐藏归档' },
    second: { id: 'second', displayTitle: '中间分支' },
    third: { id: 'third', displayTitle: '最新分支' },
    unrelated: { id: 'unrelated', displayTitle: '其他回复分支' },
  }
  const workspaces = { phase: 'ready', archivedSessionIds: ['archived-hidden'] }
  const effects = []
  let tailEntry
  renderPlugin.apply({
    effect(install) { effects.push(install()) },
    inject() {},
    locale: { register: () => () => {} },
    workspaces: { list: { getSnapshot: () => workspaces } },
    sessions: { list: { getSnapshot: () => ({ byId }), subscribe: () => () => {} } },
    uiSession: { whenAccess: () => () => {} },
    uiWorkspace: { openSession: id => opened.push(id) },
    conversation: {},
    slots: {
      inject: (_name, install) => install(),
      register(options, component) {
        if (options.name === tail) tailEntry = { options, component }
        return () => {}
      },
    },
  })
  t.after(() => effects.reverse().forEach(dispose => dispose()))
  const { backlinks } = tailEntry.options.inject()
  const loaded = new Promise(resolve => {
    const unsubscribe = backlinks.subscribe('source', () => {
      if (backlinks.snapshot('source').length) resolve(unsubscribe)
    })
  })
  const unsubscribe = await loaded
  t.after(unsubscribe)

  const expandTree = node => {
    if (!node || typeof node !== 'object') return node
    if (Array.isArray(node)) return node.map(expandTree)
    if (typeof node.type === 'function') return expandTree(node.type(node.props))
    return { ...node, props: { ...node.props, children: expandTree(node.props?.children) } }
  }
  const collect = (node, pred, out = []) => {
    if (!node || typeof node !== 'object') return out
    if (Array.isArray(node)) { node.forEach(item => collect(item, pred, out)); return out }
    if (pred(node)) out.push(node)
    collect(node.props?.children, pred, out)
    return out
  }
  const renderTail = messageId => expandTree(tailEntry.component({
    sessionId: 'source',
    turn: { data: new Map([['turn-tail', { closing: { finalNode: { messageId } } }]]) },
    useSessions: selector => selector({ byId }),
    useWorkspaces: selector => selector(workspaces),
    t: key => (key === 'referenced' ? '被引用于' : key),
    backlinks,
  }))

  const tree = renderTail('reply-1')
  const buttons = collect(tree, node => node.type === 'button')
  assert.deepEqual(buttons.map(button => button.props.title), ['最早分支', '中间分支', '最新分支'])
  assert.equal(buttons.every(button => button.props.className === 'dsh-mention-jump'), true)
  assert.equal(buttons.some(button => 'aria-expanded' in button.props), false)
  for (const button of buttons) button.props.onClick()
  assert.deepEqual(opened, ['first', 'second', 'third'])

  assert.equal(renderTail('missing'), null)
})

function navigation(t) {
  const cordis = new Context()
  const f = fixture(cordis)
  const { forward, footer } = f.state()
  const { backlinks } = forward.inject()
  assert.equal(backlinks, footer.inject().backlinks)
  assert.ok(!plugin.inject.includes(viewer))
  const workspace = { phase: 'ready', archivedSessionIds: ['old', 'later', 'private'] }
  f.ctx.workspaces.list.getSnapshot = () => workspace
  for (const id of ['old', 'later', 'private', 'current', 'next']) {
    f.byId[id] = { id, displayTitle: id === 'old' || id === 'current' ? '同名' : id }
  }
  const opened = []
  f.ctx.uiWorkspace.openSession = id => opened.push(id)
  const grants = new Map([read, follow].map(endpoint => [endpoint, new Set(['old', 'later'])]))
  const access = new Set()
  f.ctx.uiSession = { whenAccess(id, endpoint, allow) {
    assert.ok(grants.has(endpoint))
    let revoke
    const watch = { id, endpoint, update() {
      if (grants.get(endpoint).has(id)) revoke ??= allow()
      else { revoke?.(); revoke = undefined }
    } }
    access.add(watch)
    watch.update()
    return () => { if (access.delete(watch)) revoke?.() }
  } }
  const archives = backlinks.observeArchives(workspace.archivedSessionIds)
  const snapshots = []
  const stop = archives.subscribe(() => snapshots.push([...archives.getSnapshot()]))
  t.after(async () => { stop(); f.unload(); await cordis.fiber.dispose() })
  return {
    ...f, workspace, access, archives, snapshots, opened, backlinks, stop,
    setAccess(id, endpoint, enabled) {
      if (enabled) grants.get(endpoint).add(id)
      else grants.get(endpoint).delete(id)
      for (const watch of access) if (watch.id === id && watch.endpoint === endpoint) watch.update()
    },
    async provide(service) {
      const provider = await cordis.plugin(child => { child.provide(viewer, service) })
      return () => provider.dispose()
    },
    source: id => forward.inject().backlinks.open(id, archives, 'next'),
    target: id => footer.inject().backlinks.open(id, archives),
    options() {
      return sourceOptions(['old', 'private', 'missing', 'current'], id =>
        linkDestination(id, f.byId, workspace.archivedSessionIds, archives.getSnapshot(), 'next')?.session.displayTitle)
    },
  }
}

test('Cordis viewer toggles update mounted links in both directions and preserve same-title source order', async t => {
  const f = navigation(t)
  const viewed = []
  const hidden = [{ id: 'current', title: '同名' }]
  const { forward, footer } = f.state()
  assert.deepEqual(f.options(), hidden)
  assert.equal(f.source('old'), false)
  assert.equal(f.target('later'), false)
  for (const generation of [1, 2]) {
    const remove = await f.provide({ open(id) { viewed.push([generation, id]); return true } })
    assert.deepEqual(f.snapshots.at(-1), ['old', 'later'])
    assert.deepEqual(f.options(), [{ id: 'old', title: '1 · 同名' }, { id: 'current', title: '4 · 同名' }])
    assert.equal(f.source('old'), true)
    assert.equal(f.target('later'), true)
    assert.equal(f.source('private'), false)
    assert.equal(f.target('private'), false)
    assert.equal(f.source('current'), true)
    assert.equal(f.target('next'), true)
    await remove()
    assert.equal(f.access.size, 0)
    assert.deepEqual(f.snapshots.at(-1), [])
    assert.deepEqual(f.options(), hidden)
    assert.equal(f.source('old'), false)
    assert.equal(f.target('later'), false)
    assert.equal(f.state().forward, forward)
    assert.equal(f.state().footer, footer)
  }
  assert.deepEqual(viewed, [[1, 'old'], [1, 'later'], [2, 'old'], [2, 'later']])
  assert.deepEqual(f.opened, ['current', 'next', 'current', 'next'])
  assert.deepEqual(f.archived, [])
})

test('the mention plugin mounts after the viewer and releases active grants on unload', async t => {
  const ctx = new Context()
  t.after(() => ctx.fiber.dispose())
  const slots = new Map()
  const opened = []
  let grants = 0
  ctx.provide(viewer, { open(id) { opened.push(id); return true } })
  ctx.provide('locale', { register: () => () => {} })
  ctx.provide('slots', {
    inject: (_name, install) => install(),
    register(options) {
      slots.set(options.name, options.inject())
      return () => { slots.delete(options.name) }
    },
  })
  ctx.provide('sessions', { list: {
    subscribe: () => () => {}, getSnapshot: () => ({ byId: { old: { id: 'old' } } }),
  } })
  ctx.provide('workspaces', { list: { getSnapshot: () => ({ phase: 'ready', archivedSessionIds: ['old'] }) } })
  ctx.provide('uiSession', { whenAccess(_id, _action, allow) {
    const revoke = allow()
    grants++
    return () => { grants--; revoke() }
  } })
  ctx.provide('uiWorkspace', { openSession: () => assert.fail('ordinary navigation') })
  ctx.provide('conversation', {})
  const consumer = await ctx.plugin(plugin)
  const { backlinks } = slots.get(userActions)
  const archives = backlinks.observeArchives(['old'])
  const stop = archives.subscribe(() => {})
  assert.equal(grants, 2)
  assert.equal(backlinks.open('old', archives, 'next'), true)
  await consumer.dispose()
  assert.equal(slots.size, 0)
  assert.equal(grants, 0)
  assert.equal(archives.getSnapshot().size, 0)
  assert.equal(backlinks.open('old', archives, 'next'), false)
  assert.deepEqual(opened, ['old'])
  stop()
  assert.equal(grants, 0)
})

test('a read-only jump clears any pending ordinary reveal and never schedules a new one', async t => {
  const f = navigation(t)
  const anchor = { scrollIntoView() { assert.fail('unexpected reveal') } }
  await f.provide({ open: () => true })
  for (const jump of [() => f.source('old'), () => f.target('later')]) {
    f.source('current')
    assert.equal(jump(), true)
    for (const id of ['current', 'old', 'later']) f.backlinks.reveal(id, [{ target: 'next' }], anchor)
  }
  assert.deepEqual(f.opened, ['current', 'current'])
})

test('both directions require read and follow, in either grant order and across viewer restarts', async t => {
  const f = navigation(t)
  const viewed = []
  const service = { open(id) { viewed.push(id); return true } }
  f.setAccess('old', follow, false)
  f.setAccess('later', read, false)
  const remove = await f.provide(service)
  assert.deepEqual(f.snapshots.at(-1), [])
  for (const [id, missing] of [['old', follow], ['later', read]]) {
    assert.equal(f.source(id), false)
    assert.equal(f.target(id), false)
    f.setAccess(id, missing, true)
    assert.deepEqual(f.snapshots.at(-1), [id])
    assert.equal(f.source(id), true)
    assert.equal(f.target(id), true)
    f.setAccess(id, missing, false)
    assert.deepEqual(f.snapshots.at(-1), [])
    assert.equal(f.source(id), false)
    assert.equal(f.target(id), false)
  }
  await remove()
  assert.equal(f.access.size, 0)
  f.setAccess('old', follow, true)
  assert.equal(f.source('old'), false)
  await f.provide(service)
  assert.deepEqual(f.snapshots.at(-1), ['old'])
  assert.equal(f.target('old'), true)
  assert.equal(f.source('later'), false)
  assert.deepEqual(viewed, ['old', 'old', 'later', 'later', 'old'])
  assert.deepEqual(f.opened, [])
})

test('archived targets must stay listed while ordinary manual references still open drafts', async t => {
  const f = navigation(t)
  const viewed = []
  await f.provide({ open(id) { viewed.push(id); return true } })
  const valid = f.byId.old
  for (const excluded of [{ origin: 'side' }, { origin: 'subagent' }, { blank: true }, { id: 'other' }]) {
    f.byId.old = { ...valid, ...excluded }
    assert.deepEqual(f.options(), [{ id: 'current', title: '同名' }])
    assert.equal(f.source('old'), false)
    assert.equal(f.target('old'), false)
  }
  f.byId.old = valid
  assert.equal(f.source('old'), true)
  assert.equal(f.target('old'), true)
  assert.equal(f.source('blank'), true)
  assert.equal(f.target('blank'), false)
  assert.deepEqual(viewed, ['old', 'old'])
  assert.deepEqual(f.opened, ['blank'])
})

test('permission changes, pending archive state, deletion and unmount invalidate stale clicks', async t => {
  const f = navigation(t)
  const viewed = []
  await f.provide({ open(id) { viewed.push(id); return true } })
  f.setAccess('old', read, false)
  assert.deepEqual(f.options(), [{ id: 'current', title: '同名' }])
  assert.equal(f.source('old'), false)
  f.setAccess('old', read, true)
  assert.equal(f.source('old'), true)
  f.workspace.phase = 'pending'
  assert.equal(f.target('later'), false)
  assert.equal(f.source('current'), false)
  f.workspace.phase = 'ready'
  f.workspace.archivedSessionIds.push('current')
  assert.equal(f.source('current'), false)
  f.workspace.archivedSessionIds = ['old', 'private']
  assert.equal(f.target('later'), true)
  delete f.byId.old
  assert.equal(f.source('old'), false)
  f.byId.next.blank = true
  assert.equal(f.target('next'), false)
  f.stop()
  assert.equal(f.access.size, 0)
  assert.equal(f.archives.getSnapshot().size, 0)
  f.unload()
  assert.equal(f.backlinks.open('current', f.archives, 'next'), false)
  assert.deepEqual(viewed, ['old'])
  assert.deepEqual(f.opened, ['later'])
})

test('refusal hides one id across mounted lists, then a new grant restores only eligible links', async t => {
  const f = navigation(t)
  const other = f.backlinks.observeArchives(['old', 'later'])
  const stop = other.subscribe(() => {})
  t.after(stop)
  const viewed = []
  const remove = await f.provide({ open(id) { viewed.push(id); return viewed.length !== 1 } })
  assert.equal(f.source('old'), false)
  for (const list of [f.archives, other]) assert.deepEqual([...list.getSnapshot()], ['later'])
  assert.equal(f.backlinks.open('old', other), false)
  assert.equal(f.target('later'), true)
  f.setAccess('old', follow, false)
  f.setAccess('old', read, false)
  f.setAccess('old', follow, true)
  assert.equal(f.source('old'), false)
  f.setAccess('old', read, true)
  assert.equal(f.backlinks.open('old', other), true)
  assert.equal(f.source('old'), true)
  assert.deepEqual(viewed, ['old', 'later', 'old', 'old'])
  await remove()
  assert.equal(f.access.size, 0)
  for (const list of [f.archives, other]) assert.equal(list.getSnapshot().size, 0)
  assert.deepEqual(f.opened, [])
})

test('refusal, broken services and incompatible methods never fall through to ordinary navigation', async t => {
  const f = navigation(t)
  for (const broken of [{}, { open: true }, { get open() { throw new Error('gone') } }]) {
    const remove = await f.provide(broken)
    assert.equal(f.access.size, 0)
    assert.equal(f.archives.getSnapshot().size, 0)
    assert.equal(f.source('old'), false)
    await remove()
  }
  for (const open of [() => { throw new Error('unloaded') }, () => 1, async () => true, async () => { throw new Error('async') }]) {
    const remove = await f.provide({ open })
    assert.equal(f.archives.getSnapshot().has('later'), true)
    assert.equal(f.target('later'), false)
    assert.equal(f.access.size, 0)
    f.setAccess('old', follow, false)
    f.setAccess('old', follow, true)
    assert.equal(f.source('old'), false)
    assert.equal(f.archives.getSnapshot().size, 0)
    await remove()
  }
  const service = { open: id => id === 'later' }
  await f.provide(service)
  assert.equal(f.source('old'), false)
  assert.deepEqual([...f.archives.getSnapshot()], ['later'])
  assert.equal(f.target('later'), true)
  service.open = undefined
  assert.equal(f.target('later'), false)
  assert.equal(f.archives.getSnapshot().size, 0)
  assert.deepEqual(f.opened, [])
  assert.equal(f.target('next'), true)
  assert.deepEqual(f.opened, ['next'])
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
