import type { ChatNode, ChatNodeStore, UserActionOwnerProps } from '@deepseek-ai/dsh-client-ui-chat/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'

type MessageId = UserActionOwnerProps['messageId']
type Nodes = ReturnType<ChatNodeStore['values']>

// Share one lookup across all user actions in a loaded window. A new window
// can always rebuild it from durable IDs, regardless of title or render order.
const windows = new WeakMap<Nodes, Map<MessageId, readonly unknown[]>>()

export function referencesFor(nodes: Nodes, messageId: MessageId) {
  let index = windows.get(nodes)
  if (!index) {
    index = new Map()
    const recalls = new Map<number, readonly unknown[]>()
    const rows = nodes as readonly ChatNode[]
    for (const node of rows) {
      if (node.kind !== 'context') continue
      const source = node.data.source
      if (source && typeof source === 'object' && 'kind' in source && source.kind === 'session-reference'
        && 'references' in source && Array.isArray(source.references)) recalls.set(node.data.seq, source.references)
    }
    // DSH associates a recall with the immediately preceding user message.
    for (const node of rows) {
      if (node.kind !== 'user' || !node.data.messageId) continue
      const refs = recalls.get(node.data.seq + 1)
      if (refs) index.set(node.data.messageId, refs)
    }
    windows.set(nodes, index)
  }
  return index.get(messageId)
}

export function sourceIds(references: readonly unknown[], current: SessionId) {
  const ids = new Set<SessionId>()
  for (const ref of references) {
    if (!ref || typeof ref !== 'object' || !('sessionId' in ref)) continue
    const id = ref.sessionId
    if (typeof id === 'string' && id.trim() && id !== current) ids.add(id as SessionId)
  }
  return [...ids]
}

export function sourceOptions(ids: readonly SessionId[], titleOf: (id: SessionId) => string | undefined) {
  const titles = ids.map(titleOf)
  return titles.flatMap((title, i) => {
    if (!title) return []
    const duplicate = titles.indexOf(title) !== titles.lastIndexOf(title)
    return [{ id: ids[i], title: duplicate ? `${i + 1} · ${title}` : title }]
  })
}
