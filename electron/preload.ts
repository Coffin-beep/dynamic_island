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
  getLaunchAtStartup: () => ipcRenderer.invoke('app:startup-status'),
  setLaunchAtStartup: (enabled: boolean) => ipcRenderer.invoke('app:startup-set', enabled),
  translateText: (text: string) => ipcRenderer.invoke('translate:text', text),
  listReminders: () => ipcRenderer.invoke('reminders:list'),
  createReminder: (text: string, minutes: number) => ipcRenderer.invoke('reminders:create', text, minutes),
  resolveReminder: (id: string) => ipcRenderer.invoke('reminders:resolve', id),
  snoozeReminder: (id: string) => ipcRenderer.invoke('reminders:snooze', id),
  installUpdate: () => ipcRenderer.send('island:update-install'),
  setClickThrough: (enabled: boolean) => ipcRenderer.send('island:click-through', enabled),
  setCapsuleBounds: (bounds: { left: number; right: number; top: number; bottom: number; radius: number }) => ipcRenderer.send('island:capsule-bounds', bounds),
  setExpandedMouseInteractive: (interactive: boolean) => ipcRenderer.send('island:expanded-pointer', interactive),
  setTextInputFocused: (focused: boolean) => ipcRenderer.send('island:text-input-focused', focused),
  setExpanded: (expanded: boolean) => ipcRenderer.send('island:expanded', expanded),
  setOffsetX: (offset: number) => ipcRenderer.send('island:offset-x', offset),
  setOffsetY: (offset: number) => ipcRenderer.send('island:offset-y', offset),
  beginIslandDrag: () => ipcRenderer.send('island:drag-start'),
  endIslandDrag: () => ipcRenderer.send('island:drag-end'),
  onIslandPosition: (callback: (position: { offsetX: number; offsetY: number }) => void) => subscribe('island:position-changed', callback),
  setGameMode: (enabled: boolean) => ipcRenderer.send('island:game-mode', enabled),
  setGameHud: (settings: unknown) => ipcRenderer.send('island:game-hud', settings),
  setGameHudControlBounds: (bounds: { left: number; top: number; right: number; bottom: number }) => ipcRenderer.send('island:game-hud-control-bounds', bounds),
  setBrowserSafeMode: (enabled: boolean) => ipcRenderer.send('island:browser-safe-mode', enabled),
  mediaCommand: (action: 'playPause' | 'next' | 'previous') => ipcRenderer.send('island:media-command', action),
  seekMedia: (position: number) => ipcRenderer.send('island:media-seek', position),
  setVolume: (value: number) => ipcRenderer.send('island:set-volume', value),
  onTranslateHotkey: (callback: (payload: { text?: string; error?: string }) => void) => subscribe('island:translate-hotkey', callback),
  onReminders: (callback: (payload: Array<{ id: string; text: string; dueAt: number; state: 'scheduled' | 'due' }>) => void) => subscribe('island:reminders', callback),
  onToggleExpanded: (callback: () => void) => subscribe('island:toggle-expanded', callback),
  onOpenSettings: (callback: () => void) => subscribe('island:open-settings', callback),
  onOpenReminders: (callback: () => void) => subscribe('island:open-reminders', callback),
  onMedia: (callback: (payload: { available: boolean; sourceAppUserModelId?: string; title?: string; artist?: string; album?: string; artwork?: string | null; isPlaying?: boolean; position?: number; duration?: number; canSeek?: boolean }) => void) => subscribe('island:media', callback),
  onMediaTimeline: (callback: (payload: { position?: number; duration?: number; isPlaying?: boolean; canSeek?: boolean; seekCompleted?: boolean }) => void) => subscribe('island:media-timeline', callback),
  onVolume: (callback: (payload: { value?: number; available?: boolean; message?: string }) => void) => subscribe('island:volume', callback),
  onMetrics: (callback: (payload: { cpu: number | null; gpu: number | null; ram: number | null; ping: number | null; fps: number | null; fpsAvailable: boolean; foregroundPid?: number }) => void) => subscribe('island:metrics', callback),
  onProviderStatus: (callback: (payload: { mediaAvailable?: boolean; metricsAvailable?: boolean; reason?: string }) => void) => subscribe('island:provider-status', callback),
  onUpdateStatus: (callback: (payload: { state: string; version?: string; percent?: number; message?: string }) => void) => subscribe('island:update-status', callback),
});
