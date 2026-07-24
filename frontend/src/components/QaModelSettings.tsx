'use client';

import { invoke } from '@tauri-apps/api/core';
import { toast } from 'sonner';
import { useConfig } from '@/contexts/ConfigContext';
import { useOllamaDownload } from '@/contexts/OllamaDownloadContext';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Download, RefreshCw } from 'lucide-react';

// Best speed/reliability tradeoff for short-context RAG-style Q&A among small Ollama models.
const RECOMMENDED_QA_MODEL = 'qwen2.5:1.5b';

/**
 * Lets the user opt a dedicated, smaller Ollama model into live in-meeting
 * Q&A instead of their main (often larger/cloud) summarization model, for
 * faster answers. Ollama-only: this is a speed feature, and Ollama is the
 * only provider with confirmed streaming support for it.
 */
export function QaModelSettings() {
  const { models, qaModelConfig, setQaModelConfig } = useConfig();
  const { isDownloading, getProgress } = useOllamaDownload();
  const enabled = qaModelConfig !== null;
  const hasRecommended = models.some((m) => m.name === RECOMMENDED_QA_MODEL);

  const handleToggle = (checked: boolean) => {
    if (checked) {
      const defaultModel =
        models.find((m) => m.name === RECOMMENDED_QA_MODEL)?.name || models[0]?.name || RECOMMENDED_QA_MODEL;
      setQaModelConfig({
        provider: 'ollama',
        model: defaultModel,
        whisperModel: '',
        ollamaEndpoint: null,
      });
    } else {
      setQaModelConfig(null);
    }
  };

  const handleModelChange = (model: string) => {
    if (!qaModelConfig) return;
    setQaModelConfig({ ...qaModelConfig, model });
  };

  const downloadRecommended = async () => {
    try {
      await invoke('pull_ollama_model', { modelName: RECOMMENDED_QA_MODEL, endpoint: null });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to download model');
    }
  };

  return (
    <div className="bg-white rounded-lg border border-gray-200 p-6 shadow-sm">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-lg font-semibold text-gray-900 mb-2">Fast Q&amp;A Model</h3>
          <p className="text-sm text-gray-600">
            Use a smaller, faster local Ollama model for live in-meeting Q&amp;A instead of your main
            summarization model. Recommended: <code className="text-xs">{RECOMMENDED_QA_MODEL}</code>.
          </p>
        </div>
        <Switch checked={enabled} onCheckedChange={handleToggle} />
      </div>

      {enabled && (
        <div className="mt-4 flex items-center gap-2">
          <Select value={qaModelConfig?.model} onValueChange={handleModelChange}>
            <SelectTrigger className="max-w-[240px]">
              <SelectValue placeholder="Select model" />
            </SelectTrigger>
            <SelectContent>
              {models.map((m) => (
                <SelectItem key={m.name} value={m.name}>
                  {m.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {!hasRecommended && (
            <Button
              variant="outline"
              size="sm"
              onClick={downloadRecommended}
              disabled={isDownloading(RECOMMENDED_QA_MODEL)}
            >
              {isDownloading(RECOMMENDED_QA_MODEL) ? (
                <>
                  <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
                  {Math.round(getProgress(RECOMMENDED_QA_MODEL) || 0)}%
                </>
              ) : (
                <>
                  <Download className="mr-2 h-4 w-4" /> Get {RECOMMENDED_QA_MODEL}
                </>
              )}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
