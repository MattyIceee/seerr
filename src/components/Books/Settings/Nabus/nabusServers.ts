import type { NabusSettings } from '@server/lib/settings';

export const mergeNabusServer = (
  servers: NabusSettings[],
  server: NabusSettings
): NabusSettings[] => {
  const exists = servers.some((current) => current.id === server.id);
  const updatedServers = servers.map((current) =>
    current.id === server.id
      ? server
      : server.isDefault
        ? { ...current, isDefault: false }
        : current
  );

  return exists ? updatedServers : [...updatedServers, server];
};

export const removeNabusServer = (
  servers: NabusSettings[],
  serverId: number
): NabusSettings[] => servers.filter((server) => server.id !== serverId);
