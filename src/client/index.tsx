import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-workspace-controller/remote'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { ChatSnapshot } from '@deepseek-ai/dsh-client-ui-chat/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { useEffect, useState } from 'react'
import { ARCHIVE_SAFE } from '@miorin/dsh-session-list/archive'
import { createMentionAction, mentionMode } from './mention'
import { Backlinks, createBacklinks, messages, tail } from './backlinks'
import { ReturnAction, userActions } from './forward'

const NS = 'dsh-session-mention'
const slot = 'conversation.chat.assistant-actions'
const LABELS = {
  zh: { action: '引用到新对话', hint: '{key} 留在此处', archiveHint: '{key} 归档当前', done: '已在新对话草稿中', failed: '未能插入会话引用，请重试。', archiveFailed: '已引用到新对话，但未能归档原会话。' },
  en: { action: 'Reference in new chat', hint: '{key} Stay here', archiveHint: '{key} Archive this', done: 'In the new draft', failed: 'Could not insert the session reference. Try again.', archiveFailed: 'Referenced in the new chat, but could not archive the original session.' },
  ja: { action: '新しいチャットで参照', hint: '{key} 移動しない', archiveHint: '{key} アーカイブ', done: '下書きに追加済み', failed: 'セッションの参照を挿入できませんでした。もう一度お試しください。', archiveFailed: '新しいチャットで参照しましたが、元のセッションをアーカイブできませんでした。' },
  de: { action: 'Im neuen Chat verweisen', hint: '{key} Hier bleiben', archiveHint: '{key} Archivieren', done: 'Im neuen Entwurf', failed: 'Verweis konnte nicht eingefügt werden. Bitte erneut versuchen.', archiveFailed: 'Im neuen Chat vermerkt, aber die ursprüngliche Sitzung konnte nicht archiviert werden.' },
  es: { action: 'Citar en un chat nuevo', hint: '{key} Seguir aquí', archiveHint: '{key} Archivar', done: 'En el nuevo borrador', failed: 'No se pudo insertar la referencia. Inténtelo de nuevo.', archiveFailed: 'Referenciada en el chat nuevo, pero no se pudo archivar la sesión original.' },
  fr: { action: 'Citer dans une nouvelle discussion', hint: '{key} Rester ici', archiveHint: '{key} Archiver', done: 'Dans le nouveau brouillon', failed: 'Impossible d’insérer la référence. Réessayez.', archiveFailed: 'Référencée dans la nouvelle discussion, mais impossible d’archiver la session d’origine.' },
  pt: { action: 'Citar em nova conversa', hint: '{key} Ficar aqui', archiveHint: '{key} Arquivar', done: 'No novo rascunho', failed: 'Não foi possível inserir a referência. Tente novamente.', archiveFailed: 'Citada na nova conversa, mas não foi possível arquivar a sessão original.' },
  ru: { action: 'Сослаться в новом чате', hint: '{key} Остаться', archiveHint: '{key} В архив', done: 'В новом черновике', failed: 'Не удалось вставить ссылку на сеанс. Попробуйте ещё раз.', archiveFailed: 'Ссылка добавлена в новый чат, но исходный сеанс не удалось архивировать.' },
}

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    [NS]: keyof typeof LABELS.en | keyof typeof messages.en
  }
}

type Props = PropsRuntime<typeof slot> & PropsLocale<typeof NS> & { mention: ReturnType<typeof createMentionAction> }

function isLatestReply(chat: ChatSnapshot, messageId: Props['messageId']) {
  const { turnOrder, turns } = chat.timeline
  for (let i = turnOrder.length - 1; i >= 0; i--) {
    const turn = turnOrder[i]
    const id = turn === undefined ? undefined : turns.get(turn)?.data.get('turn-tail')?.closing?.finalNode.messageId
    if (id !== undefined) return id === messageId
  }
  return false
}

function MentionAction(props: Props) {
  const { sessionId, messageId, useChat, useWorkspaces } = props
  const latest = useChat(chat => isLatestReply(chat, messageId))
  const workspace = useWorkspaces(s => s.items.find(item => item.sessionIds.includes(sessionId))?.workspaceId)
  const archived = useWorkspaces(s => s.archivedSessionIds.includes(sessionId))
  return latest && workspace ? <MentionButton {...props} workspace={workspace} archived={archived} /> : null
}

