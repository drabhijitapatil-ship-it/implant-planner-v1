/**
 * Connection state for the whole app (UI/UX plan item 4).
 *
 * `useOnline()` is true while the device has a working connection. NetInfo
 * reports `isInternetReachable === null` while it is still checking; that is
 * treated as online so the app never flashes an offline warning at start-up.
 */
import NetInfo, { NetInfoState } from '@react-native-community/netinfo';
import { useEffect, useState } from 'react';

export function isOnlineState(s: Pick<NetInfoState, 'isConnected' | 'isInternetReachable'> | null | undefined): boolean {
  if (!s) return true;
  if (s.isConnected === false) return false;
  if (s.isInternetReachable === false) return false;
  return true;
}

export function useOnline(): boolean {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const unsub = NetInfo.addEventListener((s) => setOnline(isOnlineState(s)));
    NetInfo.fetch().then((s) => setOnline(isOnlineState(s))).catch(() => {});
    return () => unsub();
  }, []);
  return online;
}

/** One-off check, for a submit handler. */
export async function isOnlineNow(): Promise<boolean> {
  try {
    return isOnlineState(await NetInfo.fetch());
  } catch {
    return true;
  }
}

/** True when an axios error never got a response from the server (no connection, timeout). */
export function isNetworkError(err: any): boolean {
  if (!err) return false;
  if (err.response) return false;
  return err.code === 'ERR_NETWORK' || err.code === 'ECONNABORTED' || /Network Error|timeout/i.test(String(err.message || ''));
}

export const OFFLINE_SUBMIT_TITLE = "You're offline";
export const OFFLINE_SUBMIT_MESSAGE =
  'Nothing was sent. Your entries are saved on this device. Submit again when you are back online.';
