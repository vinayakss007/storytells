'use client';

import { useCallback, useEffect, useState } from 'react';
import { LogIn, LogOut, UserPlus, UserRound } from 'lucide-react';
import { apiFetch, errorMessage } from '@/lib/client/api';
import type { AuthUser } from '@/lib/types';
import { Modal } from '@/components/Modal';
import { Spinner } from '@/components/Spinner';

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

/**
 * Optional local account control. Anonymous use still works as "Guest", but
 * signing in records the creator on every project and background task.
 */
export function AccountMenu({ onChange }: { onChange?: (user: AuthUser | null) => void }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const applyUser = useCallback(
    (next: AuthUser | null) => {
      setUser(next);
      onChange?.(next);
      window.dispatchEvent(new CustomEvent('storyloom:auth-changed', { detail: next }));
    },
    [onChange],
  );

  useEffect(() => {
    let cancelled = false;
    apiFetch<{ user: AuthUser | null }>('/api/auth/me')
      .then((data) => {
        if (!cancelled) setUser(data.user);
      })
      .catch(() => {
        if (!cancelled) setUser(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const openModal = (nextMode: 'login' | 'register') => {
    setMode(nextMode);
    setError(null);
    setOpen(true);
  };

  const submit = async () => {
    if (busy) return;
    setError(null);
    if (!username.trim() || !password) {
      setError('Enter your username and password.');
      return;
    }
    if (mode === 'register' && password.length < 6) {
      setError('Choose a password with at least 6 characters.');
      return;
    }
    setBusy(true);
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const payload =
        mode === 'login'
          ? { username: username.trim(), password }
          : { username: username.trim(), password, displayName: displayName.trim() || username.trim() };
      const data = await apiFetch<{ user: AuthUser }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      applyUser(data.user);
      setOpen(false);
      setPassword('');
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const logout = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Clear the local state even if the session was already gone.
    } finally {
      applyUser(null);
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <span className="account-loading" aria-label="Checking account">
        <Spinner size={14} />
      </span>
    );
  }

  if (user) {
    return (
      <div className="account-menu">
        <span className="account-chip" title={`Signed in as ${user.displayName} (@${user.username})`}>
          <span className="account-avatar" aria-hidden>{initials(user.displayName)}</span>
          <span className="account-name">{user.displayName}</span>
        </span>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => void logout()}
          disabled={busy}
          title="Sign out"
          aria-label="Sign out"
        >
          {busy ? <Spinner size={13} /> : <LogOut size={14} aria-hidden />}
        </button>
      </div>
    );
  }

  return (
    <>
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => openModal('login')}>
        <UserRound size={15} aria-hidden /> Sign in
      </button>
      <Modal
        open={open}
        onClose={() => (!busy ? setOpen(false) : undefined)}
        title={mode === 'login' ? 'Sign in to Storyloom' : 'Create your account'}
        subtitle="Your name is recorded on projects and background tasks you start."
        size="sm"
        busy={busy}
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </button>
            <button type="submit" form="storyloom-auth-form" className="btn btn-primary" disabled={busy}>
              {busy ? (
                <Spinner size={14} />
              ) : mode === 'login' ? (
                <LogIn size={15} aria-hidden />
              ) : (
                <UserPlus size={15} aria-hidden />
              )}
              {mode === 'login' ? 'Sign in' : 'Create account'}
            </button>
          </>
        }
      >
        <div className="auth-tabs" role="tablist" aria-label="Account action">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'login'}
            className={`auth-tab${mode === 'login' ? ' active' : ''}`}
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            disabled={busy}
          >
            Sign in
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'register'}
            className={`auth-tab${mode === 'register' ? ' active' : ''}`}
            onClick={() => {
              setMode('register');
              setError(null);
            }}
            disabled={busy}
          >
            Create account
          </button>
        </div>
        <form
          id="storyloom-auth-form"
          className="auth-form"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          {error ? (
            <div className="alert alert-error" role="alert">
              <span>{error}</span>
            </div>
          ) : null}
          <div className="field">
            <label className="label" htmlFor="storyloom-auth-username">
              Username
            </label>
            <input
              id="storyloom-auth-username"
              className="input"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              autoComplete="username"
              placeholder="e.g. amina"
              maxLength={32}
              disabled={busy}
              autoFocus
            />
          </div>
          {mode === 'register' ? (
            <div className="field">
              <label className="label" htmlFor="storyloom-auth-display">
                Display name <span className="label-optional">shown on tasks</span>
              </label>
              <input
                id="storyloom-auth-display"
                className="input"
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                autoComplete="name"
                placeholder="e.g. Amina Yusuf"
                maxLength={60}
                disabled={busy}
              />
            </div>
          ) : null}
          <div className="field">
            <label className="label" htmlFor="storyloom-auth-password">
              Password
            </label>
            <input
              id="storyloom-auth-password"
              className="input"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              placeholder={mode === 'login' ? 'Your password' : 'At least 6 characters'}
              disabled={busy}
            />
          </div>
          <p className="auth-note">
            Accounts are stored locally in this Storyloom database. You can keep working as a guest; guest projects and
            tasks are labelled “Guest”.
          </p>
        </form>
      </Modal>
    </>
  );
}
