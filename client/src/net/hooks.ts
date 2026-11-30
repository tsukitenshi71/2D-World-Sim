import { useSyncExternalStore } from 'react';
import type { ClientState, WorldClient } from './client.ts';

export function useClientState(client: WorldClient): ClientState {
  return useSyncExternalStore(client.subscribe, client.getState);
}
