import { useCallback, useState, useSyncExternalStore } from 'react'
import type { Context } from '@deepseek-ai/cordis'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'

export const tail = 'conversation.chat.turnTail'
type Tail = PropsRuntime<typeof tail> & PropsLocale<'dsh-session-mention'>
type SessionId = Tail['sessionId']
type Link = { message: string, target: SessionId }
const empty: Link[] = []

export const messages = {
  zh: { before: '此对话已被「', after: '」引用', more: '共 {count} 个对话', less: '收起' },
  en: { before: 'Referenced in “', after: '”', more: '{count} chats total', less: 'Show less' },
  ja: { before: '「', after: '」で参照されました', more: '全 {count} 件', less: '閉じる' },
  de: { before: 'Zitiert in „', after: '“', more: 'Insgesamt {count} Chats', less: 'Weniger anzeigen' },
  es: { before: 'Citado en «', after: '»', more: '{count} chats en total', less: 'Ver menos' },
  fr: { before: 'Cité dans « ', after: ' »', more: '{count} discussions au total', less: 'Réduire' },
  pt: { before: 'Citado em “', after: '”', more: '{count} conversas no total', less: 'Ver menos' },
  ru: { before: 'Упоминается в «', after: '»', more: 'Всего чатов: {count}', less: 'Свернуть' },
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
  return {
    subscribe, remember,
    snapshot: (source: SessionId) => visible.get(source)?.links ?? empty,
    open: (target: SessionId) => ctx.uiWorkspace.openSession(target),
  }
}

type Props = Tail & { backlinks: ReturnType<typeof createBacklinks> }

export function Backlinks(props: Props) {
  const { turn, sessionId, backlinks } = props
  const message = turn.data.get('turn-tail')?.closing?.finalNode.messageId
  const subscribe = useCallback((notify: () => void) => backlinks.subscribe(sessionId, notify), [sessionId, backlinks])
  const links = useSyncExternalStore(subscribe, () => backlinks.snapshot(sessionId))
  if (!message || !links.some(link => link.message === message)) return null
  return <LinkList {...props} key={message} links={links.filter(link => link.message === message)} />
}

function LinkList({ links, backlinks, t, useSessions, useWorkspaces }: Props & { links: Link[] }) {
  const [expanded, setExpanded] = useState(false)
  const byId = useSessions(snapshot => snapshot.byId)
  const archived = useWorkspaces(snapshot => snapshot.archivedSessionIds)
  const targets = links.map(link => byId[link.target]).filter(item => item && !item.blank && !archived.includes(item.id))
  const [first, ...others] = targets
  if (!first) return null
  const title = (item: typeof first) => <button type="button" className="dsh-mention-link" key={item.id}
    title={item.displayTitle} onClick={() => backlinks.open(item.id)}>{item.displayTitle}</button>
  return <div className="dsh-mention-links">
    <style href="dsh-mention-links" precedence="default">{styles}</style>
    <div>
      <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M3.5 12.5l9-9m-7 0h7v7" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span>{t('before')}</span>{title(first)}<span>{t('after')}</span>
      {others.length > 0 && <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {expanded ? t('less') : t('more', { count: targets.length })}
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="m3 5 3 3 3-3" stroke="currentColor" fill="none" /></svg>
      </button>}
    </div>
    {expanded && others.map(title)}
  </div>
}

const styles = `
.dsh-mention-links {
  display: flex; flex-direction: column; align-items: flex-start; min-width: 0; margin-bottom: -10px;
  color: var(--dsw-alias-label-tertiary); font-size: calc(12px + var(--dsh-content-font-delta, 0px)); line-height: 20px;
}
.dsh-mention-links > div { display: flex; align-items: center; max-width: 100%; white-space: nowrap; }
.dsh-mention-links svg { flex: none; margin-inline-end: 4px; }
.dsh-mention-links button {
  color: inherit; cursor: pointer; background: transparent; border: 0; padding: 0; font: inherit;
  border-radius: var(--dsw-radius-sm); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.dsh-mention-links .dsh-mention-link { color: var(--dsw-alias-label-secondary); }
.dsh-mention-links > button { margin-inline-start: 17px; max-width: calc(100% - 17px); }
.dsh-mention-links button[aria-expanded] { margin-inline-start: 6px; flex: none; display: flex; align-items: center; }
.dsh-mention-links button[aria-expanded=true] svg { transform: rotate(180deg); }
.dsh-mention-links button:hover { text-decoration: underline; color: var(--dsw-alias-label-primary); }
.dsh-mention-links button:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); }
`
