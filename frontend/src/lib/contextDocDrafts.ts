import { invoke } from '@tauri-apps/api/core';

/**
 * Draft context docs created before/during a recording, when no meeting row
 * exists in SQLite yet. Stored in localStorage and flushed to the backend once
 * the meeting is saved (see useRecordingStop).
 */
export interface DraftContextDoc {
  id: string;
  title: string;
  body: string;
  source_type: string;
}

const STORAGE_KEY = 'meetily_context_draft_docs';

export function getDraftDocs(): DraftContextDoc[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as DraftContextDoc[]) : [];
  } catch (error) {
    console.warn('Failed to read draft context docs:', error);
    return [];
  }
}

export function saveDraftDocs(docs: DraftContextDoc[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(docs));
  } catch (error) {
    console.warn('Failed to save draft context docs:', error);
  }
}

export function clearDraftDocs(): void {
  localStorage.removeItem(STORAGE_KEY);
}

/** Formats docs the same way the backend does for LLM prompts. */
export function formatDocsAsContext(docs: { title: string; body: string }[]): string {
  return docs.map((d) => `### ${d.title}\n${d.body}`).join('\n\n');
}

/**
 * Persists all draft docs against a freshly saved meeting, then clears drafts.
 * Returns the number of docs flushed.
 */
export async function flushDraftDocsToMeeting(meetingId: string): Promise<number> {
  const drafts = getDraftDocs();
  if (drafts.length === 0) return 0;

  for (const draft of drafts) {
    await invoke('api_kb_create_doc', {
      meetingId,
      title: draft.title,
      body: draft.body,
      sourceType: draft.source_type,
    });
  }

  clearDraftDocs();
  return drafts.length;
}
