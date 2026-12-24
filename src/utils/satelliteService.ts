import * as satellite from './satellitePure';
import * as THREE from 'three';
import { SatelliteDefinition, SatelliteLiveState, SatelliteOrbitalPath } from '../types/satellite';
import { SATELLITE_CATALOG } from '../data/satellites';

// TLEs lose accuracy as they age. Never present an old element set as live telemetry.
const MAX_TLE_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const satrecCache = new Map<string, any>();
let refreshPromise: Promise<boolean> | null = null;

function parseTleEpoch(line1: string): Date | null {
  const raw = line1.slice(18, 32).trim();
  if (!/^\d{5}\.\d+$/.test(raw)) return null;
  const yearPart = Number(raw.slice(0, 2));
  const year = yearPart >= 57 ? 1900 + yearPart : 2000 + yearPart;
  const dayOfYear = Number(raw.slice(2));
  if (!Number.isFinite(dayOfYear) || dayOfYear < 1 || dayOfYear >= 367) return null;
  return new Date(Date.UTC(year, 0, 1) + (dayOfYear - 1) * 86400000);
}

export function getTleEpoch(sat: SatelliteDefinition): Date | null {
  return sat.tleEpoch ? new Date(sat.tleEpoch) : parseTleEpoch(sat.line1);
}

function isTleUsable(sat: SatelliteDefinition, now = Date.now()): boolean {
  const epoch = getTleEpoch(sat);
  return !!epoch && Number.isFinite(epoch.getTime()) &&
    now - epoch.getTime() <= MAX_TLE_AGE_MS && epoch.getTime() <= now + 86400000;
}

/** Refresh orbital elements through the same-origin Vercel API proxy.
 * This avoids browser CORS failures against CelesTrak and keeps upstream caching server-side.
 */
const TLE_CACHE_KEY = 'chronos_satellite_tles_v1';

type CachedTle = { noradId: number; line1: string; line2: string; epoch: string };
type TleCache = { savedAt: number; satellites: CachedTle[] };

function applyTleUpdates(entries: CachedTle[]): number {
  let applied = 0;
  for (const entry of entries) {
    const sat = SATELLITE_CATALOG.find((item) => item.noradId === entry.noradId);
    if (!sat) continue;
    const epoch = parseTleEpoch(entry.line1);
    if (!epoch || Date.now() - epoch.getTime() > MAX_TLE_AGE_MS || epoch.getTime() > Date.now() + 86400000) continue;
    if (Number(entry.line1.slice(2, 7)) !== sat.noradId || Number(entry.line2.slice(2, 7)) !== sat.noradId) continue;
    sat.line1 = entry.line1;
    sat.line2 = entry.line2;
    sat.tleEpoch = epoch.toISOString();
    applied++;
  }
  if (applied) satrecCache.clear();
  return applied;
}

function restoreFreshCachedTles(): number {
  try {
    const raw = localStorage.getItem(TLE_CACHE_KEY);
    if (!raw) return 0;
    const cache = JSON.parse(raw) as TleCache;
    if (!cache || !Array.isArray(cache.satellites)) return 0;
    if (Date.now() - cache.savedAt > MAX_TLE_AGE_MS) return 0;
    return applyTleUpdates(cache.satellites);
  } catch {
    return 0;
  }
}

