'use client';

import { useEffect, useState } from 'react';
import type { AuthSession } from '@handmade/shared-types';
import { getAdminSession } from './admin-session';

export function useStaffSession(allowArtisan = false) {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const saved = getAdminSession();
    if (saved && (saved.user.role === 'admin' || allowArtisan && saved.user.role === 'artisan')) setSession(saved);
    setReady(true);
  }, [allowArtisan]);
  return [session, setSession, ready] as const;
}
