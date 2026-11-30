import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { getClient } from './net/client.ts';
import { GameScreen } from './ui/GameScreen.tsx';
import { WidgetScreen } from './ui/WidgetScreen.tsx';
import { DashboardScreen } from './ui/DashboardScreen.tsx';
import './styles.css';

const path = location.pathname.replace(/\/+$/, '');
const view = path === '/widget' ? 'widget' : path === '/dashboard' ? 'dashboard' : 'game';
document.body.dataset.view = view;
document.title = view === 'widget' ? 'AI World · widget' : view === 'dashboard' ? 'AI World · dashboard' : 'AI World Simulator';
const client = getClient(view);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {view === 'widget' ? <WidgetScreen client={client} /> : view === 'dashboard' ? <DashboardScreen client={client} /> : <GameScreen client={client} />}
  </StrictMode>,
);
