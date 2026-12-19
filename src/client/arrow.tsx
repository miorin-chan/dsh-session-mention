export function Arrow({ reverse = false }: { reverse?: boolean }) {
  return <svg className="dsh-mention-arrow" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="M3.5 12.5l9-9m-7 0h7v7" transform={reverse ? 'rotate(180 8 8)' : undefined}
      stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
}

export function LinkStyles() {
  return <style href="dsh-mention-action-links" precedence="default">{linkStyles}</style>
}

const linkStyles = `
.dsh-mention-return {
  --size: calc(28px + var(--dsh-content-font-delta, 0px));
  display: inline-flex; align-items: center; justify-content: center; width: var(--size); height: var(--size);
  padding: 6px; border: none; border-radius: var(--dsw-radius-sm); cursor: pointer;
  color: var(--dsw-alias-label-tertiary); background: transparent;
}
.dsh-mention-return svg { width: calc(var(--size) - 12px); height: auto; }
@media (hover: hover) {
  .dsh-mention-return:hover { color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-interactive-bg-hover); }
}
.dsh-mention-return:active { background: var(--dsw-alias-interactive-bg-active); }
.dsh-mention-backlinks, .dsh-mention-picker {
  color: var(--dsw-alias-label-tertiary); font-size: var(--dsh-content-font-size-secondary, 13px);
  line-height: calc(18px + var(--dsh-content-font-delta-secondary, 0px));
}
.dsh-mention-backlinks {
  display: flex; flex-direction: column; align-items: flex-start; min-width: 0; margin-bottom: -10px; gap: 6px;
}
.dsh-mention-backlinks > div { display: flex; align-items: center; max-width: 100%; white-space: nowrap; }
.dsh-mention-arrow { flex: none; width: 1.2em; height: 1.2em; }
.dsh-mention-jump, .dsh-mention-backlinks button[aria-expanded] {
  display: flex; align-items: center; color: inherit; cursor: pointer; background: transparent; border: 0; padding: 0;
  font: inherit; border-radius: var(--dsw-radius-sm); min-width: 0; max-width: 100%; white-space: nowrap;
}
.dsh-mention-jump .dsh-mention-arrow { margin-inline-end: 4px; }
.dsh-mention-link { overflow: hidden; text-overflow: ellipsis; }
.dsh-mention-backlinks button[aria-expanded] { margin-inline-start: 6px; flex: none; max-width: 45%; }
.dsh-mention-backlinks button[aria-expanded=true] svg { transform: rotate(180deg); }
.dsh-mention-backlinks button:hover, .dsh-mention-jump:hover { color: var(--dsw-alias-label-primary); text-decoration: underline; }
.dsh-mention-backlinks button:focus-visible, .dsh-mention-jump:focus-visible, .dsh-mention-return:focus-visible {
  outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
}
.dsh-mention-picker {
  margin: 4px 0; inset: auto; position-area: bottom span-left; position-try-fallbacks: flip-block, flip-inline;
  background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l2); padding: 4px;
  border-radius: var(--dsw-radius-md); max-width: min(320px, 85vw); max-height: 40vh; overflow: auto;
}
.dsh-mention-picker .dsh-mention-jump { color: var(--dsw-alias-label-primary); padding: 6px 8px; width: 100%; }
.dsh-mention-picker .dsh-mention-jump:hover { background: var(--dsw-alias-interactive-bg-hover); text-decoration: none; }
`
