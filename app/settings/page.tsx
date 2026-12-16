'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Plus,
  Save,
  Server,
  Settings,
  Sparkles,
  Trash2,
  type LucideIcon,
} from 'lucide-react';
import { apiFetch, errorMessage } from '@/lib/client/api';
import type {
  SettingsModelDefaults,
  SettingsPayload,
  SettingsProviderId,
  SettingsProviderView,
} from '@/lib/client/types';
import { cn } from '@/lib/utils';
import { PageLoader, Spinner } from '@/components/Spinner';
import { Toaster, useToasts } from '@/components/Toaster';

const TABS: Array<{ id: SettingsProviderId; label: string; icon: LucideIcon }> = [
  { id: 'custom', label: 'OpenAI-compatible', icon: Sparkles },
  { id: 'openai', label: 'OpenAI', icon: KeyRound },
  { id: 'anthropic', label: 'Anthropic', icon: KeyRound },
  { id: 'ollama', label: 'Ollama', icon: Server },
];

const MODEL_FIELDS: Array<{ key: keyof SettingsModelDefaults; label: string; hint: string; placeholder: string }> = [
  { key: 'blueprintModel', label: 'Blueprint model', hint: 'Stage 1 · planning', placeholder: 'your-model-name' },
  { key: 'writingModel', label: 'Prose writing model', hint: 'Stage 2 · chapter prose', placeholder: 'your-model-name' },
  { key: 'auditModel', label: 'Continuity audit model', hint: 'Stage 3 · continuity checks', placeholder: 'your-model-name' },
  { key: 'memoryModel', label: 'Memory archivist model', hint: 'Stage 4 · state extraction', placeholder: 'your-model-name' },
  { key: 'inlineModel', label: 'Inline edit model', hint: 'Selection tools · rewrite, expand, tone', placeholder: 'your-model-name' },
];

function keyStatusLabel(p: SettingsProviderView): string {
  if (p.hasStoredKey) return `API key saved in Settings (${p.keyHint ?? '••••'})`;
  if (p.hasEnvKey) return `Using server environment key (${p.keyEnv})`;
  return p.keyRequired ? 'No API key saved' : 'No API key (optional)';
}

function baseUrlStatusLabel(p: SettingsProviderView): string {
  if (p.baseUrlSource === 'settings') return 'Base URL saved in Settings';
  if (p.baseUrlSource === 'env') return `Base URL from server (${p.baseUrlEnv})`;
  return p.baseUrl ? 'Default base URL' : 'No base URL yet';
}

function normalizeUrl(value: string): string {
  return value.trim().replace(/\/+$/, '');
}

