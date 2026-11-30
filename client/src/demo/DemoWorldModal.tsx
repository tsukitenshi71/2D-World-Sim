import { useState } from 'react';
import { Modal } from '../ui/common.tsx';
import type { LocalClient } from './LocalClient.ts';

/** New-world form for the in-page demo (the full app has the complete world manager). */
export function DemoWorldModal({ client, onClose }: { client: LocalClient; onClose: () => void }) {
  const [v, setV] = useState({ name: 'New World', seed: '', size: 256, shape: 'continents', waterRatio: 0.55, temperatureOffset: 0 });
  const set = (k: string, val: unknown) => setV((o) => ({ ...o, [k]: val }));
  return (
    <Modal title="New world" onClose={onClose}>
      <form className="form" onSubmit={(e) => {
        e.preventDefault();
        client.newWorld(v.name || 'New World', {
          seed: v.seed || Math.random().toString(36).slice(2, 10), width: v.size, height: v.size,
          shape: v.shape as 'continents', waterRatio: v.waterRatio, temperatureOffset: v.temperatureOffset,
        });
        onClose();
      }}>
        <label>Name<input id="demo-name" value={v.name} maxLength={60} onChange={(e) => set('name', e.target.value)} /></label>
        <label>Seed <span className="muted small">(same seed = same world)</span><input id="demo-seed" value={v.seed} placeholder="random" maxLength={64} onChange={(e) => set('seed', e.target.value)} /></label>
        <label>Size
          <select id="demo-size" value={v.size} onChange={(e) => set('size', Number(e.target.value))}>
            <option value={128}>128 × 128 — quick</option>
            <option value={256}>256 × 256 — good for phones</option>
            <option value={512}>512 × 512 — big</option>
          </select>
        </label>
        <label>Shape
          <select id="demo-shape" value={v.shape} onChange={(e) => set('shape', e.target.value)}>
            <option value="continents">Continents</option>
            <option value="pangaea">Pangaea</option>
            <option value="archipelago">Archipelago</option>
            <option value="islands">Many islands</option>
          </select>
        </label>
        <label>Water {Math.round(v.waterRatio * 100)}%<input id="demo-water" type="range" min={0.2} max={0.85} step={0.01} value={v.waterRatio} onChange={(e) => set('waterRatio', Number(e.target.value))} /></label>
        <label>Climate {v.temperatureOffset > 0 ? 'warmer' : v.temperatureOffset < 0 ? 'colder' : 'temperate'}<input id="demo-temp" type="range" min={-0.3} max={0.3} step={0.02} value={v.temperatureOffset} onChange={(e) => set('temperatureOffset', Number(e.target.value))} /></label>
        <p className="muted small">This demo keeps the world in the page only. The PC app saves worlds, keeps them running in the background, and adds timelines, the widget and the dashboard.</p>
        <button className="btn primary">Create world</button>
      </form>
    </Modal>
  );
}
