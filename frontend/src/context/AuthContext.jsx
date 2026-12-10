import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../utils/api';

const AuthContext = createContext(null);
const SESSION_KEY = 'naviguard_session';

function readSession() {
  try {
    const value = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
    const profile = value?.user?.id ? { user: value.user } : null;
    if (value?.token) {
      try {
        if (profile) localStorage.setItem(SESSION_KEY, JSON.stringify(profile));
        else localStorage.removeItem(SESSION_KEY);
      } catch (error) {
        console.warn('Could not remove the saved NaviGuard session token:', error);
      }
    }
    return profile;
  } catch (error) {
    console.warn('Could not read the saved NaviGuard session:', error);
  }
  return null;
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(readSession);
  const [loading, setLoading] = useState(true);
  const [sessionError, setSessionError] = useState('');

  const clearSession = useCallback(() => {
    setSession(null);
    setLoading(false);
    setSessionError('');
    try {
      localStorage.removeItem(SESSION_KEY);
    } catch (error) {
      console.warn('Could not clear the saved NaviGuard session:', error);
    }
  }, []);

  const saveSession = useCallback((value) => {
    const profile = { user: value.user };
    setSession(profile);
    setSessionError('');
    setLoading(false);
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify(profile));
    } catch (error) {
      console.warn('Could not save the NaviGuard session locally:', error);
    }
  }, []);

  useEffect(() => {
    let isCurrent = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    apiFetch('/api/auth/me', { signal: controller.signal })
      .then(async (response) => {
        let payload = {};
        try {
          payload = await response.json();
        } catch (error) {
          if (response.ok) throw error;
        }
        if (!response.ok) {
          const error = new Error(payload.error || 'Your session is no longer valid.');
          error.status = response.status;
          throw error;
        }
        if (isCurrent) saveSession({ user: payload.data.user });
      })
      .catch((error) => {
        if (!isCurrent) return;
        if (error.status === 401) {
          clearSession();
          return;
        }
        const message = error.name === 'AbortError'
          ? 'Session verification timed out. Check your connection and try again.'
          : 'Could not verify your saved session. Check your connection and try again.';
        console.warn(message, error);
        setSessionError(message);
        setLoading(false);
      });
    return () => {
      isCurrent = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [clearSession, saveSession]);

  useEffect(() => {
    const onUnauthorized = () => clearSession();
    window.addEventListener('naviguard:unauthorized', onUnauthorized);
    return () => window.removeEventListener('naviguard:unauthorized', onUnauthorized);
  }, [clearSession]);

  const authenticate = useCallback(async (mode, credentials) => {
    const endpoint = mode === 'signup' ? '/api/auth/register' : '/api/auth/login';
    const response = await apiFetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(credentials)
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'Could not authenticate.');
    saveSession(payload.data);
    return payload.data.user;
  }, [saveSession]);

  const logout = useCallback(async () => {
    const response = await apiFetch('/api/auth/logout', { method: 'POST' });
    if (!response.ok) throw new Error('Could not end your session. Please try again.');
    clearSession();
  }, [clearSession]);

  const value = useMemo(() => ({
    user: session?.user || null,
    loading,
    sessionError,
    login: (credentials) => authenticate('login', credentials),
    signup: (credentials) => authenticate('signup', credentials),
    logout,
    clearSession
  }), [session, loading, sessionError, authenticate, logout, clearSession]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
}
