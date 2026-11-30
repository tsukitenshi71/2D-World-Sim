// Opening the mini widget as its own small window, or as an always-on-top
// Document Picture-in-Picture window where the browser supports it (Chrome/Edge 116+).
import type { WorldClient } from '../net/client.ts';

export function openWidgetWindow(): void {
  window.open('/widget', 'aiworld-widget', 'popup,width=380,height=600');
}

declare global {
  interface Window {
    documentPictureInPicture?: { requestWindow(o: { width: number; height: number }): Promise<Window> };
  }
}

export function canPin(): boolean {
  return typeof window !== 'undefined' && !!window.documentPictureInPicture;
}

/** Pin the widget always-on-top. The PiP window hosts the regular /widget page in an iframe. */
export async function pinWidget(_client?: WorldClient): Promise<void> {
  const pip = await window.documentPictureInPicture!.requestWindow({ width: 360, height: 560 });
  pip.document.title = 'AI World';
  const style = pip.document.createElement('style');
  style.textContent = 'html,body{margin:0;height:100%;background:#0e1623}iframe{border:0;width:100%;height:100%;display:block}';
  pip.document.head.appendChild(style);
  const frame = pip.document.createElement('iframe');
  frame.src = `${location.origin}/widget?pinned=1`;
  pip.document.body.appendChild(frame);
}
