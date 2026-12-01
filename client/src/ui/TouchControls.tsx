import { useRef } from 'react';
import type { WorldClient } from '../net/client.ts';
import type { GameView } from '../render/GameView.ts';

/** Phone/tablet controls: a virtual joystick and action buttons. */
export function TouchControls({ view, client, onInventory }: { view: GameView; client: WorldClient; onInventory: () => void }) {
  const base = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLDivElement>(null);
  const id = useRef<number | null>(null);
  const move = (e: React.PointerEvent) => {
    if (id.current !== e.pointerId || !base.current) return;
    const r = base.current.getBoundingClientRect();
    let dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
    let dy = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
    const len = Math.hypot(dx, dy);
    if (len > 1) {
      dx /= len;
      dy /= len;
    }
    view.controls.stickX = Math.abs(dx) < 0.15 ? 0 : dx;
    view.controls.stickY = Math.abs(dy) < 0.15 ? 0 : dy;
    view.controls.run = len > 0.95;
    if (knob.current) knob.current.style.transform = `translate(${dx * 34}px, ${dy * 34}px)`;
  };
  const end = () => {
    id.current = null;
    view.controls.stickX = 0;
    view.controls.stickY = 0;
    view.controls.run = false;
    if (knob.current) knob.current.style.transform = '';
  };
  return (
    <>
      <div
        className="joystick" ref={base}
        onPointerDown={(e) => { id.current = e.pointerId; e.currentTarget.setPointerCapture(e.pointerId); move(e); }}
        onPointerMove={move} onPointerUp={end} onPointerCancel={end}
      >
        <div className="knob" ref={knob} />
      </div>
      <div className="touch-buttons">
        <button className="tbtn use" onPointerDown={() => { view.hover = null; view.controls.using = true; }} onPointerUp={() => (view.controls.using = false)} onPointerCancel={() => (view.controls.using = false)}>⛏</button>
        <button className="tbtn act" onPointerDown={() => view.interactAt(null)}>✋</button>
        <button className="tbtn inv" onPointerDown={onInventory}>🎒</button>
        <button className="tbtn eat" onPointerDown={() => client.act({ type: 'eat' })}>🍎</button>
      </div>
    </>
  );
}
