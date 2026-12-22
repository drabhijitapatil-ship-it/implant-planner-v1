/**
 * UI/UX plan item 4 — connection state and save-status helpers.
 * Exec: cd frontend && node -e "require('sucrase/register'); require('./tests/connectivity.test.ts')"
 */
import { savedAgo } from '../utils/savedAgo';

// connectivity.ts imports NetInfo (native); stub it for this pure test.
const Module = require('module');
const orig = Module._load;
Module._load = function (req: string, ...rest: any[]) {
  if (req === '@react-native-community/netinfo') return { __esModule: true, default: { addEventListener: () => () => {}, fetch: async () => ({ isConnected: true, isInternetReachable: true }) } };
  if (req === 'react') return { useEffect: () => {}, useState: (v: any) => [v, () => {}] };
  return orig.call(this, req, ...rest);
};
const { isOnlineState, isNetworkError, isOnlineNow } = require('../utils/connectivity');

let pass = 0, fail = 0;
const eq = (a: any, b: any, label: string) => {
  const ok = JSON.stringify(a) === JSON.stringify(b);
  if (ok) { pass++; console.log('  ✓', label); }
  else { fail++; console.log('  ✗', label, '\n      got:', JSON.stringify(a), '\n      exp:', JSON.stringify(b)); }
};

(async () => {
  console.log('connectivity');
  eq(isOnlineState({ isConnected: true, isInternetReachable: true }), true, 'connected and reachable = online');
  eq(isOnlineState({ isConnected: false, isInternetReachable: false }), false, 'airplane mode = offline');
  eq(isOnlineState({ isConnected: true, isInternetReachable: false }), false, 'Wi-Fi without internet = offline');
  eq(isOnlineState({ isConnected: true, isInternetReachable: null }), true, 'still checking = online (no false alarm)');
  eq(isOnlineState(null), true, 'unknown = online');
  eq(isNetworkError({ message: 'Network Error', code: 'ERR_NETWORK' }), true, 'axios network error detected');
  eq(isNetworkError({ code: 'ECONNABORTED', message: 'timeout of 30000ms exceeded' }), true, 'timeout detected');
  eq(isNetworkError({ response: { status: 400, data: { detail: 'Missing torque' } } }), false, 'server validation error is not a network error');
  eq(isNetworkError({ response: { status: 500 } }), false, 'server error is not a network error');
  eq(isNetworkError(null), false, 'no error');
  eq(await isOnlineNow(), true, 'isOnlineNow reads NetInfo');

  const now = 1_000_000_000;
  eq(savedAgo(null, now), 'Not saved yet', 'never saved');
  eq(savedAgo(now - 3000, now), 'Saved on this device just now', 'just now');
  eq(savedAgo(now - 42000, now), 'Saved on this device 42 s ago', 'seconds');
  eq(savedAgo(now - 5 * 60000, now), 'Saved on this device 5 min ago', 'minutes');
  eq(savedAgo(now - 3 * 3600000, now), 'Saved on this device 3 h ago', 'hours');
  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) process.exitCode = 1;
})();
