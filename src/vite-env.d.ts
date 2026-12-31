/// <reference types="vite/client" />

interface MediaState {
  available: boolean;
  sourceAppUserModelId?: string;
  title?: string;
  artist?: string;
  album?: string;
  artwork?: string | null;
  isPlaying?: boolean;
  position?: number;
  duration?: number;
  canSeek?: boolean;
}
interface SystemMetrics {
  cpu: number | null;
  gpu: number | null;
  ram: number | null;
  ping: number | null;
  fps: number | null;
  fpsAvailable: boolean;
  foregroundPid?: number;
  fpsReason?: string;
}
interface ProviderStatus {
  mediaAvailable?: boolean;
  metricsAvailable?: boolean;
  reason?: string;
}
interface Reminder {
  id: string;
  text: string;
  dueAt: number;
  state: 'scheduled' | 'due';
}
interface TranslationResult {
  text?: string;
  error?: string;
}
interface StartupStatus {
  available: boolean;
  enabled: boolean;
}
interface UpdateStatus {
  state: 'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'downloaded' | 'error' | 'dev-mode';
  version?: string;
  currentVersion?: string;
  percent?: number;
  transferred?: number;
  total?: number;
  message?: string;
}
interface IslandSettings {
  theme: string;
  accent: string;
  radius: number;
  offsetX: number;
  offsetY: number;
  font: string;
  snow: boolean;
  seasonalLights: boolean;
  seasonalPalette: 'warm' | 'classic' | 'ice';
  seasonalBrightness: number;
  seasonalTint: string;
  seasonalTintOpacity: number;
  autoExpand: boolean;
  gameHudEnabled: boolean;
  gameHudCorner: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
  gameHudDisplay: 'metrics' | 'clock';
  browserSafeMode: boolean;
}
interface Window {
  islandBridge?: {
    isDesktop: boolean;
    readSettings: () => Promise<Partial<IslandSettings> | null>;
    writeSettings: (settings: IslandSettings) => Promise<boolean>;
    checkForUpdates: () => Promise<UpdateStatus>;
    getUpdateStatus: () => Promise<UpdateStatus>;
    getLaunchAtStartup: () => Promise<StartupStatus>;
    setLaunchAtStartup: (enabled: boolean) => Promise<StartupStatus>;
    translateText: (text: string) => Promise<TranslationResult>;
    listReminders: () => Promise<Reminder[]>;
    createReminder: (text: string, minutes: number) => Promise<Reminder[]>;
    resolveReminder: (id: string) => Promise<Reminder[]>;
    snoozeReminder: (id: string) => Promise<Reminder[]>;
    installUpdate: () => void;
    setClickThrough: (enabled: boolean) => void;
    setCapsuleBounds: (bounds: { left: number; right: number; top: number; bottom: number; radius: number }) => void;
    setExpandedMouseInteractive: (interactive: boolean) => void;
    setTextInputFocused: (focused: boolean) => void;
    setExpanded: (expanded: boolean) => void;
    setOffsetX: (offset: number) => void;
    setOffsetY: (offset: number) => void;
    beginIslandDrag: () => void;
    endIslandDrag: () => void;
    onIslandPosition: (callback: (position: { offsetX: number; offsetY: number }) => void) => () => void;
    setGameMode: (enabled: boolean) => void;
    setGameHud: (settings: Pick<IslandSettings, 'gameHudEnabled' | 'gameHudCorner' | 'gameHudDisplay'>) => void;
    setGameHudControlBounds: (bounds: { left: number; top: number; right: number; bottom: number }) => void;
    setBrowserSafeMode: (enabled: boolean) => void;
    mediaCommand: (action: 'playPause' | 'next' | 'previous') => void;
    seekMedia: (position: number) => void;
    setVolume: (value: number) => void;
    onTranslateHotkey: (callback: (payload: { text?: string; error?: string }) => void) => () => void;
    onToggleExpanded: (callback: () => void) => () => void;
    onOpenSettings: (callback: () => void) => () => void;
    onReminders: (callback: (payload: Reminder[]) => void) => () => void;
    onOpenReminders: (callback: () => void) => () => void;
    onMedia: (callback: (payload: MediaState) => void) => () => void;
    onMediaTimeline: (callback: (payload: Partial<MediaState> & { seekCompleted?: boolean }) => void) => () => void;
    onVolume: (callback: (payload: { value?: number; available?: boolean; message?: string }) => void) => () => void;
    onMetrics: (callback: (payload: SystemMetrics) => void) => () => void;
    onProviderStatus: (callback: (payload: ProviderStatus) => void) => () => void;
    onUpdateStatus: (callback: (payload: UpdateStatus) => void) => () => void;
  };
}
