import type { ChatNode, ChatNodeStore } from '@deepseek-ai/dsh-client-ui-chat/client'
import type { UserTextRule } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'

export const sourceKey = 'dsh-session-mention'
type Mention = { labels: readonly string[], label: string, occurrence: number, total: number, first: boolean }

declare module '@deepseek-ai/dsh-client-ui-conversation/client' {
  interface UserTextDataMap {
    [sourceKey]: Mention
  }
}

// Only claim confirmed labels. Unsent wire mentions and plain @text stay with DSH.
export const sourceRule: UserTextRule<typeof sourceKey> = {
  id: sourceKey, order: 9,
  match(text, from, context) {
    const labels = context.read('sessionLabels')
    if (!labels?.length) return
    const longestFirst = labels.filter(Boolean).sort((a, b) => b.length - a.length)
    const matches = []
    for (let at = text.indexOf('@'); at >= 0;) {
      const start = at
      const label = longestFirst.find(value => text.startsWith(value, start + 1))
      if (label) matches.push({ start, label })
      at = text.indexOf('@', start + 1 + (label?.length ?? 0))
    }
    const next = matches.find(match => match.start >= from)
    if (!next) return
    const { start, label } = next
    const same = matches.filter(match => match.label === label)
    return { id: sourceKey, start, end: start + label.length + 1,
      data: { labels, label, occurrence: same.indexOf(next), total: same.length, first: matches[0] === next } }
  },
}

// Chat passes the same referenceLabels array to the text evaluator. Its identity
// distinguishes identical titles in different messages, even after a rename.
export function sourcesOf(store: ChatNodeStore, labels: readonly string[]): { id: SessionId, label: string }[] {
  const nodes = store.values() as readonly ChatNode[]
  const message = nodes.find(node => (node.kind === 'user' || node.kind === 'steering') && node.data.referenceLabels === labels)
  if (!message || (message.kind !== 'user' && message.kind !== 'steering')) return []
  const recall = nodes.find(node => node.kind === 'context' && node.data.seq === message.data.seq + 1)
  if (recall?.kind !== 'context') return []
  const source = recall.data.source
  if (!source || typeof source !== 'object' || !('kind' in source) || source.kind !== 'session-reference'
    || !('references' in source) || !Array.isArray(source.references)) return []
  return source.references.filter(ref => typeof ref?.sessionId === 'string' && ref.sessionId && labels.includes(ref.label))
    .map(ref => ({ id: ref.sessionId as SessionId, label: ref.label }))
}

export function sourceOf(sources: ReturnType<typeof sourcesOf>, { label, occurrence, total }: Mention): SessionId | undefined {
  const refs = sources.filter(ref => ref.label === label)
  // Different sessions with the same name follow the confirmed mention order.
  // If repeated text makes the order ambiguous, leave the native label alone.
  return refs.length === 1 ? refs[0].id : refs.length === total ? refs[occurrence]?.id : undefined
}
