import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('islandBridge', {
  isDesktop: true,
  readSettings: () => ipcRenderer.invoke('settings:read'),
  writeSettings: (settings: unknown) => ipcRenderer.invoke('settings:write', settings),
  setClickThrough: (enabled: boolean) => ipcRenderer.send('island:click-through', enabled),
  setExpanded: (expanded: boolean) => ipcRenderer.send('island:expanded', expanded),
  onTranslateHotkey: (callback: () => void) => ipcRenderer.on('island:translate-hotkey', callback),
  onToggleExpanded: (callback: () => void) => ipcRenderer.on('island:toggle-expanded', callback),
  onOpenSettings: (callback: () => void) => ipcRenderer.on('island:open-settings', callback),
});
