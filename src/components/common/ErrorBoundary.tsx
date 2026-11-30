import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { SupportedLanguage, translate } from '../../i18n/translations';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

function getCurrentDocumentLanguage(): SupportedLanguage {
  if (typeof document !== 'undefined' && document.documentElement.lang.startsWith('en')) {
    return 'en';
  }
  return 'pt';
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const lang = getCurrentDocumentLanguage();
    let readable = error.message;
    try {
      const parsed = JSON.parse(error.message) as {
        error?: string;
        operationType?: string;
        path?: string;
      };
      if (parsed.error) {
        const opFallback = lang === 'en' ? 'operation' : 'operação';
        const pathFallback = lang === 'en' ? 'database' : 'base de dados';
        const preposition = lang === 'en' ? 'in' : 'em';
        readable = `${parsed.error} (${parsed.operationType ?? opFallback} ${preposition} ${parsed.path ?? pathFallback})`;
      }
    } catch {
      // keep raw message
    }
    return { hasError: true, message: readable };
  }

  render(): React.ReactNode {
    if (this.state.hasError) {
      const lang = getCurrentDocumentLanguage();
      return (
        <div className="flex min-h-dvh items-center justify-center bg-slate-50 px-safe py-6 pt-safe pb-safe sm:p-6">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xs sm:p-7">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <h1 className="mt-4 text-lg font-bold text-slate-900">
              {translate(lang, 'error.boundary.title')}
            </h1>
            <p className="mt-2 text-sm text-slate-600">
              {this.state.message || translate(lang, 'error.boundary.subtitle')}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-6 inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800"
            >
              <RotateCcw className="h-4 w-4" />
              {translate(lang, 'error.boundary.reload')}
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
