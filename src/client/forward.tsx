import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { useId, useMemo } from 'react'
import { ARCHIVE_SAFE } from '@miorin/dsh-session-list/archive'
import { referencesFor, sourceIds, sourceOptions } from './sources'
import { Arrow, LinkStyles } from './arrow'
import { type createBacklinks, useLinkedSessions } from './backlinks'

export const userActions = 'conversation.chat.user-actions'
type Props = PropsRuntime<typeof userActions> & PropsLocale<'dsh-session-mention'> & {
  backlinks: ReturnType<typeof createBacklinks>
}

export function ReturnAction(props: Props) {
  const refs = props.useChat(chat => referencesFor(chat.nodes.values(), props.messageId))
  const ids = useMemo(() => refs && sourceIds(refs, props.sessionId), [refs, props.sessionId])
  return ids?.length ? <SourceButton {...props} ids={ids} /> : null
}

function SourceButton(props: Props & { ids: ReturnType<typeof sourceIds> }) {
  const { ids, sessionId, t } = props
  const picker = useId()
  const sessions = useLinkedSessions(props, ids, sessionId)
  const available = sourceOptions(ids, id => sessions.get(id)?.displayTitle)
  const [first] = available
  if (!first) return null
  const multiple = available.length > 1
  const action = multiple ? t('choose') : t('openSource', { title: first.title })
  return <>
    <LinkStyles />
    {/* Jumping to the source only navigates, so it also works in a read-only archive. */}
    <button type="button" className="dsh-mention-return" {...{ [ARCHIVE_SAFE]: '' }} aria-label={action} title={action}
      popoverTarget={multiple ? picker : undefined} onClick={multiple ? undefined : () => sessions.open(first.id)}>
      <Arrow reverse />
    </button>
    {multiple && <div popover="auto" id={picker} className="dsh-mention-picker" {...{ [ARCHIVE_SAFE]: '' }} aria-label={action}>
      {available.map(({ id, title }) => <button type="button" className="dsh-mention-jump" key={id}
        title={title} onClick={event => {
          event.currentTarget.parentElement?.hidePopover()
          sessions.open(id)
        }}>
        <Arrow reverse /><span className="dsh-mention-link">{title}</span>
      </button>)}
    </div>}
  </>
}
