export function Arrow({ reverse = false }: { reverse?: boolean }) {
  return <svg className="dsh-mention-arrow" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="M3.5 12.5l9-9m-7 0h7v7" transform={reverse ? 'rotate(180 8 8)' : undefined}
      stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
}

// React keeps hoisted styles by href across plugin reloads. Give the new
// layout its own resource so an open page cannot reuse the old caption CSS.
export function LinkStyles() {
  return <style href="dsh-mention-caption-arrows" precedence="default">{linkStyles}</style>
}

const linkStyles = `
.dsh-mention-backlinks, .dsh-mention-origin, .dsh-mention-picker {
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
.dsh-mention-backlinks button:focus-visible, .dsh-mention-jump:focus-visible, .dsh-mention-origin:focus-visible {
  outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
}
`
