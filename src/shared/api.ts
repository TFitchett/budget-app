import { SYNC_SERVER } from './config';

/** The app's only network calls. Each goes to `SYNC_SERVER`, and what it carries is already encrypted (see `seal.ts`). */

/** The server answered and refused. A phone with no connection rejects with the browser's own error instead. */
export class ServerRefused extends Error {
  constructor(readonly status: number) {
    super(`The server answered ${status}`);
    this.name = 'ServerRefused';
  }
}

async function post<T>(path: '/pair' | '/sync' | '/subscribe', token: string, body: object): Promise<T> {
  const response = await fetch(SYNC_SERVER + path, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new ServerRefused(response.status);
  return await response.json() as T;
}

export interface SealedRecord { id: string; seq: number; blob: string }
export const claimServer = (token: string) => post<{ ok: true }>('/pair', token, {});
export const exchange = (token: string, body: { device: string; since: number; puts: { id: string; rev: string; blob: string; notice?: string }[] }) =>
  post<{ records: SealedRecord[]; more: boolean }>('/sync', token, body);
export const registerPush = (token: string, device: string, subscription: PushSubscriptionJSON | null) =>
  post<{ ok: true }>('/subscribe', token, { device, subscription: subscription && { endpoint: subscription.endpoint, keys: subscription.keys } });
