import type { Context } from '@deepseek-ai/cordis'
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import type {} from '@deepseek-ai/dsh-api-session-controller/remote'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'

const service = 'miorinArchivedSessionViewer'
const empty: ReadonlySet<SessionId> = new Set()
type Observer = { update(): void, revoke(id: SessionId): void }

// While the workspace baseline is pending, an empty archive set is ambiguous.
export function linkDestination(id: SessionId, byId: SessionListState['byId'], archived: readonly SessionId[] | undefined,
  readable: ReadonlySet<SessionId>, from?: SessionId) {
  const session = byId[id]
  if (!archived || session?.id !== id) return
  const isArchived = archived.includes(id)
  if (isArchived && !readable.has(id)) return
  // Preserve manual references to ordinary drafts. Backlinks require a sent message.
  if (session.blank && (isArchived || !from)) return
  return { session, isArchived }
}

function viewer(ctx: Context) {
  try {
    const value: unknown = ctx.get(service)
    if (value && typeof value === 'object' && 'open' in value && typeof value.open === 'function') {
      return value as { open(id: SessionId): boolean }
    }
  } catch { /* A retiring or incompatible service is unavailable. */ }
}

export function createArchiveViewer(ctx: Context, signal: AbortSignal) {
  let enabled = false
  const observers = new Set<Observer>()
  function setEnabled(next: boolean) {
    if (enabled === next) return
    enabled = next
    for (const observer of observers) observer.update()
  }
  ctx.inject([service], child => {
    if (signal.aborted || !viewer(child)) return
    child.effect(() => {
      setEnabled(true)
      return () => setEnabled(false)
    })
  })
  signal.addEventListener('abort', () => {
    setEnabled(false)
    observers.clear()
  }, { once: true })

  // One mounted list can reference a variable number of sessions. Observe only
  // its archived destinations, with the same per-session grants as useSessionAccess.
  return function observe(ids: readonly SessionId[]) {
    let readable = empty
    function subscribe(notify: () => void) {
      if (!ids.length || signal.aborted) return () => {}
      const granted = new Set<SessionId>()
      let disposers: (() => void)[] = []
      let watching = false
      function publish() {
        if (!watching) return
        readable = new Set(granted)
        notify()
      }
      function revoke(id: SessionId) {
        if (granted.delete(id)) publish()
      }
      function release() {
        watching = false
        for (const dispose of disposers) dispose()
        disposers = []
        granted.clear()
        readable = empty
      }
      function update() {
        release()
        if (enabled) disposers = ids.map(id => ctx.uiSession.whenAccess(id, 'session/events', () => {
          granted.add(id)
          publish()
          return () => revoke(id)
        }))
        watching = true
        publish()
      }
      const observer = { update, revoke }
      observers.add(observer)
      update()
      return () => { observers.delete(observer); release() }
    }
    function open(id: SessionId) {
      if (signal.aborted || !enabled || !readable.has(id)) return false
      try {
        const accepted = viewer(ctx)?.open(id)
        if (accepted === true) return true
        if (accepted === false) {
          for (const observer of observers) observer.revoke(id)
          return false
        }
        // An async implementation cannot confirm the handoff synchronously.
        void Promise.resolve(accepted).catch(() => {})
      } catch { /* Drop incompatible links until Cordis supplies a new viewer. */ }
      setEnabled(false)
      return false
    }
    return { subscribe, getSnapshot: () => readable, open }
  }
}
