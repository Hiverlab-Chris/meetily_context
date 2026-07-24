'use client';

import { useRef, useState } from 'react';
import { BookOpen, ChevronRight, FileUp, Globe, Loader2, Pencil, Plus, Send, Trash2, X, Zap } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useContextDocs, ContextDocView } from '@/hooks/knowledge-base/useContextDocs';
import { useLiveQA } from '@/hooks/knowledge-base/useLiveQA';
import { extractTextFromPdf } from '@/lib/pdfExtract';

interface ContextSidebarProps {
  /** SQLite meeting id; null on the home page before the meeting is saved (docs kept as drafts). */
  meetingId: string | null;
  /** Show the live Q&A tab (only meaningful during an active recording). */
  showAsk?: boolean;
}

/**
 * Right-hand knowledge base sidebar. Users attach context docs (glossary,
 * roster, project background) to the meeting so summaries and live Q&A are
 * grounded in the right context.
 */
export function ContextSidebar({ meetingId, showAsk = false }: ContextSidebarProps) {
  const [isOpen, setIsOpen] = useState(false);
  const { docs, isLoading, createDoc, updateDoc, deleteDoc } = useContextDocs(meetingId);

  if (!isOpen) {
    return (
      <button
        onClick={() => setIsOpen(true)}
        className="flex flex-col items-center gap-2 border-l border-gray-200 bg-white px-2 py-4 text-gray-500 hover:bg-gray-50 hover:text-gray-800 transition-colors"
        title="Meeting context / knowledge base"
      >
        <BookOpen className="h-5 w-5" />
        <span className="text-xs [writing-mode:vertical-rl]">Context</span>
        {docs.length > 0 && (
          <span className="rounded-full bg-blue-100 px-1.5 text-xs text-blue-700">{docs.length}</span>
        )}
      </button>
    );
  }

  return (
    <div className="flex w-80 flex-shrink-0 flex-col border-l border-gray-200 bg-white">
      <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
        <div className="flex items-center gap-2">
          <BookOpen className="h-4 w-4 text-gray-600" />
          <h2 className="text-sm font-semibold text-gray-800">Meeting Context</h2>
        </div>
        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setIsOpen(false)}>
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>

      {showAsk ? (
        <Tabs defaultValue="context" className="flex flex-1 flex-col overflow-hidden">
          <TabsList className="mx-4 mt-3 grid grid-cols-2">
            <TabsTrigger value="context">Context</TabsTrigger>
            <TabsTrigger value="ask">Ask</TabsTrigger>
          </TabsList>
          <TabsContent value="context" className="flex-1 overflow-hidden">
            <DocsPanel
              docs={docs}
              isLoading={isLoading}
              isDraftMode={!meetingId}
              createDoc={createDoc}
              updateDoc={updateDoc}
              deleteDoc={deleteDoc}
            />
          </TabsContent>
          <TabsContent value="ask" className="flex-1 overflow-hidden">
            <AskPanel />
          </TabsContent>
        </Tabs>
      ) : (
        <DocsPanel
          docs={docs}
          isLoading={isLoading}
          isDraftMode={!meetingId}
          createDoc={createDoc}
          updateDoc={updateDoc}
          deleteDoc={deleteDoc}
        />
      )}
    </div>
  );
}

