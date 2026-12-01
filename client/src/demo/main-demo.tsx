import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { GameScreen } from '../ui/GameScreen.tsx';
import { Modal } from '../ui/common.tsx';
import { LocalClient } from './LocalClient.ts';
import '../styles.css';

document.body.dataset.view = 'game';
const client = new LocalClient();
const small = Math.min(screen.width, screen.height) < 820 || matchMedia('(pointer: coarse)').matches;
client.newWorld('Demo World', { seed: 'demo-1', width: small ? 128 : 256, height: small ? 128 : 256 });

function App() {
  const [open, setOpen] = useState(false);
  const [seed, setSeed] = useState('');
  const [size, setSize] = useState(small ? 128 : 256);
  return (
    <>
      <GameScreen client={client} onNewWorld={() => setOpen(true)} />
      {open && (
        <Modal title="New world" onClose={() => setOpen(false)}>
          <form className="form" onSubmit={(e) => {
            e.preventDefault();
            client.newWorld('New World', { seed: seed || Math.random().toString(36).slice(2, 8), width: size, height: size });
            setOpen(false);
          }}>
            <label>Seed<input id="demo-seed" value={seed} placeholder="random" onChange={(e) => setSeed(e.target.value)} /></label>
            <label>Size
              <select id="demo-size" value={size} onChange={(e) => setSize(Number(e.target.value))}>
                <option value={128}>128 × 128 (phones)</option>
                <option value={256}>256 × 256</option>
              </select>
            </label>
            <p className="muted small">The demo keeps this world in the page only. The PC app saves worlds, keeps them running and lets friends join.</p>
            <button className="btn primary">Create world</button>
          </form>
        </Modal>
      )}
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
