import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { Context } from '@deepseek-ai/cordis'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { Arrow, LinkStyles } from './arrow'
import { createArchiveViewer, linkDestination } from './archives'
import { ARCHIVE_SAFE } from '@miorin/dsh-session-list/archive'

export const tail = 'conversation.chat.turnTail'
type Tail = PropsRuntime<typeof tail> & PropsLocale<'dsh-session-mention'>
type SessionId = Tail['sessionId']
type Link = { message: string, target: SessionId }
const empty: Link[] = []

export const messages = {
  zh: { openSource: '打开原会话「{title}」', referenced: '被引用于', choose: '选择引用会话', more: '共 {count} 个会话', less: '收起' },
  en: { openSource: 'Open original chat “{title}”', referenced: 'Referenced in', choose: 'Choose a referenced session', more: '{count} chats total', less: 'Show less' },
  ja: { openSource: '元のチャット「{title}」を開く', referenced: '参照元セッション', choose: '参照セッションを選択', more: '全 {count} 件', less: '閉じる' },
  de: { openSource: 'Ursprünglichen Chat „{title}“ öffnen', referenced: 'Zitiert in', choose: 'Referenzierte Sitzung wählen', more: 'Insgesamt {count} Chats', less: 'Weniger anzeigen' },
  es: { openSource: 'Abrir el chat original «{title}»', referenced: 'Citado en', choose: 'Elegir sesión referenciada', more: '{count} chats en total', less: 'Ver menos' },
  fr: { openSource: 'Ouvrir la discussion d’origine « {title} »', referenced: 'Cité dans', choose: 'Choisir une session référencée', more: '{count} discussions au total', less: 'Réduire' },
  pt: { openSource: 'Abrir a conversa original “{title}”', referenced: 'Citado em', choose: 'Escolher sessão referenciada', more: '{count} conversas no total', less: 'Ver menos' },
  ru: { openSource: 'Открыть исходный чат «{title}»', referenced: 'Упоминание в чате', choose: 'Выбрать исходную сессию', more: 'Всего чатов: {count}', less: 'Свернуть' },
}

function endpoint() {
  return new URL('api/session-mention', document.baseURI)
}

function isLink(value: unknown): value is Link {
  return !!value && typeof value === 'object' && 'message' in value && typeof value.message === 'string'
    && 'target' in value && typeof value.target === 'string'
}

// All mounted replies of one conversation share a single request and snapshot.
export function createBacklinks(ctx: Context, signal: AbortSignal) {
  const observeArchives = createArchiveViewer(ctx, signal)
  const visible = new Map<SessionId, { links: Link[], listeners: Set<() => void>, request?: AbortController }>()
  async function load(source: SessionId) {
    const view = visible.get(source)
    if (!view) return
    view.request?.abort()
    const request = view.request = new AbortController()
    try {
      const url = endpoint()
      url.searchParams.set('source', source)
      const response = await fetch(url, { signal: AbortSignal.any([signal, request.signal, AbortSignal.timeout(10000)]) })
      if (!response.ok) return
      const links: unknown = await response.json()
      if (!Array.isArray(links) || !links.every(isLink) || request.signal.aborted || signal.aborted) return
      view.links = links
      for (const notify of view.listeners) notify()
    } catch { /* A missing Host or disconnected page must not interrupt the conversation. */ }
  }
  const refresh = () => { for (const source of visible.keys()) void load(source) }
  window.addEventListener('focus', refresh, { signal })
  function subscribe(source: SessionId, listener: () => void) {
    const view = visible.get(source) ?? { links: empty, listeners: new Set<() => void>() }
    view.listeners.add(listener)
    if (!visible.has(source)) {
      visible.set(source, view)
      void load(source)
    }
    return () => {
      view.listeners.delete(listener)
      if (!view.listeners.size) {
        view.request?.abort()
        visible.delete(source)
      }
    }
  }
  async function remember(source: SessionId, target: SessionId, message: string) {
    try {
      const response = await fetch(endpoint(), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source, target, message }), keepalive: true, signal: AbortSignal.timeout(10000),
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
    } catch (error) {
      console.warn('Could not save session reference location', error)
    }
  }
  let landing: { source: SessionId, target: SessionId, expires: number } | undefined
  return {
    subscribe, remember, observeArchives,
    open(id: SessionId, archives: ReturnType<typeof observeArchives>, from?: SessionId) {
      landing = undefined
      if (signal.aborted) return false
      const { byId } = ctx.sessions.list.getSnapshot()
      const { phase, archivedSessionIds } = ctx.workspaces.list.getSnapshot()
      const destination = linkDestination(id, byId, phase === 'ready' ? archivedSessionIds : undefined, archives.getSnapshot(), from)
      if (!destination) return false
      if (destination.isArchived) return archives.open(id)
      if (from) landing = { source: id, target: from, expires: Date.now() + 5000 }
      ctx.uiWorkspace.openSession(id)
      return true
    },
    reveal(source: SessionId, links: Link[], element: HTMLElement) {
      if (landing?.source !== source || landing.expires < Date.now() || signal.aborted) return
      const { target } = landing
      if (!links.some(link => link.target === target)) return
      landing = undefined
      // Leave the end of the original reply visible above its backlink.
      element.scrollIntoView({ block: 'center' })
    },
    snapshot: (source: SessionId) => visible.get(source)?.links ?? empty,
  }
}

