// window.__aiworld: automation hook for headless playtests (pattern adapted from
// OpenGame's __omGame): read state, drive actions, and run self-tests.
import type { WorldClient } from '../net/client.ts';
import type { GameView } from '../render/GameView.ts';

export function installTestHook(client: WorldClient, view?: GameView): () => void {
  const hook = {
    ready: () => !!client.world && (client.state.conn === 'online' || client.offline) && !client.state.loading && client.have.size > 0,
    getState: () => ({
      conn: client.state.conn, world: client.state.meta?.name, tick: client.state.meta?.tick, sim: client.state.sim, me: client.state.me,
      myId: client.state.myId, events: client.state.events.length, camera: view ? { ...view.cam } : null, stats: view ? { ...view.stats } : null,
      body: view?.me ? { ...view.me } : null, chunks: client.have.size,
    }),
    view,
    client,
    runSelfTests: () => {
      const r: Record<string, { pass: boolean; detail?: string }> = {};
      const w = client.world;
      r.worldLoaded = { pass: !!w && client.have.size > 0, detail: w ? `${w.width}x${w.height}x${w.levels}, ${client.have.size} chunks` : 'no world' };
      if (view) {
        r.cameraFinite = { pass: [view.cam.x, view.cam.y, view.cam.zoom].every(Number.isFinite) && view.cam.zoom > 0 };
        r.chunksRendered = { pass: view.stats.chunks > 0, detail: `${view.stats.chunks} chunks, ${view.stats.sprites} sprites` };
        const software = /swiftshader|llvmpipe|software/i.test(view.stats.renderer);
        r.fpsHealthy = { pass: software || view.stats.fps === 0 || view.stats.fps >= 20, detail: `${view.stats.fps} fps${software ? ' (software GPU: not judged)' : ''}` };
      }
      r.connected = { pass: client.state.conn === 'online' };
      return r;
    },
  };
  (window as unknown as { __aiworld: typeof hook }).__aiworld = hook;
  return () => {
    delete (window as unknown as { __aiworld?: unknown }).__aiworld;
  };
}
