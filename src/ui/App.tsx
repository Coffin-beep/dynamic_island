import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity, ArrowUpRight, Bell, Check, ChevronDown, CircleHelp, Cpu, Disc3,
  Gamepad2, Languages, Minus, Monitor, Moon, MoreHorizontal, Music2, Pause, Play, Plus,
  Quote, RotateCcw, Settings2, SkipBack, SkipForward, Sparkles, Sun, Timer, Volume2, X,
} from 'lucide-react';
import { isPointInsideRoundedRect } from '../../electron/capsuleGeometry';
import { MediaSeekControl } from './MediaSeekControl';
import { shouldAcceptMediaPosition } from './mediaTimeline';

type Theme = 'midnight' | 'light' | 'glass' | 'neon' | 'terminal';
const defaults: IslandSettings = { theme: 'midnight', accent: '#a7f36a', radius: 15, offsetX: 0, offsetY: 0, font: 'Segoe UI Variable, Segoe UI, sans-serif', snow: false, seasonalLights: false, seasonalPalette: 'warm', seasonalBrightness: 72, seasonalTint: '#6f8caf', seasonalTintOpacity: 0, autoExpand: true, gameHudEnabled: false, gameHudCorner: 'top-right', gameHudDisplay: 'metrics', browserSafeMode: true };
const quotes = [
  'Маленький шаг — тоже движение.',
  'Пауза — часть хорошего ритма.',
  'Сначала главное, потом остальное.',
  'Спокойный темп ведёт к цели.',
];
const themes: { id: Theme; label: string; icon: typeof Moon; color: string }[] = [
  { id: 'midnight', label: 'Ночь', icon: Moon, color: '#17191e' },
  { id: 'light', label: 'Свет', icon: Sun, color: '#f4f4f2' },
  { id: 'glass', label: 'Стекло', icon: Sparkles, color: '#252a34' },
  { id: 'neon', label: 'Неон', icon: Activity, color: '#140d24' },
  { id: 'terminal', label: 'Терминал', icon: Monitor, color: '#07120c' },
];

function isPointerInsideElement(element: HTMLElement, clientX: number, clientY: number) {
  const rect = element.getBoundingClientRect();
  const scale = element.offsetWidth > 0 ? rect.width / element.offsetWidth : 1;
  const radius = Math.min(Number.parseFloat(getComputedStyle(element).borderTopLeftRadius) * scale || 0, rect.width / 2, rect.height / 2);
  return isPointInsideRoundedRect(clientX, clientY, {
    left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, radius,
  });
}

