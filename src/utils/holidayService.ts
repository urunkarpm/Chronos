import { Holiday } from '../types';

const API_BASE_URL = 'https://holiday2api.vercel.app';
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 8000;

export interface StateMeta { code: string; name: string; type: string; }
type CacheEntry<T> = { data: T; timestamp: number };
const holidayCache = new Map<string, CacheEntry<Holiday[]>>();
let statesCache: CacheEntry<StateMeta[]> | null = null;

async function fetchJson(url: string): Promise<any> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`Holiday service returned HTTP ${response.status}`);
    return await response.json();
  } finally {
    window.clearTimeout(timeout);
  }
}

function parseDateOnly(value: unknown): Date | null {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return null;
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date : null;
}

export async function fetchHolidayStates(): Promise<StateMeta[]> {
  if (statesCache && Date.now() - statesCache.timestamp < CACHE_TTL_MS) return statesCache.data;
  try {
    const data = await fetchJson(`${API_BASE_URL}/api/meta/states`);
    if (!Array.isArray(data?.states)) throw new Error('Holiday service returned an invalid states payload');
    statesCache = { data: data.states, timestamp: Date.now() };
    return data.states;
  } catch (error) {
    console.error('Failed to fetch holiday states:', error);
    return statesCache?.data ?? [];
  }
}

export async function fetchUpcomingHolidays(stateCode?: string): Promise<Holiday[]> {
  const normalizedState = stateCode?.trim().toUpperCase() || 'IN';
  const cacheKey = `${normalizedState}:${new Date().getUTCFullYear()}`;
  const cached = holidayCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) return cached.data;

  try {
    const params = new URLSearchParams({ limit: '25' });
    if (normalizedState !== 'IN') params.set('state', normalizedState);
    const data = await fetchJson(`${API_BASE_URL}/api/holidays/upcoming?${params.toString()}`);
    if (!Array.isArray(data)) throw new Error('Holiday service returned an invalid holidays payload');

    const today = new Date();
    const todayUtc = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
    const seen = new Set<string>();
    const holidays: Holiday[] = [];

    for (const item of data) {
      if (!item || typeof item.name !== 'string' || !item.name.trim()) continue;
      const itemDate = parseDateOnly(item.date);
      if (!itemDate) continue;
      const date = String(item.date).slice(0, 10);
      const calculatedDays = Math.round((itemDate.getTime() - todayUtc) / 86400000);
      const holiday: Holiday = {
        date, name: item.name.trim(),
        type: typeof item.type === 'string' ? item.type : 'public',
        state_code: typeof item.state_code === 'string' ? item.state_code : undefined,
        description: typeof item.description === 'string' ? item.description : undefined,
        day_of_week: typeof item.day_of_week === 'string' ? item.day_of_week : itemDate.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }),
        days_until: Number.isFinite(Number(item.days_until)) ? Number(item.days_until) : Math.max(0, calculatedDays),
      };
      const key = `${date}-${holiday.name.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
      if (!seen.has(key)) { seen.add(key); holidays.push(holiday); }
    }
    holidayCache.set(cacheKey, { data: holidays, timestamp: Date.now() });
    return holidays;
  } catch (error) {
    console.error('Failed to fetch upcoming holidays:', error);
    return cached?.data ?? [];
  }
}
