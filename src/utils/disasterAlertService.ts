import { DisasterAlert } from '../types';

const ALERT_CACHE = new Map<string, { data: DisasterAlert[]; timestamp: number }>();
const CACHE_TTL_MS = 10 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 8000;

export async function fetchDisasterAlerts(lat: number, lng: number): Promise<DisasterAlert[]> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return [];
  const cacheKey = `${lat.toFixed(2)},${lng.toFixed(2)}`;
  const cached = ALERT_CACHE.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) return cached.data;

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const params = new URLSearchParams({
      latitude: String(lat), longitude: String(lng),
      current: 'weather_code,wind_speed_10m', timezone: 'auto', wind_speed_unit: 'kmh',
    });
    const response = await fetch(`https://api.open-meteo.com/v1/forecast?${params.toString()}`, { signal: controller.signal });
    if (!response.ok) throw new Error(`Weather service returned HTTP ${response.status}`);
    const json = await response.json();
    const code = Number(json.current?.weather_code);
    const windSpeed = Number(json.current?.wind_speed_10m);
    const alerts: DisasterAlert[] = [];
    const observedAt = typeof json.current?.time === 'string' ? json.current.time : new Date().toISOString();

    // These are observations inferred from forecast data, not government-issued alerts.
    if (Number.isFinite(code) && code >= 95 && code <= 99) {
      alerts.push({ id: `weather-storm-${cacheKey}`, event: 'Thunderstorm conditions', severity: 'advisory', headline: 'Thunderstorm conditions detected', description: 'Open-Meteo reports thunderstorm conditions for this location. Check your local meteorological authority for official warnings.', sender: 'Open-Meteo weather data', effective: observedAt });
    }
    if (Number.isFinite(windSpeed) && windSpeed >= 60) {
      alerts.push({ id: `weather-wind-${cacheKey}`, event: 'High wind conditions', severity: 'advisory', headline: 'High wind speeds reported', description: `Reported wind speed is ${Math.round(windSpeed)} km/h. This is a weather observation, not an official warning.`, sender: 'Open-Meteo weather data', effective: observedAt });
    }
    if (Number.isFinite(code) && code >= 71 && code <= 77) {
      alerts.push({ id: `weather-snow-${cacheKey}`, event: 'Snowfall conditions', severity: 'advisory', headline: 'Snowfall conditions detected', description: 'Open-Meteo reports snowfall conditions. Check your local meteorological authority for official warnings.', sender: 'Open-Meteo weather data', effective: observedAt });
    }
    ALERT_CACHE.set(cacheKey, { data: alerts, timestamp: Date.now() });
    return alerts;
  } catch (error) {
    console.error('Failed to fetch weather conditions:', error);
    return cached?.data ?? [];
  } finally {
    window.clearTimeout(timeout);
  }
}
