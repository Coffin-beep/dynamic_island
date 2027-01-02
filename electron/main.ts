import { app, BrowserWindow, clipboard, globalShortcut, ipcMain, Menu, nativeImage, Notification, screen, Tray } from 'electron';
import { autoUpdater } from 'electron-updater';
import { execFile, spawn, ChildProcessWithoutNullStreams } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { isPointInsideRoundedRect, type RoundedRect } from './capsuleGeometry';
import { calculateIslandDragPosition } from './islandPosition';

let island: BrowserWindow | null = null;
let tray: Tray | null = null;
let expanded = false;
let pointerTimer: NodeJS.Timeout | null = null;
let mouseEventsIgnored: boolean | null = null;
let shrinkWindowTimer: NodeJS.Timeout | null = null;
let mediaProvider: ChildProcessWithoutNullStreams | null = null;
let providerRestartTimer: NodeJS.Timeout | null = null;
let providerRestartAttempts = 0;
let providerStartedAt = 0;
let shuttingDown = false;
let presentMon: ChildProcessWithoutNullStreams | null = null;
let gameMode = false;
type GameHudCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
type GameHudDisplay = 'metrics' | 'clock';
let gameHudEnabled = false;
let gameHudCorner: GameHudCorner = 'top-right';
let gameHudDisplay: GameHudDisplay = 'metrics';
let gameHudControlBounds = { left: 1, top: 1, right: 0, bottom: 0 };
let browserSafeMode = true;
let browserForeground = false;
let islandOffsetX = 0;
let islandOffsetY = 0;
let islandDragging = false;
let dragStartBounds: Electron.Rectangle | null = null;
let dragStartPointer: Electron.Point | null = null;
let islandDragTimer: NodeJS.Timeout | null = null;
let islandMoveTimer: NodeJS.Timeout | null = null;
let presentMonPid = 0;
let presentMonHeader: string[] | null = null;
let fpsSamples: number[] = [];
let fpsValue: number | null = null;
let lastMetrics: Record<string, unknown> = {};
let latestUpdateStatus: Record<string, unknown> = { state: 'idle', version: app.getVersion() };
let updateWatchdog: NodeJS.Timeout | null = null;
let updateCheckInFlight = false;
let settingsWriteTimer: NodeJS.Timeout | null = null;
let pendingSettingsWrite: string | null = null;
let latestMediaState: Record<string, unknown> = { available: false };
let lastMediaIdentity = '';
let lastForwardedTimeline: { position?: number; duration?: number; isPlaying?: boolean; canSeek?: boolean } = {};
let latestProviderStatus: Record<string, unknown> = { mediaAvailable: false, metricsAvailable: false };
let latestVolumeState: Record<string, unknown> = { available: false };
let capsuleBounds: RoundedRect | null = null;
let expandedPointerInside = false;
let textInputFocusTimer: NodeJS.Timeout | null = null;
type Reminder = { id: string; text: string; dueAt: number; state: 'scheduled' | 'due' };
let reminders: Reminder[] = [];
const reminderTimers = new Map<string, NodeJS.Timeout>();
const devUrl = process.env.VITE_DEV_SERVER_URL || 'http://127.0.0.1:5173';
const settingsPath = () => path.join(app.getPath('userData'), 'settings.json');
const remindersPath = () => path.join(app.getPath('userData'), 'reminders.json');
const clampOffset = (value: unknown) => Math.max(-10_000, Math.min(10_000, Number.isFinite(Number(value)) ? Number(value) : 0));
const clampOffsetX = clampOffset;
function readSavedOffsetX() {
  try { return clampOffsetX(JSON.parse(fs.readFileSync(settingsPath(), 'utf8')).offsetX); }
  catch { return 0; }
}
function readSavedOffsetY() {
  try { return clampOffset(JSON.parse(fs.readFileSync(settingsPath(), 'utf8')).offsetY); }
  catch { return 0; }
}

function readSavedGameHud() {
  try {
    const saved = JSON.parse(fs.readFileSync(settingsPath(), 'utf8'));
    const corners: GameHudCorner[] = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
    return {
      enabled: saved.gameHudEnabled === true,
      corner: corners.includes(saved.gameHudCorner) ? saved.gameHudCorner as GameHudCorner : 'top-right',
      display: saved.gameHudDisplay === 'clock' ? 'clock' as GameHudDisplay : 'metrics' as GameHudDisplay,
      browserSafeMode: saved.browserSafeMode !== false,
    };
  } catch { return { enabled: false, corner: 'top-right' as GameHudCorner, display: 'metrics' as GameHudDisplay, browserSafeMode: true }; }
}

const COLLAPSED_ISLAND_HEIGHT = 88; // Includes the full opt-in garland below the capsule.