function App() {
  const [settings, setSettings] = useState<IslandSettings>(defaults);
  const [settingsLoaded, setSettingsLoaded] = useState(() => !window.islandBridge?.isDesktop);
  const settingsRef = useRef(settings);
  const capsuleDragRef = useRef<{ pointerId: number; startX: number; startY: number; moved: boolean } | null>(null);
  const suppressCapsuleClickRef = useRef(false);
  const hoverExpandTimerRef = useRef<number | undefined>(undefined);
  const [expanded, setExpanded] = useState(false);
  const [panelHasBeenOpened, setPanelHasBeenOpened] = useState(false);
  const panelContentMounted = expanded || panelHasBeenOpened;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsOpenRef = useRef(settingsOpen);
  settingsOpenRef.current = settingsOpen;
  const [settingsTab, setSettingsTab] = useState<'appearance' | 'behavior' | 'updates'>('appearance');
  const [playing, setPlaying] = useState(false);
  const [media, setMedia] = useState<MediaState>({ available: false });
  const mediaPositionUpdatedAtRef = useRef(Date.now());
  const mediaPositionRef = useRef(0);
  const mediaPlayingRef = useRef(false);
  const [seekPreview, setSeekPreview] = useState<number | null>(null);
  const seekPreviewTimeoutRef = useRef<number | undefined>(undefined);
  const [metrics, setMetrics] = useState<SystemMetrics>({ cpu: null, gpu: null, ram: null, ping: null, fps: null, fpsAvailable: false });
  const [providerStatus, setProviderStatus] = useState<ProviderStatus>({});
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus>({ state: 'idle' });
  const [startupStatus, setStartupStatus] = useState<StartupStatus>({ available: false, enabled: false });
  const [startupBusy, setStartupBusy] = useState(false);
  const [startupError, setStartupError] = useState('');
  const [volume, setVolume] = useState(64);
  const [volumeAvailable, setVolumeAvailable] = useState(false);
  const [volumeError, setVolumeError] = useState('');
  const volumeCommandTimer = useRef<number | undefined>(undefined);
  const [seconds, setSeconds] = useState(0);
  const [timerOn, setTimerOn] = useState(false);
  const [timerMinutes, setTimerMinutes] = useState('5');
  const timerDurationMinutes = Math.min(180, Math.max(1, Number.parseInt(timerMinutes, 10) || 1));
  const timerAudioRef = useRef<AudioContext | null>(null);
  const timerNoticeTimeout = useRef<number | undefined>(undefined);
  const [trackSeconds, setTrackSeconds] = useState(92);
  const [notice, setNotice] = useState('');
  const [clock, setClock] = useState(new Date());
  const [activeTab, setActiveTab] = useState<'overview' | 'game' | 'timer'>('overview');
  const [quoteIndex, setQuoteIndex] = useState(0);
  const [translationOpen, setTranslationOpen] = useState(false);
  const [translationInput, setTranslationInput] = useState('');
  const [translationOutput, setTranslationOutput] = useState('');
  const [translationError, setTranslationError] = useState('');
  const [translateBusy, setTranslateBusy] = useState(false);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [reminderOpen, setReminderOpen] = useState(false);
  const [reminderText, setReminderText] = useState('');
  const [reminderMinutes, setReminderMinutes] = useState(25);
  const [reminderError, setReminderError] = useState('');
  const receiveReminders = useCallback((next: Reminder[]) => setReminders(next), []);

  const time = useMemo(() => clock.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }), [clock]);
  const date = useMemo(() => clock.toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'short' }), [clock]);

  const unlockTimerAudio = () => {
    try {
      if (!window.AudioContext) return;
      const context = timerAudioRef.current ?? new window.AudioContext({ latencyHint: 'interactive' });
      timerAudioRef.current = context;
      if (context.state === 'suspended') void context.resume().catch(() => undefined);
    } catch { /* The timer still works silently if audio is unavailable. */ }
  };
  const playTimerChime = () => {
    const context = timerAudioRef.current;
    if (!context || context.state !== 'running') return;
    const startAt = context.currentTime + 0.03;
    [659.25, 783.99, 987.77].forEach((frequency, index) => {
      const start = startAt + index * 0.16;
      const oscillator = context.createOscillator();
      const envelope = context.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(frequency, start);
      envelope.gain.setValueAtTime(0.0001, start);
      envelope.gain.exponentialRampToValueAtTime(0.025, start + 0.025);
      envelope.gain.exponentialRampToValueAtTime(0.0001, start + 0.48);
      oscillator.connect(envelope);
      envelope.connect(context.destination);
      oscillator.start(start);
      oscillator.stop(start + 0.5);
    });
  };

  useEffect(() => {
    const bridge = window.islandBridge;
    if (bridge?.isDesktop) bridge.readSettings().then(saved => {
      if (saved) { const next = { ...defaults, ...saved }; settingsRef.current = next; setSettings(next); }
    }).catch(() => undefined).finally(() => setSettingsLoaded(true));
    let clockId: number | undefined;
    const clockTimeout = window.setTimeout(() => {
      setClock(new Date());
      clockId = window.setInterval(() => setClock(new Date()), 60_000);
    }, 60_000 - (Date.now() % 60_000));
    const unsubscribers = bridge ? [
      bridge.onMedia(payload => {
        if (typeof payload.position === 'number' && Number.isFinite(payload.position)) {
          mediaPositionRef.current = payload.position;
          mediaPositionUpdatedAtRef.current = Date.now();
        }
        mediaPlayingRef.current = Boolean(payload.isPlaying);
        if (seekPreviewTimeoutRef.current !== undefined) window.clearTimeout(seekPreviewTimeoutRef.current);
        seekPreviewTimeoutRef.current = undefined;
        setSeekPreview(null);
        setMedia(current => ({ ...payload, artwork: payload.artwork === undefined ? (payload.available ? current.artwork : undefined) : payload.artwork }));
      }),
      bridge.onMediaTimeline(timeline => {
        const now = Date.now();
        const isPlaying = typeof timeline.isPlaying === 'boolean' ? timeline.isPlaying : mediaPlayingRef.current;
        const acceptPosition = typeof timeline.position === 'number'
          && shouldAcceptMediaPosition(mediaPositionRef.current, timeline.position, mediaPlayingRef.current, isPlaying, timeline.seekCompleted === true);
        if (acceptPosition && typeof timeline.position === 'number') {
          mediaPositionRef.current = timeline.position;
          mediaPositionUpdatedAtRef.current = now;
        }
        mediaPlayingRef.current = isPlaying;
        if (timeline.seekCompleted) {
          if (seekPreviewTimeoutRef.current !== undefined) window.clearTimeout(seekPreviewTimeoutRef.current);
          seekPreviewTimeoutRef.current = undefined;
          setSeekPreview(null);
        }
        setMedia(current => current.available ? {
          ...current,
          ...timeline,
          ...(!acceptPosition && typeof current.position === 'number' ? { position: current.position } : {}),
        } : current);
      }),
      bridge.onMetrics(payload => { if (!settingsRef.current.gameHudEnabled || settingsRef.current.gameHudDisplay === 'metrics') setMetrics(current => metricsEqual(current, payload) ? current : payload); }), bridge.onProviderStatus(setProviderStatus), bridge.onUpdateStatus(setUpdateStatus), bridge.onReminders(receiveReminders), bridge.onVolume(payload => { setVolumeAvailable(Boolean(payload.available)); setVolumeError(payload.message || ''); if (typeof payload.value === 'number' && Number.isFinite(payload.value)) setVolume(Math.round(payload.value)); }),
    ] : [];
    bridge?.getUpdateStatus().then(setUpdateStatus).catch(() => undefined);
    bridge?.getLaunchAtStartup().then(setStartupStatus).catch(() => undefined);
    bridge?.listReminders().then(receiveReminders).catch(() => undefined);
    return () => { window.clearTimeout(clockTimeout); if (clockId) window.clearInterval(clockId); if (seekPreviewTimeoutRef.current !== undefined) window.clearTimeout(seekPreviewTimeoutRef.current); unsubscribers.forEach(unsubscribe => unsubscribe()); };
  }, []);

  useEffect(() => {
    if (!settingsLoaded) return;
    const capsule = document.querySelector<HTMLElement>('.capsule');
    const bridge = window.islandBridge;
    if (!capsule || !bridge) return;
    let previousBounds = '';
    const reportBounds = () => {
      const rect = capsule.getBoundingClientRect();
      const scale = capsule.offsetWidth > 0 ? rect.width / capsule.offsetWidth : 1;
      const radius = Math.min(Number.parseFloat(getComputedStyle(capsule).borderTopLeftRadius) * scale || 0, rect.width / 2, rect.height / 2);
      const values = [rect.left, rect.right, rect.top, rect.bottom, radius];
      const signature = values.map(value => Math.round(value * 2) / 2).join(':');
      if (signature === previousBounds) return;
      previousBounds = signature;
      bridge.setCapsuleBounds({ left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, radius });
    };
    reportBounds();
    const observer = new ResizeObserver(reportBounds);
    observer.observe(capsule);
    window.addEventListener('resize', reportBounds);
    window.addEventListener('mousemove', reportBounds, { passive: true });
    return () => { observer.disconnect(); window.removeEventListener('resize', reportBounds); window.removeEventListener('mousemove', reportBounds); };
  }, [settingsLoaded]);

  useEffect(() => {
    const panel = document.querySelector<HTMLElement>('.expanded-panel');
    const capsule = document.querySelector<HTMLElement>('.capsule');
    const bridge = window.islandBridge;
    if (!expanded || !panel || !capsule || !bridge) return;
    let lastInteractive: boolean | undefined;
    let collapseTimer: number | undefined;
    const cancelCollapse = () => {
      if (collapseTimer !== undefined) window.clearTimeout(collapseTimer);
      collapseTimer = undefined;
    };
    const scheduleCollapse = () => {
      if (settingsOpenRef.current || collapseTimer !== undefined) return;
      collapseTimer = window.setTimeout(() => {
        collapseTimer = undefined;
        if (!settingsOpenRef.current) setExpanded(false);
      }, 140);
    };
    const reportPointer = (event: MouseEvent) => {
      const inside = isPointerInsideElement(panel, event.clientX, event.clientY)
        || isPointerInsideElement(capsule, event.clientX, event.clientY);
      if (inside) cancelCollapse();
      else scheduleCollapse();
      if (inside !== lastInteractive) {
        lastInteractive = inside;
        bridge.setExpandedMouseInteractive(inside);
      }
    };
    const onLeave = () => {
      lastInteractive = false;
      bridge.setExpandedMouseInteractive(false);
      scheduleCollapse();
    };
    window.addEventListener('mousemove', reportPointer);
    document.documentElement.addEventListener('mouseleave', onLeave);
    return () => {
      cancelCollapse();
      window.removeEventListener('mousemove', reportPointer);
      document.documentElement.removeEventListener('mouseleave', onLeave);
    };
  }, [expanded, settings.gameHudEnabled]);

  useEffect(() => () => {
    if (volumeCommandTimer.current !== undefined) window.clearTimeout(volumeCommandTimer.current);
    if (hoverExpandTimerRef.current !== undefined) window.clearTimeout(hoverExpandTimerRef.current);
    if (capsuleDragRef.current) window.islandBridge?.endIslandDrag();
    document.body.classList.remove('island-dragging');
  }, []);

  useEffect(() => {
    if (!timerOn) return;
    const id = window.setInterval(() => setSeconds(remaining => Math.max(0, remaining - 1)), 1000);
    return () => window.clearInterval(id);
  }, [timerOn]);

  useEffect(() => {
    if (!timerOn || seconds !== 0) return;
    setTimerOn(false);
    setNotice('Таймер завершён');
    playTimerChime();
    if (timerNoticeTimeout.current !== undefined) window.clearTimeout(timerNoticeTimeout.current);
    timerNoticeTimeout.current = window.setTimeout(() => setNotice(''), 5000);
  }, [seconds, timerOn]);

  useEffect(() => () => {
    if (timerNoticeTimeout.current !== undefined) window.clearTimeout(timerNoticeTimeout.current);
    if (timerAudioRef.current && timerAudioRef.current.state !== 'closed') void timerAudioRef.current.close();
  }, []);

  useEffect(() => { if (settingsLoaded) window.islandBridge?.setExpanded(expanded); }, [expanded, settingsLoaded]);
  useEffect(() => {
    if (expanded) { setPanelHasBeenOpened(true); return; }
    if (!panelHasBeenOpened) return;
    const timeout = window.setTimeout(() => setPanelHasBeenOpened(false), 520);
    return () => window.clearTimeout(timeout);
  }, [expanded, panelHasBeenOpened]);
  useEffect(() => { if (settingsLoaded) window.islandBridge?.setOffsetX(settings.offsetX); }, [settings.offsetX, settingsLoaded]);
  useEffect(() => { if (settingsLoaded) window.islandBridge?.setOffsetY(settings.offsetY); }, [settings.offsetY, settingsLoaded]);
  useEffect(() => {
    if (!settingsLoaded) return;
    const metricsEnabled = settings.gameHudEnabled ? settings.gameHudDisplay === 'metrics' : activeTab === 'game';
    window.islandBridge?.setGameMode(metricsEnabled);
  }, [activeTab, settings.gameHudEnabled, settings.gameHudDisplay, settingsLoaded]);
  useEffect(() => {
    document.body.classList.toggle('game-hud-mode', settings.gameHudEnabled);
    return () => document.body.classList.remove('game-hud-mode');
  }, [settings.gameHudEnabled]);
  useEffect(() => {
    if (!settingsLoaded) return;
    window.islandBridge?.setGameHud({ gameHudEnabled: settings.gameHudEnabled, gameHudCorner: settings.gameHudCorner, gameHudDisplay: settings.gameHudDisplay });
  }, [settings.gameHudEnabled, settings.gameHudCorner, settings.gameHudDisplay, settingsLoaded]);
  useEffect(() => {
    if (settingsLoaded) window.islandBridge?.setBrowserSafeMode(settings.browserSafeMode);
  }, [settings.browserSafeMode, settingsLoaded]);
  useEffect(() => {
    if (settingsLoaded && settings.gameHudEnabled) { setExpanded(false); setSettingsOpen(false); }
  }, [settings.gameHudEnabled, settingsLoaded]);
  useEffect(() => {
    const bridge = window.islandBridge;
    if (!bridge) return;
    const unsubscribers = [
      bridge.onTranslateHotkey(payload => {
        disableGameHud(); setExpanded(true); setSettingsOpen(false); setActiveTab('overview'); setTranslationOpen(true); setReminderOpen(false);
        if (payload.text) {
          setTranslationInput(payload.text);
          setTranslationError('');
        } else setTranslationError(payload.error || 'Выделите текст для перевода.');
      }),
      bridge.onToggleExpanded(() => {
        if (settingsRef.current.gameHudEnabled) { disableGameHud(); setExpanded(true); setSettingsOpen(true); setActiveTab('overview'); }
        else setExpanded(value => !value);
      }),
      bridge.onOpenSettings(() => { disableGameHud(); setExpanded(true); setSettingsOpen(true); setActiveTab('overview'); }),
      bridge.onOpenReminders(() => { disableGameHud(); setExpanded(true); setSettingsOpen(false); setActiveTab('overview'); setTranslationOpen(false); setReminderOpen(true); }),
    ];
    return () => unsubscribers.forEach(unsubscribe => unsubscribe());
  }, []);

  useEffect(() => {
    if (settings.gameHudEnabled || settingsOpen || !expanded || activeTab !== 'overview') return;
    const id = window.setInterval(() => setQuoteIndex(index => (index + 1) % quotes.length), 35_000);
    return () => window.clearInterval(id);
  }, [activeTab, expanded, settings.gameHudEnabled, settingsOpen]);

  const persist = (next: IslandSettings) => {
    settingsRef.current = next;
    setSettings(next);
    window.islandBridge?.writeSettings(next);
  };
  useEffect(() => {
    const unsubscribe = window.islandBridge?.onIslandPosition(position => persist({ ...settingsRef.current, ...position }));
    return () => unsubscribe?.();
  }, []);
  const disableGameHud = () => {
    const current = settingsRef.current;
    if (!current.gameHudEnabled) return;
    persist({ ...current, gameHudEnabled: false });
  };
  useEffect(() => {
    if (!settingsLoaded || !reminders.some(reminder => reminder.state === 'due')) return;
    disableGameHud();
    setExpanded(true);
    setSettingsOpen(false);
    setActiveTab('overview');
    setTranslationOpen(false);
    setReminderOpen(true);
  }, [reminders, settingsLoaded]);
  const openTranslation = () => {
    setExpanded(true); setSettingsOpen(false); setActiveTab('overview'); setTranslationOpen(true); setReminderOpen(false); setTranslationError('');
  };
  const translateSelectedText = useCallback(async (rawText: string) => {
    const text = rawText.trim();
    if (!text) { setTranslationError('Введите текст для перевода.'); return; }
    setTranslateBusy(true); setTranslationError(''); setTranslationOutput('');
    try {
      const result = await window.islandBridge?.translateText(text);
      if (result?.error) setTranslationError(result.error);
      else if (result?.text) setTranslationOutput(result.text);
      else setTranslationError('Перевод доступен в установленной версии приложения.');
    } catch (error) {
      setTranslationError(error instanceof Error ? error.message : 'Не удалось выполнить перевод.');
    } finally { setTranslateBusy(false); }
  }, []);
  const createReminder = async (event: React.FormEvent) => {
    event.preventDefault();
    setReminderError('');
    try {
      const next = await window.islandBridge?.createReminder(reminderText, reminderMinutes);
      if (!next) { setReminderError('Создание напоминаний доступно в установленной версии приложения.'); return; }
      setReminders(next); setReminderText(''); setReminderOpen(false);
    } catch (error) { setReminderError(error instanceof Error ? error.message : 'Не удалось создать напоминание.'); }
  };
  const resolveReminder = async (id: string) => {
    const next = await window.islandBridge?.resolveReminder(id);
    if (next) setReminders(next);
  };
  const snoozeReminder = async (id: string) => {
    const next = await window.islandBridge?.snoozeReminder(id);
    if (next) setReminders(next);
  };
  const update = (key: keyof IslandSettings, value: string | number | boolean) => persist({ ...settings, [key]: value });
  const beginCapsuleDrag = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || event.pointerType !== 'mouse' || settings.gameHudEnabled) return;
    if (hoverExpandTimerRef.current !== undefined) window.clearTimeout(hoverExpandTimerRef.current);
    hoverExpandTimerRef.current = undefined;
    capsuleDragRef.current = { pointerId: event.pointerId, startX: event.screenX, startY: event.screenY, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
    window.islandBridge?.beginIslandDrag();
  };
  const moveCapsuleDrag = (event: React.PointerEvent<HTMLButtonElement>) => {
    const drag = capsuleDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const deltaX = event.screenX - drag.startX;
    const deltaY = event.screenY - drag.startY;
    if (!drag.moved && Math.hypot(deltaX, deltaY) < 5) return;
    drag.moved = true;
    document.body.classList.add('island-dragging');
  };
  const finishCapsuleDrag = (event: React.PointerEvent<HTMLButtonElement>, cancelled = false) => {
    const drag = capsuleDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    capsuleDragRef.current = null;
    document.body.classList.remove('island-dragging');
    if (drag.moved && !cancelled) {
      suppressCapsuleClickRef.current = true;
      window.setTimeout(() => { suppressCapsuleClickRef.current = false; }, 0);
    }
    window.islandBridge?.endIslandDrag();
  };
  const fmt = (n: number) => `${String(Math.floor(Math.max(0, n) / 60)).padStart(2, '0')}:${String(Math.floor(Math.max(0, n) % 60)).padStart(2, '0')}`;
  const activePlaying = media.available ? Boolean(media.isPlaying) : playing;
  const timerVisible = timerOn || seconds > 0;
  const timerDisplaySeconds = timerOn || seconds > 0 ? seconds : notice === 'Таймер завершён' ? 0 : timerDurationMinutes * 60;
  const timerProgress = Math.min(100, timerDisplaySeconds / (timerDurationMinutes * 60) * 100);
  const capsuleHasStatus = timerVisible || media.available;
  const shownTrack = media.available ? media.title || media.artist || 'Без названия' : 'Нет системного трека';
  const shownArtist = media.available ? [media.title ? media.artist : '', media.album].filter(Boolean).join(' · ') || 'Медиасессия Windows' : 'Запустите музыку для управления';
  const shownPosition = media.available ? (media.position ?? 0) : trackSeconds;
  const shownDuration = media.available ? (media.duration || 0) : 240;
  const canSeekTrack = Boolean(media.available && media.canSeek && shownDuration > 0);
  const commitSeek = (value: number) => {
    if (!canSeekTrack || !Number.isFinite(value)) return;
    const position = Math.min(shownDuration, Math.max(0, value));
    setSeekPreview(position);
    if (seekPreviewTimeoutRef.current !== undefined) window.clearTimeout(seekPreviewTimeoutRef.current);
    window.islandBridge?.seekMedia(position);
    seekPreviewTimeoutRef.current = window.setTimeout(() => { setSeekPreview(null); seekPreviewTimeoutRef.current = undefined; }, 2_000);
  };
  const setSystemVolume = (value: number) => {
    const next = Math.max(0, Math.min(100, Math.round(value)));
    setVolume(next);
    setVolumeError('');
    if (!window.islandBridge) return;
    if (volumeCommandTimer.current !== undefined) window.clearTimeout(volumeCommandTimer.current);
    volumeCommandTimer.current = window.setTimeout(() => window.islandBridge?.setVolume(next), 70);
  };
  const mediaAction = (action: 'playPause' | 'next' | 'previous') => {
    if (media.available) window.islandBridge?.mediaCommand(action);
    else if (action === 'playPause') setPlaying(value => !value);
    else setTrackSeconds(0);
  };
  const checkForUpdates = async () => {
    setUpdateStatus({ state: 'checking' });
    const result = await window.islandBridge?.checkForUpdates();
    if (result) setUpdateStatus(result);
  };
  const toggleLaunchAtStartup = async (enabled: boolean) => {
    setStartupBusy(true);
    setStartupError('');
    try {
      const result = await window.islandBridge?.setLaunchAtStartup(enabled);
      if (!result) throw new Error('Автозапуск доступен в установленной версии для Windows.');
      setStartupStatus(result);
    } catch (error) {
      setStartupError(error instanceof Error ? error.message : 'Не удалось изменить настройку автозапуска.');
      setStartupStatus(current => ({ ...current, enabled: !enabled }));
    } finally { setStartupBusy(false); }
  };
  const changeTimerMinutes = (raw: string) => {
    setTimerMinutes(raw);
    if (!timerOn && raw.trim()) {
      const value = Math.min(180, Math.max(1, Number.parseInt(raw, 10) || 1));
      setSeconds(value * 60);
      setNotice('');
    }
  };
  const adjustTimerMinutes = (amount: number) => {
    const value = Math.min(180, Math.max(1, timerDurationMinutes + amount));
    setTimerMinutes(String(value));
    if (!timerOn) setSeconds(value * 60);
    setNotice('');
  };
  const normalizeTimerMinutes = () => {
    setTimerMinutes(String(timerDurationMinutes));
    if (!timerOn) setSeconds(timerDurationMinutes * 60);
  };
  const startTimer = () => {
    if (timerOn) { setTimerOn(false); return; }
    if (!seconds) setSeconds(timerDurationMinutes * 60);
    setNotice('');
    unlockTimerAudio();
    setTimerOn(true);
  };
  const dueReminder = reminders.find(reminder => reminder.state === 'due');

  if (!settingsLoaded) return null;

  return (
    <main className={`desktop-stage theme-${settings.theme} ${(settings.snow || settings.seasonalLights || settings.seasonalTintOpacity > 0) ? 'seasonal' : ''} seasonal-palette-${settings.seasonalPalette} ${settings.gameHudEnabled ? 'is-game-hud' : ''}`} style={{ '--accent': settings.accent, '--radius': `${settings.radius}px`, '--font-family': settings.font, '--seasonal-tint': settings.seasonalTint, '--seasonal-tint-opacity': settings.seasonalTintOpacity / 100, '--garland-brightness': settings.seasonalBrightness / 100 } as React.CSSProperties}>
      {settings.snow && expanded && !settings.gameHudEnabled && <div className="snow-layer" aria-hidden="true">{Array.from({ length: 8 }, (_, i) => <i key={i} style={{ '--flake-x': `${(i * 37) % 100}%`, '--flake-delay': `${(i % 7) * -1.3}s`, '--flake-duration': `${14 + (i % 5) * 2}s`, '--flake-size': `${3 + (i % 3)}px` } as React.CSSProperties} />)}</div>}
      {settings.gameHudEnabled ? <GameHud corner={settings.gameHudCorner} display={settings.gameHudDisplay} time={time} date={date} metrics={metrics} onReturn={() => update('gameHudEnabled', false)} /> : <section className={`island ${expanded ? 'island-expanded' : ''} ${settingsOpen ? 'show-settings' : ''} ${translationOpen && activeTab === 'overview' ? 'translation-expanded' : ''}`}>
        <div className="capsule-wrap">
          {settings.seasonalLights && <span className="seasonal-garland" aria-hidden="true">{Array.from({ length: 14 }, (_, index) => <i key={`strand-${index}`} style={{ '--strand-x': `${2 + index * 7.35}%`, '--strand-length': `${13 + ((index * 11) % 20)}px`, '--strand-delay': `${(index % 5) * -0.42}s` } as React.CSSProperties}><b /><b /><b /></i>)}</span>}
          <button className={`capsule ${capsuleHasStatus ? '' : 'capsule-clock-only'}`} onMouseEnter={event => {
            if (settings.autoExpand && isPointerInsideElement(event.currentTarget, event.clientX, event.clientY)) {
              if (hoverExpandTimerRef.current !== undefined) window.clearTimeout(hoverExpandTimerRef.current);
              hoverExpandTimerRef.current = window.setTimeout(() => setExpanded(true), 240);
            }
          }} onMouseLeave={() => {
            if (hoverExpandTimerRef.current !== undefined) window.clearTimeout(hoverExpandTimerRef.current);
            hoverExpandTimerRef.current = undefined;
          }} onPointerDown={beginCapsuleDrag} onPointerMove={moveCapsuleDrag} onPointerUp={event => finishCapsuleDrag(event)} onPointerCancel={event => finishCapsuleDrag(event, true)} onClick={event => {
            if (suppressCapsuleClickRef.current) { suppressCapsuleClickRef.current = false; event.preventDefault(); return; }
            setExpanded(value => !value);
          }} aria-label={capsuleHasStatus ? 'Раскрыть или перетащить Dynamic Island' : `Время ${time}; раскрыть или перетащить Dynamic Island`} title="Перетащите остров мышью; рядом с центром он выровняется автоматически">
            {capsuleHasStatus && <span className="capsule-led"><span className="live-dot" /></span>}
            <span className="capsule-time">{time}</span>
            {capsuleHasStatus && <>
              <span className="capsule-separator" />
              <span className="capsule-status">{timerVisible ? <><Timer size={14} /> <span>{fmt(seconds)}</span></> : <>{media.artwork && <img className="capsule-art" src={media.artwork} alt="" />}<Music2 size={13} /><span>{shownTrack}</span></>}</span>
              <span className="capsule-spacer" />
              {media.available && <span className={`capsule-equalizer ${activePlaying ? '' : 'idle'}`}><i /><i /><i /><i /></span>}
              <ChevronDown className={`capsule-chevron ${expanded ? 'turned' : ''}`} size={14} />
            </>}
          </button>
        </div>

        <div className="expanded-panel">
          {panelContentMounted && <>
          <header className="panel-topline">
            <div className="brand-mark"><span className="brand-glyph"><span /></span><span className="brand-title">Dynamic Island</span></div>
            <div className="topline-right"><span className="date-label">{date}</span><button className="icon-button" title="Настройки" onClick={() => setSettingsOpen(v => !v)}><Settings2 size={16} /></button><button className="icon-button close-button" title="Свернуть" onClick={() => { setExpanded(false); setSettingsOpen(false); }}><X size={16} /></button></div>
          </header>
          {settingsOpen ? (
            <div className="settings-view">
              <div className="settings-heading"><div><span className="eyebrow">ПЕРСОНАЛИЗАЦИЯ</span><h2>Настройки</h2></div><button className="text-button" onClick={() => persist(defaults)}>Сбросить</button></div>
              <div className="settings-tabs" role="tablist" aria-label="Разделы настроек">
                <button role="tab" aria-selected={settingsTab === 'appearance'} className={settingsTab === 'appearance' ? 'active' : ''} onClick={() => setSettingsTab('appearance')}>Внешний вид</button>
                <button role="tab" aria-selected={settingsTab === 'behavior'} className={settingsTab === 'behavior' ? 'active' : ''} onClick={() => setSettingsTab('behavior')}>Поведение</button>
                <button role="tab" aria-selected={settingsTab === 'updates'} className={settingsTab === 'updates' ? 'active' : ''} onClick={() => setSettingsTab('updates')}>Обновление</button>
              </div>
              <div className="settings-content">
                {settingsTab === 'appearance' && <>
                  <div className="setting-block"><div className="setting-label">Тема <span>выберите оформление острова</span></div><div className="theme-grid">{themes.map(t => { const Icon = t.icon; return <button key={t.id} onClick={() => update('theme', t.id)} className={`theme-option ${settings.theme === t.id ? 'selected' : ''}`}><span className="theme-swatch" style={{ background: t.color }}><Icon size={15} /></span>{t.label}{settings.theme === t.id && <Check size={13} className="theme-check" />}</button>; })}</div></div>
                  <div className="settings-row"><div className="setting-label">Акцент интерфейса<span>цвет кнопок, индикаторов и свечения</span></div><div className="accent-picker"><div className="color-presets">{['#a7f36a', '#82c8ff', '#d4a7ff', '#ff9a81', '#ffc96b', '#f1f2ee'].map(c => <button aria-label={`Цвет ${c}`} key={c} onClick={() => update('accent', c)} className={`color-dot ${settings.accent.toLowerCase() === c ? 'picked' : ''}`} style={{ '--swatch': c } as React.CSSProperties} />)}</div><label className="custom-color" title="Выбрать свой цвет"><input type="color" aria-label="Свой акцентный цвет" value={settings.accent} onChange={event => update('accent', event.target.value)} /><span>+</span></label></div></div>
                  <div className="settings-row slider-row"><div className="setting-label">Скругление<span>форма капсулы и карточек</span></div><div className="slider-wrap"><input aria-label="Скругление" type="range" min="8" max="22" value={settings.radius} onChange={e => update('radius', Number(e.target.value))} /><span>{settings.radius}px</span></div></div>
                  <div className="settings-row"><div className="setting-label">Шрифт<span>системная гарнитура интерфейса</span></div><select className="settings-select" value={settings.font} onChange={e => update('font', e.target.value)}><option value="Segoe UI Variable, Segoe UI, sans-serif">Segoe UI</option><option value="Arial, sans-serif">Arial</option><option value="Georgia, serif">Georgia</option><option value="Cascadia Mono, Consolas, monospace">Cascadia Mono</option></select></div>
                  <div className="settings-group-label settings-group-spaced">Сезонные эффекты</div>
                  <div className="settings-row"><div className="setting-label">Световая гирлянда<span>тонкие подвесные нити и тёплые огоньки</span></div><input className="hud-toggle" type="checkbox" checked={settings.seasonalLights} onChange={e => update('seasonalLights', e.target.checked)} /></div>
                  <div className="settings-row"><div className="setting-label">Снегопад<span>снежинки в раскрытой панели</span></div><input className="hud-toggle" type="checkbox" checked={settings.snow} onChange={e => update('snow', e.target.checked)} /></div>
                  <div className="settings-row"><div className="setting-label">Цвет огоньков<span>выберите характер гирлянды</span></div><select className="settings-select seasonal-palette-select" value={settings.seasonalPalette} onChange={e => update('seasonalPalette', e.target.value)}><option value="warm">Тёплый белый и золото</option><option value="classic">Красный и золотой</option><option value="ice">Лёд и серебро</option></select></div>
                  <div className="settings-row slider-row"><div className="setting-label">Яркость гирлянды<span>мягкое свечение без пересвета</span></div><div className="slider-wrap"><input aria-label="Яркость гирлянды" type="range" min="10" max="100" value={settings.seasonalBrightness} onChange={e => update('seasonalBrightness', Number(e.target.value))} /><span>{settings.seasonalBrightness}%</span></div></div>
                  <div className="settings-row"><div className="setting-label">Оттенок фона<span>по умолчанию фон не тонируется</span></div><div className="accent-picker"><label className="custom-color" title="Оттенок сезонного фона"><input type="color" aria-label="Оттенок сезонного фона" value={settings.seasonalTint} onChange={e => update('seasonalTint', e.target.value)} /><span>+</span></label><div className="slider-wrap"><input aria-label="Интенсивность оттенка фона" type="range" min="0" max="35" value={settings.seasonalTintOpacity} onChange={e => update('seasonalTintOpacity', Number(e.target.value))} /><span>{settings.seasonalTintOpacity}%</span></div></div></div>
                </>}
                {settingsTab === 'behavior' && <>
                  <div className="settings-group-label">Обычный остров</div>
                  <div className="settings-row"><div className="setting-label">Горизонтальное положение<span>перетащите капсулу мышью — рядом с центром она притянется к нему</span></div><button className="text-button" onClick={() => update('offsetX', 0)} disabled={settings.offsetX === 0}>По центру</button></div>
                  <div className="settings-row slider-row"><div className="setting-label">Положение по вертикали<span>можно также перетащить остров вверх или вниз</span></div><div className="slider-wrap"><input aria-label="Положение острова по вертикали" type="range" min={-Math.round(window.screen.availHeight)} max={Math.round(window.screen.availHeight)} value={settings.offsetY} onChange={e => update('offsetY', Number(e.target.value))} /><span>{settings.offsetY > 0 ? `+${settings.offsetY}` : settings.offsetY}px</span></div></div>
                  <div className="settings-row"><div className="setting-label">Браузерный режим<span>сдвигать ниже панели вкладок</span></div><input className="hud-toggle" type="checkbox" checked={settings.browserSafeMode} onChange={e => update('browserSafeMode', e.target.checked)} /></div>
                  <div className="settings-row"><div className="setting-label">Запуск с Windows<span>{startupBusy ? 'Сохраняем настройку…' : startupStatus.available ? 'Открывать остров при входе в систему' : 'Доступно в установленной версии Windows'}</span></div><input className="hud-toggle" type="checkbox" checked={startupStatus.enabled} disabled={!startupStatus.available || startupBusy} onChange={event => void toggleLaunchAtStartup(event.target.checked)} aria-label="Запускать Dynamic Island вместе с Windows" /></div>
                  {startupError && <p className="utility-error">{startupError}</p>}
                  <div className="settings-row"><div className="setting-label">Раскрывать при наведении<span>автоматически открывать панель</span></div><input className="hud-toggle" type="checkbox" checked={settings.autoExpand} onChange={e => update('autoExpand', e.target.checked)} /></div>
                  <div className="settings-group-label settings-group-spaced">Игровой мини-HUD</div>
                  <div className="settings-row"><div className="setting-label">Показывать игровой HUD<span>компактная панель в углу</span></div><input className="hud-toggle" type="checkbox" checked={settings.gameHudEnabled} onChange={e => update('gameHudEnabled', e.target.checked)} /></div>
                  <div className="settings-row"><div className="setting-label">Угол экрана<span>место закрепления</span></div><select className="settings-select" value={settings.gameHudCorner} onChange={e => update('gameHudCorner', e.target.value as IslandSettings['gameHudCorner'])}><option value="top-left">Сверху слева</option><option value="top-right">Сверху справа</option><option value="bottom-left">Снизу слева</option><option value="bottom-right">Снизу справа</option></select></div>
                  <div className="settings-row"><div className="setting-label">Содержимое<span>игровые метрики или часы</span></div><select className="settings-select" value={settings.gameHudDisplay} onChange={e => update('gameHudDisplay', e.target.value as IslandSettings['gameHudDisplay'])}><option value="metrics">FPS · CPU · GPU</option><option value="clock">Часы и дата</option></select></div>
                </>}
                {settingsTab === 'updates' && <>
                  <div className="settings-group-label">Версия приложения</div>
                  <p className="settings-description">Проверка обновлений для Dynamic Island Desktop.</p>
                  <div className="update-card"><div><div className="setting-label">Обновление приложения</div><span className="update-status">{updateStatus.state === 'checking' ? 'Проверяем релиз на GitHub · до 25 секунд…' : updateStatus.state === 'available' ? `Найдена версия ${updateStatus.version || ''} · запускаем загрузку` : updateStatus.state === 'downloading' ? `Загрузка · ${updateStatus.percent || 0}% (${Math.ceil((updateStatus.transferred || 0) / 1048576)} / ${Math.ceil((updateStatus.total || 0) / 1048576)} МБ)` : updateStatus.state === 'downloaded' ? `Версия ${updateStatus.version || ''} готова к установке` : updateStatus.state === 'current' ? `Уже установлена актуальная версия ${updateStatus.currentVersion || updateStatus.version || ''}` : updateStatus.state === 'error' ? (updateStatus.message || 'Не удалось проверить обновления') : updateStatus.state === 'dev-mode' ? 'Обновление доступно в установленной версии' : 'Нажмите «Проверить», чтобы найти и скачать релиз'}</span></div><button className="update-button" disabled={updateStatus.state === 'checking' || updateStatus.state === 'downloading' || updateStatus.state === 'available'} onClick={() => updateStatus.state === 'downloaded' ? window.islandBridge?.installUpdate() : void checkForUpdates()}>{updateStatus.state === 'downloaded' ? 'Перезапустить' : updateStatus.state === 'downloading' ? `${updateStatus.percent || 0}%` : updateStatus.state === 'available' ? 'Подготовка…' : updateStatus.state === 'checking' ? 'Проверяем…' : 'Проверить'}</button></div>
                  <div className="settings-foot">Настройки и обновления хранятся на этом устройстве</div>
                </>}
              </div>
            </div>
          ) : (
            <>
              <div className="tabs"><button className={activeTab === 'overview' ? 'active' : ''} onClick={() => setActiveTab('overview')}>Обзор</button><button className={activeTab === 'game' ? 'active' : ''} onClick={() => { setActiveTab('game'); setTranslationOpen(false); setReminderOpen(false); }}><Gamepad2 size={13} /> Игровой режим</button><button className={activeTab === 'timer' ? 'active' : ''} onClick={() => { setActiveTab('timer'); setTranslationOpen(false); setReminderOpen(false); }}><Timer size={13} /> Таймер</button><span className="tab-spacer" /><button className="icon-button notify-button" onClick={() => { setActiveTab('overview'); setTranslationOpen(false); setReminderOpen(value => !value); }} title="Напоминания"><Bell size={15} />{reminders.length > 0 && <i />}</button></div>
              {activeTab === 'overview' && <div className="overview-content">
                <div className="welcome-row"><div><span className="eyebrow">Рабочее пространство</span><h1>Всё под контролем.</h1><p>Умный статус — всегда под рукой, ничего лишнего.</p></div><div className="date-orb"><span>{clock.toLocaleDateString('ru-RU', { day: '2-digit' })}</span><small>{clock.toLocaleDateString('ru-RU', { month: 'short' }).replace('.', '')}</small></div></div>
                <div className="content-grid">
                  <article className="media-card"><div className="card-kicker"><span><Disc3 size={13} /> {media.available ? 'Сейчас играет' : 'Медиаплеер Windows'}</span><MoreHorizontal size={16} /></div><div className="track-row"><div className={`album-art ${media.available && media.artwork ? 'album-art-real' : ''}`}>{media.available && media.artwork ? <img src={media.artwork} alt={`Обложка ${shownTrack}`} /> : <><div className="art-sun" /><div className="art-ridge ridge-one" /><div className="art-ridge ridge-two" /><span>ISLAND<br />LIVE</span></>}</div><div className="track-info"><strong>{shownTrack}</strong><span>{shownArtist}</span><MediaSeekControl position={shownPosition} duration={shownDuration} isPlaying={activePlaying} canSeek={canSeekTrack} receivedAt={mediaPositionUpdatedAtRef.current} active={expanded && activeTab === 'overview'} preview={seekPreview} onPreview={setSeekPreview} onCommit={commitSeek} /></div></div><div className="player-controls"><button title="Предыдущий трек" onClick={() => mediaAction('previous')}><SkipBack size={17} fill="currentColor" /></button><button className="play-button" title={activePlaying ? 'Пауза' : 'Воспроизвести'} onClick={() => mediaAction('playPause')}>{activePlaying ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}</button><button title="Следующий трек" onClick={() => mediaAction('next')}><SkipForward size={17} fill="currentColor" /></button><div className="control-divider" /><label className="volume-control" title={volumeError || 'Системная громкость Windows'}><Volume2 size={15} /><input className="volume-slider volume-slider-wide" aria-label="Системная громкость Windows" type="range" min="0" max="100" value={volume} disabled={Boolean(window.islandBridge?.isDesktop && !volumeAvailable)} onChange={event => setSystemVolume(Number(event.target.value))} /></label></div></article>
                  <div className="side-stack"><article className="quick-card timer-card" onClick={() => { setActiveTab('timer'); setTranslationOpen(false); setReminderOpen(false); }}><div className="quick-icon timer-icon"><Timer size={16} /></div><div className="quick-main"><span>Таймер</span><strong>{fmt(timerDisplaySeconds)}</strong></div><button aria-label="Старт таймера" onClick={e => { e.stopPropagation(); startTimer(); }}>{timerOn ? <Pause size={14} /> : <Play size={14} />}</button></article><article className="quick-card volume-card"><div className="quick-icon"><Volume2 size={16} /></div><div className="quick-main"><span>{volumeAvailable || !window.islandBridge?.isDesktop ? 'Громкость' : 'Нет аудио'}</span><strong>{volume}<small>%</small></strong></div><input className="volume-slider" aria-label="Системная громкость Windows" type="range" min="0" max="100" value={volume} disabled={Boolean(window.islandBridge?.isDesktop && !volumeAvailable)} onChange={event => setSystemVolume(Number(event.target.value))} title={volumeError || 'Системная громкость Windows'} /></article><button className="translate-card" onClick={openTranslation}><div className="translate-icon"><Languages size={17} /></div><div><strong>Быстрый перевод</strong><span>{translateBusy ? 'Переводим…' : translationOutput || 'Вставить текст · Ctrl + Alt + T'}</span></div><ArrowUpRight size={15} className="translate-arrow" /></button></div>
                </div>
                <div className="overview-quote"><Quote size={15} aria-hidden="true" /><div><span>МЫСЛЬ МОМЕНТА</span><p>{quotes[quoteIndex]}</p></div></div>
                {translationOpen && <section className="translation-box"><div className="utility-panel-heading"><div><strong>Перевод текста</strong><span>Автоопределение языка → русский</span></div><button className="icon-button" onClick={() => setTranslationOpen(false)} aria-label="Закрыть перевод"><X size={15} /></button></div><form onSubmit={event => { event.preventDefault(); void translateSelectedText(translationInput); }}><textarea value={translationInput} maxLength={5000} onFocus={() => window.islandBridge?.setTextInputFocused(true)} onBlur={() => window.islandBridge?.setTextInputFocused(false)} onChange={event => { setTranslationInput(event.target.value); setTranslationError(''); }} placeholder="Вставьте или введите текст…" /><div className="translation-actions"><small>Выделение отправится в Google Translate только после нажатия «Перевести». До 5 000 символов.</small><button className="update-button" type="submit" disabled={translateBusy || !translationInput.trim()}>{translateBusy ? 'Переводим…' : 'Перевести'}</button></div></form>{translationError && <p className="utility-error">{translationError}</p>}{translationOutput && <div className="translation-result"><span>Перевод</span><p>{translationOutput}</p></div>}</section>}
                {reminderOpen && <section className="reminder-popover"><div className="utility-panel-heading"><div><strong>Напоминания</strong><span>Сработают, даже если остров свёрнут</span></div><button className="icon-button" onClick={() => setReminderOpen(false)} aria-label="Закрыть напоминания"><X size={15} /></button></div><form onSubmit={createReminder}><input aria-label="Текст напоминания" value={reminderText} maxLength={180} onFocus={() => window.islandBridge?.setTextInputFocused(true)} onBlur={() => window.islandBridge?.setTextInputFocused(false)} onChange={event => setReminderText(event.target.value)} placeholder="Например: размяться и выпить воды" /><div className="reminder-form-row"><label>Через <input type="number" min="1" max="10080" value={reminderMinutes} onFocus={() => window.islandBridge?.setTextInputFocused(true)} onBlur={() => window.islandBridge?.setTextInputFocused(false)} onChange={event => setReminderMinutes(Number(event.target.value))} /> мин</label><button className="update-button" type="submit" disabled={!reminderText.trim()}>Создать</button></div></form>{reminderError && <p className="utility-error">{reminderError}</p>}<div className="reminder-list">{reminders.length === 0 ? <p>Пока нет активных напоминаний.</p> : reminders.map(reminder => <div className="reminder-row" key={reminder.id}><div><strong>{reminder.text}</strong><span>{reminder.state === 'due' ? 'Пора сейчас' : `Запланировано на ${new Date(reminder.dueAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`}</span></div>{reminder.state === 'due' && <button onClick={() => void snoozeReminder(reminder.id)}>+5 мин</button>}<button aria-label="Удалить напоминание" onClick={() => void resolveReminder(reminder.id)}><X size={13} /></button></div>)}</div></section>}
                {dueReminder && <div className="notification-toast"><div className="toast-icon"><Bell size={15} /></div><div><strong>Напоминание</strong><span>{dueReminder.text}</span></div><button onClick={() => void snoozeReminder(dueReminder.id)}>+5 мин</button><button className="toast-close" aria-label="Выполнено" onClick={() => void resolveReminder(dueReminder.id)}><Check size={14} /></button></div>}
                {notice && <div className="notice-inline"><Check size={14} />{notice}<button onClick={() => setNotice('')}><X size={13} /></button></div>}
                <button className="hint-link" onClick={openTranslation}><Languages size={13} /> Открыть перевод <kbd>Ctrl</kbd><kbd>Alt</kbd><kbd>T</kbd><ArrowUpRight size={12} /></button>
              </div>}
              {activeTab === 'game' && <div className="game-view"><div className="section-heading"><div><span className="eyebrow">Во время игры</span><h2>Игровой оверлей</h2></div><span className={`unavailable-pill ${providerStatus.metricsAvailable ? 'provider-online' : ''}`}><i /> {providerStatus.metricsAvailable ? 'СИСТЕМНЫЕ ДАННЫЕ' : 'ПРОВАЙДЕР ОЖИДАЕТ'}</span><button className="game-hud-enable" onClick={() => update('gameHudEnabled', true)}>В угол <ArrowUpRight size={13} /></button></div><div className="metric-grid"><Metric icon={<Activity size={16} />} name="FPS" value={metrics.fps == null ? '—' : String(metrics.fps)} unit="кадр/с" sub={metrics.fpsAvailable ? 'PresentMon · активное окно' : 'Ждём кадры игры'} /><Metric icon={<Cpu size={16} />} name="CPU" value={metrics.cpu == null ? '—' : String(Math.round(metrics.cpu))} unit="%" sub="Загрузка процессора" /><Metric icon={<Monitor size={16} />} name="GPU" value={metrics.gpu == null ? '—' : String(Math.round(metrics.gpu))} unit="%" sub={metrics.gpu == null ? 'Счётчик недоступен' : 'Загрузка видеокарты'} /><Metric icon={<Disc3 size={16} />} name="RAM" value={metrics.ram == null ? '—' : String(Math.round(metrics.ram))} unit="%" sub="Использование памяти" /></div><div className="provider-note"><CircleHelp size={16} /><div><strong>{metrics.fpsAvailable ? 'Показатели идут в реальном времени' : 'Ожидание игры'}</strong><span>{metrics.fpsAvailable ? 'FPS считывается PresentMon для активного окна. CPU, GPU, RAM и задержка поступают от Windows provider.' : 'Запустите игру, чтобы получить FPS. CPU/RAM и сеть обновляются через Windows provider; недоступные показатели отображаются прочерком.'}</span></div></div><div className="provider-footer"><span><span className="status-dot" /> Оверлей активен</span><span>Ping · {metrics.ping == null ? '—' : `${metrics.ping} мс`}</span></div></div>}
              {activeTab === 'timer' && <div className="timer-view"><div className="timer-copy"><span className="eyebrow">ФОКУС-СЕССИЯ</span><h2>{notice === 'Таймер завершён' ? 'Отличная работа!' : timerOn ? 'Хороший темп.' : seconds ? 'Небольшая пауза.' : 'Время для фокуса.'}</h2><p>{timerOn ? 'Оставайтесь в своём ритме — время видно и в компактной капсуле.' : seconds ? 'Таймер на паузе. Продолжите или измените длительность.' : 'Выберите время и посвятите его одному важному делу.'}</p><label className="timer-duration-field"><span>Длительность</span><div><input type="number" min="1" max="180" step="1" value={timerMinutes} disabled={timerOn} onFocus={() => window.islandBridge?.setTextInputFocused(true)} onChange={event => changeTimerMinutes(event.target.value)} onBlur={() => { window.islandBridge?.setTextInputFocused(false); normalizeTimerMinutes(); }} aria-label="Длительность таймера в минутах" /><small>мин</small></div></label></div><div className="timer-face" style={{ background: `conic-gradient(var(--accent) 0 ${timerProgress}%, rgba(255,255,255,.07) ${timerProgress}% 100%)` }}><div className="timer-face-inner"><span>{fmt(timerDisplaySeconds)}</span><small>{timerOn ? 'ОСТАЛОСЬ' : 'МИНУТЫ · СЕКУНДЫ'}</small></div></div><div className="timer-actions"><button className="timer-adjust" disabled={timerOn || timerDurationMinutes <= 1} onClick={() => adjustTimerMinutes(-1)} aria-label="Уменьшить на минуту"><Minus size={15} /> 1 мин</button><button className="timer-start" onClick={startTimer}>{timerOn ? <><Pause size={15} /> Пауза</> : <><Play size={15} /> {seconds && seconds < timerDurationMinutes * 60 ? 'Продолжить' : 'Начать фокус'}</>}</button><button className="timer-adjust" disabled={timerOn || timerDurationMinutes >= 180} onClick={() => adjustTimerMinutes(1)} aria-label="Увеличить на минуту"><Plus size={15} /> 1 мин</button><button className="timer-reset" onClick={() => { setTimerOn(false); setSeconds(0); setNotice(''); }} title="Сбросить таймер" aria-label="Сбросить таймер"><RotateCcw size={14} /></button></div>{notice === 'Таймер завершён' && <div className="timer-complete" role="status"><Check size={14} /> Время вышло — хорошая работа. Пора немного отдохнуть.</div>}</div>}
              <footer className="panel-footer"><span><span className="status-dot" /> Остров активен</span><span>Windows · overlay <span className="footer-divider">/</span> 0.3.34</span></footer>
            </>
          )}
          </>}
        </div>
      </section>}
    </main>
  );
}

