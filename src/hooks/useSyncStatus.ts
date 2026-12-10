import { useEffect, useState } from 'react';
import { connectivity } from '@/lib/connectivity';
import { subscribeSync, getSyncState, runSync, discardOp } from '@/lib/syncEngine';

export function useSyncStatus() {
  const [online, setOnline] = useState(connectivity.getStatus());
  const [syncState, setSyncState] = useState(getSyncState());

  useEffect(() => {
    const unsubConn = connectivity.subscribe(setOnline);
    const unsubSync = subscribeSync(setSyncState);
    return () => {
      unsubConn();
      unsubSync();
    };
  }, []);

  return {
    online,
    status: syncState.status,
    pendingOps: syncState.pendingOps,
    pendingCount: syncState.pendingOps.length,
    lastSyncAt: syncState.lastSyncAt,
    lastError: syncState.lastError,
    runSync,
    discardOp,
  };
}
