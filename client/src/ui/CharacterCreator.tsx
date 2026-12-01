import { useEffect, useRef, useState } from 'react';
import { DEFAULT_APPEARANCE, type Appearance } from '../../../shared/game/player.ts';
import { storage } from '../net/client.ts';
import { paintCharacter } from '../render/art.ts';

const SKINS = ['#f6d7b8', '#e0ac69', '#c68642', '#8d5524', '#5c3a1e', '#f1c27d'];
const HAIRS = ['#2a1a10', '#4a2c17', '#8a5a2a', '#d8b46a', '#b5442a', '#e8e4dc', '#3a4a8a', '#6a3a8a'];
const CLOTHES = ['#3b7dd8', '#d8503b', '#3ba86a', '#e0b03a', '#8a4ad8', '#2a2f3a', '#e8e2d6', '#c05a8a', '#5a7a3a', '#8a5a3a'];
const STYLES = ['Short', 'Long', 'Spiky', 'Bob', 'Ponytail', 'Mohawk', 'Bald', 'Braids'];

export function loadAppearance(): Appearance | null {
  try {
    const raw = storage()?.getItem('aiworld.appearance');
    return raw ? { ...DEFAULT_APPEARANCE, ...JSON.parse(raw) } : null;
  } catch {
    return null;
  }
}

function Preview({ a }: { a: Appearance }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setFrame((f) => (f + 1) % 16), 140);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const ctx = cv.getContext('2d')!;
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.imageSmoothingEnabled = false;
    const dir = [0, 2, 3, 1][Math.floor(frame / 4)]!;
    const img = paintCharacter(a, dir, 1 + (frame % 4));
    ctx.drawImage(img, 0, 0, img.width * 3, img.height * 3);
  }, [a, frame]);
  return <canvas ref={ref} width={120} height={180} className="char-preview" />;
}

function Swatches({ value, options, onPick, label }: { value: string; options: string[]; onPick: (c: string) => void; label: string }) {
  return (
    <div className="swatch-row">
      <span className="muted small">{label}</span>
      <div className="swatches">
        {options.map((c) => (
          <button key={c} className={`swatch ${value === c ? 'on' : ''}`} style={{ background: c }} onClick={() => onPick(c)} aria-label={`${label} ${c}`} />
        ))}
      </div>
    </div>
  );
}

export function CharacterCreator({ onDone, onCancel }: { onDone: (name: string, a: Appearance) => void; onCancel?: () => void }) {
  const [a, setA] = useState<Appearance>(() => loadAppearance() ?? { ...DEFAULT_APPEARANCE, skin: SKINS[Math.floor(Math.random() * SKINS.length)]!, hair: HAIRS[Math.floor(Math.random() * HAIRS.length)]!, shirt: CLOTHES[Math.floor(Math.random() * CLOTHES.length)]! });
  const [name, setName] = useState(() => storage()?.getItem('aiworld.name') ?? '');
  const set = (patch: Partial<Appearance>) => setA((o) => ({ ...o, ...patch }));
  return (
    <div className="modal-back">
      <div className="modal creator" role="dialog" aria-label="Your character">
        <header>
          <h2>Your character</h2>
          {onCancel && <button className="btn icon ghost" onClick={onCancel} aria-label="Close">✕</button>}
        </header>
        <div className="modal-body creator-body">
          <div className="creator-left">
            <Preview a={a} />
            <button className="btn small" onClick={() => setA({ ...a, skin: SKINS[Math.floor(Math.random() * SKINS.length)]!, hair: HAIRS[Math.floor(Math.random() * HAIRS.length)]!, hairStyle: Math.floor(Math.random() * 8), shirt: CLOTHES[Math.floor(Math.random() * CLOTHES.length)]!, pants: CLOTHES[Math.floor(Math.random() * CLOTHES.length)]! })}>🎲 Randomise</button>
          </div>
          <form className="form" onSubmit={(e) => {
            e.preventDefault();
            onDone(name.trim() || 'Wanderer', a);
          }}>
            <label>Name<input id="char-name" value={name} maxLength={24} placeholder="Wanderer" onChange={(e) => setName(e.target.value)} /></label>
            <label>Hair style
              <select id="char-hair-style" value={a.hairStyle} onChange={(e) => set({ hairStyle: Number(e.target.value) })}>
                {STYLES.map((s, k) => <option key={s} value={k}>{s}</option>)}
              </select>
            </label>
            <Swatches label="Skin" value={a.skin} options={SKINS} onPick={(c) => set({ skin: c })} />
            <Swatches label="Hair" value={a.hair} options={HAIRS} onPick={(c) => set({ hair: c })} />
            <Swatches label="Shirt" value={a.shirt} options={CLOTHES} onPick={(c) => set({ shirt: c })} />
            <Swatches label="Trousers" value={a.pants} options={CLOTHES} onPick={(c) => set({ pants: c })} />
            <label className="check"><input type="checkbox" checked={a.body === 1} onChange={(e) => set({ body: e.target.checked ? 1 : 0 })} /> Broad build</label>
            <button className="btn primary" id="char-start">Enter the world</button>
          </form>
        </div>
      </div>
    </div>
  );
}
