/// <reference types="vite/client" />

interface MediaState {
  available: boolean;
  title?: string;
  artist?: string;
  album?: string;
  artwork?: string | null;
  isPlaying?: boolean;
  position?: number;
  duration?: number;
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
  offsetY: number;
  font: string;
  snow: boolean;
  autoExpand: boolean;
}
interface Window {
  islandBridge?: {
    isDesktop: boolean;
    readSettings: () => Promise<Partial<IslandSettings> | null>;
    writeSettings: (settings: IslandSettings) => Promise<boolean>;
    checkForUpdates: () => Promise<UpdateStatus>;
    getUpdateStatus: () => Promise<UpdateStatus>;
    installUpdate: () => void;
    setClickThrough: (enabled: boolean) => void;
    setExpanded: (expanded: boolean) => void;
    setOffsetY: (offset: number) => void;
    setGameMode: (enabled: boolean) => void;
    mediaCommand: (action: 'playPause' | 'next' | 'previous') => void;
    onTranslateHotkey: (callback: () => void) => () => void;
    onToggleExpanded: (callback: () => void) => () => void;
    onOpenSettings: (callback: () => void) => () => void;
    onMedia: (callback: (payload: MediaState) => void) => () => void;
    onMediaTimeline: (callback: (payload: Partial<MediaState>) => void) => () => void;
    onMetrics: (callback: (payload: SystemMetrics) => void) => () => void;
    onProviderStatus: (callback: (payload: ProviderStatus) => void) => () => void;
    onUpdateStatus: (callback: (payload: UpdateStatus) => void) => () => void;
  };
}
