/// <reference types="vite/client" />

interface Window {
  islandBridge?: {
    isDesktop: boolean;
    readSettings: () => Promise<Partial<IslandSettings> | null>;
    writeSettings: (settings: IslandSettings) => Promise<boolean>;
    setClickThrough: (enabled: boolean) => void;
    setExpanded: (expanded: boolean) => void;
    onTranslateHotkey: (callback: () => void) => void;
    onToggleExpanded: (callback: () => void) => void;
    onOpenSettings: (callback: () => void) => void;
  };
}

interface IslandSettings {
  theme: string;
  accent: string;
  radius: number;
  font: string;
  snow: boolean;
  autoExpand: boolean;
}
