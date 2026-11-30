// Notification preferences and delivery (in-app toasts + browser notifications).
import type { WorldEvent } from '../../../shared/protocol.ts';

export interface NotifyCategory {
  id: string;
  label: string;
  match: string[];
  /** Development phase in which the simulation starts producing these events. */
  phase: number;
  defaultOn: boolean;
}

export const NOTIFY_CATEGORIES: NotifyCategory[] = [
  { id: 'world', label: 'World created, rewound, branched or recovered', match: ['world.', 'host.rewound', 'host.branched', 'host.started'], phase: 1, defaultOn: true },
  { id: 'player_joined', label: 'New player joined', match: ['player.joined'], phase: 1, defaultOn: true },
  { id: 'new_year', label: 'New world year', match: ['calendar.new_year'], phase: 1, defaultOn: false },
  { id: 'disaster', label: 'Natural disaster', match: ['disaster.'], phase: 2, defaultOn: true },
  { id: 'rare_creature', label: 'Rare creature discovered', match: ['creature.rare'], phase: 2, defaultOn: true },
  { id: 'extinction', label: 'Species extinct', match: ['species.extinct'], phase: 2, defaultOn: true },
  { id: 'civ_founded', label: 'New civilization founded', match: ['civ.founded'], phase: 3, defaultOn: true },
  { id: 'civ_destroyed', label: 'Civilization destroyed', match: ['civ.destroyed'], phase: 3, defaultOn: true },
  { id: 'war', label: 'War declared', match: ['war.declared'], phase: 3, defaultOn: true },
  { id: 'tech', label: 'Major technological breakthrough', match: ['tech.breakthrough'], phase: 3, defaultOn: true },
  { id: 'migration', label: 'Large migration', match: ['migration.large'], phase: 3, defaultOn: false },
  { id: 'ai_error', label: 'AI model error', match: ['ai.error'], phase: 4, defaultOn: true },
];

export interface NotifyPrefs {
  enabled: Record<string, boolean>;
  browser: boolean;
}

const KEY = 'aiworld.notify';

export function loadPrefs(): NotifyPrefs {
  const defaults: NotifyPrefs = { enabled: Object.fromEntries(NOTIFY_CATEGORIES.map((c) => [c.id, c.defaultOn])), browser: false };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (raw) return { enabled: { ...defaults.enabled, ...raw.enabled }, browser: !!raw.browser };
  } catch { /* storage may be unavailable */ }
  return defaults;
}

export function savePrefs(p: NotifyPrefs): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch { /* ignore */ }
}

export function categoryOf(type: string): NotifyCategory | undefined {
  return NOTIFY_CATEGORIES.find((c) => c.match.some((m) => (m.endsWith('.') ? type.startsWith(m) : type === m)));
}

export function shouldNotify(e: Pick<WorldEvent, 'type' | 'severity'>, prefs: NotifyPrefs): boolean {
  const cat = categoryOf(e.type);
  if (cat) return !!prefs.enabled[cat.id];
  return e.severity === 'critical';
}

export function browserNotify(title: string, body: string, prefs: NotifyPrefs): void {
  if (!prefs.browser || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  if (!document.hidden) return;
  try {
    new Notification(title, { body, icon: '/icon.svg', tag: 'aiworld' });
  } catch { /* some mobile browsers only allow notifications from a service worker */ }
}
