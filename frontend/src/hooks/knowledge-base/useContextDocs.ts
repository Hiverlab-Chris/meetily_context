import { useState, useCallback, useEffect } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { toast } from 'sonner';
import {
  DraftContextDoc,
  getDraftDocs,
  saveDraftDocs,
} from '@/lib/contextDocDrafts';

export interface ContextDoc {
  id: string;
  meeting_id: string;
  title: string;
  body: string;
  source_type: string;
  created_at: string;
  updated_at: string;
}

export interface ContextDocView {
  id: string;
  title: string;
  body: string;
  source_type: string;
}

/**
 * CRUD for a meeting's knowledge-base context docs.
 *
 * With a meetingId, docs are persisted in SQLite via Tauri commands. With
 * meetingId=null (home page, before the meeting is saved), docs are kept as
 * localStorage drafts and flushed to the backend when the recording is saved.
 */
export function useContextDocs(meetingId: string | null) {
  const [docs, setDocs] = useState<ContextDocView[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  const refresh = useCallback(async () => {
    if (!meetingId) {
      setDocs(getDraftDocs());
      return;
    }
    setIsLoading(true);
    try {
      const result = await invoke<ContextDoc[]>('api_kb_list_docs', { meetingId });
      setDocs(result);
    } catch (error) {
      console.error('Failed to load context docs:', error);
      toast.error('Failed to load context docs');
    } finally {
      setIsLoading(false);
    }
  }, [meetingId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const createDoc = useCallback(
    async (title: string, body: string, sourceType: string = 'manual') => {
      if (!meetingId) {
        const drafts = getDraftDocs();
        const draft: DraftContextDoc = {
          id: crypto.randomUUID(),
          title,
          body,
          source_type: sourceType,
        };
        saveDraftDocs([...drafts, draft]);
        setDocs(getDraftDocs());
        return;
      }
      try {
        await invoke<ContextDoc>('api_kb_create_doc', {
          meetingId,
          title,
          body,
          sourceType,
        });
        await refresh();
      } catch (error) {
        console.error('Failed to create context doc:', error);
        toast.error('Failed to add context doc', {
          description: error instanceof Error ? error.message : String(error),
        });
        throw error;
      }
    },
    [meetingId, refresh]
  );

  const updateDoc = useCallback(
    async (id: string, title: string, body: string) => {
      if (!meetingId) {
        const drafts = getDraftDocs().map((d) =>
          d.id === id ? { ...d, title, body } : d
        );
        saveDraftDocs(drafts);
        setDocs(getDraftDocs());
        return;
      }
      try {
        await invoke<ContextDoc>('api_kb_update_doc', { id, title, body });
        await refresh();
      } catch (error) {
        console.error('Failed to update context doc:', error);
        toast.error('Failed to update context doc', {
          description: error instanceof Error ? error.message : String(error),
        });
        throw error;
      }
    },
    [meetingId, refresh]
  );

  const deleteDoc = useCallback(
    async (id: string) => {
      if (!meetingId) {
        saveDraftDocs(getDraftDocs().filter((d) => d.id !== id));
        setDocs(getDraftDocs());
        return;
      }
      try {
        await invoke('api_kb_delete_doc', { id });
        await refresh();
      } catch (error) {
        console.error('Failed to delete context doc:', error);
        toast.error('Failed to delete context doc', {
          description: error instanceof Error ? error.message : String(error),
        });
      }
    },
    [meetingId, refresh]
  );

  return { docs, isLoading, refresh, createDoc, updateDoc, deleteDoc };
}
