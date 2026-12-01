import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '../config/firebase';
import { assertActiveDeviceSession } from '../services/sessionGuard';
import { useAuth } from './AuthContext';
import {
  DEFAULT_LANGUAGE,
  SupportedLanguage,
  TranslationKey,
  getLocaleForLanguage,
  normalizeLanguage,
  translate,
  tx as txHelper,
} from '../i18n/translations';

const GUEST_LANGUAGE_STORAGE_KEY = 'lt7_lang_guest';

export function getUserLanguageStorageKey(uid?: string | null): string {
  return uid ? `lt7_lang_${uid}` : GUEST_LANGUAGE_STORAGE_KEY;
}

function readStoredLanguage(key: string): SupportedLanguage | null {
  if (typeof window === 'undefined') return null;
  try {
    const val = window.localStorage.getItem(key);
    if (val === 'pt' || val === 'en') {
      return val;
    }
    return null;
  } catch {
    return null;
  }
}

function writeStoredLanguage(key: string, language: SupportedLanguage): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, language);
  } catch {
    // Ignore storage quota / iframe privacy restrictions
  }
}

interface LanguageContextValue {
  language: SupportedLanguage;
  locale: string;
  savingLanguage: boolean;
  setLanguage: (nextLanguage: SupportedLanguage) => Promise<void>;
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
  tx: (ptText: string, enText: string, vars?: Record<string, string | number>) => string;
}

const LanguageContext = createContext<LanguageContextValue | undefined>(undefined);

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const { firebaseUser, profile } = useAuth();
  const activeUid = profile?.uid ?? firebaseUser?.uid ?? null;

  const [language, setLanguageState] = useState<SupportedLanguage>(() => {
    const guestStored = readStoredLanguage(GUEST_LANGUAGE_STORAGE_KEY);
    return guestStored ?? DEFAULT_LANGUAGE;
  });
  const [savingLanguage, setSavingLanguage] = useState(false);

  // Sync per-user saved language preference (strict Portuguese default when none saved)
  useEffect(() => {
    if (!activeUid) {
      const guestStored = readStoredLanguage(GUEST_LANGUAGE_STORAGE_KEY);
      setLanguageState(guestStored ?? DEFAULT_LANGUAGE);
      return;
    }

    if (profile?.preferredLanguage === 'pt' || profile?.preferredLanguage === 'en') {
      setLanguageState(profile.preferredLanguage);
      writeStoredLanguage(getUserLanguageStorageKey(activeUid), profile.preferredLanguage);
      return;
    }

    const userStored = readStoredLanguage(getUserLanguageStorageKey(activeUid));
    setLanguageState(userStored ?? DEFAULT_LANGUAGE);
  }, [activeUid, profile?.preferredLanguage]);

  // Keep <html lang="..."> aligned with active language
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = language === 'en' ? 'en' : 'pt-PT';
    }
  }, [language]);

  const setLanguage = useCallback(
    async (nextRaw: SupportedLanguage) => {
      const next = normalizeLanguage(nextRaw);
      setLanguageState(next);

      if (activeUid) {
        writeStoredLanguage(getUserLanguageStorageKey(activeUid), next);
      } else {
        writeStoredLanguage(GUEST_LANGUAGE_STORAGE_KEY, next);
      }

      if (activeUid && profile) {
        setSavingLanguage(true);
        try {
          await assertActiveDeviceSession(activeUid);
          await updateDoc(doc(db, 'users', activeUid), {
            preferredLanguage: next,
            updatedAt: serverTimestamp(),
          });
        } catch {
          // Keeps local per-user preference if offline, while session guard notifies if replaced
        } finally {
          setSavingLanguage(false);
        }
      }
    },
    [activeUid, profile]
  );

  const t = useCallback(
    (key: TranslationKey, vars?: Record<string, string | number>) => translate(language, key, vars),
    [language]
  );

  const tx = useCallback(
    (ptText: string, enText: string, vars?: Record<string, string | number>) =>
      txHelper(language, ptText, enText, vars),
    [language]
  );

  const value = useMemo<LanguageContextValue>(
    () => ({
      language,
      locale: getLocaleForLanguage(language),
      savingLanguage,
      setLanguage,
      t,
      tx,
    }),
    [language, savingLanguage, setLanguage, t, tx]
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return ctx;
}