function ProviderForm({
  provider,
  onSaved,
  pushToast,
}: {
  provider: SettingsProviderView;
  onSaved: (next: SettingsPayload) => void;
  pushToast: (message: string, tone?: 'success' | 'error' | 'info' | 'warn') => void;
}) {
  const isCustom = provider.id === 'custom';
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [baseUrl, setBaseUrl] = useState(provider.baseUrl);
  const [models, setModels] = useState<SettingsModelDefaults>({ ...provider.models });
  const [saving, setSaving] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Keep the form in sync when an earlier save changes the effective base URL or models.
  useEffect(() => {
    setBaseUrl(provider.baseUrl);
    setModels({ ...provider.models });
  }, [provider]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving || clearing) return;
    setError(null);

    const trimmedKey = apiKey.trim();
    if (trimmedKey && /\s/.test(trimmedKey)) {
      setError('API key must not contain spaces or line breaks.');
      return;
    }

    const trimmedBase = normalizeUrl(baseUrl);
    if (isCustom) {
      if (!trimmedBase) {
        setError('Base URL is required for an OpenAI-compatible endpoint.');
        return;
      }
      try {
        const parsed = new URL(trimmedBase);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('bad protocol');
      } catch {
        setError('Base URL must be a valid http:// or https:// address.');
        return;
      }
    }
    if (trimmedBase) {
      try {
        const parsed = new URL(trimmedBase);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('bad protocol');
      } catch {
        setError('Base URL must be a valid http:// or https:// address.');
        return;
      }
    }

    let modelsPayload: SettingsModelDefaults | undefined;
    if (isCustom) {
      const cleaned = {} as SettingsModelDefaults;
      for (const field of MODEL_FIELDS) {
        const value = models[field.key].trim();
        if (!value) {
          setError(`${field.label} is required.`);
          return;
        }
        cleaned[field.key] = value;
      }
      modelsPayload = cleaned;
    }

    // Built-in providers only send a base URL when it changed, so an unchanged default or
    // environment value is not turned into a stored override.
    const baseUrlPayload = isCustom
      ? trimmedBase
      : trimmedBase !== normalizeUrl(provider.baseUrl)
        ? trimmedBase
        : undefined;

    setSaving(true);
    try {
      const data = await apiFetch<{ ok: boolean; settings: SettingsPayload }>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          provider: provider.id,
          ...(trimmedKey ? { apiKey: trimmedKey } : {}),
          ...(baseUrlPayload !== undefined ? { baseUrl: baseUrlPayload } : {}),
          ...(modelsPayload ? { models: modelsPayload } : {}),
        }),
      });
      onSaved(data.settings);
      setApiKey('');
      setShowKey(false);
      pushToast(`${provider.label} settings saved.`, 'success');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const removeSavedKey = async () => {
    if (clearing || saving) return;
    setClearing(true);
    setError(null);
    try {
      const data = await apiFetch<{ ok: boolean; settings: SettingsPayload }>(
        `/api/settings?provider=${provider.id}`,
        { method: 'DELETE' },
      );
      onSaved(data.settings);
      setApiKey('');
      pushToast(
        provider.hasEnvKey
          ? 'Saved key removed. The server environment key is still active.'
          : 'Saved API key removed.',
        'success',
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setClearing(false);
    }
  };

  return (
    <form className="settings-card" onSubmit={submit} noValidate>
      <div className="settings-card-head">
        <div>
          <div className="eyebrow">{isCustom ? 'OpenAI-compatible endpoint' : provider.label}</div>
          <h2 className="serif">{provider.label}</h2>
          <p className="settings-desc">{provider.description}</p>
        </div>
        <span className={cn('settings-pill', provider.configured ? 'ok' : 'warn')}>
          {provider.configured ? <CheckCircle2 size={14} aria-hidden /> : <AlertTriangle size={14} aria-hidden />}
          {provider.configured ? 'Connected' : 'Needs setup'}
        </span>
      </div>

      <div className="settings-status">
        <span>
          <KeyRound size={14} aria-hidden /> {keyStatusLabel(provider)}
        </span>
        <span>
          <Server size={14} aria-hidden /> {baseUrlStatusLabel(provider)}
        </span>
      </div>

      {isCustom ? (
        <div className="alert alert-info alert-compact">
          <Sparkles size={15} aria-hidden />
          <span>
            Works with any server that offers <code>POST /chat/completions</code>: OpenRouter, LiteLLM, vLLM, LM Studio,
            ModelArk, and others. Storyloom calls <code>{normalizeUrl(baseUrl) || 'https://your-endpoint.example/v1'}/chat/completions</code>{' '}
            and sends your key as a Bearer token when one is set.
          </span>
        </div>
      ) : null}

      {error ? (
        <div className="alert alert-error" role="alert">
          <AlertTriangle size={15} aria-hidden />
          <span>{error}</span>
        </div>
      ) : null}

      <div className="field">
        <label className="label" htmlFor={`settings-key-${provider.id}`}>
          API key {provider.keyRequired ? '' : '(optional)'}
        </label>
        <div className="settings-key-row">
          <input
            id={`settings-key-${provider.id}`}
            className="input"
            type={showKey ? 'text' : 'password'}
            value={apiKey}
            onChange={(event) => setApiKey(event.target.value)}
            placeholder={
              provider.hasStoredKey
                ? `Saved key ${provider.keyHint ?? ''} — type a new key to replace it`
                : provider.hasEnvKey
                  ? 'Using server environment key — type a new key to replace it'
                  : isCustom
                    ? 'sk-... (leave blank for local endpoints without auth)'
                    : 'Paste your API key'
            }
            autoComplete="off"
            spellCheck={false}
            disabled={saving || clearing}
          />
          <button
            type="button"
            className="btn btn-secondary btn-sm settings-reveal"
            onClick={() => setShowKey((value) => !value)}
            aria-label={showKey ? 'Hide API key' : 'Show API key'}
            title={showKey ? 'Hide API key' : 'Show API key'}
            disabled={!apiKey}
          >
            {showKey ? <EyeOff size={15} aria-hidden /> : <Eye size={15} aria-hidden />}
          </button>
        </div>
        <p className="hint">
          {provider.hasStoredKey
            ? 'A key is already saved. Leave this field blank to keep it, or type a new key to replace it. The saved key is never shown again.'
            : provider.hasEnvKey
              ? `A server environment key (${provider.keyEnv}) is active. Save a key here to use it instead.`
              : `Stored on the server and never shown in the browser. You can also set ${provider.keyEnv} in .env.local.`}
        </p>
      </div>

      <div className="field">
        <label className="label" htmlFor={`settings-base-${provider.id}`}>
          Base URL {provider.baseUrlRequired ? '(required)' : '(optional override)'}
        </label>
        <input
          id={`settings-base-${provider.id}`}
          className="input"
          value={baseUrl}
          onChange={(event) => setBaseUrl(event.target.value)}
          placeholder={isCustom ? 'https://openrouter.ai/api/v1' : provider.models.blueprintModel ? undefined : 'https://...'}
          spellCheck={false}
          autoComplete="off"
          disabled={saving || clearing}
        />
        <p className="hint">
          {isCustom
            ? 'Use the part before /chat/completions. Example: https://openrouter.ai/api/v1'
            : `Leave the default unless you use a proxy or gateway. Falls back to ${provider.baseUrlEnv} on the server when blank.`}
        </p>
      </div>

      {isCustom ? (
        <fieldset className="settings-models">
          <legend className="label">Default models</legend>
          <p className="hint settings-models-hint">
            These fill in the wizard when you pick this provider. Each project can still change its own model names.
          </p>
          <div className="settings-model-grid">
            {MODEL_FIELDS.map((field) => (
              <div className="field" key={field.key}>
                <label className="label" htmlFor={`settings-model-${field.key}`}>
                  {field.label}
                </label>
                <input
                  id={`settings-model-${field.key}`}
                  className="input"
                  value={models[field.key]}
                  onChange={(event) => setModels((prev) => ({ ...prev, [field.key]: event.target.value }))}
                  placeholder={field.placeholder}
                  spellCheck={false}
                  autoComplete="off"
                  disabled={saving || clearing}
                />
                <p className="hint">{field.hint}</p>
              </div>
            ))}
          </div>
        </fieldset>
      ) : null}

      <div className="settings-actions">
        <button type="submit" className="btn btn-primary" disabled={saving || clearing}>
          {saving ? <Spinner size={15} /> : <Save size={15} aria-hidden />}
          {saving ? 'Saving…' : 'Save settings'}
        </button>
        {provider.hasStoredKey ? (
          <button type="button" className="btn btn-ghost settings-remove" onClick={() => void removeSavedKey()} disabled={saving || clearing}>
            {clearing ? <Spinner size={14} /> : <Trash2 size={14} aria-hidden />}
            Remove saved key
          </button>
        ) : null}
        <span className="hint settings-actions-note">Changes apply to new and existing projects immediately.</span>
      </div>
    </form>
  );
}

