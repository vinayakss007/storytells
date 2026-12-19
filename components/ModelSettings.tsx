'use client';

import { useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, Cpu, RefreshCw } from 'lucide-react';
import type { ClientProvider } from '@/lib/client/types';
import type { ModelConfig, ProviderId } from '@/lib/types';
import { apiFetch, errorMessage } from '@/lib/client/api';
import {
  DEFAULT_CONTEXT_WINDOW,
  DEFAULT_MAX_OUTPUT_TOKENS,
  MAX_CONTEXT_WINDOW,
  MAX_OUTPUT_TOKENS,
  MIN_OUTPUT_TOKENS,
} from '@/lib/llm/limits';
import { cn, formatNumber } from '@/lib/utils';

export function ModelSettings({
  config,
  onChange,
  providers,
  disabled = false,
  title = 'AI engine',
}: {
  config: ModelConfig;
  onChange: (next: ModelConfig) => void;
  providers: ClientProvider[];
  disabled?: boolean;
  title?: string;
}) {
  const selected = providers.find((p) => p.id === config.provider) || providers[0];
  const [detecting, setDetecting] = useState(false);
  const [detectMessage, setDetectMessage] = useState<string | null>(null);
  const contextWindow = config.contextWindow ?? DEFAULT_CONTEXT_WINDOW;

  const chooseProvider = (id: ProviderId) => {
    if (disabled) return;
    const info = providers.find((p) => p.id === id);
    if (!info) return;
    onChange({
      provider: id,
      baseUrl: id === 'demo' ? '' : info.defaultBaseUrl || '',
      blueprintModel: info.defaultModels.blueprintModel,
      writingModel: info.defaultModels.writingModel,
      auditModel: info.defaultModels.auditModel,
      memoryModel: info.defaultModels.memoryModel,
      inlineModel: info.defaultModels.inlineModel,
      writingTemperature: config.writingTemperature ?? 0.8,
      contextWindow,
      maxOutputTokens: Math.min(config.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS, contextWindow),
    });
  };

  const update = (patch: Partial<ModelConfig>) => {
    if (disabled) return;
    onChange({ ...config, ...patch });
  };

  const detectContextWindow = async () => {
    if (disabled || detecting) return;
    setDetecting(true);
    setDetectMessage(null);
    try {
      const params = new URLSearchParams({ provider: config.provider });
      if (config.baseUrl?.trim()) params.set('baseUrl', config.baseUrl.trim());
      const data = await apiFetch<{ models: Array<{ id: string; contextLength: number | null }> }>(
        `/api/models?${params.toString()}`,
      );
      const wanted = [
        config.blueprintModel,
        config.writingModel,
        config.auditModel,
        config.memoryModel,
        config.inlineModel || config.writingModel,
      ]
        .map((name) => name.trim())
        .filter(Boolean);
      const found = data.models.filter(
        (model) => wanted.includes(model.id) && model.contextLength && model.contextLength > 0,
      );
      if (!found.length) {
        setDetectMessage('The provider did not report a context window for these models. Enter it manually.');
        return;
      }
      const detected = Math.min(
        MAX_CONTEXT_WINDOW,
        Math.max(MIN_OUTPUT_TOKENS, Math.min(...found.map((model) => model.contextLength as number))),
      );
      update({
        contextWindow: detected,
        maxOutputTokens: Math.min(config.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS, detected),
      });
      setDetectMessage(
        `Detected ${formatNumber(detected)} tokens for ${found.length} model${found.length === 1 ? '' : 's'}.`,
      );
    } catch (error) {
      setDetectMessage(errorMessage(error));
    } finally {
      setDetecting(false);
    }
  };

  return (
    <div className="model-settings">
      <div className="field">
        <span className="label">{title}</span>
        <div className="provider-grid" role="group" aria-label="AI provider">
          {providers.map((provider) => {
            const active = provider.id === config.provider;
            return (
              <button
                key={provider.id}
                type="button"
                className={cn('provider-option', active && 'selected')}
                onClick={() => chooseProvider(provider.id)}
                disabled={disabled}
                aria-pressed={active}
              >
                <span className="provider-option-top">
                  <span className="provider-option-name">{provider.label}</span>
                  {provider.configured ? (
                    <CheckCircle2 size={14} className="provider-ok" aria-label="Configured" />
                  ) : (
                    <AlertTriangle size={14} className="provider-warn" aria-label="Needs setup" />
                  )}
                </span>
                <span className="provider-option-note">{provider.availabilityNote}</span>
              </button>
            );
          })}
        </div>
        {selected ? <p className="hint provider-description">{selected.description}</p> : null}
      </div>

      {selected && !selected.configured ? (
        <div className="alert alert-warn alert-compact">
          <AlertTriangle size={15} aria-hidden />
          <span>
            {selected.label} needs {selected.missing.join(' and ') || 'setup'}. Add it on the Settings page, or set the server
            environment variable and refresh. You can still choose it now and configure it later.
          </span>
          <a href="/settings" target="_blank" rel="noreferrer" className="btn btn-secondary btn-sm">
            Open Settings
          </a>
        </div>
      ) : null}

      {config.provider === 'demo' ? (
        <div className="alert alert-info alert-compact">
          <Cpu size={15} aria-hidden />
          <span>
            The demo writer is an offline story engine, not an AI model. It exercises every screen and the full pipeline at
            $0 and writes shorter chapters (about 600–1,000 words). Switch providers any time for full-length AI prose.
          </span>
        </div>
      ) : (
        <>
          <div className="field">
            <label className="label" htmlFor="model-base-url">
              Base URL {config.provider === 'custom' ? '(required)' : '(optional override)'}
            </label>
            <input
              id="model-base-url"
              className="input"
              value={config.baseUrl || ''}
              onChange={(event) => update({ baseUrl: event.target.value })}
              placeholder={selected?.defaultBaseUrl || 'https://your-endpoint.example/v1'}
              disabled={disabled}
              spellCheck={false}
              autoComplete="off"
            />
            <p className="hint">
              {config.provider === 'custom'
                ? 'Any OpenAI-compatible /chat/completions endpoint: OpenRouter, LiteLLM, vLLM, LM Studio, ModelArk, and others. Leave blank to use the base URL saved in Settings (or CUSTOM_LLM_BASE_URL on the server).'
                : 'Leave this as shown unless you use a proxy or gateway. API keys are configured on the Settings page or in server environment variables.'}
            </p>
          </div>

          <div className="model-grid">
            <div className="field">
              <label className="label" htmlFor="model-blueprint">Blueprint model</label>
              <input
                id="model-blueprint"
                className="input"
                value={config.blueprintModel}
                onChange={(event) => update({ blueprintModel: event.target.value })}
                disabled={disabled}
                spellCheck={false}
                autoComplete="off"
              />
              <p className="hint">Stage 1 · planning</p>
            </div>
            <div className="field">
              <label className="label" htmlFor="model-writing">Prose writing model</label>
              <input
                id="model-writing"
                className="input"
                value={config.writingModel}
                onChange={(event) => update({ writingModel: event.target.value })}
                disabled={disabled}
                spellCheck={false}
                autoComplete="off"
              />
              <p className="hint">Stage 2 · chapter prose</p>
            </div>
            <div className="field">
              <label className="label" htmlFor="model-audit">Continuity audit model</label>
              <input
                id="model-audit"
                className="input"
                value={config.auditModel}
                onChange={(event) => update({ auditModel: event.target.value })}
                disabled={disabled}
                spellCheck={false}
                autoComplete="off"
              />
              <p className="hint">Stage 3 · continuity checks</p>
            </div>
            <div className="field">
              <label className="label" htmlFor="model-memory">Memory archivist model</label>
              <input
                id="model-memory"
                className="input"
                value={config.memoryModel}
                onChange={(event) => update({ memoryModel: event.target.value })}
                disabled={disabled}
                spellCheck={false}
                autoComplete="off"
              />
              <p className="hint">Stage 4 · state extraction</p>
            </div>
          </div>

          <details className="advanced-details">
            <summary>
              <span>Advanced generation settings</span>
              <ChevronDown size={15} aria-hidden />
            </summary>
            <div className="advanced-body">
              <div className="field">
                <label className="label" htmlFor="model-temp">
                  Writing temperature: <strong>{(config.writingTemperature ?? 0.8).toFixed(2)}</strong>
                </label>
                <input
                  id="model-temp"
                  type="range"
                  min={0.75}
                  max={0.85}
                  step={0.01}
                  value={config.writingTemperature ?? 0.8}
                  onChange={(event) => update({ writingTemperature: Number(event.target.value) })}
                  disabled={disabled}
                  className="range"
                />
                <p className="hint">
                  Stage 2 stays in its recommended 0.75–0.85 range. Blueprint uses 0.30; audit, rewrite, and memory use 0.20–0.30.
                </p>
              </div>
              <div className="field-row">
                <div className="field">
                  <label className="label" htmlFor="model-context-window">Context window</label>
                  <div className="model-detect-row">
                    <input
                      id="model-context-window"
                      className="input"
                      type="number"
                      min={MIN_OUTPUT_TOKENS}
                      max={MAX_CONTEXT_WINDOW}
                      step={1000}
                      value={contextWindow}
                      onChange={(event) => update({ contextWindow: Number(event.target.value) || DEFAULT_CONTEXT_WINDOW })}
                      onBlur={() => {
                        const clamped = Math.min(MAX_CONTEXT_WINDOW, Math.max(MIN_OUTPUT_TOKENS, Math.round(contextWindow)));
                        update({
                          contextWindow: clamped,
                          maxOutputTokens: Math.min(config.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS, clamped),
                        });
                      }}
                      disabled={disabled}
                    />
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => void detectContextWindow()}
                      disabled={disabled || detecting}
                      title="Read the context window from the provider model list"
                    >
                      <RefreshCw size={14} aria-hidden /> {detecting ? 'Detecting…' : 'Detect'}
                    </button>
                  </div>
                  <p className="hint">
                    Model context window in tokens. For a 1M-context model, set 1,000,000. Output tokens cannot exceed this.
                  </p>
                  {detectMessage ? <p className="hint">{detectMessage}</p> : null}
                </div>
                <div className="field">
                  <label className="label" htmlFor="model-max-tokens">Max output tokens</label>
                  <input
                    id="model-max-tokens"
                    className="input"
                    type="number"
                    min={MIN_OUTPUT_TOKENS}
                    max={Math.min(MAX_OUTPUT_TOKENS, contextWindow)}
                    step={500}
                    value={config.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS}
                    onChange={(event) => update({ maxOutputTokens: Number(event.target.value) || DEFAULT_MAX_OUTPUT_TOKENS })}
                    onBlur={() => {
                      const clamped = Math.min(
                        MAX_OUTPUT_TOKENS,
                        contextWindow,
                        Math.max(MIN_OUTPUT_TOKENS, Math.round(config.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS)),
                      );
                      update({ maxOutputTokens: clamped });
                    }}
                    disabled={disabled}
                  />
                  <p className="hint">
                    Upper bound for one model call. It can go up to the context window (max 1,000,000).
                  </p>
                </div>
              </div>
              <div className="field">
                <label className="label" htmlFor="model-inline">Inline edit model</label>
                <input
                  id="model-inline"
                  className="input"
                  value={config.inlineModel || ''}
                  onChange={(event) => update({ inlineModel: event.target.value })}
                  placeholder={config.writingModel}
                  disabled={disabled}
                  spellCheck={false}
                  autoComplete="off"
                />
                <p className="hint">Selection tools: Rewrite, Expand, Dialogue, Pacing, Tone.</p>
              </div>
              {selected ? <p className="hint pricing-note">{selected.pricingNote}</p> : null}
            </div>
          </details>
        </>
      )}
    </div>
  );
}
