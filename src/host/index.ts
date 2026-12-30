import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-connection'
import type { SessionEvent, SessionId, SessionLogOffset } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-session-query'
import type {} from '@deepseek-ai/dsh-session-reference/types'
import type { DomainTableSpec } from '@deepseek-ai/dsh-storage-domain'
import { jsonResponse, registerFetchRoute } from '@miorin/dsh-http-bridge/host'
import { defineZodLikeSchema } from '@miorin/dsh-plugin-knobs-ui/host'

export const inject = ['connection', 'storageDomain', 'sessionQuery'] satisfies (keyof Context)[]
type PluginContext = Pick<Context, (typeof inject)[number] | 'effect' | 'logger' | 'on'>

interface MentionAnchor {
  readonly source: string
  readonly message: string
}

interface MentionInput extends MentionAnchor {
  readonly target: string
}

interface MentionRecord {
  readonly anchors: MentionAnchor[]
  readonly sent: number | null
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isValidId(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 1 && value.length <= 1024 && !!value.trim() && !value.includes('\0')
}

function parseAnchor(value: unknown): MentionAnchor {
  if (!isPlainObject(value) || !isValidId(value.source) || !isValidId(value.message)) {
    throw new TypeError('Invalid mention anchor')
  }
  return { source: value.source, message: value.message }
}

function parseInput(value: unknown): MentionInput {
  const { source, message } = parseAnchor(value)
  if (!isPlainObject(value) || !isValidId(value.target)) {
    throw new TypeError('Invalid mention input')
  }
  return { source, message, target: value.target }
}

function parseRecord(value: unknown): MentionRecord {
  if (!isPlainObject(value) || !Array.isArray(value.anchors)) {
    throw new TypeError('Invalid mention record')
  }
  const anchors = value.anchors.map(parseAnchor)
  if (value.sent !== null && (typeof value.sent !== 'number' || !Number.isFinite(value.sent))) {
    throw new TypeError('Invalid mention record')
  }
  return { anchors, sent: value.sent }
}

const input = defineZodLikeSchema<MentionInput>(parseInput)
const record = defineZodLikeSchema<MentionRecord, DomainTableSpec<string, MentionRecord>['valueSchema']>(parseRecord)

// DSH commits the resolved references immediately after their human message.
// Only the first submission can consume an anchor from a new-chat draft.
function settlement(event: SessionEvent) {
  if (event.type === 'user/message' && event.surfaceOp === 'append' && event.data.source.kind === 'session-reference') {
    return { sources: new Set(event.data.source.references.map(ref => ref.sessionId)), time: event.time }
  }
  if (event.type === 'step/end' || event.type === 'turn/end') return { sources: new Set<string>(), time: event.time }
}

export async function apply(ctx: PluginContext) {
  const domain = await ctx.storageDomain.open({
    name: 'session_mention', version: 1, tables: { targets: { valueSchema: record } },
  })
  const targets = domain.table('targets')
  const lifetime = new AbortController()
  const { signal } = lifetime
  // Serialize read-modify-write operations, including rapid clicks from different tabs.
  let writes = Promise.resolve()
  function enqueue(write: () => Promise<void>) {
    const job = writes.then(write)
    writes = job.catch(error => { if (!signal.aborted) ctx.logger.warn('Could not update session links', error) })
    return job
  }
  ctx.effect(() => async () => {
    lifetime.abort()
    await writes
    await domain.close()
  })

  async function settle(target: string, result: NonNullable<ReturnType<typeof settlement>>) {
    const row = targets.get(target)
    if (row?.sent !== null) return
    const anchors = row.anchors.filter(item => result.sources.has(item.source))
    if (anchors.length) await targets.put(target, { anchors, sent: result.time })
    else await targets.delete(target)
  }

  const staging = new Set<string>()
  ctx.on('session/event', (session, event) => {
    if (event.type !== 'user/message' && event.type !== 'step/end' && event.type !== 'turn/end') return
    if (!staging.has(session.id) && targets.get(session.id)?.sent !== null) return
    const result = settlement(event)
    if (result) void enqueue(() => settle(session.id, result))
  })

  // Recover a draft sent while the plugin was disabled, or while its POST was
  // still in transit. Read just the opening step, not a long target's history.
  async function openingStep(target: string) {
    const observed = await ctx.sessionQuery.observeSession(target as SessionId, { signal, projectionMode: 'none' })
    try {
      const { data } = observed
      for (let from = 0; from < data.seq; from += 32) {
        signal.throwIfAborted()
        const events = await data.readEvents(from as SessionLogOffset, Math.min(from + 32, data.seq) as SessionLogOffset)
        for (const event of events) {
          const result = settlement(event)
          if (result) return result
        }
      }
    } finally {
      observed[Symbol.dispose]()
    }
  }

  // Losing a live Session binding is not a deletion. Only prune against a
  // complete catalog including cold sessions, never a filtered client list.
  if (targets.size) void enqueue(async () => {
    const known = new Set<string>((await ctx.sessionQuery.listSessions(signal)).map(item => item.header.id))
    for (const [target, row] of targets.entries()) {
      signal.throwIfAborted()
      const anchors = row.anchors.filter(item => known.has(item.source))
      if (!known.has(target) || !anchors.length) {
        await targets.delete(target)
        continue
      }
      if (anchors.length !== row.anchors.length) await targets.put(target, { ...row, anchors })
      if (row.sent !== null) continue
      try {
        const result = await openingStep(target)
        if (result) await settle(target, result)
      } catch (error) {
        if (!signal.aborted) ctx.logger.warn('Could not recover pending session reference', error)
      }
    }
  })

  // Exact Connection fetch routes are restricted to the profile owner.
  registerFetchRoute(ctx, {
    path: '/api/session-mention',
    methods: ['GET', 'POST'],
    requestBody: 'buffered',
    description: 'dsh-session-mention: backlinks route',
    async handle(request, { url }) {
      if (request.method === 'POST') {
        if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') return new Response(null, { status: 415 })
        const parsed = input.safeParse(await request.json().catch(() => null))
        if (!parsed.success || parsed.data.target === parsed.data.source) return new Response(null, { status: 400 })
        const { target, source, message } = parsed.data
        staging.add(target)
        try {
          await enqueue(async () => {
            const row = targets.get(target)
            if (row && row.sent !== null && row.anchors.some(item => item.source === source)) return
            // An unusually fast send may overtake one of several concurrent
            // origin requests. Even a late origin must match the same first step.
            const result = row?.sent === null ? undefined : await openingStep(target)
            if (result && !result.sources.has(source)) return
            if (row && row.sent !== null && !result) return
            const anchors = (row?.anchors ?? []).filter(item => item.source !== source)
            await targets.put(target, { anchors: [...anchors, { source, message }], sent: result?.time ?? null })
          })
        } finally {
          staging.delete(target)
        }
        return new Response(null, { status: 204 })
      }
      const source = url.searchParams.get('source')
      if (!source) return new Response(null, { status: 400 })
      await writes
      const links = []
      for (const [target, row] of targets.entries()) {
        if (row.sent === null) continue
        const item = row.anchors.find(item => item.source === source)
        if (item) links.push({ target, message: item.message, time: row.sent })
      }
      return jsonResponse(links.sort((a, b) => a.time - b.time || a.target.localeCompare(b.target)))
    },
  })
}
