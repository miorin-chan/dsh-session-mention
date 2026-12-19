import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { useId } from 'react'
import { referencesFor, sourceIds, sourceOptions } from './sources'
import { Arrow, LinkStyles } from './arrow'
import type { createBacklinks } from './backlinks'

export const userActions = 'conversation.chat.user-actions'
type Props = PropsRuntime<typeof userActions> & PropsLocale<'dsh-session-mention'> & {
  openSource: ReturnType<typeof createBacklinks>['openSource']
}

export function ReturnAction(props: Props) {
  const refs = props.useChat(chat => referencesFor(chat.nodes.values(), props.messageId))
  return refs?.length ? <SourceButton {...props} ids={sourceIds(refs, props.sessionId)} /> : null
}

function SourceButton(props: Props & { ids: ReturnType<typeof sourceIds> }) {
  const { ids, useSessions, useWorkspaces, sessionId, openSource, t } = props
  const picker = useId()
  const byId = useSessions(list => list.byId)
  const archived = useWorkspaces(list => list.archivedSessionIds)
  const available = sourceOptions(ids, id => archived.includes(id) ? undefined : byId[id]?.displayTitle)
  const [first] = available
  if (!first) return null
  const multiple = available.length > 1
  const action = multiple ? t('choose') : t('openSource', { title: first.title })
  return <>
    <LinkStyles />
    <button type="button" className="dsh-mention-return" aria-label={action} title={action}
      popoverTarget={multiple ? picker : undefined} onClick={multiple ? undefined : () => openSource(first.id, sessionId)}>
      <Arrow reverse />
    </button>
    {multiple && <div popover="auto" id={picker} className="dsh-mention-picker" aria-label={action}>
      {available.map(({ id, title }) => <button type="button" className="dsh-mention-jump" key={id}
        title={title} onClick={() => openSource(id, sessionId)}>
        <Arrow reverse /><span className="dsh-mention-link">{title}</span>
      </button>)}
    </div>}
  </>
}
