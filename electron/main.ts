import { app, BrowserWindow, globalShortcut, ipcMain, Menu, nativeImage, screen, Tray } from 'electron';
import { autoUpdater } from 'electron-updater';
import { spawn, ChildProcessWithoutNullStreams } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';

let island: BrowserWindow | null = null;
let tray: Tray | null = null;
let expanded = false;
let pointerTimer: NodeJS.Timeout | null = null;
let mediaProvider: ChildProcessWithoutNullStreams | null = null;
let presentMon: ChildProcessWithoutNullStreams | null = null;
let gameMode = false;
let presentMonPid = 0;
let presentMonHeader: string[] | null = null;
let fpsSamples: number[] = [];
let fpsValue: number | null = null;
let lastMetrics: Record<string, unknown> = {};
let latestUpdateStatus: Record<string, unknown> = { state: 'idle', version: app.getVersion() };
let updateWatchdog: NodeJS.Timeout | null = null;
let updateCheckInFlight = false;
let latestMediaState: Record<string, unknown> = { available: false };
let latestProviderStatus: Record<string, unknown> = { mediaAvailable: false, metricsAvailable: false };
const devUrl = process.env.VITE_DEV_SERVER_URL || 'http://127.0.0.1:5173';
const settingsPath = () => path.join(app.getPath('userData'), 'settings.json');
const clampOffset = (value: unknown) => Math.max(-12, Math.min(56, Number.isFinite(Number(value)) ? Number(value) : 0));
function readSavedOffsetY() {
  try { return clampOffset(JSON.parse(fs.readFileSync(settingsPath(), 'utf8')).offsetY); }
  catch { return 0; }
}

function sendToRenderer(channel: string, payload?: unknown) {
  if (island && !island.isDestroyed()) island.webContents.send(channel, payload);
}

function createIsland() {
  const display = screen.getPrimaryDisplay();
  const width = 560;
  island = new BrowserWindow({
    width, height: 520,
    x: Math.round(display.workArea.x + (display.workArea.width - width) / 2),
    y: display.workArea.y + 16 + readSavedOffsetY(),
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
  pointerTimer = setInterval(() => {
    if (!island || island.isDestroyed()) return;
    const bounds = island.getBounds();
    const point = screen.getCursorScreenPoint();
    const inCollapsedPill = point.x >= bounds.x + 150 && point.x <= bounds.x + 410 && point.y >= bounds.y && point.y <= bounds.y + 56;
    if (!expanded) island.setIgnoreMouseEvents(!inCollapsedPill, { forward: true });
  }, 100);
  island.webContents.on('did-finish-load', () => {
    sendToRenderer('island:media', latestMediaState);
    sendToRenderer('island:provider-status', latestProviderStatus);
    sendToRenderer('island:metrics', { ...lastMetrics, fps: fpsValue, fpsAvailable: fpsValue !== null });
    sendToRenderer('island:update-status', latestUpdateStatus);
  });
  if (app.isPackaged) island.loadFile(path.join(__dirname, '../dist/index.html'));
  else island.loadURL(devUrl);
  island.once('ready-to-show', () => island?.showInactive());
  island.on('closed', () => { island = null; });
}

function createTray() {
  const iconPath = path.join(app.getAppPath(), 'assets', 'dynamic-island.ico');
  const icon = fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : nativeImage.createFromDataURL('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL/nwAAAABJRU5ErkJggg==');
  tray = new Tray(icon);
  tray.setToolTip('Dynamic Island');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Открыть остров', click: () => island?.showInactive() },
    { label: 'Настройки', click: () => sendToRenderer('island:open-settings') },
    { type: 'separator' },
    { label: 'Выход', click: () => app.quit() },
  ]));
  tray.on('click', () => island?.showInactive());
}

function providerPath(name: string) {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'providers', name)
    : path.resolve('dist-native', name);
}

