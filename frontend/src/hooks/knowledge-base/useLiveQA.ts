import { useState, useCallback } from 'react';
import { invoke, Channel } from '@tauri-apps/api/core';
import { toast } from 'sonner';
import { useTranscripts } from '@/contexts/TranscriptContext';
import { useConfig } from '@/contexts/ConfigContext';
import { formatDocsAsContext, getDraftDocs } from '@/lib/contextDocDrafts';
import { Transcript } from '@/types';

export interface QAExchange {
  question: string;
  answer: string;
}

interface AskQuestionResponse {
  answer: string;
}

// Only the most recent transcript window is sent per question — keeps
// prompt-eval time flat on local models even in long meetings.
const TRANSCRIPT_CHAR_BUDGET = 8000;

function recentTranscriptText(transcripts: Transcript[]): string {
  const lines: string[] = [];
  let total = 0;
  for (let i = transcripts.length - 1; i >= 0; i--) {
    const t = transcripts[i];
    if (t.is_partial) continue;
    const line = `[${t.timestamp}] ${t.text}`;
    if (total + line.length > TRANSCRIPT_CHAR_BUDGET && lines.length > 0) break;
    lines.push(line);
    total += line.length;
  }
  return lines.reverse().join('\n');
}

/**
 * Live in-meeting Q&A: asks the configured LLM a question against the recent
 * transcript plus the meeting's context docs, or answers general questions
 * directly. Streams the answer token-by-token via a Tauri channel.
 */
export function useLiveQA() {
  const { transcriptsRef, currentMeetingId } = useTranscripts();
  const { modelConfig, qaModelConfig } = useConfig();
  const [exchanges, setExchanges] = useState<QAExchange[]>([]);
  const [streamingAnswer, setStreamingAnswer] = useState<string | null>(null);
  const [isAsking, setIsAsking] = useState(false);
  const [webSearch, setWebSearch] = useState(false);
  const [useFastMode, setUseFastMode] = useState(false);
  const fastModeAvailable = qaModelConfig !== null;

  const ask = useCallback(
    async (question: string) => {
      const trimmed = question.trim();
      if (!trimmed || isAsking) return;

      const transcriptSoFar = recentTranscriptText(transcriptsRef.current);

      if (!transcriptSoFar) {
        toast.warning('No transcript yet', {
          description: 'Wait for some speech to be transcribed before asking.',
        });
        return;
      }

      const activeModelConfig = useFastMode && qaModelConfig ? qaModelConfig : modelConfig;

      if (webSearch && activeModelConfig.provider !== 'openrouter') {
        toast.info('Web search needs OpenRouter', {
          description:
            'Switch your model provider to OpenRouter in model settings to answer with live web results. Answering without web access.',
        });
      }

      setIsAsking(true);
      setStreamingAnswer('');
      try {
        // Docs are still localStorage drafts during a live recording (no DB
        // meeting row exists yet), so pass them along as extra context.
        const extraContext = formatDocsAsContext(getDraftDocs());

        const channel = new Channel<string>();
        channel.onmessage = (chunk) => {
          setStreamingAnswer((prev) => (prev ?? '') + chunk);
        };

        const response = await invoke<AskQuestionResponse>('api_ask_meeting_question', {
          meetingId: currentMeetingId ?? '',
          question: trimmed,
          transcriptSoFar,
          model: activeModelConfig.provider,
          modelName: activeModelConfig.model,
          extraContext: extraContext || null,
          webSearch,
          onChunk: channel,
        });

        setExchanges((prev) => [...prev, { question: trimmed, answer: response.answer }]);
      } catch (error) {
        console.error('Failed to answer question:', error);
        toast.error('Failed to answer question', {
          description: error instanceof Error ? error.message : String(error),
        });
      } finally {
        setIsAsking(false);
        setStreamingAnswer(null);
      }
    },
    [isAsking, transcriptsRef, currentMeetingId, modelConfig, qaModelConfig, useFastMode, webSearch]
  );

  const clearExchanges = useCallback(() => setExchanges([]), []);

  return {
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
  };
}
