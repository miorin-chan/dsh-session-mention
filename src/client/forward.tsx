import type { Context } from '@deepseek-ai/cordis'
import type { UserTextNodeProps } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { useId, useMemo, type ComponentType } from 'react'
import { sourceKey, sourceOf, sourceRule, sourcesOf } from './sources'
import { Arrow, LinkStyles } from './arrow'
import type { createBacklinks } from './backlinks'

const slot = 'conversation.user.text.node'
type Props = UserTextNodeProps<typeof sourceKey> & PropsLocale<typeof sourceKey> & {
  Chip: ComponentType<UserTextNodeProps<'session'>>
  openSource: ReturnType<typeof createBacklinks>['openSource']
}

function ForwardLink(props: Props) {
  const { node, interactive, sessionId, useChat, useSessions, useWorkspaces, t, Chip, openSource } = props
  const store = useChat(chat => chat.nodes)
  const sources = useMemo(() => interactive ? sourcesOf(store, node.data.labels) : [], [interactive, store, node.data.labels])
  const source = sourceOf(sources, node.data)
  const byId = useSessions(list => list.byId)
  const archived = useWorkspaces(list => list.archivedSessionIds)
  const available = [...new Set(sources.map(ref => ref.id))]
    .filter(id => id !== sessionId && byId[id]?.displayTitle && !archived.includes(id))
  const nativeNode = { ...node, id: 'session' as const, data: { label: node.data.label } }
  const hint = source && available.includes(source) && t('openSource', { title: byId[source].displayTitle })
  const picker = useId()
  const [first] = available
  const multiple = available.length > 1
  const action = first && (multiple ? t('choose') : t('openSource', { title: byId[first].displayTitle }))
  return <>
    <style href="dsh-mention-source" precedence="default">{styles}</style>
    {source && hint ? <button type="button" className="dsh-mention-source" aria-label={hint} title={hint}
      onClick={event => {
        if (event.detail > 1 || (event.detail && event.currentTarget.ownerDocument.getSelection()?.isCollapsed === false)) return
        openSource(source, sessionId)
      }}>
      <Chip {...props} raw={hint} node={nativeNode} />
    </button> : <Chip {...props} node={nativeNode} />}
    {node.data.first && first && <>
      <LinkStyles />
      <style href="dsh-mention-caption-position" precedence="default">{captionStyles}</style>
      <button type="button" className="dsh-mention-origin" aria-label={action} title={action}
        style={{ display: 'var(--dsh-mention-caption-display, none)', position: 'absolute' }}
        popoverTarget={multiple ? picker : undefined} onClick={multiple ? undefined : () => openSource(first, sessionId)}>
        <Arrow reverse />
      </button>
      {multiple && <span popover="auto" id={picker} className="dsh-mention-picker">
        {available.map(id => <button type="button" className="dsh-mention-jump" key={id}
          title={byId[id].displayTitle} onClick={() => openSource(id, sessionId)}>
          <Arrow reverse /><span className="dsh-mention-link">{byId[id].displayTitle}</span>
        </button>)}
      </span>}
    </>}
  </>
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

const captionStyles = `
/* DSH 0.3.0-rc.4 UserContent renders its summary directly after the bubble.
   Keep the button out of the text flow even while styles load or refresh. */
@supports (anchor-scope: --dsh-mention-caption) {
  [data-slot-factory="conversation.chat.user.content"] > div:has(> [data-message-bubble] .dsh-mention-origin) {
    anchor-scope: --dsh-mention-caption; position: relative;
    & > [data-message-bubble] + div:last-child {
      anchor-name: --dsh-mention-caption; margin-inline-start: 1.8em; overflow-wrap: anywhere;
    }
    & > [data-message-bubble]:has(+ div:last-child) .dsh-mention-origin {
      --dsh-mention-caption-display: grid; place-items: center; position-anchor: --dsh-mention-caption;
      right: anchor(left); top: anchor(top); height: 1lh; width: 1.8em; padding: 0; border: none;
      background: transparent; cursor: pointer; border-radius: var(--dsw-radius-sm);
    }
  }
  .dsh-mention-origin:hover { color: var(--dsw-alias-label-primary); }
}
.dsh-mention-picker {
  margin: 4px 0; inset: auto; position-area: bottom span-right; position-try-fallbacks: flip-block, flip-inline;
  background: var(--dsw-alias-bg-overlay); border: 1px solid var(--dsw-alias-border-l2); padding: 4px;
  border-radius: var(--dsw-radius-md); max-width: min(320px, 85vw); max-height: 40vh; overflow: auto;
}
.dsh-mention-picker .dsh-mention-jump { color: var(--dsw-alias-label-primary); padding: 6px 8px; width: 100%; }
.dsh-mention-picker .dsh-mention-jump:hover { background: var(--dsw-alias-interactive-bg-hover); }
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