export default function SettingsPage() {
  const { toasts, pushToast, dismiss } = useToasts();
  const [payload, setPayload] = useState<SettingsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<SettingsProviderId>('custom');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await apiFetch<{ settings: SettingsPayload }>('/api/settings');
      setPayload(data.settings);
    } catch (error) {
      setLoadError(errorMessage(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <div className="subpage">
        <PageLoader label="Opening AI settings…" />
      </div>
    );
  }

  const provider = payload?.providers[tab];

  return (
    <div className="subpage">
      <header className="subpage-nav">
        <Link href="/" className="brand" aria-label="Storyloom home">
          <span className="brand-mark">
            <Settings size={18} aria-hidden />
          </span>
          <span className="brand-word">Storyloom</span>
        </Link>
        <div className="settings-nav-actions">
          <Link href="/new" className="btn btn-secondary btn-sm">
            <Plus size={15} aria-hidden /> New novel
          </Link>
          <Link href="/" className="btn btn-ghost btn-sm">
            <ArrowLeft size={15} aria-hidden /> Back to library
          </Link>
        </div>
      </header>

      <main className="settings-shell">
        <div className="wizard-heading settings-heading">
          <div className="eyebrow">Settings</div>
          <h1 className="serif">Connect your AI providers.</h1>
          <p>
            Add API keys here instead of editing server files. Keys are stored on the server in your local Storyloom
            database. They are never sent back to the browser. Server environment variables still work as a fallback.
          </p>
        </div>

        {loadError || !payload || !provider ? (
          <div className="alert alert-error settings-load-error">
            <AlertTriangle size={15} aria-hidden />
            <span>{loadError || 'Could not load AI settings.'}</span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>
              Try again
            </button>
          </div>
        ) : (
          <>
            <div className="settings-tabs" role="tablist" aria-label="AI providers">
              {TABS.map((item) => {
                const Icon = item.icon;
                const info = payload.providers[item.id];
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    id={`settings-tab-${item.id}`}
                    aria-selected={active}
                    aria-controls={`settings-panel-${item.id}`}
                    className={cn('settings-tab', active && 'active')}
                    onClick={() => setTab(item.id)}
                  >
                    <Icon size={15} aria-hidden />
                    <span>{item.label}</span>
                    <span
                      className={cn('settings-tab-dot', info.configured ? 'ok' : 'warn')}
                      title={info.configured ? 'Connected' : 'Needs setup'}
                    />
                  </button>
                );
              })}
            </div>

            <div role="tabpanel" id={`settings-panel-${tab}`} aria-labelledby={`settings-tab-${tab}`}>
              <ProviderForm key={tab} provider={provider} onSaved={setPayload} pushToast={pushToast} />
            </div>

            <p className="settings-footnote">
              Need keys from your provider? Create an API key in your provider dashboard, then paste it here. For a local
              endpoint without authentication, leave the key blank and set the base URL. Model output quality, speed, and
              cost depend on the model names you choose in each project.
            </p>
          </>
        )}
      </main>

      <Toaster toasts={toasts} dismiss={dismiss} />
    </div>
  );
}