function startWindowsProvider() {
  if (process.platform !== 'win32') {
    latestProviderStatus = { mediaAvailable: false, metricsAvailable: false, reason: 'Windows provider only' };
    sendToRenderer('island:provider-status', latestProviderStatus);
    return;
  }
  const exe = providerPath('DynamicIsland.WindowsProvider.exe');
  if (!fs.existsSync(exe)) {
    latestProviderStatus = { mediaAvailable: false, metricsAvailable: false, reason: 'Windows provider not built' };
    sendToRenderer('island:provider-status', latestProviderStatus);
    return;
  }
  mediaProvider = spawn(exe, [], { windowsHide: true, stdio: 'pipe' });
  let buffer = '';
  mediaProvider.stdout.on('data', chunk => {
    buffer += chunk.toString();
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || '';
    for (const line of lines) {
      try {
        const data = JSON.parse(line) as Record<string, unknown>;
        if (data.type === 'metrics') {
          lastMetrics = data;
          const merged = { ...data, fps: fpsValue, fpsAvailable: fpsValue !== null };
          sendToRenderer('island:metrics', merged);
          const pid = Number(data.foregroundPid || 0);
          if (gameMode && pid && pid !== presentMonPid) startPresentMon(pid);
        } else if (data.type === 'media') { latestMediaState = data; sendToRenderer('island:media', data); }
        else if (data.type === 'media-timeline') { latestMediaState = { ...latestMediaState, ...data }; sendToRenderer('island:media-timeline', data); }
        else if (data.type === 'provider') { latestProviderStatus = data; sendToRenderer('island:provider-status', data); }
      } catch { /* ignore incomplete/non-JSON provider output */ }
    }
  });
  mediaProvider.on('error', error => sendToRenderer('island:provider-status', { mediaAvailable: false, metricsAvailable: false, reason: error.message }));
  mediaProvider.on('exit', () => {
    mediaProvider = null;
    sendToRenderer('island:provider-status', { mediaAvailable: false, metricsAvailable: false, reason: 'Provider stopped' });
  });
}

function parseCsv(line: string) {
  const result: string[] = [];
  let value = ''; let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"' && line[i + 1] === '"' && quoted) { value += '"'; i++; }
    else if (ch === '"') quoted = !quoted;
    else if (ch === ',' && !quoted) { result.push(value); value = ''; }
    else value += ch;
  }
  result.push(value);
  return result;
}

function startPresentMon(pid: number) {
  stopPresentMon();
  const exe = app.isPackaged
    ? path.join(process.resourcesPath, 'presentmon', 'PresentMon.exe')
    : path.resolve('assets', 'PresentMon.exe');
  if (!fs.existsSync(exe)) {
    sendToRenderer('island:metrics', { ...lastMetrics, fps: null, fpsAvailable: false, fpsReason: 'PresentMon not bundled' });
    return;
  }
  presentMonPid = pid;
  presentMonHeader = null;
  fpsSamples = [];
  presentMon = spawn(exe, ['--process_id', String(pid), '--output_stdout', '--no_console_stats'], { windowsHide: true, stdio: 'pipe' });
  let buffer = '';
  presentMon.stdout.on('data', chunk => {
    buffer += chunk.toString();
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || '';
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      if (!presentMonHeader && line.includes('MsBetweenPresents')) { presentMonHeader = parseCsv(line); continue; }
      if (!presentMonHeader) continue;
      const values = parseCsv(line);
      const col = presentMonHeader.indexOf('MsBetweenPresents');
      const interval = Number(values[col]);
      if (Number.isFinite(interval) && interval > 0 && interval < 1000) {
        fpsSamples.push(interval);
        if (fpsSamples.length > 90) fpsSamples.shift();
        const average = fpsSamples.reduce((sum, item) => sum + item, 0) / fpsSamples.length;
        fpsValue = Math.round(1000 / average);
      }
    }
  });
  presentMon.on('error', () => { fpsValue = null; });
  presentMon.on('exit', () => { presentMon = null; presentMonPid = 0; fpsValue = null; });
}

function stopPresentMon() {
  if (presentMon && !presentMon.killed) presentMon.kill();
  presentMon = null;
  presentMonPid = 0;
  fpsValue = null;
}

function sendMediaCommand(action: 'playPause' | 'next' | 'previous') {
  if (mediaProvider?.stdin.writable) mediaProvider.stdin.write(`${JSON.stringify({ action })}\n`);
  else sendToRenderer('island:provider-status', { mediaAvailable: false, reason: 'Windows media provider is not available' });
}

