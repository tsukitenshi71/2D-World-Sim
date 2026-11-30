import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { GameScreen } from '../ui/GameScreen.tsx';
import { LocalClient } from './LocalClient.ts';
import '../styles.css';

document.body.dataset.view = 'game';
const client = new LocalClient();
const small = Math.min(screen.width, screen.height) < 820 || matchMedia('(pointer: coarse)').matches;
client.newWorld('Demo World', { seed: 'phone-demo-1', width: small ? 256 : 512, height: small ? 256 : 512 });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <GameScreen client={client} />
  </StrictMode>,
);
