'use client';

import { useEffect, useState } from 'react';
import type { AuthSession } from '@handmade/shared-types';
import { getAdminSession } from './admin-session';

export function useStaffSession(allowArtisan = false, allowDelivery = false) {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const saved = getAdminSession();
    if (saved && (['admin', 'owner', 'order_staff', 'stock_staff'].includes(saved.user.role) || allowArtisan && saved.user.role === 'artisan' ||
      allowDelivery && saved.user.role === 'delivery')) setSession(saved);
    setReady(true);
  }, [allowArtisan, allowDelivery]);
  return [session, setSession, ready] as const;
}
