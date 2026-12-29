import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './ui/App';
import './ui/styles.css';
import './ui/compact.css';
import './ui/polish.css';
import './ui/game-hud.css';
import './ui/settings.css';
import './ui/seasonal.css';
import './ui/visual-polish.css';
import './ui/drag.css';

createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
