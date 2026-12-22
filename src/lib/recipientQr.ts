export interface RecipientQrPayload {
  address: string;
  amountBch?: string;
}

const CASH_ADDRESS = /^(bitcoincash|bchtest):[qpzr][a-z0-9]{20,100}$/i;
const AMOUNT_PATTERN = /^\d{1,8}(?:\.\d{1,8})?$/;

export function parseRecipientQrPayload(rawValue: string): RecipientQrPayload | null {
  const raw = rawValue.trim();
  if (!raw) return null;

  const [withoutFragment] = raw.split('#', 2);
  const [payload, query = ''] = withoutFragment.split('?', 2);
  const normalized = payload.replace(/^bch:/i, '');
  if (!CASH_ADDRESS.test(normalized) && !/^[13mn2][1-9A-HJ-NP-Za-km-z]{25,39}$/.test(normalized)) {
    return null;
  }

  const amountParam = new URLSearchParams(query).get('amount')?.trim();
  const amountBch = amountParam && AMOUNT_PATTERN.test(amountParam) && Number(amountParam) > 0
    ? amountParam
    : undefined;
  return { address: normalized, ...(amountBch ? { amountBch } : {}) };
}
