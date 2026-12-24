import tzlookup from 'tz-lookup';
import { TimeRegion, Continent, TemperatureUnit } from '../types';
import { getCurrencyForCountry } from './currencyService';
const LOCATION_REQUEST_TIMEOUT_MS = 8000;

async function fetchWithTimeout(url: string): Promise<Response> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), LOCATION_REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    window.clearTimeout(timeout);
  }
}



function getFlagEmoji(countryCode: string): string {
  if (!countryCode || countryCode.length !== 2) return '🌐';
  try {
    const codePoints = countryCode
      .toUpperCase()
      .split('')
      .map((char) => 127397 + char.charCodeAt(0));
    return String.fromCodePoint(...codePoints);
  } catch {
    return '🌐';
  }
}

export function deriveContinent(
  lat: number,
  lng: number,
  countryCode: string,
  timezone: string
): Continent {
  const code = (countryCode || '').toUpperCase();
  const tz = timezone || '';

  if (code === 'AQ' || lat < -55 || tz.startsWith('Antarctica/')) return 'Antarctica';

  const middleEastCodes = new Set([
    'AE', 'SA', 'QA', 'OM', 'KW', 'BH', 'IL', 'JO', 'LB', 'IQ', 'IR', 'YE', 'SY', 'TR', 'EG',
  ]);
  if (middleEastCodes.has(code)) return 'Middle East';

  if (tz.startsWith('America/') || tz.startsWith('Canada/') || tz.startsWith('US/')) return 'Americas';
  if (tz.startsWith('Europe/')) return 'Europe';
  if (tz.startsWith('Africa/')) return 'Africa';
  if (tz.startsWith('Australia/') || tz.startsWith('Pacific/')) return 'Oceania';

  if (tz.startsWith('Asia/')) {
    if (/Dubai|Riyadh|Qatar|Muscat|Kuwait|Bahrain|Jerusalem|Amman|Beirut|Baghdad|Tehran|Aden|Damascus|Istanbul|Cairo/.test(tz)) {
      return 'Middle East';
    }
    return 'Asia';
  }

  // Geographic bounding box fallback
  if (lat > 10 && lat < 75 && lng > -25 && lng < 45) return 'Europe';
  if (lat < 35 && lat > -35 && lng > -20 && lng < 52) return 'Africa';
  if (lng < -30 && lng > -170) return 'Americas';
  if (lat < 15 && lat > -50 && lng > 110 && lng < 180) return 'Oceania';

  return 'Asia';
}

function formatPopulation(pop?: number): string | undefined {
  if (!pop || pop <= 0) return undefined;
  if (pop >= 1_000_000) {
    return `${(pop / 1_000_000).toFixed(1)}M`;
  }
  if (pop >= 1_000) {
    return `${(pop / 1_000).toFixed(0)}K`;
  }
  return pop.toString();
}