function standardIslandBounds(display = screen.getPrimaryDisplay(), height = COLLAPSED_ISLAND_HEIGHT) {
  const area = display.workArea;
  const width = Math.min(620, area.width);
  const centeredX = Math.round(area.x + (area.width - width) / 2);
  const browserOffset = browserSafeMode && browserForeground ? 64 : 16;
  const x = Math.max(area.x, Math.min(area.x + area.width - width, centeredX + islandOffsetX));
  const y = Math.max(area.y, Math.min(area.y + area.height - height, area.y + browserOffset + islandOffsetY));
  return { x, y, width, height };
}

function animateIslandBounds(target: Electron.Rectangle, duration = 260) {
  if (!island || island.isDestroyed()) return;
  if (islandMoveTimer) clearInterval(islandMoveTimer);
  const start = island.getBounds();
  const startedAt = Date.now();
  islandMoveTimer = setInterval(() => {
    if (!island || island.isDestroyed()) {
      if (islandMoveTimer) clearInterval(islandMoveTimer);
      islandMoveTimer = null;
      return;
    }
    const progress = Math.min(1, (Date.now() - startedAt) / duration);
    const eased = progress * progress * (3 - 2 * progress);
    island.setBounds({
      x: Math.round(start.x + (target.x - start.x) * eased),
      y: Math.round(start.y + (target.y - start.y) * eased),
      width: Math.round(start.width + (target.width - start.width) * eased),
      height: Math.round(start.height + (target.height - start.height) * eased),
    });
    if (progress >= 1) {
      if (islandMoveTimer) clearInterval(islandMoveTimer);
      islandMoveTimer = null;
    }
  }, 16);
}

function repositionStandardIsland() {
  if (!island || island.isDestroyed() || gameHudEnabled || islandDragging) return;
  animateIslandBounds(standardIslandBounds(screen.getPrimaryDisplay(), expanded ? 700 : COLLAPSED_ISLAND_HEIGHT));
}

function beginIslandDrag() {
  if (!island || island.isDestroyed() || gameHudEnabled || islandDragging) return;
  islandDragging = true;
  dragStartBounds = island.getBounds();
  dragStartPointer = screen.getCursorScreenPoint();
  if (islandMoveTimer) clearInterval(islandMoveTimer);
  islandMoveTimer = null;
  if (islandDragTimer) clearInterval(islandDragTimer);
  if (shrinkWindowTimer) clearTimeout(shrinkWindowTimer);
  shrinkWindowTimer = null;
  stopPointerPolling(false);
  setIslandIgnoreMouseEvents(false);
  // Poll the OS cursor instead of flooding IPC with renderer mousemove events.
  // This keeps dragging responsive even if the transparent renderer misses a frame.
  islandDragTimer = setInterval(updateIslandDragFromCursor, 16);
}

function updateIslandDragFromCursor() {
  if (!island || island.isDestroyed() || !islandDragging || !dragStartBounds || !dragStartPointer) return;
  const pointer = screen.getCursorScreenPoint();
  const deltaX = pointer.x - dragStartPointer.x;
  const deltaY = pointer.y - dragStartPointer.y;
  if (Math.hypot(deltaX, deltaY) < 5) return;

  const area = screen.getPrimaryDisplay().workArea;
  const centeredX = Math.round(area.x + (area.width - dragStartBounds.width) / 2);
  const browserOffset = browserSafeMode && browserForeground ? 64 : 16;
  const homeY = area.y + browserOffset;
  const position = calculateIslandDragPosition(dragStartBounds, deltaX, deltaY, area, homeY);
  island.setPosition(position.x, position.y);
  islandOffsetX = clampOffsetX(position.x - centeredX);
  islandOffsetY = clampOffset(position.y - homeY);
}

function endIslandDrag() {
  if (!islandDragging) return;
  islandDragging = false;
  if (islandDragTimer) clearInterval(islandDragTimer);
  islandDragTimer = null;
  dragStartBounds = null;
  dragStartPointer = null;
  sendToRenderer('island:position-changed', { offsetX: islandOffsetX, offsetY: islandOffsetY });
  if (expanded && !gameHudEnabled) setIslandIgnoreMouseEvents(false);
  else startPointerPolling();
}

function gameHudBounds(corner = gameHudCorner, display = screen.getPrimaryDisplay()) {
  const width = 260;
  const height = 76;
  const padding = 18;
  const left = corner.endsWith('left');
  const top = corner.startsWith('top');
  return {
    x: left ? display.workArea.x + padding : display.workArea.x + display.workArea.width - width - padding,
    y: top ? display.workArea.y + padding : display.workArea.y + display.workArea.height - height - padding,
    width,
    height,
  };
}

