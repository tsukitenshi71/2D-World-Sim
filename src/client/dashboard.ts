// Civilization analytics dashboard: polls the host status API and charts every clan over time.
import './ui/style.css';
document.title = 'Seventh Sun — Analytics';
document.body.style.overflow = 'auto';
document.body.innerHTML = `<div style="padding:14px;max-width:1200px;margin:auto">
<h1 style="color:#f0c860;margin:0 0 6px">Seventh Sun · Civilization analytics</h1><div id="hdr" class="small"></div>
<div class="cols" style="margin-top:10px"><div class="panel"><h3>Population</h3><canvas id="c-pop" width="560" height="200"></canvas></div><div class="panel"><h3>Military strength</h3><canvas id="c-army" width="560" height="200"></canvas></div>
<div class="panel"><h3>Technologies</h3><canvas id="c-tech" width="560" height="200"></canvas></div><div class="panel"><h3>Food stores</h3><canvas id="c-food" width="560" height="200"></canvas></div></div>
<div class="cols" style="margin-top:10px"><div class="panel"><h3>Clans</h3><div id="tbl"></div></div><div class="panel"><h3>Recent events</h3><div id="ev" style="max-height:320px;overflow:auto"></div></div></div>
<div class="panel" style="margin-top:10px"><h3>Host</h3><div id="host"></div></div></div>`;
type Status = { day: number; era: number; cycle: number; war: boolean; warIn: number; civs: { id: number; name: string; color: string; pop: number; army: number; techs: number; food: number; alive: boolean; morale: number; buildings: number }[]; players: { name: string; online: boolean; title: string }[]; events: { day: number; text: string }[]; creatures: number; perf: { stepMs: number }; invite?: string; absence: string };
const hist: { day: number; civs: Status['civs'] }[] = [];
function chart(id: string, key: 'pop' | 'army' | 'techs' | 'food') {
  const c = document.getElementById(id) as HTMLCanvasElement, x = c.getContext('2d')!;
  x.clearRect(0, 0, c.width, c.height);
  x.strokeStyle = '#3a2a20'; for (let i = 1; i < 4; i++) { x.beginPath(); x.moveTo(0, i * 50); x.lineTo(c.width, i * 50); x.stroke(); }
  if (hist.length < 2) return;
  const max = Math.max(1, ...hist.flatMap((h) => h.civs.map((k) => k[key])));
  const d0 = hist[0].day, d1 = hist[hist.length - 1].day || 1;
  for (let ci = 0; ci < hist[0].civs.length; ci++) {
    x.strokeStyle = hist[0].civs[ci].color; x.lineWidth = ci === 0 ? 3 : 2; x.beginPath();
    hist.forEach((h, i) => { const px = ((h.day - d0) / Math.max(0.001, d1 - d0)) * (c.width - 10) + 5, py = c.height - 8 - (h.civs[ci][key] / max) * (c.height - 20); if (i) x.lineTo(px, py); else x.moveTo(px, py); });
    x.stroke();
  }
  x.fillStyle = '#b8a488'; x.font = '12px Pixel'; x.fillText(String(Math.round(max)), 4, 12);
}
async function poll() {
  try {
    const s: Status = await (await fetch('/api/status')).json();
    hist.push({ day: s.day, civs: s.civs }); if (hist.length > 600) hist.shift();
    document.getElementById('hdr')!.textContent = `Day ${s.day.toFixed(1)} · Era ${s.era} · cycle ${s.cycle} · ${s.war ? 'GREAT WAR IN PROGRESS' : `war in ${s.warIn.toFixed(1)} days`} · ${s.creatures} creatures · sim step ${s.perf.stepMs} ms`;
    chart('c-pop', 'pop'); chart('c-army', 'army'); chart('c-tech', 'techs'); chart('c-food', 'food');
    document.getElementById('tbl')!.innerHTML = `<table><tr><th>Clan</th><th>People</th><th>Army</th><th>Tech</th><th>Food</th><th>Buildings</th><th>Morale</th></tr>${s.civs.map((c) => `<tr><td style="color:${c.color}">${c.alive ? '' : '☠ '}${c.name}</td><td>${c.pop}</td><td>${c.army}</td><td>${c.techs}</td><td>${c.food}</td><td>${c.buildings}</td><td>${c.morale}%</td></tr>`).join('')}</table>`;
    document.getElementById('ev')!.innerHTML = s.events.slice().reverse().map((e) => `<div class="small">Day ${e.day}: ${e.text}</div>`).join('');
    document.getElementById('host')!.innerHTML = `Players: ${s.players.map((p) => `${p.name}${p.online ? ' 🟢' : ''} (${p.title})`).join(', ') || 'none'}<br>${s.invite ? `Invite code: <b>${s.invite}</b> · absence policy: ${s.absence}` : 'Admin details are shown only on the host computer.'}`;
  } catch { document.getElementById('hdr')!.textContent = 'Host not reachable — start the Seventh Sun host (npm start) to see live analytics.'; }
}
poll(); setInterval(poll, 3000);
(window as unknown as { __ready: boolean }).__ready = true;