function setupAutoUpdater() {
  autoUpdater.allowPrerelease = true;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  const clearWatchdog = () => {
    if (updateWatchdog) clearTimeout(updateWatchdog);
    updateWatchdog = null;
  };
  const publish = (state: string, extra: Record<string, unknown> = {}) => {
    latestUpdateStatus = { state, currentVersion: app.getVersion(), ...extra };
    sendToRenderer('island:update-status', latestUpdateStatus);
  };
  const armWatchdog = (milliseconds: number, message: string) => {
    clearWatchdog();
    updateWatchdog = setTimeout(() => {
      updateCheckInFlight = false;
      publish('error', { message });
    }, milliseconds);
  };
  const fail = (error: unknown) => {
    updateCheckInFlight = false;
    clearWatchdog();
    const message = error instanceof Error ? error.message : String(error);
    publish('error', { message: `Не удалось связаться с сервером обновлений: ${message}` });
  };

  autoUpdater.on('checking-for-update', () => {
    updateCheckInFlight = true;
    publish('checking');
    armWatchdog(25_000, 'Сервер обновлений не ответил за 25 секунд. Проверьте интернет и попробуйте ещё раз.');
  });
  autoUpdater.on('update-available', info => {
    updateCheckInFlight = false;
    publish('available', { version: info.version });
    armWatchdog(120_000, 'Загрузка не началась. Проверьте соединение и нажмите «Проверить» ещё раз.');
  });
  autoUpdater.on('update-not-available', info => {
    updateCheckInFlight = false;
    clearWatchdog();
    publish('current', { version: info.version, currentVersion: app.getVersion() });
  });
  autoUpdater.on('download-progress', progress => {
    publish('downloading', { percent: Math.round(progress.percent), transferred: progress.transferred, total: progress.total });
    armWatchdog(120_000, 'Загрузка остановилась. Проверьте соединение и повторите попытку.');
  });
  autoUpdater.on('update-downloaded', info => {
    updateCheckInFlight = false;
    clearWatchdog();
    publish('downloaded', { version: info.version });
  });
  autoUpdater.on('error', fail);

  ipcMain.handle('updates:check', async () => {
    if (!app.isPackaged) return { state: 'dev-mode', currentVersion: app.getVersion() };
    if (updateCheckInFlight || latestUpdateStatus.state === 'downloading' || latestUpdateStatus.state === 'available') return latestUpdateStatus;
    updateCheckInFlight = true;
    publish('checking');
    armWatchdog(25_000, 'Сервер обновлений не ответил за 25 секунд. Проверьте интернет и попробуйте ещё раз.');
    try {
      await autoUpdater.checkForUpdates();
      return latestUpdateStatus;
    } catch (error) {
      fail(error);
      return latestUpdateStatus;
    }
  });
}

app.whenReady().then(() => {
  app.setAppUserModelId('com.dynamicisland.desktop');
  createIsland();
  createTray();
  startWindowsProvider();
  setupAutoUpdater();
  globalShortcut.register('CommandOrControl+Alt+T', () => sendToRenderer('island:translate-hotkey'));

  ipcMain.handle('settings:read', () => {
    try { return JSON.parse(fs.readFileSync(settingsPath(), 'utf8')); }
    catch { return null; }
  });
  ipcMain.handle('settings:write', (_event, settings: unknown) => {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.writeFileSync(settingsPath(), JSON.stringify(settings, null, 2), 'utf8');
    return true;
  });
  ipcMain.handle('updates:status', () => latestUpdateStatus);
  ipcMain.on('island:click-through', (_event, enabled: boolean) => island?.setIgnoreMouseEvents(enabled, { forward: true }));
  ipcMain.on('island:expanded', (_event, value: boolean) => { expanded = value; if (value) island?.setIgnoreMouseEvents(false); });
  ipcMain.on('island:offset-y', (_event, value: number) => {
    const display = screen.getPrimaryDisplay();
    const offset = clampOffset(value);
    if (island && !island.isDestroyed()) island.setPosition(island.getBounds().x, display.workArea.y + 16 + offset);
  });
  ipcMain.on('island:media-command', (_event, action: 'playPause' | 'next' | 'previous') => sendMediaCommand(action));
  ipcMain.on('island:game-mode', (_event, enabled: boolean) => {
    gameMode = enabled;
    if (mediaProvider?.stdin.writable) mediaProvider.stdin.write(`${JSON.stringify({ action: 'setGameMode', enabled })}\n`);
    if (!enabled) stopPresentMon();
    else if (Number(lastMetrics.foregroundPid)) startPresentMon(Number(lastMetrics.foregroundPid));
  });
  ipcMain.on('island:update-install', () => autoUpdater.quitAndInstall());
  ipcMain.on('island:toggle', () => sendToRenderer('island:toggle-expanded'));
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (pointerTimer) clearInterval(pointerTimer);
  if (updateWatchdog) clearTimeout(updateWatchdog);
  stopPresentMon();
  mediaProvider?.kill();
});
app.on('window-all-closed', () => { /* Keep the tray app alive on Windows. */ });
app.on('activate', () => island?.showInactive());