function createRegionId(city: string, countryCode: string, lat: number, lng: number): string {
  const cleanCity = city.toLowerCase().replace(/[^a-z0-9]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  const cleanCountry = (countryCode || 'loc').toLowerCase();
  const latStr = Math.abs(lat).toFixed(2).replace('.', '');
  const lngStr = Math.abs(lng).toFixed(2).replace('.', '');
  return `${cleanCity}-${cleanCountry}-${latStr}-${lngStr}`;
}

export function scoreAndSortMatches(query: string, regions: TimeRegion[]): TimeRegion[] {
  const q = query.trim().toLowerCase();
  if (!q) return regions;

  const matchesWithScore = regions
    .map((r) => {
      const city = r.city.toLowerCase();
      const country = r.country.toLowerCase();
      const tz = r.timezone.toLowerCase();
      const desc = (r.description || '').toLowerCase();

      let score = 0;

      if (city === q) score += 100;
      else if (city.startsWith(q)) score += 80;
      else if (city.includes(q)) score += 50;
      else if (country.startsWith(q)) score += 40;
      else if (country.includes(q)) score += 30;
      else if (tz.includes(q)) score += 20;
      else if (desc.includes(q)) score += 10;
      else return null;

      return { region: r, score };
    })
    .filter((item): item is { region: TimeRegion; score: number } => item !== null);

  matchesWithScore.sort((a, b) => b.score - a.score);
  return matchesWithScore.map((item) => item.region);
}

export async function searchGlobalLocations(
  query: string,
  localRegions: TimeRegion[] = []
): Promise<TimeRegion[]> {
  let q = query.trim();
  if (!q) return [];

  // Normalize common Antarctica spelling variations
  const qLower = q.toLowerCase();
  if (qLower === 'antartica' || qLower === 'antartica india' || qLower === 'antartica region') {
    q = 'Antarctica';
  }

  // Filter & score existing local regions first
  const localMatches = scoreAndSortMatches(query, localRegions);

  const apiRegions: TimeRegion[] = [];
  const seenKeys = new Set<string>();

  localMatches.forEach((r) => {
    seenKeys.add(`${r.city.toLowerCase()}-${r.countryCode.toLowerCase()}`);
    seenKeys.add(`${r.lat.toFixed(2)}-${r.lng.toFixed(2)}`);
  });

  const isAntarcticaQuery = q.toLowerCase().includes('antarct');

  // 1. Primary: Search OpenStreetMap Photon API (accurate for states, territories, cities & regions worldwide)
  try {
    const res = await fetchWithTimeout(
      `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=15`
    );
    if (res.ok) {
      const data = await res.json();
      if (data && Array.isArray(data.features) && data.features.length > 0) {
        for (const f of data.features) {
          const props = f.properties || {};
          const coords = f.geometry?.coordinates;
          if (!coords || coords.length < 2) continue;

          const lng = coords[0];
          const lat = coords[1];
          let city = props.name || props.city || props.state || '';
          if (!city) continue;

          let country = props.country || props.state || '';
          let countryCode = (props.countrycode || '').toUpperCase();

          const osmKey = props.osm_key || '';
          const osmValue = props.osm_value || '';
          const type = props.type || '';

          const isAmenityOrShop = ['amenity', 'shop', 'building', 'historic', 'leisure', 'craft', 'highway'].includes(osmKey);
          const isPlaceOrBoundary = ['place', 'boundary'].includes(osmKey) || ['state', 'city', 'town', 'village', 'country', 'district', 'region', 'locality', 'island', 'continent'].includes(type) || ['state', 'city', 'town', 'village', 'country', 'administrative', 'island', 'continent'].includes(osmValue);

          // Skip commercial businesses/shops named after geographical regions when searching places
          if (isAmenityOrShop && !isPlaceOrBoundary) continue;

          // Antarctica special handling
          if (isAntarcticaQuery || city.toLowerCase().includes('antarctica') || lat < -60) {
            if (!countryCode) countryCode = 'AQ';
            if (!country) country = 'Antarctica';
            if (isAntarcticaQuery && countryCode !== 'AQ' && lat > -50) continue; // Skip non-Antarctica matches when specifically searching Antarctica
          }

          if (!country) country = 'Global';
          if (!countryCode) countryCode = 'UN';

          const dedupKeyName = `${city.toLowerCase()}-${countryCode.toLowerCase()}`;
          const dedupKeyCoord = `${lat.toFixed(2)}-${lng.toFixed(2)}`;
          if (seenKeys.has(dedupKeyName) || seenKeys.has(dedupKeyCoord)) continue;
          seenKeys.add(dedupKeyName);
          seenKeys.add(dedupKeyCoord);

          let tz: string;
          try {
            tz = tzlookup(lat, lng);
          } catch {
            // Do not silently label an unknown location as UTC.
            continue;
          }
          if (countryCode === 'AQ' && tz === 'UTC') tz = 'Antarctica/McMurdo';

          const continent = deriveContinent(lat, lng, countryCode, tz);
          const flagEmoji = getFlagEmoji(countryCode);
          const id = createRegionId(city, countryCode, lat, lng);
          const adminStr = props.state || props.county || '';
          const description = [adminStr, country]
            .filter((b) => b && b.toLowerCase() !== city.toLowerCase())
            .join(', ');

          apiRegions.push({
            id,
            city,
            country,
            countryCode,
            flagEmoji,
            timezone: tz,
            lat,
            lng,
            continent,
            description: description || `${city} region`,
            landmark: `${city} Center`,
            population: formatPopulation(props.population),
            defaultVisible: false,
          });
        }
      }
    }
  } catch (e) {
    console.error('Photon search error:', e);
  }

  // 2. Fallback: Open-Meteo Geocoding API if Photon yields no results
  if (apiRegions.length === 0) {
    try {
      const res = await fetch(
        `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
          q
        )}&count=15&language=en&format=json`
      );
      if (res.ok) {
        const data = await res.json();
        const omResults = data && Array.isArray(data.results) ? data.results : [];
        for (const item of omResults) {
          const city = item.name;
          if (!city || item.latitude === undefined || item.longitude === undefined) continue;

          const country = item.country || item.admin1 || 'Global';
          const countryCode = (item.country_code || '').toUpperCase();
          const lat = item.latitude;
          const lng = item.longitude;

          const dedupKeyName = `${city.toLowerCase()}-${countryCode.toLowerCase()}`;
          const dedupKeyCoord = `${lat.toFixed(2)}-${lng.toFixed(2)}`;
          if (seenKeys.has(dedupKeyName) || seenKeys.has(dedupKeyCoord)) continue;
          seenKeys.add(dedupKeyName);
          seenKeys.add(dedupKeyCoord);

          let tz: string | undefined = item.timezone;
          if (!tz) {
            try {
              tz = tzlookup(lat, lng);
            } catch {
              continue;
            }
          }

          const continent = deriveContinent(lat, lng, countryCode, tz);
          const flagEmoji = getFlagEmoji(countryCode);
          const id = createRegionId(city, countryCode, lat, lng);
          const adminStr = item.admin1 && item.admin1 !== city ? item.admin1 : '';
          const description = [adminStr, country].filter(Boolean).join(', ');

          apiRegions.push({
            id,
            city,
            country,
            countryCode,
            flagEmoji,
            timezone: tz,
            lat,
            lng,
            continent,
            description: description || `${city} region`,
            landmark: `${city} Central`,
            population: formatPopulation(item.population),
            defaultVisible: false,
          });
        }
      }
    } catch (e) {
      console.error('Open-Meteo search fallback error:', e);
    }
  }

  return scoreAndSortMatches(q, [...localMatches, ...apiRegions]);
}

export interface UserLocationPreferences {
  countryCode: string;
  country: string;
  stateCode?: string;
  city?: string;
  lat?: number;
  lng?: number;
  currencyCode: string;
  tempUnit: TemperatureUnit;
}

const FAHRENHEIT_COUNTRIES = new Set(['US', 'BS', 'BZ', 'KY', 'PW', 'MH', 'FM', 'LR']);

const INDIAN_STATE_NAME_TO_CODE: Record<string, string> = {
  maharashtra: 'MH',
  delhi: 'DL',
  'national capital territory of delhi': 'DL',
  karnataka: 'KA',
  'tamil nadu': 'TN',
  telangana: 'TS',
  'andhra pradesh': 'AP',
  'west bengal': 'WB',
  gujarat: 'GJ',
  'uttar pradesh': 'UP',
  rajasthan: 'RJ',
  kerala: 'KL',
  punjab: 'PB',
  haryana: 'HR',
  'madhya pradesh': 'MP',
  bihar: 'BR',
  odisha: 'OR',
  orissa: 'OR',
  assam: 'AS',
  jharkhand: 'JH',
  chhattisgarh: 'CT',
  uttarakhand: 'UT',
  himachal: 'HP',
  'himachal pradesh': 'HP',
  goa: 'GA',
  tripura: 'TR',
  meghalaya: 'ML',
  manipur: 'MN',
  nagaland: 'NL',
  mizoram: 'MZ',
  sikkim: 'SK',
  'arunachal pradesh': 'AR',
  'andaman and nicobar': 'AN',
  chandigarh: 'CH',
  dadra: 'DN',
  'daman and diu': 'DN',
  jammu: 'JK',
  'jammu and kashmir': 'JK',
  ladakh: 'LA',
  lakshadweep: 'LD',
  puducherry: 'PY',
  pondicherry: 'PY',
};

function extractStateCode(subdivision?: string, regionCode?: string): string | undefined {
  if (regionCode && regionCode.length === 2) {
    const uc = regionCode.toUpperCase();
    if (Object.values(INDIAN_STATE_NAME_TO_CODE).includes(uc)) return uc;
  }
  if (!subdivision) return undefined;
  const s = subdivision.trim().toLowerCase();
  if (s.startsWith('in-')) {
    const code = s.replace('in-', '').toUpperCase();
    if (Object.values(INDIAN_STATE_NAME_TO_CODE).includes(code)) return code;
  }
  return INDIAN_STATE_NAME_TO_CODE[s] || Object.entries(INDIAN_STATE_NAME_TO_CODE).find(([key]) => s.includes(key))?.[1];
}

export async function detectUserLocationAndPreferences(): Promise<UserLocationPreferences | null> {
  // 1. Primary: Native Browser HTML5 Geolocation API (Triggers Browser Permission Prompt)
  if (typeof window !== 'undefined' && 'geolocation' in navigator) {
    try {
      const coords = await new Promise<GeolocationCoordinates | null>((resolve) => {
        navigator.geolocation.getCurrentPosition(
          (pos) => resolve(pos.coords),
          (err) => {
            console.warn('Browser geolocation prompt dismissed or failed:', err);
            resolve(null);
          },
          { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
        );
      });

      if (coords) {
        const { latitude: lat, longitude: lng } = coords;
        // Reverse geocode coordinates to get country name & code
        const geoRes = await fetch(
          `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lng}&localityLanguage=en`
        );
        if (geoRes.ok) {
          const geoData = await geoRes.json();
          if (geoData && geoData.countryCode) {
            const countryCode = geoData.countryCode.toUpperCase();
            const currencyCode = getCurrencyForCountry(countryCode).code;
            const tempUnit: TemperatureUnit = FAHRENHEIT_COUNTRIES.has(countryCode) ? 'F' : 'C';
            const city = geoData.city || geoData.locality || geoData.principalSubdivision || '';
            const stateCode = extractStateCode(geoData.principalSubdivision || geoData.principalSubdivisionCode, geoData.countryCode);

            return {
              countryCode,
              country: geoData.countryName || countryCode,
              stateCode,
              city,
              lat,
              lng,
              currencyCode,
              tempUnit,
            };
          }
        }
      }
    } catch (e) {
      console.warn('HTML5 Geolocation attempt failed:', e);
    }
  }

  // 2. Fallback A: Ultra-reliable CORS-open GeoJS IP Lookup (Mobile HTTPS friendly)
  try {
    const geoJsRes = await fetch('https://get.geojs.io/v1/ip/geo.json');
    if (geoJsRes.ok) {
      const data = await geoJsRes.json();
      if (data && data.country_code) {
        const countryCode = data.country_code.toUpperCase();
        const currencyCode = getCurrencyForCountry(countryCode).code;
        const tempUnit: TemperatureUnit = FAHRENHEIT_COUNTRIES.has(countryCode) ? 'F' : 'C';
        const lat = parseFloat(data.latitude) || undefined;
        const lng = parseFloat(data.longitude) || undefined;
        const stateCode = extractStateCode(data.region || data.region_code);

        return {
          countryCode,
          country: data.country || countryCode,
          stateCode,
          city: data.city || '',
          lat,
          lng,
          currencyCode,
          tempUnit,
        };
      }
    }
  } catch (e) {
    console.warn('GeoJS IP lookup failed:', e);
  }

  // 2. Fallback B: IPAPI.co Lookup
  try {
    const res = await fetch('https://ipapi.co/json/');
    if (res.ok) {
      const data = await res.json();
      if (data && data.country_code) {
        const countryCode = data.country_code.toUpperCase();
        const currencyCode = data.currency || getCurrencyForCountry(countryCode).code;
        const tempUnit: TemperatureUnit = FAHRENHEIT_COUNTRIES.has(countryCode) ? 'F' : 'C';
        const stateCode = extractStateCode(data.region, data.region_code);

        return {
          countryCode,
          country: data.country_name || countryCode,
          stateCode,
          city: data.city,
          lat: data.latitude,
          lng: data.longitude,
          currencyCode,
          tempUnit,
        };
      }
    }
  } catch (e) {
    console.warn('IPAPI location fetch failed:', e);
  }

  // 3. Fallback C: Client-side Browser Timezone inspection
  try {
    const userTz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    if (userTz) {
      if (userTz.startsWith('Asia/Kolkata') || userTz.startsWith('Asia/Calcutta')) {
        return {
          countryCode: 'IN',
          country: 'India',
          city: 'New Delhi',
          lat: 28.6139,
          lng: 77.209,
          currencyCode: 'INR',
          tempUnit: 'C',
        };
      }
      if (userTz.startsWith('America/')) {
        return {
          countryCode: 'US',
          country: 'United States',
          city: 'New York',
          lat: 40.7128,
          lng: -74.006,
          currencyCode: 'USD',
          tempUnit: 'F',
        };
      }
      if (userTz.startsWith('Europe/London')) {
        return {
          countryCode: 'GB',
          country: 'United Kingdom',
          city: 'London',
          lat: 51.5074,
          lng: -0.1278,
          currencyCode: 'GBP',
          tempUnit: 'C',
        };
      }
      if (userTz.startsWith('Asia/Tokyo')) {
        return {
          countryCode: 'JP',
          country: 'Japan',
          city: 'Tokyo',
          lat: 35.6762,
          lng: 139.6503,
          currencyCode: 'JPY',
          tempUnit: 'C',
        };
      }
    }
  } catch (e) {}

  return null;
}




