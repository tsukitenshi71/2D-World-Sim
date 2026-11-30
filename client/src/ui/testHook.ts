// window.__aiworld: automation hook for headless playtests (pattern adapted from
// OpenGame's __omGame): read state, drive actions, and run self-tests.
import type { WorldClient } from '../net/client.ts';
import type { WorldView } from '../render/WorldView.ts';

export function installTestHook(client: WorldClient, view?: WorldView): () => void {
  const hook = {
    ready: () => !!client.grid && client.state.conn === 'online' && !client.state.loading,
    getState: () => ({
      conn: client.state.conn, world: client.state.meta?.name, tick: client.state.meta?.tick, sim: client.state.sim,
      events: client.state.events.length, camera: view ? { ...view.cam } : null, stats: view ? { ...view.stats } : null,
    }),
    view,
    client,
    runSelfTests: () => {
      const r: Record<string, { pass: boolean; detail?: string }> = {};
      const g = client.grid;
      r.worldLoaded = { pass: !!g && g.size > 0, detail: g ? `${g.width}x${g.height}` : 'no grid' };
      if (g && client.registry) {
        let water = 0;
        for (let i = 0; i < g.size; i += 97) if (client.registry.isWater(g.layers.biome[i]!)) water++;
        const frac = water / Math.ceil(g.size / 97);
        r.waterAndLand = { pass: frac > 0.05 && frac < 0.95, detail: `water ${(frac * 100).toFixed(0)}%` };
      }
      if (view) {
        r.cameraFinite = { pass: [view.cam.x, view.cam.y, view.cam.zoom].every(Number.isFinite) && view.cam.zoom > 0 };
        r.overviewPainted = { pass: !!view.overviewData && view.overviewData.some((v, i) => i % 4 !== 3 && v > 0) };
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
