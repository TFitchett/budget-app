import { registerPush } from './api';
import { PUSH_KEY } from './config';
import type { Link } from './book';
import { bytesOf, pairKeys } from './seal';

/** `denied`: the phone's owner said no, and only the phone's own settings can change that. `unavailable`: this browser has no notifications here (Safari's page, outside the Home Screen app). */
export type PushOutcome = 'on' | 'denied' | 'unavailable' | 'failed';

export const pushAvailable = (): boolean => PUSH_KEY !== '' && 'Notification' in window && 'PushManager' in window && 'serviceWorker' in navigator;

/** Asks for permission, which must follow a tap directly, then registers this phone with the server. */
export async function turnOnPush(link: Link): Promise<PushOutcome> {
  if (!pushAvailable()) return 'unavailable';
  const answer = await Notification.requestPermission();
  if (answer === 'denied') return 'denied';
  if (answer !== 'granted') return 'failed';
  return await register(link) ? 'on' : 'failed';
}

async function register(link: Link): Promise<boolean> {
  try {
    const { pushManager } = await navigator.serviceWorker.ready;
    const subscription = await pushManager.getSubscription()
      ?? await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytesOf(PUSH_KEY) });
    await registerPush((await pairKeys(link.code)).token, link.device, subscription.toJSON());
    return true;
  } catch {
    return false;
  }
}

/** The browser can replace a phone's registration at any time, so each start of the app sends the current one. */
export async function refreshPush(link: Link) {
  if (link.notify && pushAvailable() && Notification.permission === 'granted') await register(link);
}

/** Best effort: without a connection the server keeps the registration, and drops it when the push service says it is dead. */
export async function turnOffPush(link: Link) {
  try {
    const subscription = pushAvailable() ? await (await navigator.serviceWorker.ready).pushManager.getSubscription() : null;
    await subscription?.unsubscribe();
    await registerPush((await pairKeys(link.code)).token, link.device, null);
  } catch {
    // Nothing to undo: this phone has already stopped listening, or the server will find out.
  }
}