function metricsEqual(a: SystemMetrics, b: SystemMetrics) {
  return a.cpu === b.cpu && a.gpu === b.gpu && a.ram === b.ram && a.ping === b.ping && a.fps === b.fps && a.fpsAvailable === b.fpsAvailable && a.foregroundPid === b.foregroundPid && a.fpsReason === b.fpsReason;
}

function GameHud({ corner, display, time, date, metrics, onReturn }: { corner: IslandSettings['gameHudCorner']; display: IslandSettings['gameHudDisplay']; time: string; date: string; metrics: SystemMetrics; onReturn: () => void }) {
  const returnButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const button = returnButton.current;
    const bridge = window.islandBridge;
    if (!button || !bridge) return;
    const reportBounds = () => {
      const rect = button.getBoundingClientRect();
      bridge.setGameHudControlBounds({ left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom });
    };
    reportBounds();
    const observer = new ResizeObserver(reportBounds);
    observer.observe(button);
    window.addEventListener('resize', reportBounds);
    return () => { observer.disconnect(); window.removeEventListener('resize', reportBounds); };
  }, []);
  const fps = metrics.fpsAvailable && metrics.fps != null ? String(metrics.fps) : '—';
  const cpu = metrics.cpu == null ? '—' : String(Math.round(metrics.cpu));
  const gpu = metrics.gpu == null ? '—' : String(Math.round(metrics.gpu));
  return (
    <section className={`game-hud corner-${corner}`} aria-label="Игровой мини-HUD">
      <header><span className="game-hud-brand"><i /> DYNAMIC ISLAND</span><button ref={returnButton} className="game-hud-return" onClick={onReturn} title="Вернуть обычный остров" aria-label="Вернуть обычный остров"><X size={12} /></button></header>
      {display === 'clock' ? <div className="game-hud-clock"><strong>{time}</strong><span>{date}</span></div> : <div className="game-hud-metrics"><div><span>FPS</span><strong>{fps}</strong></div><div><span>CPU</span><strong>{cpu}<small>%</small></strong></div><div><span>GPU</span><strong>{gpu}<small>%</small></strong></div></div>}
    </section>
  );
}

function Metric({ icon, name, value, unit, sub }: { icon: React.ReactNode; name: string; value: string; unit: string; sub: string }) {
  return <article className="metric-card"><div className="metric-top">{icon}<span>{name}</span><ArrowUpRight size={13} /></div><div className="metric-value">{value}<small>{unit}</small></div><span className="metric-sub">{sub}</span><div className="metric-spark"><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /></div></article>;
}

export default App;
