import type { CartItemSnapshot } from '@handmade/shared-types';

const selectionKey = 'may-len.checkout-selection';

export function cartLineKey(item: CartItemSnapshot): string {
  return JSON.stringify([item.productSlug, item.variantSku, item.customOptions ?? null]);
}

export function getCheckoutSelection(): string[] {
  try {
    const value = JSON.parse(window.sessionStorage.getItem(selectionKey) ?? '[]');
    return Array.isArray(value) ? value.filter((key): key is string => typeof key === 'string') : [];
  } catch {
    return [];
  }
}

export function saveCheckoutSelection(keys: string[]): void {
  window.sessionStorage.setItem(selectionKey, JSON.stringify([...new Set(keys)]));
}

export function clearCheckoutSelection(): void {
  window.sessionStorage.removeItem(selectionKey);
}
