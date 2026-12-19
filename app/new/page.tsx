'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Compass,
  Database,
  Feather,
  Ghost,
  Heart,
  Landmark,
  Layers,
  Lightbulb,
  PenLine,
  Rocket,
  Search,
  Shield,
  Sparkles,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { apiFetch, errorMessage } from '@/lib/client/api';
import type { ClientConfig } from '@/lib/client/types';
import { defaultModelConfig } from '@/lib/llm/catalog';
import { MAX_TARGET_CHAPTERS, MAX_WORDS_PER_CHAPTER } from '@/lib/llm/limits';
import type { ModelConfig, Project, ProjectOverview } from '@/lib/types';
import { cn, formatNumber } from '@/lib/utils';
import { AccountMenu } from '@/components/AccountMenu';
import { ModelSettings } from '@/components/ModelSettings';
import { PageLoader, Spinner } from '@/components/Spinner';
import { Toaster, useToasts } from '@/components/Toaster';

const GENRE_ICONS: Record<string, LucideIcon> = {
  Fantasy: Sparkles,
  'Sci-Fi': Rocket,
  Thriller: Shield,
  Romance: Heart,
  Mystery: Search,
  Horror: Ghost,
  Historical: Landmark,
  'Literary Fiction': Feather,
  'Young Adult': Compass,
  'Non-Fiction': BookOpen,
};

const GENERATION_STEPS = [
  'Reading your premise and genre',
  'Architecting the story spine and major turns',
  'Building characters, voices, and four-stage arcs',
  'Planting clues, subplots, and Chekhov’s guns',
  'Mapping chapter beats, threads, and ending hooks',
];

const DEFAULT_TONES = ['Suspenseful', 'Dark & Gritty', 'Lyrical & Atmospheric', 'Witty & Fast-Paced', 'Epic & Sweeping', 'Cozy & Warm'];
const DEFAULT_WORD_PRESETS = [2000, 3000, 3500];

function deriveTitle(text: string): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'Untitled Novel';
  const first = cleaned.split(/[.!?]/)[0]?.trim() || cleaned;
  const base = first.length > 60 ? `${first.slice(0, 57).trim()}…` : first;
  return base || 'Untitled Novel';
}