function DocsPanel({
  docs,
  isLoading,
  isDraftMode,
  createDoc,
  updateDoc,
  deleteDoc,
}: {
  docs: ContextDocView[];
  isLoading: boolean;
  isDraftMode: boolean;
  createDoc: (title: string, body: string, sourceType?: string) => Promise<void>;
  updateDoc: (id: string, title: string, body: string) => Promise<void>;
  deleteDoc: (id: string) => Promise<void>;
}) {
  const [editingId, setEditingId] = useState<string | null>(null); // 'new' for the create form
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const startCreate = () => {
    setEditingId('new');
    setTitle('');
    setBody('');
  };

  const startEdit = (doc: ContextDocView) => {
    setEditingId(doc.id);
    setTitle(doc.title);
    setBody(doc.body);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setTitle('');
    setBody('');
  };

  const handleSave = async () => {
    if (!title.trim() || !body.trim()) {
      toast.warning('Title and content are both required');
      return;
    }
    try {
      if (editingId === 'new') {
        await createDoc(title.trim(), body.trim());
      } else if (editingId) {
        await updateDoc(editingId, title.trim(), body.trim());
      }
      cancelEdit();
    } catch {
      // error toast shown by the hook; keep the form open so nothing is lost
    }
  };

  const handleFileImport = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    const isPdf = /\.pdf$/i.test(file.name) || file.type === 'application/pdf';
    const maxSize = isPdf ? 5 * 1024 * 1024 : 1024 * 1024;
    if (file.size > maxSize) {
      toast.warning('File too large', {
        description: `Please import files under ${isPdf ? '5 MB' : '1 MB'}.`,
      });
      return;
    }

    if (isPdf) {
      try {
        const text = await extractTextFromPdf(file);
        if (!text) {
          toast.error('No text found in PDF', {
            description: 'This PDF may be scanned/image-only, encrypted, or empty.',
          });
          return;
        }
        setEditingId('new');
        setTitle(file.name.replace(/\.pdf$/i, ''));
        setBody(text);
      } catch (error) {
        console.error('Failed to extract PDF text:', error);
        toast.error('Failed to read PDF', {
          description: error instanceof Error ? error.message : String(error),
        });
      }
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      setEditingId('new');
      setTitle(file.name.replace(/\.(txt|md|markdown)$/i, ''));
      setBody(String(reader.result ?? ''));
    };
    reader.onerror = () => toast.error('Failed to read file');
    reader.readAsText(file);
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-3">
        <Button variant="outline" size="sm" onClick={startCreate}>
          <Plus className="mr-1 h-3.5 w-3.5" /> Add
        </Button>
        <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()}>
          <FileUp className="mr-1 h-3.5 w-3.5" /> Import
        </Button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".txt,.md,.markdown,.pdf,text/plain,text/markdown,application/pdf"
          className="hidden"
          onChange={handleFileImport}
        />
      </div>

      {isDraftMode && (
        <p className="px-4 pb-2 text-xs text-gray-500">
          Docs are saved with the meeting when the recording stops.
        </p>
      )}

      <div className="flex-1 overflow-y-auto px-4 pb-4">
        {editingId && (
          <div className="mb-3 rounded-lg border border-blue-200 bg-blue-50/50 p-3">
            <Input
              placeholder="Title (e.g. Project Glossary)"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="mb-2 bg-white"
            />
            <Textarea
              placeholder="Paste notes, glossary, roster, background…"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={6}
              className="mb-2 bg-white"
            />
            <div className="flex gap-2">
              <Button size="sm" onClick={handleSave}>
                Save
              </Button>
              <Button size="sm" variant="ghost" onClick={cancelEdit}>
                Cancel
              </Button>
            </div>
          </div>
        )}

        {isLoading ? (
          <div className="flex justify-center py-6 text-gray-400">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : docs.length === 0 && !editingId ? (
          <p className="py-6 text-center text-sm text-gray-400">
            No context yet. Add notes, a glossary, or project background so summaries and answers match your meeting.
          </p>
        ) : (
          <ul className="space-y-2">
            {docs.map((doc) => (
              <li key={doc.id} className="group rounded-lg border border-gray-200 p-3">
                <div className="flex items-start justify-between gap-2">
                  <span className="text-sm font-medium text-gray-800">{doc.title}</span>
                  <div className="flex gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                    <button
                      onClick={() => startEdit(doc)}
                      className="text-gray-400 hover:text-gray-700"
                      title="Edit"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => deleteDoc(doc.id)}
                      className="text-gray-400 hover:text-red-600"
                      title="Delete"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-xs text-gray-500">{doc.body}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function AskPanel() {
  const {
    exchanges,
    streamingAnswer,
    isAsking,
    ask,
    clearExchanges,
    webSearch,
    setWebSearch,
    useFastMode,
    setUseFastMode,
    fastModeAvailable,
  } = useLiveQA();
  const [question, setQuestion] = useState('');
  const [pendingQuestion, setPendingQuestion] = useState('');

  const handleAsk = async () => {
    const q = question;
    setQuestion('');
    setPendingQuestion(q);
    await ask(q);
    setPendingQuestion('');
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex-1 overflow-y-auto px-4 py-3">
        {exchanges.length === 0 && !isAsking ? (
          <p className="py-6 text-center text-sm text-gray-400">
            Ask about the discussion or anything else — answers use the live transcript, your context
            docs, and the model&apos;s own knowledge.
          </p>
        ) : (
          <div className="space-y-3">
            {exchanges.map((exchange, index) => (
              <div key={index}>
                <p className="rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-900">{exchange.question}</p>
                <p className="mt-1 whitespace-pre-wrap rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-800">
                  {exchange.answer}
                </p>
              </div>
            ))}
            {isAsking && (
              <div>
                <p className="rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-900">{pendingQuestion}</p>
                {streamingAnswer ? (
                  <p className="mt-1 whitespace-pre-wrap rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-800">
                    {streamingAnswer}
                    <span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse bg-gray-400 align-middle" />
                  </p>
                ) : (
                  <div className="mt-1 flex items-center gap-2 px-3 py-2 text-sm text-gray-400">
                    <Loader2 className="h-4 w-4 animate-spin" /> Thinking…
                  </div>
                )}
              </div>
            )}
            {exchanges.length > 0 && !isAsking && (
              <div className="flex justify-end">
                <button onClick={clearExchanges} className="text-xs text-gray-400 hover:text-gray-600">
                  <X className="mr-0.5 inline h-3 w-3" />
                  Clear
                </button>
              </div>
            )}
          </div>
        )}
      </div>
      <div className="flex gap-2 border-t border-gray-100 p-3">
        <Button
          size="icon"
          variant={useFastMode ? 'default' : 'outline'}
          onClick={() => setUseFastMode(!useFastMode)}
          disabled={!fastModeAvailable}
          title={
            fastModeAvailable
              ? useFastMode
                ? 'Fast mode on (using your dedicated Q&A model)'
                : 'Use your dedicated fast Q&A model for this question'
              : 'Set a fast Q&A model in Settings to enable this'
          }
        >
          <Zap className="h-4 w-4" />
        </Button>
        <Button
          size="icon"
          variant={webSearch ? 'default' : 'outline'}
          onClick={() => setWebSearch(!webSearch)}
          title={
            webSearch
              ? 'Web search on (requires an OpenRouter model)'
              : 'Enable web search (requires an OpenRouter model)'
          }
        >
          <Globe className="h-4 w-4" />
        </Button>
        <Input
          placeholder="Ask anything…"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              handleAsk();
            }
          }}
          disabled={isAsking}
        />
        <Button size="icon" onClick={handleAsk} disabled={isAsking || !question.trim()}>
          <Send className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