function flushPendingSettings() {
  if (pendingSettingsWrite === null) return;
  const file = settingsPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.tmp`;
  fs.writeFileSync(temporary, pendingSettingsWrite, 'utf8');
  fs.renameSync(temporary, file);
  pendingSettingsWrite = null;
  if (settingsWriteTimer) clearTimeout(settingsWriteTimer);
  settingsWriteTimer = null;
}

function queueSettingsWrite(settings: unknown) {
  if (typeof settings !== 'object' || settings === null || Array.isArray(settings)) throw new Error('Invalid settings payload');
  const value = settings as Record<string, unknown>;
  const types: Record<string, string> = { theme: 'string', accent: 'string', radius: 'number', offsetX: 'number', offsetY: 'number', font: 'string', snow: 'boolean', seasonalLights: 'boolean', seasonalPalette: 'string', seasonalBrightness: 'number', seasonalTint: 'string', seasonalTintOpacity: 'number', autoExpand: 'boolean', gameHudEnabled: 'boolean', gameHudCorner: 'string', gameHudDisplay: 'string', browserSafeMode: 'boolean' };
  if (Object.keys(value).some(key => !(key in types)) || Object.entries(types).some(([key, type]) => typeof value[key] !== type)) throw new Error('Invalid settings schema');
  if (!['midnight', 'light', 'glass', 'neon', 'terminal'].includes(String(value.theme)) || !/^#[0-9a-f]{6}$/i.test(String(value.accent)) || !Number.isFinite(Number(value.radius)) || Number(value.radius) < 8 || Number(value.radius) > 22 || !Number.isFinite(Number(value.offsetX)) || Number(value.offsetX) < -10_000 || Number(value.offsetX) > 10_000 || !Number.isFinite(Number(value.offsetY)) || Number(value.offsetY) < -10_000 || Number(value.offsetY) > 10_000 || String(value.font).length > 120 || !['warm', 'classic', 'ice'].includes(String(value.seasonalPalette)) || !Number.isFinite(Number(value.seasonalBrightness)) || Number(value.seasonalBrightness) < 10 || Number(value.seasonalBrightness) > 100 || !/^#[0-9a-f]{6}$/i.test(String(value.seasonalTint)) || !Number.isFinite(Number(value.seasonalTintOpacity)) || Number(value.seasonalTintOpacity) < 0 || Number(value.seasonalTintOpacity) > 35 || !['top-left', 'top-right', 'bottom-left', 'bottom-right'].includes(String(value.gameHudCorner)) || !['metrics', 'clock'].includes(String(value.gameHudDisplay))) throw new Error('Invalid settings value');
  const serialized = JSON.stringify(settings);
  if (serialized.length > 64 * 1024) throw new Error('Settings payload is too large');
  pendingSettingsWrite = JSON.stringify(JSON.parse(serialized), null, 2);
  if (settingsWriteTimer) clearTimeout(settingsWriteTimer);
  settingsWriteTimer = setTimeout(() => {
    try { flushPendingSettings(); }
    catch (error) { console.error('Could not save settings:', error); }
  }, 250);
  settingsWriteTimer.unref();
}

function saveReminders() {
  const file = remindersPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(reminders, null, 2), 'utf8');
  fs.renameSync(temporary, file);
}

function publishReminders() {
  saveReminders();
  sendToRenderer('island:reminders', reminders);
}

function showReminder(reminder: Reminder) {
  island?.showInactive();
  enforceIslandOnTop();
  sendToRenderer('island:open-reminders');
  try {
    if (!Notification.isSupported()) return;
    const notification = new Notification({ title: 'Dynamic Island · напоминание', body: reminder.text });
    notification.on('click', () => {
      island?.showInactive();
      enforceIslandOnTop();
      sendToRenderer('island:open-reminders');
    });
    notification.show();
  } catch (error) {
    // The in-app reminder panel remains the fallback when OS notifications are unavailable.
    console.warn('Could not show reminder notification:', error);
  }
}

function fireReminder(id: string) {
  reminderTimers.delete(id);
  const reminder = reminders.find(item => item.id === id);
  if (!reminder || reminder.state === 'due') return;
  reminder.state = 'due';
  publishReminders();
  showReminder(reminder);
}

function scheduleReminder(reminder: Reminder) {
  const previous = reminderTimers.get(reminder.id);
  if (previous) clearTimeout(previous);
  if (reminder.state === 'due') return;
  const timer = setTimeout(() => fireReminder(reminder.id), Math.max(1, reminder.dueAt - Date.now()));
  timer.unref();
  reminderTimers.set(reminder.id, timer);
}

function loadReminders() {
  try {
    const data: unknown = JSON.parse(fs.readFileSync(remindersPath(), 'utf8'));
    if (Array.isArray(data)) {
      reminders = data.filter((item: unknown): item is Reminder => {
        if (typeof item !== 'object' || item === null) return false;
        const value = item as Record<string, unknown>;
        return typeof value.id === 'string' && typeof value.text === 'string' && typeof value.dueAt === 'number' && Number.isFinite(value.dueAt) && (value.state === 'scheduled' || value.state === 'due');
      });
    }
  } catch { reminders = []; }
  reminders.forEach(scheduleReminder);
}

function sendToRenderer(channel: string, payload?: unknown) {
  if (island && !island.isDestroyed()) island.webContents.send(channel, payload);
}

function enforceIslandOnTop() {
  if (!island || island.isDestroyed()) return;
  island.setAlwaysOnTop(true, 'screen-saver');
  island.moveTop();
}

function setIslandIgnoreMouseEvents(ignore: boolean) {
  if (!island || island.isDestroyed() || mouseEventsIgnored === ignore) return;
  island.setIgnoreMouseEvents(ignore, { forward: true });
  mouseEventsIgnored = ignore;
}

function stopPointerPolling(ignoreMouseEvents = true) {
  if (pointerTimer) clearInterval(pointerTimer);
  pointerTimer = null;
  if (ignoreMouseEvents) {
    expandedPointerInside = false;
    setIslandIgnoreMouseEvents(true);
  }
}

function pollIslandPointer() {
  if (!island || island.isDestroyed()) return;
  if (islandDragging) { setIslandIgnoreMouseEvents(false); return; }
  if (!island.isVisible() || island.isMinimized()) {
    stopPointerPolling(true);
    return;
  }
  if (expanded && !gameHudEnabled) {
    stopPointerPolling(false);
    return;
  }
  const bounds = island.getBounds();
  const point = screen.getCursorScreenPoint();
  if (gameHudEnabled) {
    const x = point.x - bounds.x;
    const y = point.y - bounds.y;
    const inReturnButton = x >= gameHudControlBounds.left && x <= gameHudControlBounds.right && y >= gameHudControlBounds.top && y <= gameHudControlBounds.bottom;
    setIslandIgnoreMouseEvents(!inReturnButton);
    return;
  }
  const inCollapsedPill = isPointInsideCapsule(point.x - bounds.x, point.y - bounds.y);
  setIslandIgnoreMouseEvents(!inCollapsedPill);
}

function startPointerPolling() {
  if (!island || island.isDestroyed() || islandDragging || pointerTimer || !island.isVisible() || island.isMinimized() || (expanded && !gameHudEnabled)) return;
  pointerTimer = setInterval(pollIslandPointer, 100);
  pollIslandPointer();
}

function resumePointerPolling() {
  if (expanded && !gameHudEnabled) {
    setIslandIgnoreMouseEvents(!expandedPointerInside);
    return;
  }
  startPointerPolling();
}

function setExpandedMouseInteractive(interactive: boolean) {
  expandedPointerInside = interactive;
  if (expanded && !gameHudEnabled) setIslandIgnoreMouseEvents(!interactive);
}

function isPointInsideCapsule(x: number, y: number) {
  return capsuleBounds !== null && isPointInsideRoundedRect(x, y, capsuleBounds);
}

function setIslandTextInputFocused(focused: boolean) {
  if (textInputFocusTimer) clearTimeout(textInputFocusTimer);
  textInputFocusTimer = null;
  if (!island || island.isDestroyed() || !expanded || gameHudEnabled) return;
  if (focused) {
    island.setFocusable(true);
    island.focus();
    return;
  }
  textInputFocusTimer = setTimeout(() => {
    textInputFocusTimer = null;
    if (island && !island.isDestroyed() && !gameHudEnabled) island.setFocusable(false);
  }, 350);
}

function createIsland() {
  const savedHud = readSavedGameHud();
  gameHudEnabled = savedHud.enabled;
  gameHudCorner = savedHud.corner;
  gameHudDisplay = savedHud.display;
  browserSafeMode = savedHud.browserSafeMode;
  islandOffsetX = readSavedOffsetX();
  islandOffsetY = readSavedOffsetY();
  const display = screen.getPrimaryDisplay();
  const bounds = gameHudEnabled ? gameHudBounds() : standardIslandBounds(display);
  island = new BrowserWindow({
    ...bounds,
    frame: false, transparent: true, resizable: false, movable: false,
    alwaysOnTop: true, skipTaskbar: true, focusable: false,
    hasShadow: false, show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
    },
  });
  island.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  island.webContents.on('will-navigate', (event, url) => {
    let internal = false;
    try { internal = !app.isPackaged && new URL(url).origin === new URL(devUrl).origin; }
    catch { /* deny malformed navigation targets */ }
    if (!internal) event.preventDefault();
  });
  mouseEventsIgnored = null;
  island.setAlwaysOnTop(true, 'screen-saver');
  island.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  // Start click-through immediately; never expose the window's full transparent rectangle while bounds load.
  setIslandIgnoreMouseEvents(true);
  island.on('show', resumePointerPolling);
  island.on('focus', resumePointerPolling);
  island.on('hide', () => stopPointerPolling(true));
  island.on('minimize', () => stopPointerPolling(true));
  island.on('restore', resumePointerPolling);
  island.webContents.on('did-finish-load', () => {
    if (!island || island.isDestroyed()) return;
    // A renderer restart (including the launch after an updater restart) loses its
    // pointer-capture state. Reset click-through and drag state before accepting input.
    if (pointerTimer) clearInterval(pointerTimer);
    pointerTimer = null;
    if (islandDragTimer) clearInterval(islandDragTimer);
    islandDragTimer = null;
    if (shrinkWindowTimer) clearTimeout(shrinkWindowTimer);
    shrinkWindowTimer = null;
    islandDragging = false;
    dragStartBounds = null;
    dragStartPointer = null;
    expandedPointerInside = false;
    capsuleBounds = null;
    if (!gameHudEnabled) {
      expanded = false;
      island.setFocusable(false);
      island.setBounds(standardIslandBounds(screen.getPrimaryDisplay(), COLLAPSED_ISLAND_HEIGHT));
    }
    mouseEventsIgnored = null;
    setIslandIgnoreMouseEvents(true);
    startPointerPolling();
    sendToRenderer('island:media', latestMediaState);
    sendToRenderer('island:provider-status', latestProviderStatus);
    sendToRenderer('island:metrics', { ...lastMetrics, fps: fpsValue, fpsAvailable: fpsValue !== null });
    sendToRenderer('island:update-status', latestUpdateStatus);
    sendToRenderer('island:reminders', reminders);
    sendToRenderer('island:volume', latestVolumeState);
  });
  if (app.isPackaged) island.loadFile(path.join(__dirname, '../dist/index.html'));
  else island.loadURL(devUrl);
  island.once('ready-to-show', () => {
    island?.showInactive();
    enforceIslandOnTop();
  });
  island.on('closed', () => { island = null; });
}

function createTray() {
  const iconPath = path.join(app.getAppPath(), 'assets', 'dynamic-island.ico');
  const icon = fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : nativeImage.createFromDataURL('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL/nwAAAABJRU5ErkJggg==');
  tray = new Tray(icon);
  tray.setToolTip('Dynamic Island');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Открыть остров', click: () => sendToRenderer('island:toggle-expanded') },
    { label: 'Настройки', click: () => sendToRenderer('island:open-settings') },
    { type: 'separator' },
    { label: 'Выход', click: () => app.quit() },
  ]));
  tray.on('click', () => sendToRenderer('island:toggle-expanded'));
}

function providerPath(name: string) {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'providers', name)
    : path.resolve('dist-native', name);
}

function scheduleProviderRestart(reason: string) {
  if (shuttingDown || providerRestartTimer) return;
  providerRestartAttempts += 1;
  const delay = Math.min(30_000, 1_000 * 2 ** Math.min(providerRestartAttempts - 1, 5));
  latestProviderStatus = { mediaAvailable: false, metricsAvailable: false, reason: `${reason}; restart in ${Math.ceil(delay / 1000)}s` };
  sendToRenderer('island:provider-status', latestProviderStatus);
  providerRestartTimer = setTimeout(() => {
    providerRestartTimer = null;
    startWindowsProvider();
  }, delay);
  providerRestartTimer.unref();
}

function startWindowsProvider() {
  if (shuttingDown || mediaProvider) return;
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
  providerStartedAt = Date.now();
  let buffer = '';
  mediaProvider.stdout.on('data', chunk => {
    buffer += chunk.toString();
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || '';
    for (const line of lines) {
      try {
        const data = JSON.parse(line) as Record<string, unknown>;
        if (data.type === 'foreground-app') {
          const processName = String(data.name || '').toLowerCase();
          const browserProcesses = new Set(['arc', 'brave', 'browser', 'chrome', 'chromium', 'firefox', 'librewolf', 'msedge', 'opera', 'opera_gx', 'vivaldi', 'waterfox']);
          const nextBrowserForeground = browserProcesses.has(processName);
          if (nextBrowserForeground !== browserForeground) {
            browserForeground = nextBrowserForeground;
            repositionStandardIsland();
          }
        } else if (data.type === 'metrics') {
          lastMetrics = data;
          const merged = { ...data, fps: fpsValue, fpsAvailable: fpsValue !== null };
          sendToRenderer('island:metrics', merged);
          const pid = Number(data.foregroundPid || 0);
          if (gameHudEnabled && gameHudDisplay === 'metrics' && pid && pid !== presentMonPid) startPresentMon(pid);
          else if ((!gameHudEnabled || gameHudDisplay !== 'metrics') && presentMon) stopPresentMon();
        } else if (data.type === 'media') {
          const identity = [data.sourceAppUserModelId, data.title, data.artist, data.album].map(value => String(value || '')).join('\u0000');
          const trackChanged = identity !== lastMediaIdentity;
          const artworkUnchanged = !trackChanged && Boolean(data.artwork) && data.artwork === latestMediaState.artwork;
          if (trackChanged) lastForwardedTimeline = {};
          latestMediaState = data;
          lastMediaIdentity = identity;
          if (artworkUnchanged) {
            const withoutArtwork = { ...data };
            delete withoutArtwork.artwork;
            sendToRenderer('island:media', withoutArtwork);
          } else sendToRenderer('island:media', data);
        }
        else if (data.type === 'media-timeline') {
          latestMediaState = { ...latestMediaState, ...data };
          const position = typeof data.position === 'number' ? data.position : undefined;
          const duration = typeof data.duration === 'number' ? data.duration : undefined;
          const isPlaying = typeof data.isPlaying === 'boolean' ? data.isPlaying : undefined;
          const canSeek = typeof data.canSeek === 'boolean' ? data.canSeek : undefined;
          const seekCompleted = data.seekCompleted === true;
          const changed = position !== lastForwardedTimeline.position || duration !== lastForwardedTimeline.duration || isPlaying !== lastForwardedTimeline.isPlaying || canSeek !== lastForwardedTimeline.canSeek;
          // The provider already reports on its one-second cadence. A second throttle here
          // could randomly drop alternate updates when the two timers drift out of phase.
          if (expanded && (changed || seekCompleted)) {
            sendToRenderer('island:media-timeline', data);
            lastForwardedTimeline = { position, duration, isPlaying, canSeek };
          }
        }
        else if (data.type === 'volume') { latestVolumeState = data; sendToRenderer('island:volume', data); }
        else if (data.type === 'provider') { latestProviderStatus = data; sendToRenderer('island:provider-status', data); }
      } catch { /* ignore incomplete/non-JSON provider output */ }
    }
  });
  mediaProvider.on('error', error => {
    mediaProvider = null;
    scheduleProviderRestart(`Provider error: ${error.message}`);
  });
  mediaProvider.on('exit', (code, signal) => {
    mediaProvider = null;
    if (Date.now() - providerStartedAt >= 60_000) providerRestartAttempts = 0;
    if (!shuttingDown) scheduleProviderRestart(`Provider stopped (${code ?? signal ?? 'unknown'})`);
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

function captureSelectedText() {
  const previousClipboardText = clipboard.readText();
  const script = "$shell = New-Object -ComObject WScript.Shell; $shell.SendKeys('^c')";
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', script], { windowsHide: true, timeout: 5000 }, error => {
    if (error) {
      sendToRenderer('island:translate-hotkey', { error: 'Не удалось скопировать выделение. Введите текст вручную.' });
      return;
    }
    setTimeout(() => {
      const selectedText = clipboard.readText().trim();
      if (selectedText && selectedText !== previousClipboardText) {
        clipboard.writeText(previousClipboardText);
        sendToRenderer('island:translate-hotkey', { text: selectedText });
      } else {
        sendToRenderer('island:translate-hotkey', { error: 'Сначала выделите текст, затем нажмите Ctrl + Alt + T.' });
      }
    }, 180);
  });
}

async function translateText(rawText: unknown) {
  const text = typeof rawText === 'string' ? rawText.trim() : '';
  if (!text) return { error: 'Введите текст для перевода.' };
  if (text.length > 5000) return { error: 'Слишком длинный текст. Максимум — 5 000 символов.' };
  try {
    const endpoint = new URL('https://translate.googleapis.com/translate_a/single');
    endpoint.searchParams.set('client', 'gtx');
    endpoint.searchParams.set('sl', 'auto');
    endpoint.searchParams.set('tl', 'ru');
    endpoint.searchParams.set('dt', 't');
    endpoint.searchParams.set('q', text);
    const response = await fetch(endpoint, { signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`Сервис перевода ответил с кодом ${response.status}.`);
    const payload: unknown = await response.json();
    if (!Array.isArray(payload) || !Array.isArray(payload[0])) throw new Error('Сервис вернул ответ в неизвестном формате.');
    const translated = payload[0].map((segment: unknown) => Array.isArray(segment) ? String(segment[0] ?? '') : '').join('').trim();
    if (!translated) throw new Error('Не удалось получить перевод.');
    return { text: translated };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Неизвестная ошибка';
    return { error: `Перевод недоступен: ${message}` };
  }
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

const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) app.quit();
else app.on('second-instance', () => {
  island?.showInactive();
  enforceIslandOnTop();
});

app.whenReady().then(() => {
  if (!hasSingleInstanceLock) return;
  app.setAppUserModelId('com.dynamicisland.desktop');
  loadReminders();
  createIsland();
  createTray();
  startWindowsProvider();
  setupAutoUpdater();
  globalShortcut.register('CommandOrControl+Alt+T', captureSelectedText);

  ipcMain.handle('settings:read', () => {
    try { return JSON.parse(fs.readFileSync(settingsPath(), 'utf8')); }
    catch { return null; }
  });
  ipcMain.handle('settings:write', (_event, settings: unknown) => {
    queueSettingsWrite(settings);
    return true;
  });
  ipcMain.handle('updates:status', () => latestUpdateStatus);
  ipcMain.handle('app:startup-status', () => {
    const available = process.platform === 'win32' && app.isPackaged;
    try { return { available, enabled: available && app.getLoginItemSettings().openAtLogin }; }
    catch { return { available, enabled: false }; }
  });
  ipcMain.handle('app:startup-set', (_event, rawEnabled: unknown) => {
    if (typeof rawEnabled !== 'boolean') throw new Error('Некорректное значение автозапуска.');
    if (process.platform !== 'win32' || !app.isPackaged) throw new Error('Автозапуск доступен в установленной версии для Windows.');
    app.setLoginItemSettings({ openAtLogin: rawEnabled, path: process.execPath });
    const enabled = app.getLoginItemSettings().openAtLogin;
    if (enabled !== rawEnabled) throw new Error('Windows не подтвердила изменение автозапуска.');
    return { available: true, enabled };
  });
  ipcMain.handle('translate:text', (_event, text: unknown) => translateText(text));
  ipcMain.handle('reminders:list', () => reminders);
  ipcMain.handle('reminders:create', (_event, rawText: unknown, rawMinutes: unknown) => {
    const text = typeof rawText === 'string' ? rawText.trim() : '';
    const minutes = Number(rawMinutes);
    if (!text || text.length > 180) throw new Error('Текст напоминания должен содержать от 1 до 180 символов.');
    if (reminders.length >= 100) throw new Error('Удалите старые напоминания, прежде чем добавить новые.');
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 10080) throw new Error('Выберите время от 1 минуты до 7 дней.');
    const reminder: Reminder = { id: randomUUID(), text, dueAt: Date.now() + minutes * 60_000, state: 'scheduled' };
    reminders.unshift(reminder);
    scheduleReminder(reminder);
    publishReminders();
    return reminders;
  });
  ipcMain.handle('reminders:resolve', (_event, rawId: unknown) => {
    const id = typeof rawId === 'string' ? rawId : '';
    const timer = reminderTimers.get(id);
    if (timer) clearTimeout(timer);
    reminderTimers.delete(id);
    reminders = reminders.filter(item => item.id !== id);
    publishReminders();
    return reminders;
  });
  ipcMain.handle('reminders:snooze', (_event, rawId: unknown) => {
    const id = typeof rawId === 'string' ? rawId : '';
    const reminder = reminders.find(item => item.id === id);
    if (!reminder) return reminders;
    reminder.dueAt = Date.now() + 5 * 60_000;
    reminder.state = 'scheduled';
    scheduleReminder(reminder);
    publishReminders();
    return reminders;
  });
  ipcMain.on('island:capsule-bounds', (_event, value: unknown) => {
    if (typeof value !== 'object' || value === null) return;
    const bounds = value as Record<string, unknown>;
    const numbers = ['left', 'right', 'top', 'bottom', 'radius'].map(key => Number(bounds[key]));
    if (numbers.every(Number.isFinite) && numbers[1] > numbers[0] && numbers[3] > numbers[2] && numbers[4] >= 0) {
      capsuleBounds = { left: numbers[0], right: numbers[1], top: numbers[2], bottom: numbers[3], radius: numbers[4] };
      if (!expanded && !gameHudEnabled) pollIslandPointer();
    }
  });
  ipcMain.on('island:expanded-pointer', (_event, interactive: boolean) => setExpandedMouseInteractive(interactive === true));
  ipcMain.on('island:text-input-focused', (_event, focused: boolean) => setIslandTextInputFocused(focused === true));
  ipcMain.on('island:click-through', (_event, enabled: boolean) => setIslandIgnoreMouseEvents(enabled));
  ipcMain.on('island:game-hud-control-bounds', (_event, rawBounds: unknown) => {
    if (typeof rawBounds !== 'object' || rawBounds === null) return;
    const bounds = rawBounds as Record<string, unknown>;
    const values = ['left', 'top', 'right', 'bottom'].map(key => Number(bounds[key]));
    if (values.every(Number.isFinite)) gameHudControlBounds = { left: values[0], top: values[1], right: values[2], bottom: values[3] };
  });
  ipcMain.on('island:browser-safe-mode', (_event, enabled: boolean) => {
    browserSafeMode = enabled === true;
    repositionStandardIsland();
  });
  ipcMain.on('island:game-hud', (_event, rawSettings: unknown) => {
    if (typeof rawSettings !== 'object' || rawSettings === null) return;
    const settings = rawSettings as Record<string, unknown>;
    const corners: GameHudCorner[] = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
    gameHudEnabled = settings.gameHudEnabled === true;
    gameHudCorner = corners.includes(settings.gameHudCorner as GameHudCorner) ? settings.gameHudCorner as GameHudCorner : 'top-right';
    gameHudDisplay = settings.gameHudDisplay === 'clock' ? 'clock' : 'metrics';
    if (gameHudEnabled) gameHudControlBounds = { left: 1, top: 1, right: 0, bottom: 0 };
    if (shrinkWindowTimer) clearTimeout(shrinkWindowTimer);
    if (!island || island.isDestroyed()) return;
    if (gameHudEnabled) {
      expanded = false;
      if (textInputFocusTimer) clearTimeout(textInputFocusTimer);
      textInputFocusTimer = null;
      island.setFocusable(false);
      island.setBounds(gameHudBounds());
      setIslandIgnoreMouseEvents(true);
      startPointerPolling();
      const pid = gameHudDisplay === 'metrics' ? Number(lastMetrics.foregroundPid || 0) : 0;
      if (pid) startPresentMon(pid); else stopPresentMon();
    } else {
      stopPresentMon();
      island.setBounds(standardIslandBounds(screen.getPrimaryDisplay(), expanded ? 700 : COLLAPSED_ISLAND_HEIGHT));
      if (expanded) setIslandIgnoreMouseEvents(false);
      startPointerPolling();
    }
  });
  ipcMain.on('island:expanded', (_event, value: boolean) => {
    expanded = value;
    if (shrinkWindowTimer) clearTimeout(shrinkWindowTimer);
    if (!island || island.isDestroyed()) return;
    if (gameHudEnabled) {
      if (value) setIslandIgnoreMouseEvents(false);
      return;
    }
    if (value) {
      stopPointerPolling(false);
      // The collapsed overlay is intentionally non-focusable. Make it focusable as soon
      // as the expanded panel opens so text/number fields can receive their first click.
      // Waiting until an input's onFocus is too late on Windows: that event never fires
      // while the native BrowserWindow still has focusable:false.
      island.setFocusable(true);
      island.setBounds(standardIslandBounds(screen.getPrimaryDisplay(), 700));
      setIslandIgnoreMouseEvents(false);
      sendToRenderer('island:media', latestMediaState);
      sendToRenderer('island:metrics', { ...lastMetrics, fps: fpsValue, fpsAvailable: fpsValue !== null });
    } else {
      startPointerPolling();
      if (textInputFocusTimer) clearTimeout(textInputFocusTimer);
      textInputFocusTimer = null;
      island.setFocusable(false);
      shrinkWindowTimer = setTimeout(() => {
        if (!expanded && island && !island.isDestroyed() && !gameHudEnabled) island.setBounds(standardIslandBounds());
        shrinkWindowTimer = null;
      }, 520);
    }
  });
  ipcMain.on('island:offset-x', (_event, value: number) => {
    islandOffsetX = clampOffsetX(value);
    if (gameHudEnabled) return;
    if (island && !island.isDestroyed()) animateIslandBounds(standardIslandBounds(screen.getPrimaryDisplay(), island.getBounds().height));
  });
  ipcMain.on('island:offset-y', (_event, value: number) => {
    islandOffsetY = clampOffset(value);
    if (gameHudEnabled) return;
    if (island && !island.isDestroyed()) animateIslandBounds(standardIslandBounds(screen.getPrimaryDisplay(), island.getBounds().height));
  });
  ipcMain.on('island:drag-start', () => beginIslandDrag());
  ipcMain.on('island:drag-end', () => endIslandDrag());
  ipcMain.on('island:media-command', (_event, action: 'playPause' | 'next' | 'previous') => sendMediaCommand(action));
  ipcMain.on('island:media-seek', (_event, rawPosition: unknown) => {
    const position = Number(rawPosition);
    if (!Number.isFinite(position) || position < 0 || position > 86_400 || latestMediaState.available !== true || latestMediaState.canSeek !== true) return;
    if (mediaProvider?.stdin.writable) mediaProvider.stdin.write(`${JSON.stringify({ action: 'seek', position })}\n`);
  });
  ipcMain.on('island:set-volume', (_event, rawValue: unknown) => {
    const value = Number(rawValue);
    if (!Number.isFinite(value) || !mediaProvider?.stdin.writable) return;
    mediaProvider.stdin.write(`${JSON.stringify({ action: 'setVolume', value: Math.max(0, Math.min(100, value)) })}\n`);
  });
  ipcMain.on('island:game-mode', (_event, enabled: boolean) => {
    gameMode = enabled;
    if (mediaProvider?.stdin.writable) mediaProvider.stdin.write(`${JSON.stringify({ action: 'setGameMode', enabled })}\n`);
    if (!enabled) stopPresentMon();
  });
  ipcMain.on('island:update-install', () => autoUpdater.quitAndInstall());
  ipcMain.on('island:toggle', () => sendToRenderer('island:toggle-expanded'));
});

app.on('will-quit', () => {
  shuttingDown = true;
  try { flushPendingSettings(); } catch (error) { console.error('Could not flush settings:', error); }
  if (settingsWriteTimer) clearTimeout(settingsWriteTimer);
  if (providerRestartTimer) clearTimeout(providerRestartTimer);
  providerRestartTimer = null;
  globalShortcut.unregisterAll();
  if (pointerTimer) clearInterval(pointerTimer);
  if (islandDragTimer) clearInterval(islandDragTimer);
  if (islandMoveTimer) clearInterval(islandMoveTimer);
  if (shrinkWindowTimer) clearTimeout(shrinkWindowTimer);
  if (updateWatchdog) clearTimeout(updateWatchdog);
  if (textInputFocusTimer) clearTimeout(textInputFocusTimer);
  for (const timer of reminderTimers.values()) clearTimeout(timer);
  reminderTimers.clear();
  stopPresentMon();
  mediaProvider?.kill();
});
app.on('window-all-closed', () => { /* Keep the tray app alive on Windows. */ });
app.on('activate', () => {
  island?.showInactive();
  enforceIslandOnTop();
});
