// @vitest-environment jsdom
import { Context } from '@deepseek-ai/cordis'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { DraftSnapshot } from '../src/client/contract/draft-editor.ts'
import { ConversationDrafts } from '../src/client/draft-presence.ts'

const KEY = 'dsh.conversation'
const sid = (id: string) => id as SessionId
const draft = (text: string): DraftSnapshot => ({ text, references: [] })

beforeEach(() => {
  localStorage.clear()
})

async function boot() {
  const ctx = new Context()
  const service = new ConversationDrafts(ctx)
  return { ctx, service }
}

describe('ConversationDrafts', () => {
  it('indexes saved records with nonblank draft text', async () => {
    localStorage.setItem(`${KEY}.text`, JSON.stringify({ draft: 'saved', view: 'chat' }))
    localStorage.setItem(`${KEY}.legacy`, JSON.stringify({ draft: 'legacy' }))
    localStorage.setItem(`${KEY}.structured`, JSON.stringify({
      draft: {
        text: '@file',
        references: [{
          source: 'reference', ref: '@file', label: 'file', clipboardText: '@file', offset: 0, length: 5,
        }],
      },
    }))
    localStorage.setItem(`${KEY}.whitespace`, JSON.stringify({ draft: ' \n\t ' }))
    localStorage.setItem(`${KEY}.empty`, JSON.stringify({ draft: '' }))
    localStorage.setItem(`${KEY}.invalid`, '{invalid')
    localStorage.setItem('other.text', JSON.stringify({ draft: 'not a conversation' }))
    localStorage.setItem(KEY, JSON.stringify({ draft: 'no Session' }))
    const { ctx, service } = await boot()
    try {
      expect([...service.getSnapshot()].sort()).toEqual(['legacy', 'structured', 'text'])
    } finally { await ctx.fiber.dispose() }
  })

  it('publishes only membership changes and can be unsubscribed', async () => {
    const { ctx, service } = await boot()
    try {
      const changed = vi.fn()
      const unsubscribe = service.subscribe(changed)
      const empty = service.getSnapshot()
      service.record(sid('one'), draft('hello'))
      expect(service.getSnapshot().has(sid('one'))).toBe(true)
      expect(service.getSnapshot()).not.toBe(empty)
      expect(changed).toHaveBeenCalledOnce()

      const first = service.getSnapshot()
      service.record(sid('one'), draft('hello again'))
      expect(service.getSnapshot()).toBe(first)
      expect(changed).toHaveBeenCalledOnce()

      service.record(sid('one'), draft(' \n '))
      expect(service.getSnapshot().has(sid('one'))).toBe(false)
      expect(changed).toHaveBeenCalledTimes(2)

      unsubscribe()
      service.record(sid('two'), draft('unobserved'))
      expect(service.getSnapshot().has(sid('two'))).toBe(true)
      expect(changed).toHaveBeenCalledTimes(2)
    } finally { await ctx.fiber.dispose() }
  })

  it('reconciles cross-tab storage changes and removes its listener on disposal', async () => {
    const { ctx, service } = await boot()
    const changed = vi.fn()
    const unsubscribe = service.subscribe(changed)
    localStorage.setItem(`${KEY}.external`, JSON.stringify({ draft: 'external' }))
    window.dispatchEvent(new StorageEvent('storage', { key: `${KEY}.external`, newValue: 'external' }))
    expect(service.getSnapshot().has(sid('external'))).toBe(true)
    expect(changed).toHaveBeenCalledOnce()

    window.dispatchEvent(new StorageEvent('storage', { key: 'unrelated', newValue: 'ignored' }))
    expect(changed).toHaveBeenCalledOnce()

    localStorage.removeItem(`${KEY}.external`)
    window.dispatchEvent(new StorageEvent('storage', { key: `${KEY}.external`, newValue: null }))
    expect(service.getSnapshot().has(sid('external'))).toBe(false)
    expect(changed).toHaveBeenCalledTimes(2)

    localStorage.setItem(`${KEY}.first`, JSON.stringify({ draft: 'one' }))
    localStorage.setItem(`${KEY}.second`, JSON.stringify({ draft: 'two' }))
    window.dispatchEvent(new StorageEvent('storage', { key: null }))
    expect([...service.getSnapshot()].sort()).toEqual(['first', 'second'])
    unsubscribe()

    await ctx.fiber.dispose()
    localStorage.setItem(`${KEY}.after`, JSON.stringify({ draft: 'after disposal' }))
    window.dispatchEvent(new StorageEvent('storage', { key: `${KEY}.after`, newValue: 'after disposal' }))
    expect(service.getSnapshot().has(sid('after'))).toBe(false)
  })
})