type Props = Tail & { backlinks: ReturnType<typeof createBacklinks> }

export function useLinkedSessions(
  { useSessions, useWorkspaces, backlinks }: Pick<Props, 'useSessions' | 'useWorkspaces' | 'backlinks'>,
  ids: readonly SessionId[], from?: SessionId,
) {
  const byId = useSessions(snapshot => snapshot.byId)
  const archived = useWorkspaces(snapshot => snapshot.phase === 'ready' ? snapshot.archivedSessionIds : undefined)
  const archives = useMemo(() => backlinks.observeArchives(ids.filter(id => archived?.includes(id))), [backlinks, ids, archived])
  const readable = useSyncExternalStore(archives.subscribe, archives.getSnapshot)
  return {
    get: (id: SessionId) => linkDestination(id, byId, archived, readable, from)?.session,
    open: (id: SessionId) => backlinks.open(id, archives, from),
  }
}

export function Backlinks(props: Props) {
  const { turn, sessionId, backlinks } = props
  const message = turn.data.get('turn-tail')?.closing?.finalNode.messageId
  const subscribe = useCallback((notify: () => void) => backlinks.subscribe(sessionId, notify), [sessionId, backlinks])
  const links = useSyncExternalStore(subscribe, () => backlinks.snapshot(sessionId))
  const matching = useMemo(() => links.filter(link => link.message === message), [links, message])
  if (!message || !matching.length) return null
  return <LinkList {...props} key={message} links={matching} />
}

function LinkList(props: Props & { links: Link[] }) {
  const { links, backlinks, sessionId, t } = props
  const ids = useMemo(() => links.map(link => link.target), [links])
  const sessions = useLinkedSessions(props, ids)
  const targets = ids.map(sessions.get).filter(item => item !== undefined)
  const [first, ...others] = targets
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (root.current) backlinks.reveal(sessionId, links, root.current)
  }, [sessionId, links, backlinks, first?.id])
  const [expanded, setExpanded] = useState(false)
  if (!first) return null
  const row = (item: typeof first) => <button type="button" className="dsh-mention-jump" key={item.id}
    title={item.displayTitle} onClick={() => sessions.open(item.id)}>
    <Arrow /><span>{t('referenced')} ·&nbsp;</span><span className="dsh-mention-link">{item.displayTitle}</span>
  </button>
  // Backlinks only navigate, so they also work in a read-only archive.
  return <div className="dsh-mention-backlinks" {...{ [ARCHIVE_SAFE]: '' }} ref={root}>
    <LinkStyles />
    <div>
      {row(first)}
      {others.length > 0 && <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {expanded ? t('less') : t('more', { count: targets.length })}
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="m3 5 3 3 3-3" stroke="currentColor" fill="none" /></svg>
      </button>}
    </div>
    {expanded && others.map(row)}
  </div>
}
