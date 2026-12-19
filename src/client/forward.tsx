import type { Context } from '@deepseek-ai/cordis'
import type { UserTextNodeProps } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { useMemo, type ComponentType } from 'react'
import { sourceKey, sourceOf, sourceRule } from './sources'
import type { createBacklinks } from './backlinks'

const slot = 'conversation.user.text.node'
type Props = UserTextNodeProps<typeof sourceKey> & PropsLocale<typeof sourceKey> & {
  Chip: ComponentType<UserTextNodeProps<'session'>>
  openSource: ReturnType<typeof createBacklinks>['openSource']
}

function ForwardLink(props: Props) {
  const { node, interactive, sessionId, useChat, useSessions, useWorkspaces, t, Chip, openSource } = props
  const store = useChat(chat => chat.nodes)
  const source = useMemo(() => interactive ? sourceOf(store, node.data) : undefined, [interactive, store, node.data])
  const title = useSessions(list => source && list.byId[source]?.displayTitle)
  const archived = useWorkspaces(list => source && list.archivedSessionIds.includes(source))
  const nativeNode = { ...node, id: 'session' as const, data: { label: node.data.label } }
  if (!source || !title || source === sessionId || archived) return <Chip {...props} node={nativeNode} />
  const hint = t('openSource', { title })
  return <button type="button" className="dsh-mention-source" aria-label={hint} title={hint}
    onClick={event => {
      if (event.detail > 1 || (event.detail && event.currentTarget.ownerDocument.getSelection()?.isCollapsed === false)) return
      openSource(source, sessionId)
    }}>
    <style href="dsh-mention-source" precedence="default">{styles}</style>
    <Chip {...props} raw={hint} node={nativeNode} />
  </button>
}

const styles = `
.dsh-mention-source {
  display: inline; margin: 0; padding: 0; border: 0; background: transparent; font: inherit; text-align: inherit;
  white-space: inherit; max-width: 100%; overflow-wrap: anywhere; cursor: pointer; user-select: text;
  border-radius: var(--dsw-radius-sm);
}
.dsh-mention-source:is(:hover,:focus-visible) > span { text-decoration: underline; text-underline-offset: 2px; }
.dsh-mention-source:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); }
`

export function installForwardLinks(ctx: Context, openSource: Props['openSource']) {
  return ctx.slots.inject(slot, () => {
    // Reuse DSH's display-only SessionReference, including its theme and glyph.
    const native = ctx.slots.entriesOfSlot(slot).find(entry => entry.options.key === 'session' && entry.options.priority === 100)
    if (!native || native.inject || typeof native.component !== 'function') return () => {}
    const Chip = native.component as Props['Chip']
    const remove = ctx.slots.register({ name: slot, key: sourceKey, locale: sourceKey,
      inject: () => ({ Chip, openSource }) }, ForwardLink)
    const unregister = ctx.uiConversation.userText.register(sourceRule)
    return () => { unregister(); remove() }
  })
}
