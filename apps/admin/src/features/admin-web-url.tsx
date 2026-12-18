'use client';

import { createContext, useContext } from 'react';

export const AdminWebUrlContext = createContext('http://localhost:3000');

export function useAdminWebUrl() {
  return useContext(AdminWebUrlContext);
}

export function resolveAdminImageUrl(imageUrl: string, webUrl: string): string | undefined {
  try { return new URL(imageUrl, `${webUrl.replace(/\/$/, '')}/`).toString(); }
  catch { return undefined; }
}