function MentionButton({ sessionId, messageId, useWorkspaceAccess, useAccess, t, mention, workspace, archived }: Props & {
  workspace: Parameters<Props['mention']>[1]
  archived: boolean
}) {
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle')
  useEffect(() => {
    if (state !== 'done') return
    const timer = setTimeout(() => setState('idle'), 1200)
    return () => clearTimeout(timer)
  }, [state])
  const [showTip, setShowTip] = useState(false)
  const canCreate = useWorkspaceAccess(workspace, 'session/create')
  // An archived source is already where Alt would send it.
  const canArchive = useAccess('workspace/archiveSession') && !archived
  if (!canCreate) return null
  const busy = state === 'busy'
  const mac = /Mac|iPhone|iPad/.test(navigator.platform)
  const hint = t('hint', { key: mac ? '⌘' : 'Ctrl' })
  const hints = canArchive ? `${hint} · ${t('archiveHint', { key: mac ? '⌥' : 'Alt' })}` : hint
  // Referencing starts a new chat and leaves this one unchanged, so it also works in a read-only archive.
  return <button type="button" className={NS} {...{ [ARCHIVE_SAFE]: '' }} aria-label={t('action')} aria-description={state === 'done' ? t('done') : hints} aria-busy={busy || undefined}
    data-action-ongoing={busy || undefined} disabled={busy}
    onPointerEnter={event => setShowTip(event.pointerType !== 'touch')}
    onPointerLeave={() => setShowTip(false)} onPointerDown={() => setShowTip(false)}
    onFocus={event => setShowTip(event.currentTarget.matches(':focus-visible'))}
    onBlur={() => setShowTip(false)} onKeyDown={event => { if (event.key === 'Escape') setShowTip(false) }}
    onClick={async event => {
      setShowTip(false)
      setState('busy')
      const added = await mention(sessionId, workspace, mentionMode(event, mac, canArchive), t('failed'), messageId, t('archiveFailed'))
      setState(added ? 'done' : 'idle')
    }}>
    <style href={NS} precedence="default">{styles}</style>
    {state === 'done' ? <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M2 8l4 4 8-8" stroke="currentColor" strokeWidth="1.4" />
    </svg> : <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path fill="currentColor" d="M3.5 6.5H.7V4q0-2.25 2.65-3.25L4 2Q2.35 2.75 2.35 4H3.5zm4.4 0H5.1V4q0-2.25 2.65-3.25L8.4 2Q6.75 2.75 6.75 4H7.9z" />
      <g stroke="currentColor" strokeLinecap="round">
        <path d="M3.5 9.5H8q1.1 0 2.1-1l2.2-2.1M8 9.5q1.1 0 2.1 1l2.2 2.1" />
        <circle cx="13.25" cy="5.5" r="1.35" />
        <circle cx="13.25" cy="13.5" r="1.35" />
      </g>
    </svg>}
    {showTip && <span popover="manual" aria-hidden="true" ref={tip => {
      if (!tip?.parentElement) return
      // The chat row clips overflowing content, so place the hint in the top layer.
      const rect = tip.parentElement.getBoundingClientRect()
      tip.showPopover()
      const left = rect.left + (rect.width - tip.offsetWidth) / 2
      tip.style.left = `${Math.max(8, Math.min(left, innerWidth - tip.offsetWidth - 8))}px`
      tip.style.top = `${rect.bottom + tip.offsetHeight + 8 < innerHeight ? rect.bottom + 8 : rect.top - tip.offsetHeight - 8}px`
    }}>{t('action')}<br />{hints}</span>}
  </button>
}

const styles = `
.dsh-session-mention {
  --size: calc(28px + var(--dsh-content-font-delta, 0px));
  position: relative; display: inline-grid; place-items: center; width: var(--size); height: var(--size);
  padding: 6px; border: 0; border-radius: var(--dsw-radius-sm); cursor: pointer;
  background: transparent; color: var(--dsw-alias-label-tertiary);
}
.dsh-session-mention svg { width: calc(var(--size) - 12px); height: auto; }
.dsh-session-mention > span {
  position: fixed; margin: 0; border: 0; text-align: center; pointer-events: none;
  width: max-content; max-width: min(85vw, 280px); white-space: normal;
  padding: 3px 7px; border-radius: var(--dsw-radius-sm); font-size: 13px; line-height: 20px;
  background: var(--dsw-alias-tooltip-bg); color: var(--dsw-alias-tooltip-label);
}
.dsh-session-mention:disabled { cursor: progress; opacity: .5; }
@media (hover: hover) {
  .dsh-session-mention:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-secondary); }
}
.dsh-session-mention:active { background: var(--dsw-alias-interactive-bg-active); }
.dsh-session-mention:focus-visible { outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); }
`

export const inject = [
  'locale', 'slots', 'uiWorkspace', 'workspaces', 'uiSession', 'sessions', 'conversation',
] satisfies (keyof Context)[]
export type PluginContext = Pick<Context, (typeof inject)[number] | 'effect' | 'get' | 'inject'>

export function apply(ctx: PluginContext) {
  const labels = (lang: keyof typeof LABELS) => ({ ...LABELS[lang], ...messages[lang] })
  ctx.effect(() => ctx.locale.register(NS, {
    zh: labels('zh'), en: labels('en'), ja: labels('ja'), de: labels('de'),
    es: labels('es'), fr: labels('fr'), pt: labels('pt'), ru: labels('ru'),
  }))
  ctx.effect(() => {
    const lifetime = new AbortController()
    const backlinks = createBacklinks(ctx, lifetime.signal)
    const removeForward = ctx.slots.inject(userActions, () => ctx.slots.register({
      name: userActions, id: NS, order: 30, locale: NS, inject: () => ({ backlinks }),
    }, ReturnAction))
    const mention = createMentionAction(ctx, lifetime.signal, backlinks.remember)
    const removeTail = ctx.slots.inject(tail, () => ctx.slots.register({
      name: tail, id: NS, order: 1050, locale: NS, inject: () => ({ backlinks }),
    }, Backlinks))
    const dispose = ctx.slots.inject(slot, () => ctx.slots.register({
      name: slot, id: NS, order: 30, locale: NS, inject: () => ({ mention }),
    }, MentionAction))
    return () => {
      lifetime.abort()
      removeForward()
      removeTail()
      dispose()
    }
  })
}
