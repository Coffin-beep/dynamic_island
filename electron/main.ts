import { app, BrowserWindow, globalShortcut, ipcMain, Menu, nativeImage, screen, Tray } from 'electron';
import path from 'node:path';
import fs from 'node:fs';

let island: BrowserWindow | null = null;
let tray: Tray | null = null;
let expanded = false;
let pointerTimer: NodeJS.Timeout | null = null;
const devUrl = process.env.VITE_DEV_SERVER_URL || 'http://127.0.0.1:5173';
const settingsPath = () => path.join(app.getPath('userData'), 'settings.json');

function createIsland() {
  const display = screen.getPrimaryDisplay();
  const width = 680;
  island = new BrowserWindow({
    width, height: 500,
    x: Math.round(display.workArea.x + (display.workArea.width - width) / 2),
    y: display.workArea.y + 8,
    frame: false, transparent: true, resizable: false, movable: false,
    alwaysOnTop: true, skipTaskbar: true, focusable: false,
    hasShadow: false, show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
    },
  });
  island.setAlwaysOnTop(true, 'screen-saver');
  island.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  // Keep the large transparent overlay click-through except when the pointer is over the capsule.
  pointerTimer = setInterval(() => {
    if (!island || island.isDestroyed() || expanded) return;
    const bounds = island.getBounds();
    const point = screen.getCursorScreenPoint();
    const hit = point.x >= bounds.x + 190 && point.x <= bounds.x + 490 && point.y >= bounds.y && point.y <= bounds.y + 76;
    island.setIgnoreMouseEvents(!hit, { forward: true });
  }, 100);
  if (app.isPackaged) island.loadFile(path.join(__dirname, '../dist/index.html'));
  else island.loadURL(devUrl);
  island.once('ready-to-show', () => island?.showInactive());
  island.on('closed', () => { island = null; });
}

function createTray() {
  // Use a tiny generated monochrome icon so no binary assets are needed for the MVP.
  const icon = nativeImage.createFromDataURL('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL/nwAAAABJRU5ErkJggg==');
  tray = new Tray(icon);
  tray.setToolTip('Dynamic Island');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Открыть остров', click: () => island?.showInactive() },
    { label: 'Настройки', click: () => island?.webContents.send('island:open-settings') },
    { type: 'separator' },
    { label: 'Выход', click: () => app.quit() },
  ]));
  tray.on('click', () => island?.showInactive());
}

app.whenReady().then(() => {
  createIsland();
  createTray();
  globalShortcut.register('CommandOrControl+Alt+T', () => island?.webContents.send('island:translate-hotkey'));

  ipcMain.handle('settings:read', () => {
    try { return JSON.parse(fs.readFileSync(settingsPath(), 'utf8')); }
    catch { return null; }
  });
  ipcMain.handle('settings:write', (_event, settings: unknown) => {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.writeFileSync(settingsPath(), JSON.stringify(settings, null, 2), 'utf8');
    return true;
  });
  ipcMain.on('island:click-through', (_event, enabled: boolean) => {
    island?.setIgnoreMouseEvents(enabled, { forward: true });
  });
  ipcMain.on('island:expanded', (_event, value: boolean) => {
    expanded = value;
    if (value) island?.setIgnoreMouseEvents(false);
  });
  ipcMain.on('island:toggle', () => island?.webContents.send('island:toggle-expanded'));
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (pointerTimer) clearInterval(pointerTimer);
});
app.on('window-all-closed', () => { /* Keep the tray app alive on Windows. */ });
app.on('activate', () => island?.showInactive());
