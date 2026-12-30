import type { Context } from '@deepseek-ai/cordis'
import type { SessionReference, SessionSummary } from '@deepseek-ai/dsh-api-session-controller/client'
import type {} from '@deepseek-ai/dsh-client-input-trigger/client'
import type { DraftSnapshot, SessionInput } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
// Public browser entry, DSH 0.3.0-rc.4, packages/context/session-reference/src/grammar.ts.
import { encodeSessionReferenceUri, formatSessionReferenceMention } from '@deepseek-ai/dsh-session-reference/grammar'
import type { PluginContext } from './index'

type WorkspaceId = Parameters<PluginContext['uiWorkspace']['openWorkspace']>[0]
type SessionId = SessionSummary['id']

export type MentionMode = 'open' | 'stay' | 'archive'

export function mentionMode(
  event: { metaKey: boolean, ctrlKey: boolean, altKey: boolean, getModifierState?: (key: 'AltGraph') => boolean },
  mac: boolean,
  canArchive: boolean,
): MentionMode {
  if (mac ? event.metaKey : event.ctrlKey) return 'stay'
  return event.altKey && canArchive && !event.getModifierState?.('AltGraph') ? 'archive' : 'open'
}

function append(input: SessionInput, scope: Pick<Context, 'bail'>, source: SessionSummary) {
  const { draft, draftRev, occurrences, claim } = input.state.getSnapshot()
  const suffix = `](${encodeSessionReferenceUri(source.id)})`
  if (occurrences.some(item => item.source === 'reference' && item.appearance === 'session' && item.ref.endsWith(suffix))) return false
  if (!input.canInsertReferences()) throw new Error('Draft is locked')

  // TokenSpan counts each chip as one character. DSH 0.3.0-rc.4 exposes quoted
  // spans only on SessionInputShell.draftSnapshot (input/facade.ts). Without these,
  // an overlong span is rejected by the editor before the document changes.
  const { quotes = [] } = (input as SessionInput & { draftSnapshot?: DraftSnapshot }).draftSnapshot ?? {}
  const end = [...occurrences, ...quotes].reduce((at, chip) => at - chip.length + 1, draft.length)
    - (claim ? claim.token.trimEnd().length - 1 : 0)
  // Collapse the stored selection at the end. The native batch insert then handles
  // both separators, the undo boundary and the caret after the new chip.
  if (draft && !scope.bail('slash/input-insert-text', { text: '', span: { start: end, end, draftRev } })) {
    throw new Error('Draft changed')
  }
  const label = source.title?.trim() || source.id
  const ref = formatSessionReferenceMention({ sessionId: source.id, label })
  if (!input.addReferences([{ source: 'reference', ref, label, appearance: 'session', clipboardText: ref }])) {
    throw new Error('Draft refused session reference')
  }
  return true
}

export function createMentionAction(ctx: PluginContext, signal: AbortSignal, remember: (source: SessionId, target: SessionId, message: string) => void) {
  // An unseen composer has no mounted persistence writer. Hold only its local
  // draft, without opening history, until the main view takes ownership.
  const drafts = new Map<SessionId, SessionReference>()
  const releaseOpened = () => {
    const { byId } = ctx.sessions.list.getSnapshot()
    for (const [id, reference] of drafts) {
      if (byId[id]?.blank && !byId[id].retainedBy.mainView) continue
      drafts.delete(id)
      reference.release()
    }
  }
  const unsubscribe = ctx.sessions.list.subscribe(releaseOpened)
  signal.addEventListener('abort', () => {
    unsubscribe()
    for (const ref of drafts.values()) ref.release()
    drafts.clear()
  }, { once: true })

  const notifyError = (id: SessionId, text: string) => {
    if (signal.aborted) return
    const binding = ctx.sessions.binding(id)
    if (binding) ctx.conversation.input.for(binding.ctx).notify('error', text)
  }

  return async (source: SessionId, workspace: WorkspaceId, mode: MentionMode, failure: string, message: string, archiveFailure = failure) => {
    let preparing = mode === 'stay'
    let opened: SessionId | undefined
    const prepare = (target: SessionId) => {
      signal.throwIfAborted()
      preparing = true
      const summary = ctx.sessions.list.getSnapshot().byId[source]
      const binding = ctx.sessions.binding(target)
      if (!summary || !binding || target === source) throw new Error('Unavailable session')
      if (append(ctx.conversation.input.for(binding.ctx), binding.ctx, summary)) remember(source, target, message)
      opened = target
    }
    try {
      if (mode !== 'stay') {
        await ctx.uiWorkspace.openWorkspace(workspace, prepare)
        if (mode === 'archive' && opened && !signal.aborted) {
          try { await ctx.uiWorkspace.archiveSession(source) } catch { notifyError(opened, archiveFailure) }
        }
        return false
      }
      const target = await ctx.uiWorkspace.connectWorkspace(workspace)
      signal.throwIfAborted()
      const hold = drafts.has(target) ? undefined : ctx.sessions.retain(target, { source: 'controllerOperation', connection: false })
      try {
        prepare(target)
      } catch (error) {
        hold?.release()
        throw error
      }
      if (hold) drafts.set(target, hold)
      releaseOpened()
      return true
    } catch {
      // openWorkspace reports its own connection errors.
      if (preparing) notifyError(source, failure)
      return false
    }
  }
}