/** Refresh the catalog from the same-origin proxy; retain a recent good cache on transient failure. */
export function refreshSatelliteCatalogTles(): Promise<boolean> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch('/api/satellites', {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) throw new Error(`Satellite data service returned HTTP ${response.status}`);
      const payload = await response.json();
      const entries = Array.isArray(payload?.satellites) ? payload.satellites as CachedTle[] : [];
      const applied = applyTleUpdates(entries);
      if (!applied) throw new Error('No fresh, valid orbital elements were returned');
      try {
        localStorage.setItem(TLE_CACHE_KEY, JSON.stringify({ savedAt: Date.now(), satellites: entries }));
      } catch {
        // Storage may be unavailable; live data remains usable for this session.
      }
      return true;
    } catch (error) {
      console.warn('Live satellite refresh failed; attempting a recent cached TLE set.', error);
      return restoreFreshCachedTles() > 0;
    } finally {
      window.clearTimeout(timeout);
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

function getSatrec(sat: SatelliteDefinition) {
  if (!isTleUsable(sat)) return null;
  if (!satrecCache.has(sat.id)) {
    try {
      const rec = satellite.twoline2satrec(sat.line1, sat.line2);
      satrecCache.set(sat.id, rec);
    } catch (e) {
      console.error(`Failed to parse TLE for satellite ${sat.name}`, e);
      return null;
    }
  }
  return satrecCache.get(sat.id);
}

/**
 * Mathematically balanced altitude scaling for 3D Globe visualization.
 * Linear for LEO (floating cleanly above the 0.004 cloud layer);
 * smoothly scaled for MEO and GEO so they remain visible within the camera viewport.
 */
export function scaleAltitude(altKm: number): number {
  if (altKm <= 1000) {
    // LEO linear scaling: 400km -> ~0.065, 1000km -> ~0.157
    return Math.max(0.045, altKm / 6371);
  }
  // MEO & GEO: smoothly scaled so GPS is ~0.48 and GEO is ~0.78
  const normalized = (altKm - 1000) / 35000;
  return 0.157 + Math.pow(Math.min(1, Math.max(0, normalized)), 0.65) * 0.62;
}

/**
 * Lightweight position-only SGP4 propagation for the throttled globe update loop.
 * Skips velocity, orbital period, inclination, and solar shadow calculations.
 */
export function getSatellitePosition(
  sat: SatelliteDefinition,
  date: Date
): { lat: number; lng: number; globeAltitude: number } | null {
  const satrec = getSatrec(sat);
  if (!satrec) return null;

  try {
    const pv = satellite.propagate(satrec, date);
    if (!pv || !pv.position || typeof pv.position === 'boolean') {
      return null;
    }

    const gmst = satellite.gstime(date);
    const gd = satellite.eciToGeodetic(pv.position, gmst);

    const lat = satellite.degreesLat(gd.latitude);
    const lng = satellite.degreesLong(gd.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !Number.isFinite(gd.height) || gd.height <= 0) return null;

    return {
      lat,
      lng,
      globeAltitude: scaleAltitude(gd.height),
    };
  } catch {
    return null;
  }
}

/**
 * Propagate a satellite to calculate real-time geodetic position, velocity, and eclipse state
 */
export function getSatelliteLiveState(sat: SatelliteDefinition, date: Date): SatelliteLiveState | null {
  const satrec = getSatrec(sat);
  if (!satrec) return null;

  try {
    const pv = satellite.propagate(satrec, date);
    if (!pv || !pv.position || typeof pv.position === 'boolean' || !pv.velocity || typeof pv.velocity === 'boolean') {
      return null;
    }

    const gmst = satellite.gstime(date);
    const gd = satellite.eciToGeodetic(pv.position, gmst);

    const lat = satellite.degreesLat(gd.latitude);
    const lng = satellite.degreesLong(gd.longitude);
    const altKm = gd.height;

    // Velocity in km/s and km/h
    const vel = pv.velocity;
    const velocityKmS = Math.sqrt(vel.x * vel.x + vel.y * vel.y + vel.z * vel.z);
    const velocityKmH = velocityKmS * 3600;

    // Orbital Period in minutes
    // mean motion no_kozai in rad/min; period = 2*pi / no_kozai
    const meanMotionRadMin = satrec.no_kozai || satrec.no || 0.07;
    const periodMinutes = meanMotionRadMin > 0 ? (2 * Math.PI) / meanMotionRadMin : 90;

    // Inclination in degrees
    const inclinationDeg = ((satrec.inclo || 0) * 180) / Math.PI;

    // Sunlight determination using sun position
    const julianDay = satellite.jday(date);
    const sunData = satellite.sunPos(julianDay);
    const pos = pv.position;
    const isEclipsed = typeof satellite.shadowFraction === 'function' && sunData && sunData.rsun
      ? satellite.shadowFraction(pos, sunData.rsun) < 0.1
      : false;

    return {
      definition: sat,
      lat,
      lng,
      altKm: Math.max(0, altKm),
      globeAltitude: scaleAltitude(altKm),
      velocityKmS,
      velocityKmH,
      periodMinutes,
      inclinationDeg,
      isInSunlight: !isEclipsed,
    };
  } catch (err) {
    console.error(`Propagation error for ${sat.name}`, err);
    return null;
  }
}

/**
 * Generate a physically realistic, closed 3D Keplerian orbital path ring in space.
 * Uses instantaneous state vectors (position r and velocity v) to calculate the
 * orbital plane normal (angular momentum h = r x v) and in-plane basis vectors.
 * Traces a closed 360-degree orbital ellipse/circle centered on Earth with the satellite
 * situated precisely on the path at theta = 0.
 */
export function getSatelliteOrbitalPath(
  sat: SatelliteDefinition,
  date: Date,
  pointsCount: number = 360
): SatelliteOrbitalPath | null {
  const satrec = getSatrec(sat);
  if (!satrec) return null;

  try {
    const pv = satellite.propagate(satrec, date);
    if (!pv || !pv.position || typeof pv.position === 'boolean' || !pv.velocity || typeof pv.velocity === 'boolean') {
      return null;
    }

    const r = pv.position;
    const v = pv.velocity;

    // Specific angular momentum vector h = r x v (normal to the orbital plane)
    const hx = r.y * v.z - r.z * v.y;
    const hy = r.z * v.x - r.x * v.z;
    const hz = r.x * v.y - r.y * v.x;
    const hMag = Math.hypot(hx, hy, hz);
    if (hMag === 0) return null;

    const uhx = hx / hMag;
    const uhy = hy / hMag;
    const uhz = hz / hMag;

    // Radial unit vector ur = r / |r|
    const rMag = Math.hypot(r.x, r.y, r.z);
    if (rMag === 0) return null;

    const urx = r.x / rMag;
    const ury = r.y / rMag;
    const urz = r.z / rMag;

    // In-plane tangent vector uv = uh x ur (perpendicular to ur in direction of velocity)
    const uvx = uhy * urz - uhz * ury;
    const uvy = uhz * urx - uhx * urz;
    const uvz = uhx * ury - uhy * urx;

    const gmst = satellite.gstime(date);
    const points: Array<{ lat: number; lng: number; alt: number }> = [];

    // Calculate scaled altitude for the orbit path
    const gdCurrent = satellite.eciToGeodetic(r, gmst);
    const altScaled = scaleAltitude(gdCurrent.height);

    for (let i = 0; i <= pointsCount; i++) {
      const theta = (i / pointsCount) * 2 * Math.PI;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      // 3D position vector in ECI
      const pEci = {
        x: rMag * (cosT * urx + sinT * uvx),
        y: rMag * (cosT * ury + sinT * uvy),
        z: rMag * (cosT * urz + sinT * uvz),
      };

      const gd = satellite.eciToGeodetic(pEci, gmst);
      const lat = satellite.degreesLat(gd.latitude);
      const lng = satellite.degreesLong(gd.longitude);

      points.push({
        lat,
        lng,
        alt: altScaled,
      });
    }

    return {
      satelliteId: sat.id,
      color: sat.color,
      points,
    };
  } catch (err) {
    console.error(`Error calculating Keplerian orbital path for ${sat.name}`, err);
    return null;
  }
}

/**
 * Construct an authentic 3D spacecraft mesh model using Three.js primitives
 */
export function createSatellite3DModel(sat: SatelliteDefinition): THREE.Group {
  const group = new THREE.Group();
  group.name = `sat_${sat.id}`;

  const isStation = sat.type === 'space-station';
  const isTelescope = sat.type === 'telescope';
  // Globe-world scale: the former sub-unit models were effectively sub-pixel at default zoom.
  const s = isStation ? 2.4 : 1.8;

  const gold = new THREE.MeshPhysicalMaterial({
    color: 0xb8a27b, metalness: 0.72, roughness: 0.48,
    clearcoat: 0.12, clearcoatRoughness: 0.7,
  });
  const white = new THREE.MeshStandardMaterial({
    color: 0xc8cdd2, metalness: 0.42, roughness: 0.58,
  });
  const dark = new THREE.MeshStandardMaterial({
    color: 0x303a46, metalness: 0.62, roughness: 0.52,
  });
  const solarCell = new THREE.MeshStandardMaterial({
    color: 0x142d55, metalness: 0.38, roughness: 0.42,
    emissive: 0x07162c, emissiveIntensity: 0.12,
  });
  const solarGrid = new THREE.MeshBasicMaterial({ color: 0x7293b7 });

  const addBox = (name: string, size: [number, number, number], position: [number, number, number], material: THREE.Material) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
    mesh.name = name;
    mesh.position.set(...position);
    group.add(mesh);
    return mesh;
  };

  const addCylinder = (name: string, radius: number, length: number, position: [number, number, number], material: THREE.Material, radial = 12) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, radial), material);
    mesh.name = name;
    mesh.rotation.z = Math.PI / 2;
    mesh.position.set(...position);
    group.add(mesh);
    return mesh;
  };

  const addSolarWing = (side: -1 | 1, width: number, height: number, offset: number) => {
    const x = side * offset;
    addBox('solar-array-backing', [width, 0.035 * s, height], [x, 0, 0], dark);

    // Individual photovoltaic cells and fine bus bars give the arrays a technical, non-cartoon finish.
    const cols = isStation ? 8 : 6;
    const rows = isStation ? 5 : 4;
    const cellW = (width * 0.94) / cols;
    const cellH = (height * 0.90) / rows;
    for (let col = 0; col < cols; col++) {
      for (let row = 0; row < rows; row++) {
        const cx = x - width / 2 + width * 0.03 + cellW * (col + 0.5);
        const cy = -height / 2 + height * 0.05 + cellH * (row + 0.5);
        const cell = new THREE.Mesh(new THREE.BoxGeometry(cellW * 0.92, 0.012 * s, cellH * 0.9), solarCell);
        cell.position.set(cx, 0.022 * s, cy);
        group.add(cell);
      }
    }
    // Array support boom and end frame.
    addBox('solar-array-boom', [offset - width / 2, 0.025 * s, 0.035 * s], [side * (offset - width / 2) / 2, 0, 0], white);
    addBox('solar-array-end-frame', [0.025 * s, 0.025 * s, height], [x + side * width / 2, 0, 0], white);
  };

  if (isStation) {
    // ISS-inspired modular truss and pressurised modules.
    addBox('integrated-truss', [2.0 * s, 0.10 * s, 0.10 * s], [0, 0, 0], dark);
    addCylinder('destiny-lab', 0.23 * s, 0.78 * s, [0, 0, 0], white, 16);
    addCylinder('zvezda-module', 0.21 * s, 0.56 * s, [-0.58 * s, 0, 0], gold, 16);
    addCylinder('unity-node', 0.20 * s, 0.30 * s, [0.55 * s, 0, 0], white, 12);
    addCylinder('science-module', 0.17 * s, 0.42 * s, [0.92 * s, 0, 0], gold, 12);
    addBox('radiator-panel', [0.42 * s, 0.025 * s, 0.58 * s], [-0.10 * s, 0.23 * s, 0], white);
    addBox('radiator-panel', [0.42 * s, 0.025 * s, 0.58 * s], [-0.10 * s, -0.23 * s, 0], white);
    addSolarWing(-1, 1.18 * s, 0.64 * s, 1.62 * s);
    addSolarWing(1, 1.18 * s, 0.64 * s, 1.62 * s);
    // Small communications and docking hardware.
    addCylinder('docking-port', 0.12 * s, 0.16 * s, [1.18 * s, 0, 0], white, 12);
    addBox('antenna-boom', [0.025 * s, 0.68 * s, 0.025 * s], [-0.8 * s, 0.38 * s, 0], white);
  } else {
    // Compact bus, realistic deployable solar wings and instrument hardware.
    addBox('spacecraft-bus', [0.62 * s, 0.68 * s, 0.72 * s], [0, 0, 0], gold);
    addBox('bus-radiator', [0.68 * s, 0.045 * s, 0.58 * s], [0, -0.36 * s, 0], white);
    addSolarWing(-1, 1.05 * s, 0.62 * s, 1.02 * s);
    addSolarWing(1, 1.05 * s, 0.62 * s, 1.02 * s);

    if (isTelescope) {
      const tube = new THREE.Mesh(
        new THREE.CylinderGeometry(0.20 * s, 0.24 * s, 1.05 * s, 20),
        new THREE.MeshPhysicalMaterial({ color: 0x9ba8b4, metalness: 0.82, roughness: 0.24 })
      );
      tube.rotation.x = Math.PI / 2;
      tube.position.set(0, 0, 0.58 * s);
      group.add(tube);
      addCylinder('aperture-ring', 0.23 * s, 0.07 * s, [0, 0, 1.10 * s], dark, 20);
    } else {
      const dish = new THREE.Mesh(
        new THREE.SphereGeometry(0.30 * s, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2),
        new THREE.MeshStandardMaterial({ color: 0xd9dde0, metalness: 0.86, roughness: 0.28, side: THREE.DoubleSide })
      );
      dish.position.set(0, 0.48 * s, 0);
      dish.rotation.x = Math.PI;
      group.add(dish);
      addBox('antenna-feed-arm', [0.025 * s, 0.36 * s, 0.025 * s], [0, 0.64 * s, 0], white);
    }
  }

  // High-contrast locator keeps spacecraft readable at normal globe zoom.
  const beacon = new THREE.Mesh(
    new THREE.SphereGeometry(0.24, 16, 12),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(sat.color) })
  );
  beacon.position.set(0, 0.55, 0);
  beacon.name = 'tracking-beacon';
  group.add(beacon);

  const halo = new THREE.Mesh(
    new THREE.RingGeometry(1.05, 1.28, 48),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(sat.color), transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false })
  );
  halo.rotation.x = Math.PI / 2;
  halo.name = 'tracking-halo';
  group.add(halo);

  // Invisible hit target improves selection on touch screens without enlarging the visible model.
  const hitTarget = new THREE.Mesh(
    new THREE.SphereGeometry(1.35, 12, 8),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false })
  );
  hitTarget.name = 'satellite-hit-target';
  group.add(hitTarget);

  (group as any).__satelliteData = sat;
  return group;
}
