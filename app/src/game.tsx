import React, { createContext, useContext, useSyncExternalStore } from 'react';
import { GameClient } from './net/GameClient';
import { AimController } from './aim/AimController';

export const client = new GameClient();
export const aim = new AimController();

const ClientContext = createContext(client);

export function useGame() {
  const snap = useSyncExternalStore(client.subscribe, client.getSnapshot);
  const me = snap.state?.players.find((p) => p.id === snap.playerId) ?? null;
  return { ...snap, me, isHost: !!snap.state && snap.state.hostId === snap.playerId, client: useContext(ClientContext) };
}

export { ClientContext };
export const Providers = ({ children }: { children: React.ReactNode }) => (
  <ClientContext.Provider value={client}>{children}</ClientContext.Provider>
);
