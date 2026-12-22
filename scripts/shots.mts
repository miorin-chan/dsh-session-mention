import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { bySel, chatNode, clickControl, completeSession, composer, fixtureText, pointerAway, type Pilot } from '@miorin/dsh-plugin-shots'

const card = bySel('[data-composer-card]')

export default {
  locales: ['zh', 'en'],
  async seed({ home }, { pick }) {
    const patch = join(home, 'profiles/web/cordis.patch.yml')
    await writeFile(patch, (await readFile(patch, 'utf8')).replace('name: Fixture model', `name: ${pick('演示模型', 'Demo model')}`))
  },
  scenes: [{
    id: 'main',
    async capture(page, { locale, pick }) {
      const { reply, title } = fixtureText(locale)
      const request = pick('照这份清单写一版发布说明', 'Write release notes from this checklist')
      const editor = bySel(composer)
      if (!await page.eval(`Boolean((${editor})?.innerText.includes(${JSON.stringify(request)}))`)) {
        await completeSession(page, undefined, locale)
        await page.hover(chatNode(reply))
        await clickControl(page, bySel('.dsh-session-mention'), 'Mention in a new chat')
        await page.waitFor(`(${editor})?.innerText.includes(${JSON.stringify(title)}) && !(${chatNode(reply)})`)
        await clickControl(page, editor, 'New chat draft')
        await page.key('End')
        await page.session.send('Input.insertText', { text: ` ${request}` })
      }
      await pointerAway(page)
      const witness = await page.waitFor(`(() => {
        const draft = (${editor})?.innerText.trim()
        return draft?.includes(${JSON.stringify(title)}) && draft.includes(${JSON.stringify(request)}) && { draft }
      })()`)
      return { finder: card, padding: 16, isolate: true, witness }
    },
  }],
} satisfies Pilot
