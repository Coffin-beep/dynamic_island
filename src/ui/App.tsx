import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity, ArrowUpRight, Bell, Check, ChevronDown, CircleHelp, Cpu, Disc3,
  Gamepad2, Languages, Minus, Monitor, Moon, MoreHorizontal, Music2, Pause, Play, Plus,
  Settings2, SkipBack, SkipForward, Snowflake, Sparkles, Sun, Timer, Volume2, X,
} from 'lucide-react';

type Theme = 'midnight' | 'light' | 'glass' | 'neon' | 'terminal';
const defaults: IslandSettings = { theme: 'midnight', accent: '#a7f36a', radius: 26, font: 'Inter', snow: false, autoExpand: true };
const themes: { id: Theme; label: string; icon: typeof Moon; color: string }[] = [
  { id: 'midnight', label: 'Ночь', icon: Moon, color: '#17191e' },
  { id: 'light', label: 'Свет', icon: Sun, color: '#f4f4f2' },
  { id: 'glass', label: 'Стекло', icon: Sparkles, color: '#252a34' },
  { id: 'neon', label: 'Неон', icon: Activity, color: '#140d24' },
  { id: 'terminal', label: 'Терминал', icon: Monitor, color: '#07120c' },
];

function App() {
  const [settings, setSettings] = useState<IslandSettings>(defaults);
  const [expanded, setExpanded] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [playing, setPlaying] = useState(true);
  const [volume, setVolume] = useState(64);
  const [seconds, setSeconds] = useState(0);
  const [timerOn, setTimerOn] = useState(false);
  const [trackSeconds, setTrackSeconds] = useState(92);
  const [notice, setNotice] = useState('');
  const [translation, setTranslation] = useState('');
  const [translateBusy, setTranslateBusy] = useState(false);
  const [clock, setClock] = useState(new Date());
  const [activeTab, setActiveTab] = useState<'overview' | 'game' | 'timer'>('overview');
  const [notification, setNotification] = useState(false);

  const time = useMemo(() => clock.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }), [clock]);
  const date = useMemo(() => clock.toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'short' }), [clock]);

  useEffect(() => {
    const bridge = window.islandBridge;
    if (bridge?.isDesktop) bridge.readSettings().then(saved => saved && setSettings({ ...defaults, ...saved }));
    const clockId = window.setInterval(() => setClock(new Date()), 1000);
    const trackId = window.setInterval(() => setTrackSeconds(s => (s + 1) % 241), 1000);
    return () => { window.clearInterval(clockId); window.clearInterval(trackId); };
  }, []);

  useEffect(() => {
    if (!timerOn) return;
    const id = window.setInterval(() => setSeconds(s => {
      if (s <= 1) { setTimerOn(false); setNotice('Таймер завершён'); window.setTimeout(() => setNotice(''), 3500); return 0; }
      return s - 1;
    }), 1000);
    return () => window.clearInterval(id);
  }, [timerOn]);

  useEffect(() => { window.islandBridge?.setExpanded(expanded); }, [expanded]);
  useEffect(() => {
    const b = window.islandBridge;
    b?.onTranslateHotkey(() => { setExpanded(true); runTranslation(); });
    b?.onToggleExpanded(() => setExpanded(v => !v));
    b?.onOpenSettings(() => { setExpanded(true); setSettingsOpen(true); });
  }, []);

  const persist = (next: IslandSettings) => {
    setSettings(next);
    window.islandBridge?.writeSettings(next);
  };
  const runTranslation = useCallback(() => {
    setExpanded(true); setActiveTab('overview'); setTranslateBusy(true); setTranslation('');
    window.setTimeout(() => { setTranslation('Источник перевода пока не подключён'); setTranslateBusy(false); }, 850);
  }, []);
  const update = (key: keyof IslandSettings, value: string | number | boolean) => persist({ ...settings, [key]: value });
  const fmt = (n: number) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
  const startTimer = () => { if (!seconds) setSeconds(5 * 60); setTimerOn(v => !v); };
  const sendNotification = () => { setNotification(true); setExpanded(true); window.setTimeout(() => setNotification(false), 6000); };

  return (
    <main className={`desktop-stage theme-${settings.theme} ${settings.snow ? 'seasonal' : ''}`} style={{ '--accent': settings.accent, '--radius': `${settings.radius}px`, '--font-family': settings.font } as React.CSSProperties}>
      {settings.snow && <div className="snow-layer" aria-hidden="true">✦　·　✧　·　✦</div>}
      <section className={`island ${expanded ? 'island-expanded' : ''} ${settingsOpen ? 'show-settings' : ''}`} onMouseEnter={() => settings.autoExpand && setExpanded(true)} onMouseLeave={() => { if (!settingsOpen) setExpanded(false); }}>
        <button className="capsule" onClick={() => setExpanded(v => !v)} aria-label="Раскрыть Dynamic Island">
          <span className="capsule-led"><span className="live-dot" /></span>
          <span className="capsule-time">{time}</span>
          <span className="capsule-separator" />
          <span className="capsule-status">{timerOn ? <><Timer size={14} /> {fmt(seconds)}</> : playing ? <><Music2 size={14} /> Сейчас играет</> : <><Check size={14} /> Готово</>}</span>
          <span className="capsule-spacer" />
          <span className="capsule-equalizer"><i /><i /><i /><i /></span>
          <ChevronDown className={`capsule-chevron ${expanded ? 'turned' : ''}`} size={14} />
        </button>

        <div className="expanded-panel">
          <header className="panel-topline">
            <div className="brand-mark"><span className="brand-glyph"><span /></span><span className="brand-title">ISLAND<span> / DESKTOP</span></span></div>
            <div className="topline-right"><span className="date-label">{date}</span><button className="icon-button" title="Настройки" onClick={() => setSettingsOpen(v => !v)}><Settings2 size={16} /></button><button className="icon-button close-button" title="Свернуть" onClick={() => { setExpanded(false); setSettingsOpen(false); }}><X size={16} /></button></div>
          </header>
          {settingsOpen ? (
            <div className="settings-view">
              <div className="section-heading"><div><span className="eyebrow">ПЕРСОНАЛИЗАЦИЯ</span><h2>Настроить остров</h2></div><button className="text-button" onClick={() => persist(defaults)}>Сбросить</button></div>
              <div className="setting-block"><div className="setting-label">Оформление <span>выберите настроение</span></div><div className="theme-grid">{themes.map(t => { const Icon = t.icon; return <button key={t.id} onClick={() => update('theme', t.id)} className={`theme-option ${settings.theme === t.id ? 'selected' : ''}`}><span className="theme-swatch" style={{ background: t.color }}><Icon size={15} /></span>{t.label}{settings.theme === t.id && <Check size={13} className="theme-check" />}</button>; })}</div></div>
              <div className="settings-row"><div className="setting-label">Акцентный цвет<span>цвет деталей интерфейса</span></div><div className="color-presets">{['#a7f36a', '#82c8ff', '#d4a7ff', '#ff9a81', '#ffc96b'].map(c => <button aria-label={`Цвет ${c}`} key={c} onClick={() => update('accent', c)} className={`color-dot ${settings.accent === c ? 'picked' : ''}`} style={{ '--swatch': c } as React.CSSProperties} />)}</div></div>
              <div className="settings-row slider-row"><div className="setting-label">Скругление<span>форма капсулы и карточек</span></div><div className="slider-wrap"><input aria-label="Скругление" type="range" min="16" max="36" value={settings.radius} onChange={e => update('radius', Number(e.target.value))} /><span>{settings.radius}px</span></div></div>
              <div className="settings-toggles"><label><span><Snowflake size={15} /> Сезонные эффекты</span><input type="checkbox" checked={settings.snow} onChange={e => update('snow', e.target.checked)} /></label><label><span><Sparkles size={15} /> Раскрывать при наведении</span><input type="checkbox" checked={settings.autoExpand} onChange={e => update('autoExpand', e.target.checked)} /></label></div>
              <div className="settings-foot">Настройки сохраняются локально на этом устройстве</div>
            </div>
          ) : (
            <>
              <div className="tabs"><button className={activeTab === 'overview' ? 'active' : ''} onClick={() => setActiveTab('overview')}>Обзор</button><button className={activeTab === 'game' ? 'active' : ''} onClick={() => setActiveTab('game')}><Gamepad2 size={13} /> Игровой режим</button><button className={activeTab === 'timer' ? 'active' : ''} onClick={() => setActiveTab('timer')}><Timer size={13} /> Таймер</button><span className="tab-spacer" /><button className="icon-button notify-button" onClick={sendNotification} title="Демо-уведомление"><Bell size={15} /><i /></button></div>
              {activeTab === 'overview' && <div className="overview-content">
                <div className="welcome-row"><div><span className="eyebrow">{notification ? 'НОВОЕ УВЕДОМЛЕНИЕ' : 'ВАШЕ РАБОЧЕЕ ПРОСТРАНСТВО'}</span><h1>{notification ? 'Пора сделать перерыв?' : 'Всё под контролем.'}</h1><p>{notification ? 'Напоминание · только что' : 'Умный статус — всегда под рукой, ничего лишнего.'}</p></div><div className="date-orb"><span>{clock.toLocaleDateString('ru-RU', { day: '2-digit' })}</span><small>{clock.toLocaleDateString('ru-RU', { month: 'short' }).replace('.', '')}</small></div></div>
                <div className="content-grid">
                  <article className="media-card"><div className="card-kicker"><span><Disc3 size={13} /> СЕЙЧАС ИГРАЕТ</span><MoreHorizontal size={16} /></div><div className="track-row"><div className="album-art"><div className="art-sun" /><div className="art-ridge ridge-one" /><div className="art-ridge ridge-two" /><span>AFTER<br />HOURS</span></div><div className="track-info"><strong>Midnight City</strong><span>M83 · Hurry Up, We're Dreaming</span><div className="progress-track"><span style={{ width: `${(trackSeconds / 240) * 100}%` }} /></div><div className="track-time"><span>{fmt(trackSeconds)}</span><span>−{fmt(240 - trackSeconds)}</span></div></div></div><div className="player-controls"><button title="Предыдущий трек" onClick={() => setTrackSeconds(0)}><SkipBack size={17} fill="currentColor" /></button><button className="play-button" title={playing ? 'Пауза' : 'Воспроизвести'} onClick={() => setPlaying(v => !v)}>{playing ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}</button><button title="Следующий трек" onClick={() => setTrackSeconds(0)}><SkipForward size={17} fill="currentColor" /></button><div className="control-divider" /><button className="volume-control" title="Громкость" onClick={() => setVolume(v => (v + 12) % 101)}><Volume2 size={15} /><span className="volume-track"><i style={{ width: `${volume}%` }} /></span></button></div></article>
                  <div className="side-stack"><article className="quick-card timer-card" onClick={() => setActiveTab('timer')}><div className="quick-icon timer-icon"><Timer size={16} /></div><div className="quick-main"><span>ТАЙМЕР</span><strong>{timerOn ? fmt(seconds) : seconds ? fmt(seconds) : '05:00'}</strong></div><button aria-label="Старт таймера" onClick={e => { e.stopPropagation(); startTimer(); }}>{timerOn ? <Pause size={14} /> : <Play size={14} />}</button></article><article className="quick-card volume-card"><div className="quick-icon"><Volume2 size={16} /></div><div className="quick-main"><span>ГРОМКОСТЬ</span><strong>{volume}<small>%</small></strong></div><div className="volume-ring" style={{ '--volume': `${volume}%` } as React.CSSProperties}><Volume2 size={12} /></div></article><button className="translate-card" onClick={runTranslation}><div className="translate-icon"><Languages size={17} /></div><div><strong>Быстрый перевод</strong><span>{translateBusy ? 'Переводим…' : translation || 'Ctrl + Alt + T · демо-режим'}</span></div><ArrowUpRight size={15} className="translate-arrow" /></button></div>
                </div>
                {notification && <div className="notification-toast"><div className="toast-icon"><Bell size={15} /></div><div><strong>Напоминание</strong><span>Пора размяться и выпить воды</span></div><button onClick={() => setNotification(false)}>Отложить</button><button className="toast-close" onClick={() => setNotification(false)}><X size={14} /></button></div>}
                {notice && <div className="notice-inline"><Check size={14} />{notice}<button onClick={() => setNotice('')}><X size={13} /></button></div>}
                <button className="hint-link" onClick={runTranslation}><Languages size={13} /> Перевести выделенный текст <kbd>Ctrl</kbd><kbd>Alt</kbd><kbd>T</kbd><ArrowUpRight size={12} /></button>
              </div>}
              {activeTab === 'game' && <div className="game-view"><div className="section-heading"><div><span className="eyebrow">ПОВЕРХ ИГРЫ</span><h2>Игровой оверлей</h2></div><span className="unavailable-pill"><i /> ПРОВАЙДЕР ОЖИДАЕТ</span></div><div className="metric-grid"><Metric icon={<Activity size={16} />} name="FPS" value="—" unit="кадр/с" sub="Источник не подключён" /><Metric icon={<Cpu size={16} />} name="CPU" value="—" unit="%" sub="Нужен Windows provider" /><Metric icon={<Monitor size={16} />} name="GPU" value="—" unit="%" sub="Нужен Windows provider" /><Metric icon={<Disc3 size={16} />} name="ПАМЯТЬ" value="—" unit="ГБ" sub="Недоступно в браузере" /></div><div className="provider-note"><CircleHelp size={16} /><div><strong>Безопасный fallback</strong><span>Источники метрик подключаются отдельными провайдерами. Пока они недоступны — показываем прочерк, не подменяя данные.</span></div></div><div className="provider-footer"><span><span className="status-dot" /> Оверлей активен</span><span>Ping · — мс</span></div></div>}
              {activeTab === 'timer' && <div className="timer-view"><div className="timer-copy"><span className="eyebrow">ФОКУС-СЕССИЯ</span><h2>{timerOn ? 'Хороший темп.' : 'Время для фокуса.'}</h2><p>Запустите таймер — обратный отсчёт появится в компактной капсуле.</p></div><div className="timer-face"><div className="timer-face-inner"><span>{fmt(seconds || 300)}</span><small>МИНУТЫ : СЕКУНДЫ</small></div></div><div className="timer-actions"><button className="timer-adjust" onClick={() => setSeconds(s => Math.max(60, (s || 300) - 60))}><Minus size={15} /> 1 мин</button><button className="timer-start" onClick={startTimer}>{timerOn ? <><Pause size={15} /> Пауза</> : <><Play size={15} /> {seconds ? 'Продолжить' : 'Начать фокус'}</>}</button><button className="timer-adjust" onClick={() => setSeconds(s => (s || 300) + 60)}><Plus size={15} /> 1 мин</button></div></div>}
              <footer className="panel-footer"><span><span className="status-dot" /> ОСТРОВ АКТИВЕН</span><span>WIN · OVERLAY <span className="footer-divider">/</span> 0.1.0</span></footer>
            </>
          )}
        </div>
      </section>
    </main>
  );
}

function Metric({ icon, name, value, unit, sub }: { icon: React.ReactNode; name: string; value: string; unit: string; sub: string }) {
  return <article className="metric-card"><div className="metric-top">{icon}<span>{name}</span><ArrowUpRight size={13} /></div><div className="metric-value">{value}<small>{unit}</small></div><span className="metric-sub">{sub}</span><div className="metric-spark"><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /></div></article>;
}

export default App;
