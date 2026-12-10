import React, { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ThemeProvider } from './context/ThemeContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { HazardProvider } from './context/HazardContext';
import { AuthPage } from './components/AuthPage';
import { ForgotPasswordPage } from './components/ForgotPasswordPage';
import { ResetPasswordPage } from './components/ResetPasswordPage';
import { App } from './App';
import './styles/index.css';

function normalizePath(pathname) {
  return pathname.replace(/\/+$/, '') || '/';
}

function AppEntry() {
  const { user, loading, sessionError } = useAuth();
  const [pathname, setPathname] = useState(() => normalizePath(window.location.pathname));

  useEffect(() => {
    const onPopState = () => setPathname(normalizePath(window.location.pathname));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((targetPath) => {
    const nextPath = normalizePath(targetPath);
    if (window.location.pathname !== nextPath || window.location.hash) {
      window.history.pushState(null, '', nextPath);
    }
    setPathname(nextPath);
  }, []);

  // Check password-reset paths before auth checks so email links work even
  // while signed in or restoring an existing session.
  if (pathname === '/forgot-password') {
    return <ForgotPasswordPage onBackToLogin={() => navigate('/')} />;
  }
  if (pathname === '/reset-password') {
    return (
      <ResetPasswordPage
        onBackToLogin={() => navigate('/')}
        onRequestNewLink={() => navigate('/forgot-password')}
      />
    );
  }

  if (loading) {
    return <div className="min-h-screen bg-slate-950 text-slate-300 flex items-center justify-center">Restoring your secure session...</div>;
  }
  if (!user) {
    return (
      <AuthPage
        sessionError={sessionError}
        onForgotPassword={() => navigate('/forgot-password')}
      />
    );
  }
  return (
    <HazardProvider>
      <App />
    </HazardProvider>
  );
}

const container = document.getElementById('root');
if (container) {
  const root = createRoot(container);
  root.render(
    <React.StrictMode>
      <AuthProvider>
        <ThemeProvider>
          <AppEntry />
        </ThemeProvider>
      </AuthProvider>
    </React.StrictMode>
  );
}
