/** Live index of Sessions whose unsent draft has visible text. */
import { Service } from '@deepseek-ai/cordis'
import type { Context } from '@deepseek-ai/cordis'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { DraftSnapshot } from './contract/draft-editor.ts'
import { CONVERSATION_STORE_KEY, readConversationDraft } from './stores.ts'

/** Observable Session ids with nonblank persisted draft text. */
export interface ConversationDraftIndex extends ObservableSnapshot<ReadonlySet<SessionId>> {}

/** Read the ids of saved Conversation records with nonblank draft text. */
function storedDraftIds(): ReadonlySet<SessionId> {
  const ids = new Set<SessionId>()
  if (typeof localStorage === 'undefined') return ids
  const prefix = `${CONVERSATION_STORE_KEY}.`
  try {
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index)
      if (key === null || !key.startsWith(prefix) || key.length === prefix.length) continue
      const sessionId = key.slice(prefix.length) as SessionId
      if (readConversationDraft(sessionId).text.trim() !== '') ids.add(sessionId)
    }
  } catch (_storageUnavailable) {
    // Storage enumeration failures leave the last published draft set in place.
  }
  return ids
}

/**
 * Tracks nonblank drafts written through the mounted composer and restored from
 * browser storage. The index follows draft creation and clearing only; its
 * snapshot reference changes only when Session membership changes.
 */
export class ConversationDrafts extends Service implements ConversationDraftIndex {
  private readonly ids = createSnapshotStore<ReadonlySet<SessionId>>(new Set())

  /**
   * @param ctx - owning Client context.
   */
  constructor(ctx: Context) {
    super(ctx, 'conversationDrafts')
    this.publish(storedDraftIds())
    if (typeof window === 'undefined') return
    ctx.effect(() => {
      const onStorage = (event: StorageEvent): void => {
        if (event.key !== null && !event.key.startsWith(`${CONVERSATION_STORE_KEY}.`)) return
        this.publish(storedDraftIds())
      }
      window.addEventListener('storage', onStorage)
      return () => { window.removeEventListener('storage', onStorage) }
    }, 'ui-conversation: draft presence')
  }

  /** @returns the current Session id snapshot. */
  getSnapshot(): ReadonlySet<SessionId> {
    return this.ids.getSnapshot()
  }

  /**
   * @param listener - called when draft Session membership changes.
   * @returns unsubscribe function.
   */
  subscribe(listener: () => void): () => void {
    return this.ids.subscribe(listener)
  }

  /**
   * Record the semantic draft most recently published by one mounted composer.
   * @param sessionId - Session whose draft is being published.
   * @param draft - current semantic draft content.
   */
  record(sessionId: SessionId, draft: DraftSnapshot): void {
    const hasDraft = draft.text.trim() !== ''
    if (this.ids.getSnapshot().has(sessionId) === hasDraft) return
    const next = new Set(this.ids.getSnapshot())
    if (hasDraft) next.add(sessionId)
    else next.delete(sessionId)
    this.ids.set(next)
  }

  private publish(next: ReadonlySet<SessionId>): void {
    const current = this.ids.getSnapshot()
    if (current.size === next.size && [...current].every(id => next.has(id))) return
    this.ids.set(next)
  }
}