export default function NewProjectPage() {
  const router = useRouter();
  const { toasts, pushToast, dismiss } = useToasts();

  const [config, setConfig] = useState<ClientConfig | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [configLoading, setConfigLoading] = useState(true);

  const [title, setTitle] = useState('');
  const [genre, setGenre] = useState('Fantasy');
  const [subGenre, setSubGenre] = useState('Epic Fantasy');
  const [tone, setTone] = useState('Suspenseful');
  const [pov, setPov] = useState<'1st' | '3rd limited' | '3rd omniscient'>('3rd limited');
  const [tense, setTense] = useState<'past' | 'present'>('past');
  const [targetChapters, setTargetChapters] = useState(25);
  const [wordsPerChapter, setWordsPerChapter] = useState(3000);
  const [premise, setPremise] = useState('');
  const [modelConfig, setModelConfig] = useState<ModelConfig | null>(null);

  const [brainstorming, setBrainstorming] = useState(false);
  const [premiseError, setPremiseError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const [phase, setPhase] = useState<'setup' | 'generating'>('setup');
  const [genError, setGenError] = useState<string | null>(null);
  const [createdProjectId, setCreatedProjectId] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [genStep, setGenStep] = useState(0);
  const [deletingDraft, setDeletingDraft] = useState(false);
  const [quickStartMode, setQuickStartMode] = useState(false);
  const timerRef = useRef<number | null>(null);

  const loadConfig = useCallback(async () => {
    setConfigLoading(true);
    setConfigError(null);
    try {
      const data = await apiFetch<ClientConfig>('/api/config');
      setConfig(data);
      setModelConfig((current) => current ?? data.defaultConfig);
    } catch (error) {
      setConfigError(errorMessage(error));
    } finally {
      setConfigLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  // Cosmetic timers while the blueprint call is in flight.
  useEffect(() => {
    if (phase !== 'generating') {
      if (timerRef.current) window.clearInterval(timerRef.current);
      timerRef.current = null;
      return;
    }
    setElapsed(0);
    setGenStep(0);
    timerRef.current = window.setInterval(() => {
      setElapsed((value) => value + 1);
    }, 1000);
    const stepTimer = window.setInterval(() => {
      setGenStep((value) => Math.min(GENERATION_STEPS.length - 1, value + 1));
    }, 2600);
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      window.clearInterval(stepTimer);
    };
  }, [phase]);

  const subGenres = config?.subGenres?.[genre] || [];
  const tones = config?.tones?.length ? config.tones : DEFAULT_TONES;
  const lengthPresets = config?.lengthPresets || [
    { id: 'novella', label: 'Novella', chapters: 10, blurb: 'A tight, complete arc' },
    { id: 'novel', label: 'Novel', chapters: 25, blurb: 'The classic full-length form' },
    { id: 'epic', label: 'Epic', chapters: 50, blurb: 'A sprawling multi-thread saga' },
  ];
  const wordPresets = config?.wordPresets?.length ? config.wordPresets : DEFAULT_WORD_PRESETS;
  const provider = config?.providers.find((p) => p.id === modelConfig?.provider);

  const totalPlannedWords = useMemo(
    () => Math.max(0, targetChapters || 0) * Math.max(0, wordsPerChapter || 0),
    [targetChapters, wordsPerChapter],
  );

  const chooseGenre = (nextGenre: string) => {
    setGenre(nextGenre);
    const options = config?.subGenres?.[nextGenre] || [];
    setSubGenre(options[0] || '');
  };

  const chooseProviderConfig = (next: ModelConfig) => {
    setModelConfig(next);
  };

  const brainstorm = async () => {
    if (!config || !modelConfig || brainstorming) return;
    setBrainstorming(true);
    setPremiseError(null);
    try {
      const data = await apiFetch<{ premise: string }>('/api/brainstorm', {
        method: 'POST',
        body: JSON.stringify({
          genre,
          subGenre,
          tone,
          title: title.trim() || undefined,
          seedIdea: premise.trim() || undefined,
          modelConfig,
        }),
      });
      setPremise(data.premise);
      pushToast('A fresh premise is on the page. Edit it until it feels like yours.', 'success');
    } catch (error) {
      setPremiseError(errorMessage(error));
    } finally {
      setBrainstorming(false);
    }
  };

  const validate = (options: { allowEmptyTitle?: boolean } = {}): string | null => {
    const effectiveTitle = title.trim() || (options.allowEmptyTitle ? deriveTitle(premise) : '');
    if (!effectiveTitle) return 'Give your novel a working title.';
    if (effectiveTitle.length > 160) return 'Keep the title under 160 characters.';
    if (!genre) return 'Choose a genre.';
    if (!premise.trim()) return 'Write or brainstorm a premise before generating the blueprint.';
    if (premise.trim().length < 10) return 'The premise needs at least 10 characters. Add a little more detail.';
    if (!Number.isFinite(targetChapters) || targetChapters < 3 || targetChapters > MAX_TARGET_CHAPTERS) {
      return `Choose between 3 and ${MAX_TARGET_CHAPTERS} chapters.`;
    }
    if (!Number.isFinite(wordsPerChapter) || wordsPerChapter < 300 || wordsPerChapter > MAX_WORDS_PER_CHAPTER) {
      return `Words per chapter must be between 300 and ${formatNumber(MAX_WORDS_PER_CHAPTER)}.`;
    }
    if (!modelConfig) return 'AI settings are still loading. Try again in a moment.';
    if (modelConfig.provider === 'custom' && !modelConfig.baseUrl?.trim()) {
      return 'A custom OpenAI-compatible provider needs a base URL in AI settings.';
    }
    if (
      modelConfig.provider === 'demo' ||
      ['blueprintModel', 'writingModel', 'auditModel', 'memoryModel'].every(
        (key) => (modelConfig[key as keyof ModelConfig] as string | undefined)?.trim(),
      )
    ) {
      return null;
    }
    return 'Every pipeline stage needs a model name. Check AI settings.';
  };

  const runGeneration = async (options: { autoStart: boolean; autoTitle: boolean }) => {
    const problem = validate({ allowEmptyTitle: options.autoTitle });
    if (problem) {
      setFormError(problem);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const workingTitle = title.trim() || deriveTitle(premise);
    if (!title.trim() && options.autoTitle) setTitle(workingTitle);
    setFormError(null);
    setGenError(null);
    setQuickStartMode(options.autoStart);
    setPhase('generating');

    try {
      let projectId = createdProjectId;
      if (!projectId) {
        const created = await apiFetch<{ project: Project }>('/api/projects', {
          method: 'POST',
          body: JSON.stringify({
            title: workingTitle,
            genre,
            subGenre,
            tone,
            pov,
            tense,
            premise: premise.trim(),
            targetChapters,
            wordsPerChapter,
            modelConfig,
          }),
        });
        projectId = created.project.id;
        setCreatedProjectId(projectId);
      }
      if (options.autoStart) {
        // Background autopilot: the job plans the blueprint, approves it, and writes every chapter.
        await apiFetch(`/api/projects/${projectId}/auto-write`, {
          method: 'POST',
          body: JSON.stringify({ source: 'quick_start' }),
        });
        router.push(`/projects/${projectId}`);
        return;
      }
      await apiFetch(`/api/projects/${projectId}/blueprint`, { method: 'POST', body: '{}' });
      router.push(`/projects/${projectId}/blueprint`);
    } catch (error) {
      setGenError(errorMessage(error));
    }
  };

  const handleGenerate = () => void runGeneration({ autoStart: false, autoTitle: false });
  const handleQuickStart = () => void runGeneration({ autoStart: true, autoTitle: true });
  const handleQuickBlueprint = () => void runGeneration({ autoStart: false, autoTitle: true });

  const retryBlueprint = async () => {
    if (!createdProjectId) {
      void runGeneration({ autoStart: quickStartMode, autoTitle: true });
      return;
    }
    setGenError(null);
    setPhase('generating');
    try {
      if (quickStartMode) {
        await apiFetch(`/api/projects/${createdProjectId}/auto-write`, {
          method: 'POST',
          body: JSON.stringify({ source: 'quick_start' }),
        });
        router.push(`/projects/${createdProjectId}`);
        return;
      }
      const overview = await apiFetch<ProjectOverview>(`/api/projects/${createdProjectId}`);
      if (!overview.storyBible || overview.chapters.length === 0) {
        await apiFetch(`/api/projects/${createdProjectId}/blueprint`, { method: 'POST', body: '{}' });
      }
      router.push(`/projects/${createdProjectId}/blueprint`);
    } catch (error) {
      setGenError(errorMessage(error));
    }
  };

  const backToEdit = async () => {
    setDeletingDraft(true);
    if (createdProjectId) {
      try {
        await apiFetch(`/api/projects/${createdProjectId}`, { method: 'DELETE' });
      } catch {
        // If cleanup fails the draft remains in the library and can be deleted there.
      }
    }
    setCreatedProjectId(null);
    setDeletingDraft(false);
    setGenError(null);
    setPhase('setup');
  };

  if (configLoading) {
    return (
      <div className="subpage">
        <PageLoader label="Preparing your writing desk…" />
      </div>
    );
  }

  if (configError || !config || !modelConfig) {
    return (
      <div className="subpage">
        <header className="subpage-nav">
          <Link href="/" className="brand">
            <span className="brand-mark">
              <PenLine size={18} aria-hidden />
            </span>
            <span className="brand-word">Storyloom</span>
          </Link>
          <div className="nav-inline-actions">
            <AccountMenu />
            <Link href="/" className="btn btn-ghost btn-sm">
              <ArrowLeft size={15} aria-hidden /> Back to library
            </Link>
          </div>
        </header>
        <div className="wizard-error-page">
          <div className="alert alert-error">
            <span>{configError || 'Could not load AI settings.'}</span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void loadConfig()}>
              Try again
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="subpage">
      <header className="subpage-nav">
        <Link href="/" className="brand" aria-label="Storyloom home">
          <span className="brand-mark">
            <PenLine size={18} aria-hidden />
          </span>
          <span className="brand-word">Storyloom</span>
        </Link>
        <div className="nav-inline-actions">
          <AccountMenu />
          <Link href="/" className="btn btn-ghost btn-sm">
            <ArrowLeft size={15} aria-hidden /> Back to library
          </Link>
        </div>
      </header>

      <main className="wizard-shell">
        <div className="wizard-heading">
          <div className="eyebrow">New novel</div>
          <h1 className="serif">Shape the story you want to write.</h1>
          <p>
            Set the foundation. Storyloom turns it into a complete blueprint you can review, edit, and approve before
            writing begins.
          </p>
        </div>

        <ol className="stepper" aria-label="Progress">
          <li className={cn('stepper-item', phase === 'setup' && 'active', phase === 'generating' && 'done')}>
            <span className="stepper-num">{phase === 'generating' ? <Check size={14} aria-hidden /> : '1'}</span>
            <span>
              <strong>Setup</strong>
              <small>Premise, voice, length</small>
            </span>
          </li>
          <li className="stepper-line" aria-hidden />
          <li className={cn('stepper-item', phase === 'generating' && 'active')}>
            <span className="stepper-num">2</span>
            <span>
              <strong>Blueprint</strong>
              <small>Generated by Stage 1</small>
            </span>
          </li>
          <li className="stepper-line" aria-hidden />
          <li className="stepper-item">
            <span className="stepper-num">3</span>
            <span>
              <strong>Review &amp; write</strong>
              <small>Edit, approve, start</small>
            </span>
          </li>
        </ol>

        {phase === 'generating' ? (
          <div className="wizard-layout">
            <section className="wizard-card generating-card" aria-live="polite">
              {genError ? (
                <div className="generation-error">
                  <div className="generation-error-icon">
                    <Sparkles size={24} aria-hidden />
                  </div>
                  <div className="eyebrow">{quickStartMode ? 'Quick start interrupted' : 'Blueprint interrupted'}</div>
                  <h2 className="serif">
                    {quickStartMode ? 'The book could not be started.' : 'The blueprint could not be generated.'}
                  </h2>
                  <p className="generation-error-message">{genError}</p>
                  <p className="muted">
                    {createdProjectId
                      ? 'Your project setup is saved. Retry, or go back to edit the setup. Going back removes this unfinished draft.'
                      : 'Nothing has been saved yet. Check your AI settings and try again.'}
                  </p>
                  <div className="generation-error-actions">
                    <button type="button" className="btn btn-primary" onClick={() => void retryBlueprint()}>
                      <Sparkles size={16} aria-hidden /> {quickStartMode ? 'Retry quick start' : 'Retry blueprint'}
                    </button>
                    <button type="button" className="btn btn-secondary" onClick={() => void backToEdit()} disabled={deletingDraft}>
                      {deletingDraft ? <Spinner size={15} /> : <ArrowLeft size={15} aria-hidden />} Back to edit
                    </button>
                  </div>
                </div>
              ) : (
                <div className="generating-live">
                  <div className="generating-pulse" aria-hidden="true">
                    <span className="pulse-ring pulse-ring-one" />
                    <span className="pulse-ring pulse-ring-two" />
                    <span className="pulse-core">
                      <Sparkles size={26} />
                    </span>
                  </div>
                  <div className="eyebrow">
                    {quickStartMode ? 'Stage 1 → continuous writing' : 'Stage 1 · Master blueprint'}
                  </div>
                  <h2 className="serif">
                    {quickStartMode
                      ? `Starting “${title.trim() || deriveTitle(premise)}”`
                      : `Architecting “${title || 'your novel'}”`}
                  </h2>
                  <p className="generating-sub">
                    {quickStartMode
                      ? `Starting the background task: ${targetChapters} chapter beats, then all ${targetChapters} chapters written, audited, and expanded as needed.`
                      : `Building ${targetChapters} chapter beats across a full ${genre.toLowerCase()} arc. Keep this tab open.`}
                  </p>
                  <div className="gen-steps">
                    {GENERATION_STEPS.map((step, index) => (
                      <div
                        key={step}
                        className={cn('gen-step', index < genStep && 'done', index === genStep && 'active')}
                      >
                        <span className="gen-step-icon">
                          {index < genStep ? <Check size={13} aria-hidden /> : index === genStep ? <Spinner size={13} /> : index + 1}
                        </span>
                        <span>{step}</span>
                      </div>
                    ))}
                  </div>
                  <div className="generating-meta">
                    <span>
                      {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, '0')} elapsed
                    </span>
                    <span>
                      {provider?.label} · {modelConfig.blueprintModel}
                    </span>
                  </div>
                  <p className="generating-note">
                    {quickStartMode
                      ? 'The background worker plans, approves, and writes the book on its own. It keeps running when you close this tab; pause or stop it from the workspace.'
                      : 'Live models can take 30–120 seconds for a 25+ chapter blueprint. Strict schema validation runs automatically; malformed JSON is retried.'}
                  </p>
                </div>
              )}
            </section>

            <aside className="wizard-aside">
              <div className="aside-card">
                <div className="aside-card-title">
                  <Database size={16} aria-hidden /> What happens next
                </div>
                <ul className="aside-checklist">
                  {quickStartMode ? (
                    <>
                      <li>
                        <CheckCircle2 size={15} aria-hidden /> The blueprint is created and saved to your private project
                      </li>
                      <li>
                        <CheckCircle2 size={15} aria-hidden /> Auto-write starts immediately after the blueprint
                      </li>
                      <li>
                        <CheckCircle2 size={15} aria-hidden /> Review the plan and add author notes while it writes
                      </li>
                    </>
                  ) : (
                    <>
                      <li>
                        <CheckCircle2 size={15} aria-hidden /> The blueprint is saved to your private project
                      </li>
                      <li>
                        <CheckCircle2 size={15} aria-hidden /> You review and edit every part before writing
                      </li>
                      <li>
                        <CheckCircle2 size={15} aria-hidden /> Nothing is written until you approve it
                      </li>
                    </>
                  )}
                </ul>
              </div>
            </aside>
          </div>
        ) : (
          <div className="wizard-layout">
            <div className="wizard-main">
              {formError ? (
                <div className="alert alert-error" role="alert">
                  <span>{formError}</span>
                </div>
              ) : null}

              {/* One-prompt quick start */}
              <section className="wizard-card quick-start-card">
                <div className="wizard-section-head">
                  <span className="wizard-step-index">
                    <Sparkles size={14} aria-hidden />
                  </span>
                  <div>
                    <h2 className="serif">One-prompt quick start</h2>
                    <p>
                      Describe your book in one prompt. Storyloom starts a background task that plans the chapters,
                      characters, and basic story, then writes the whole book continuously. You can close this tab.
                    </p>
                  </div>
                </div>
                <div className="field">
                  <label className="label" htmlFor="quick-premise">
                    Your book in one prompt
                  </label>
                  <textarea
                    id="quick-premise"
                    className="textarea premise-textarea"
                    value={premise}
                    onChange={(event) => {
                      setPremise(event.target.value);
                      if (premiseError) setPremiseError(null);
                    }}
                    rows={4}
                    maxLength={5000}
                    placeholder="A lighthouse keeper finds a map that shows a city beneath the sea, and every night one more street rises closer to the surface."
                  />
                  <div className="premise-foot">
                    <span className="hint">
                      Uses {genre}, {targetChapters} chapters, {formatNumber(wordsPerChapter)} words each, and your AI engine
                      below. Change them below first if you like. {premise.trim().length} / 5000
                    </span>
                  </div>
                </div>
                <div className="quick-start-actions">
                  <button type="button" className="btn btn-primary btn-lg" onClick={handleQuickStart}>
                    <Sparkles size={17} aria-hidden /> Write the Whole Book
                  </button>
                  <button type="button" className="btn btn-secondary" onClick={handleQuickBlueprint}>
                    Build blueprint only
                  </button>
                </div>
                <p className="hint quick-start-hint">
                  Planning, writing, audits, and automatic retries run in the background. The task keeps working when this
                  tab is closed. Open the workspace to pause or stop it, review the plan, or add notes.
                </p>
              </section>

              {/* 01 — Story identity */}
              <section className="wizard-card">
                <div className="wizard-section-head">
                  <span className="wizard-step-index">01</span>
                  <div>
                    <h2 className="serif">Story identity</h2>
                    <p>Name the book and choose the shelf it belongs on.</p>
                  </div>
                </div>

                <div className="field">
                  <label className="label" htmlFor="novel-title">
                    Working title
                  </label>
                  <input
                    id="novel-title"
                    className="input input-title"
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                    placeholder="e.g. The Brass Token"
                    maxLength={160}
                    autoComplete="off"
                  />
                </div>

                <div className="field">
                  <span className="label">Genre</span>
                  <div className="genre-grid" role="group" aria-label="Genre">
                    {config.genres.map((item) => {
                      const Icon = GENRE_ICONS[item] || BookOpen;
                      return (
                        <button
                          key={item}
                          type="button"
                          className={cn('genre-choice', genre === item && 'selected')}
                          onClick={() => chooseGenre(item)}
                          aria-pressed={genre === item}
                        >
                          <Icon size={17} aria-hidden />
                          <span>{item}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {subGenres.length > 0 ? (
                  <div className="field">
                    <span className="label">Sub-genre</span>
                    <div className="chip-wrap" role="group" aria-label="Sub-genre">
                      {subGenres.map((item) => (
                        <button
                          key={item}
                          type="button"
                          className={cn('choice-chip', subGenre === item && 'selected')}
                          onClick={() => setSubGenre(item)}
                          aria-pressed={subGenre === item}
                        >
                          {item}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}

                <div className="field">
                  <span className="label">Tone &amp; style</span>
                  <div className="chip-wrap" role="group" aria-label="Tone">
                    {tones.map((item) => (
                      <button
                        key={item}
                        type="button"
                        className={cn('choice-chip', tone === item && 'selected')}
                        onClick={() => setTone(item)}
                        aria-pressed={tone === item}
                      >
                        {item}
                      </button>
                    ))}
                  </div>
                  <p className="hint">Tone shapes the prose style and the continuity auditor’s expectations.</p>
                </div>
              </section>

              {/* 02 — Shape & voice */}
              <section className="wizard-card">
                <div className="wizard-section-head">
                  <span className="wizard-step-index">02</span>
                  <div>
                    <h2 className="serif">Shape &amp; voice</h2>
                    <p>How the story is told, and how long it runs.</p>
                  </div>
                </div>

                <div className="field">
                  <span className="label">Point of view</span>
                  <div className="option-grid option-grid-3" role="group" aria-label="Point of view">
                    {config.povOptions.map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        className={cn('option-card', pov === option.value && 'selected')}
                        onClick={() => setPov(option.value as typeof pov)}
                        aria-pressed={pov === option.value}
                      >
                        <strong>{option.label}</strong>
                        <span>{option.hint}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="field">
                  <span className="label">Tense</span>
                  <div className="segmented" role="group" aria-label="Tense">
                    {config.tenseOptions.map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        className={cn(tense === option.value && 'active')}
                        onClick={() => setTense(option.value as typeof tense)}
                        aria-pressed={tense === option.value}
                      >
                        {option.label}
                        <em>{option.hint}</em>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="field">
                  <span className="label">Target length</span>
                  <div className="option-grid option-grid-3" role="group" aria-label="Target length">
                    {lengthPresets.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        className={cn('option-card length-card', targetChapters === preset.chapters && 'selected')}
                        onClick={() => setTargetChapters(preset.chapters)}
                        aria-pressed={targetChapters === preset.chapters}
                      >
                        <span className="length-number serif">{preset.chapters}</span>
                        <strong>{preset.label}</strong>
                        <span>{preset.blurb}</span>
                      </button>
                    ))}
                  </div>
                  <div className="custom-number-row">
                    <label className="inline-label" htmlFor="custom-chapters">
                      Or set a custom chapter count
                    </label>
                    <div className="number-input-wrap">
                      <input
                        id="custom-chapters"
                        className="input input-number"
                        type="number"
                        min={3}
                        max={MAX_TARGET_CHAPTERS}
                        value={targetChapters}
                        onChange={(event) => setTargetChapters(Number(event.target.value) || 0)}
                        onBlur={() =>
                          setTargetChapters((value) => Math.min(MAX_TARGET_CHAPTERS, Math.max(3, Math.round(value) || 3)))
                        }
                      />
                      <span>chapters</span>
                    </div>
                  </div>
                </div>

                <div className="field">
                  <span className="label">Words per chapter</span>
                  <div className="words-row">
                    <div className="segmented" role="group" aria-label="Words per chapter">
                      {wordPresets.map((value) => (
                        <button
                          key={value}
                          type="button"
                          className={cn(wordsPerChapter === value && 'active')}
                          onClick={() => setWordsPerChapter(value)}
                          aria-pressed={wordsPerChapter === value}
                        >
                          {formatNumber(value)}
                        </button>
                      ))}
                    </div>
                    <div className="number-input-wrap">
                      <input
                        className="input input-number"
                        type="number"
                        min={300}
                        max={MAX_WORDS_PER_CHAPTER}
                        step={100}
                        value={wordsPerChapter}
                        onChange={(event) => setWordsPerChapter(Number(event.target.value) || 0)}
                        onBlur={() =>
                          setWordsPerChapter((value) =>
                            Math.min(MAX_WORDS_PER_CHAPTER, Math.max(300, Math.round(value) || 300)),
                          )
                        }
                        aria-label="Custom words per chapter"
                      />
                      <span>words</span>
                    </div>
                  </div>
                  <p className="hint">
                    Default range is 2,500–3,500 words. You can set up to 20,000 words per chapter. The writing prompt enforces ±10% of this target.
                  </p>
                </div>

                <div className="wizard-total">
                  <span>Planned manuscript</span>
                  <strong>
                    {targetChapters || 0} chapters · {formatNumber(totalPlannedWords)} words
                  </strong>
                </div>
              </section>

              {/* 03 — Premise */}
              <section className="wizard-card">
                <div className="wizard-section-head">
                  <span className="wizard-step-index">03</span>
                  <div>
                    <h2 className="serif">The premise</h2>
                    <p>One strong idea is enough. The architect builds the rest.</p>
                  </div>
                </div>

                <div className="field">
                  <div className="premise-label-row">
                    <label className="label" htmlFor="premise">
                      Premise
                    </label>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm brainstorm-btn"
                      onClick={() => void brainstorm()}
                      disabled={brainstorming || !genre}
                    >
                      {brainstorming ? <Spinner size={14} /> : <Lightbulb size={15} aria-hidden />}
                      {brainstorming ? 'Brainstorming…' : 'AI Brainstorm Premise'}
                    </button>
                  </div>
                  <textarea
                    id="premise"
                    className="textarea premise-textarea"
                    value={premise}
                    onChange={(event) => {
                      setPremise(event.target.value);
                      if (premiseError) setPremiseError(null);
                    }}
                    rows={6}
                    maxLength={5000}
                    placeholder="A records clerk in a river city finds a brass token that proves the founding treaty was forged — and has until the winter assizes to expose the lie before the archive is sealed forever."
                  />
                  <div className="premise-foot">
                    <span className="hint">
                      Include a protagonist, a pressure, and a turn if you can. {premise.trim().length} / 5000
                    </span>
                    {premise.trim().length > 0 ? (
                      <button type="button" className="link-btn" onClick={() => setPremise('')}>
                        Clear
                      </button>
                    ) : null}
                  </div>
                  {premiseError ? (
                    <div className="alert alert-error alert-compact" role="alert">
                      <span>{premiseError}</span>
                    </div>
                  ) : null}
                </div>
              </section>

              {/* 04 — AI engine */}
              <section className="wizard-card">
                <div className="wizard-section-head">
                  <span className="wizard-step-index">04</span>
                  <div>
                    <h2 className="serif">AI engine</h2>
                    <p>Choose who writes and audits. Keys stay on the server.</p>
                  </div>
                </div>
                <ModelSettings config={modelConfig} onChange={chooseProviderConfig} providers={config.providers} />
              </section>

              <div className="generate-bar">
                <div className="generate-note">
                  <strong>No writing begins yet.</strong>
                  <span>You will review and edit the Story Bible, cast, and every chapter beat first.</span>
                </div>
                <button type="button" className="btn btn-primary btn-lg" onClick={() => void handleGenerate()}>
                  <Sparkles size={17} aria-hidden /> Generate Novel Blueprint <ArrowRight size={16} aria-hidden />
                </button>
              </div>
            </div>

            <aside className="wizard-aside">
              <div className="aside-card">
                <div className="aside-card-title">
                  <Layers size={16} aria-hidden /> Your blueprint includes
                </div>
                <ul className="aside-checklist">
                  <li>
                    <CheckCircle2 size={15} aria-hidden /> Story Bible: world rules, magic or tech, places, culture, themes, style
                  </li>
                  <li>
                    <CheckCircle2 size={15} aria-hidden /> 3–8 characters with desires, flaws, secrets, voices, and 4-stage arcs
                  </li>
                  <li>
                    <CheckCircle2 size={15} aria-hidden /> Full plot outline, subplots, and Chekhov’s guns
                  </li>
                  <li>
                    <CheckCircle2 size={15} aria-hidden /> {targetChapters || '—'} chapter beat sheets with 3–5 scenes and ending hooks
                  </li>
                  <li>
                    <CheckCircle2 size={15} aria-hidden /> Open plot threads with planned resolution chapters
                  </li>
                </ul>
              </div>

              <div className="aside-card aside-card-accent">
                <div className="aside-card-title">
                  <Database size={16} aria-hidden /> The memory promise
                </div>
                <p>
                  Every chapter is written with the exact Story Bible, live character states, chronological 150-word
                  summaries, open threads, and the final 600 words of the chapter before it.
                </p>
              </div>

              <div className="aside-card aside-summary-card">
                <div className="aside-summary-row">
                  <span>Length</span>
                  <strong>
                    {targetChapters || 0} chapters · ~{formatNumber(totalPlannedWords)} words
                  </strong>
                </div>
                <div className="aside-summary-row">
                  <span>Narration</span>
                  <strong>
                    {pov} · {tense} tense
                  </strong>
                </div>
                <div className="aside-summary-row">
                  <span>Engine</span>
                  <strong>{provider?.label || modelConfig.provider}</strong>
                </div>
                <div className="aside-summary-row">
                  <span>Blueprint model</span>
                  <strong className="aside-model-name">{modelConfig.blueprintModel}</strong>
                </div>
                {provider && !provider.configured ? (
                  <p className="aside-warning">This provider is not configured on the server yet.</p>
                ) : null}
              </div>
            </aside>
          </div>
        )}
      </main>

      <Toaster toasts={toasts} dismiss={dismiss} />
    </div>
  );
}
