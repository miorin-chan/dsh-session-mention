import type { Context } from '@deepseek-ai/cordis'
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import type {} from '@deepseek-ai/dsh-api-session-controller/remote'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import {
  ARCHIVE_FOLLOW, ARCHIVE_READ, ARCHIVE_VIEWER_SERVICE, getArchiveOpener, requestArchive,
} from '@miorin/dsh-session-list/archive'
import { isListedSession } from '@miorin/dsh-session-list/catalog'
import type { PluginContext } from './index'

const empty: ReadonlySet<SessionId> = new Set()
type Observer = { update(): void, revoke(id: SessionId): void }

// While the workspace baseline is pending, an empty archive set is ambiguous.
export function linkDestination(id: SessionId, byId: SessionListState['byId'], archived: readonly SessionId[] | undefined,
  readable: ReadonlySet<SessionId>, from?: SessionId) {
  const session = byId[id]
  if (!archived || session?.id !== id) return
  const isArchived = archived.includes(id)
  if (isArchived) {
    if (!isListedSession(session) || !readable.has(id)) return
  } else if (session.blank && !from) {
    // Preserve manual references to ordinary drafts. Backlinks require a sent message.
    return
  }
  return { session, isArchived }
}

export function createArchiveViewer(ctx: PluginContext, signal: AbortSignal) {
  let enabled = false
  const observers = new Set<Observer>()
  function setEnabled(next: boolean) {
    if (enabled === next) return
    enabled = next
    for (const observer of observers) observer.update()
  }
  ctx.inject([ARCHIVE_VIEWER_SERVICE], (child: Pick<Context, 'get' | 'effect'>) => {
    if (signal.aborted || !getArchiveOpener(child)) return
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
      function watch(id: SessionId) {
        // Losing read access also releases the follow subscription and its active grant.
        return ctx.uiSession.whenAccess(id, ARCHIVE_READ, () =>
          ctx.uiSession.whenAccess(id, ARCHIVE_FOLLOW, () => {
            granted.add(id)
            publish()
            return () => revoke(id)
          }))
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
        if (enabled) disposers = ids.map(watch)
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
      const accepted = requestArchive(ctx, id)
      if (accepted === undefined) setEnabled(false)
      if (accepted === false) for (const observer of observers) observer.revoke(id)
      return accepted === true
    }
    return { subscribe, getSnapshot: () => readable, open }
  }
}
