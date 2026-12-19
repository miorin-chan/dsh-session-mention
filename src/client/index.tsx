import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-chat/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { useEffect, useState } from 'react'
import { createMentionAction } from './mention'
import { Backlinks, createBacklinks, messages, tail } from './backlinks'
import { ReturnAction, userActions } from './forward'

const NS = 'dsh-session-mention'
const slot = 'conversation.chat.assistant-actions'
const LABELS = {
  zh: { action: '引用到新对话', hint: '按住 {key} 点击可留在此处', done: '已在新对话草稿中', failed: '未能插入会话引用，请重试。' },
  en: { action: 'Reference in new chat', hint: '{key}-click to stay here', done: 'In the new draft', failed: 'Could not insert the session reference. Try again.' },
  ja: { action: '新しいチャットで参照', hint: '{key}＋クリックで移動せずに追加', done: '下書きに追加済み', failed: 'セッションの参照を挿入できませんでした。もう一度お試しください。' },
  de: { action: 'Im neuen Chat verweisen', hint: '{key}+Klick, um hier zu bleiben', done: 'Im neuen Entwurf', failed: 'Verweis konnte nicht eingefügt werden. Bitte erneut versuchen.' },
  es: { action: 'Citar en un chat nuevo', hint: '{key}+clic para quedarte aquí', done: 'En el nuevo borrador', failed: 'No se pudo insertar la referencia. Inténtalo de nuevo.' },
  fr: { action: 'Citer dans une nouvelle discussion', hint: '{key}+clic pour rester ici', done: 'Dans le nouveau brouillon', failed: 'Impossible d’insérer la référence. Réessayez.' },
  pt: { action: 'Citar em nova conversa', hint: '{key}+clique para ficar aqui', done: 'No novo rascunho', failed: 'Não foi possível inserir a referência. Tente novamente.' },
  ru: { action: 'Сослаться в новом чате', hint: '{key}+щелчок, чтобы остаться здесь', done: 'В новом черновике', failed: 'Не удалось вставить ссылку на сессию. Попробуйте ещё раз.' },
}

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    [NS]: keyof typeof LABELS.en | keyof typeof messages.en
  }
}

type Props = PropsRuntime<typeof slot> & PropsLocale<typeof NS> & { mention: ReturnType<typeof createMentionAction> }

function MentionAction(props: Props) {
  const { sessionId, useWorkspaces } = props
  const workspace = useWorkspaces(s => s.items.find(item => item.sessionIds.includes(sessionId))?.workspaceId)
  return workspace ? <MentionButton {...props} workspace={workspace} /> : null
}

function MentionButton({ sessionId, messageId, useWorkspaceAccess, t, mention, workspace }: Props & {
  workspace: Parameters<Props['mention']>[1]
}) {
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle')
  useEffect(() => {
    if (state !== 'done') return
    const timer = setTimeout(() => setState('idle'), 1200)
    return () => clearTimeout(timer)
  }, [state])
  const [showTip, setShowTip] = useState(false)
  if (!useWorkspaceAccess(workspace, 'session/create')) return null
  const busy = state === 'busy'
  const mac = /Mac|iPhone|iPad/.test(navigator.platform)
  const hint = t('hint', { key: mac ? '⌘' : 'Ctrl' })
  return <button type="button" className={NS} aria-label={t('action')} aria-description={state === 'done' ? t('done') : hint} aria-busy={busy || undefined}
    data-action-ongoing={busy || undefined} disabled={busy}
    onPointerEnter={event => setShowTip(event.pointerType !== 'touch')}
    onPointerLeave={() => setShowTip(false)} onPointerDown={() => setShowTip(false)}
    onFocus={event => setShowTip(event.currentTarget.matches(':focus-visible'))}
    onBlur={() => setShowTip(false)} onKeyDown={event => { if (event.key === 'Escape') setShowTip(false) }}
    onClick={async event => {
      setShowTip(false)
      setState('busy')
      const added = await mention(sessionId, workspace, mac ? event.metaKey : event.ctrlKey, t('failed'), messageId)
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
    }}>{t('action')}<br />{hint}</span>}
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

export const inject = ['locale', 'slots', 'uiWorkspace', 'sessions', 'conversation']

export function apply(ctx: Context) {
  const labels = (lang: keyof typeof LABELS) => ({ ...LABELS[lang], ...messages[lang] })
  ctx.effect(() => ctx.locale.register(NS, {
    zh: labels('zh'), en: labels('en'), ja: labels('ja'), de: labels('de'),
    es: labels('es'), fr: labels('fr'), pt: labels('pt'), ru: labels('ru'),
  }))
  ctx.effect(() => {
    const lifetime = new AbortController()
    const backlinks = createBacklinks(ctx, lifetime.signal)
    const removeForward = ctx.slots.inject(userActions, () => ctx.slots.register({
      name: userActions, id: NS, order: 30, locale: NS, inject: () => ({ openSource: backlinks.openSource }),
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
