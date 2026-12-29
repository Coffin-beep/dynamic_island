import { useEffect, useState } from 'react';
import { estimateMediaPosition } from './mediaTimeline';

type MediaSeekControlProps = {
  position: number;
  duration: number;
  isPlaying: boolean;
  canSeek: boolean;
  receivedAt: number;
  active: boolean;
  preview: number | null;
  onPreview: (position: number) => void;
  onCommit: (position: number) => void;
};

function formatTrackTime(seconds: number) {
  return `${String(Math.floor(Math.max(0, seconds) / 60)).padStart(2, '0')}:${String(Math.floor(Math.max(0, seconds) % 60)).padStart(2, '0')}`;
}

export function MediaSeekControl({ position, duration, isPlaying, canSeek, receivedAt, active, preview, onPreview, onCommit }: MediaSeekControlProps) {
  const [now, setNow] = useState(Date.now());

  // Keep the rapid visual clock isolated to this small control instead of re-rendering
  // the entire overlay several times per second while music is playing.
  useEffect(() => {
    if (!active || !isPlaying || duration <= 0 || preview !== null) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [active, isPlaying, duration, preview]);

  const displayedPosition = Math.min(duration, Math.max(0, preview ?? estimateMediaPosition(position, duration, isPlaying && active, receivedAt, now)));
  return <>
    <input
      className="media-seek-slider"
      aria-label="Позиция воспроизведения"
      title={canSeek ? 'Перемотать песню' : 'Перемотка для этой песни недоступна'}
      type="range"
      min="0"
      max={Math.max(1, duration)}
      step="1"
      value={displayedPosition}
      style={{ '--seek-progress': `${duration > 0 ? displayedPosition / duration * 100 : 0}%` } as React.CSSProperties}
      disabled={!canSeek}
      onChange={event => onPreview(Number(event.currentTarget.value))}
      onPointerUp={event => onCommit(Number(event.currentTarget.value))}
      onPointerCancel={event => onCommit(Number(event.currentTarget.value))}
      onKeyUp={event => onCommit(Number(event.currentTarget.value))}
    />
    <div className="track-time">
      <span>{formatTrackTime(displayedPosition)}</span>
      <span>{duration ? `−${formatTrackTime(Math.max(0, duration - displayedPosition))}` : '--:--'}</span>
    </div>
  </>;
}
