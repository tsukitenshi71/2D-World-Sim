// World calendar. One tick is the base simulation step; real-time pacing is
// handled by the host loop (BASE_TICKS_PER_SECOND × speed).

export const BASE_TICKS_PER_SECOND = 10;
/** One in-game day lasts 15 real minutes at 1x speed. */
export const DAY_REAL_SECONDS = 15 * 60;
export const TICKS_PER_DAY = DAY_REAL_SECONDS * BASE_TICKS_PER_SECOND;
/** 4 × 91 = 364-day years, so one 7-year era cycle is ~26.5 real days at 1x. */
export const DEFAULT_DAYS_PER_SEASON = 91;
export const SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter'] as const;
export type Season = (typeof SEASONS)[number];

/** Worlds begin at 07:00 rather than midnight. */
export const DAY_START_OFFSET = 7 / 24;

export const SPEEDS = [0.5, 1, 2, 5, 10, 25, 50, 100] as const;

export interface CalendarSettings {
  daysPerSeason: number;
}

export interface WorldDate {
  tick: number;
  year: number;
  season: Season;
  seasonIndex: number;
  dayOfSeason: number;
  dayOfYear: number;
  /** 0..1 position within the day (0 = midnight). */
  timeOfDay: number;
  /** 0..1 position within the year (0 = start of spring). */
  yearProgress: number;
}

export function dateFromTick(tick: number, cal: CalendarSettings): WorldDate {
  const daysPerYear = cal.daysPerSeason * 4;
  const totalDays = Math.floor(tick / TICKS_PER_DAY);
  const year = Math.floor(totalDays / daysPerYear) + 1;
  const dayOfYear = totalDays % daysPerYear;
  const seasonIndex = Math.floor(dayOfYear / cal.daysPerSeason);
  return {
    tick,
    year,
    season: SEASONS[seasonIndex]!,
    seasonIndex,
    dayOfSeason: (dayOfYear % cal.daysPerSeason) + 1,
    dayOfYear: dayOfYear + 1,
    timeOfDay: ((tick / TICKS_PER_DAY + DAY_START_OFFSET) % 1),
    yearProgress: (tick % (TICKS_PER_DAY * daysPerYear)) / (TICKS_PER_DAY * daysPerYear),
  };
}

/** Seasonal temperature swing, -1 (deep winter) .. +1 (high summer). */
export function seasonalSwing(yearProgress: number): number {
  // Peak warmth mid-summer (progress 0.375), coldest mid-winter (0.875).
  return Math.sin((yearProgress - 0.125) * Math.PI * 2);
}

/** Daylight 0 (night) .. 1 (noon) with soft dawn/dusk. */
export function daylight(timeOfDay: number): number {
  const s = Math.sin((timeOfDay - 0.25) * Math.PI * 2); // -1 midnight, 1 noon
  return Math.min(1, Math.max(0, (s + 0.25) / 0.75));
}

export function formatDate(d: WorldDate): string {
  return `Year ${d.year}, ${d.season} day ${d.dayOfSeason}`;
}
