import { contextBridge, ipcRenderer } from 'electron';

const subscribe = (channel: string, callback: (payload: any) => void) => {
  const listener = (_event: Electron.IpcRendererEvent, payload: unknown) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};

contextBridge.exposeInMainWorld('islandBridge', {
  isDesktop: true,
  readSettings: () => ipcRenderer.invoke('settings:read'),
  writeSettings: (settings: unknown) => ipcRenderer.invoke('settings:write', settings),
  checkForUpdates: () => ipcRenderer.invoke('updates:check'),
  getUpdateStatus: () => ipcRenderer.invoke('updates:status'),
  installUpdate: () => ipcRenderer.send('island:update-install'),
  setClickThrough: (enabled: boolean) => ipcRenderer.send('island:click-through', enabled),
  setExpanded: (expanded: boolean) => ipcRenderer.send('island:expanded', expanded),
  setOffsetY: (offset: number) => ipcRenderer.send('island:offset-y', offset),
  setGameMode: (enabled: boolean) => ipcRenderer.send('island:game-mode', enabled),
  mediaCommand: (action: 'playPause' | 'next' | 'previous') => ipcRenderer.send('island:media-command', action),
  onTranslateHotkey: (callback: () => void) => subscribe('island:translate-hotkey', callback),
  onToggleExpanded: (callback: () => void) => subscribe('island:toggle-expanded', callback),
  onOpenSettings: (callback: () => void) => subscribe('island:open-settings', callback),
  onMedia: (callback: (payload: { available: boolean; title?: string; artist?: string; album?: string; artwork?: string | null; isPlaying?: boolean; position?: number; duration?: number }) => void) => subscribe('island:media', callback),
  onMediaTimeline: (callback: (payload: { position?: number; duration?: number; isPlaying?: boolean }) => void) => subscribe('island:media-timeline', callback),
  onMetrics: (callback: (payload: { cpu: number | null; gpu: number | null; ram: number | null; ping: number | null; fps: number | null; fpsAvailable: boolean; foregroundPid?: number }) => void) => subscribe('island:metrics', callback),
  onProviderStatus: (callback: (payload: { mediaAvailable?: boolean; metricsAvailable?: boolean; reason?: string }) => void) => subscribe('island:provider-status', callback),
  onUpdateStatus: (callback: (payload: { state: string; version?: string; percent?: number; message?: string }) => void) => subscribe('island:update-status', callback),
});
