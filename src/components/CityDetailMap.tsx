import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Clock3, Layers, Satellite } from 'lucide-react';
import { Map as MapcnMap, MapControls, MapMarker, MarkerContent, useMap } from '@/components/ui/map';
import { TimeRegion } from '../types';
import { formatTimeInZone } from '../utils/timeUtils';
import { themeStyle } from './MapLibreFlatMap';

interface CityDetailMapProps {
  region: TimeRegion;
  visibleRegions: TimeRegion[];
  currentTime: Date;
  is24Hour: boolean;
  onClose: () => void;
  onSelectRegion: (region: TimeRegion) => void;
}

const distanceKm = (a: TimeRegion, b: TimeRegion) => {
  const radians = (value: number) => (value * Math.PI) / 180;
  const dLat = radians(b.lat - a.lat);
  const dLng = radians(b.lng - a.lng);
  const lat1 = radians(a.lat);
  const lat2 = radians(b.lat);
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
};


const CityMapCamera: React.FC<{ region: TimeRegion }> = ({ region }) => {
  const { map, isLoaded } = useMap();

  useEffect(() => {
    if (!map || !isLoaded) return;

    // Start at the same regional scale as the world-map selection, then
    // complete the city zoom on the Mapcn canvas for a continuous hand-off.
    map.flyTo({
      center: [region.lng, region.lat],
      zoom: 12.4,
      duration: 1050,
      curve: 1.35,
      essential: true,
    });
  }, [map, isLoaded, region.id, region.lat, region.lng]);

  return null;
};

export const CityDetailMap: React.FC<CityDetailMapProps> = ({
  region,
  visibleRegions,
  currentTime,
  is24Hour,
  onClose,
  onSelectRegion,
}) => {
  const [baseLayer, setBaseLayer] = useState<'streets' | 'satellite'>('streets');
  const nearbyRegions = useMemo(
    () => visibleRegions
      .filter((candidate) => candidate.id !== region.id)
      .map((candidate) => ({ region: candidate, distance: distanceKm(region, candidate) }))
      .filter(({ distance }) => distance <= 250)
      .sort((a, b) => a.distance - b.distance)
      .slice(0, 12)
      .map(({ region: candidate }) => candidate),
    [region, visibleRegions],
  );
  const localTime = formatTimeInZone(region.timezone, currentTime, is24Hour).hoursMinutes;
  const styles = useMemo(() => {
    if (baseLayer !== 'satellite') return undefined;
    const satelliteStyle = themeStyle('satellite');
    return { light: satelliteStyle, dark: satelliteStyle };
  }, [baseLayer]);

  return (
    <div className="chronos-city-map absolute inset-0 h-full w-full overflow-hidden bg-navy-950">
      <MapcnMap
        className="h-full w-full"
        center={[region.lng, region.lat]}
        zoom={6.1}
        minZoom={8}
        maxZoom={19}
        theme="dark"
        styles={styles}
        maxPitch={0}
        pitchWithRotate={false}
        dragRotate={false}
        renderWorldCopies={false}
        attributionControl={{ compact: true }}
        cooperativeGestures={false}
      >
        <CityMapCamera region={region} />
        <MapMarker longitude={region.lng} latitude={region.lat} anchor="bottom">
          <MarkerContent>
            <div className="pointer-events-none flex flex-col items-center gap-1.5">
              <div className="flex items-center gap-2 rounded-full border border-gold-400/80 bg-navy-950/95 px-3 py-2 text-xs font-bold text-gold-300 shadow-[0_0_24px_rgba(212,175,55,0.35)] backdrop-blur-xl">
                <span className="h-2 w-2 rounded-full bg-gold-400 shadow-[0_0_10px_rgba(212,175,55,0.9)]" />
                {region.city}
              </div>
              <span className="h-3 w-3 rotate-45 border-b border-r border-gold-400/80 bg-navy-950" />
            </div>
          </MarkerContent>
        </MapMarker>
        {nearbyRegions.map((nearby) => (
          <MapMarker key={nearby.id} longitude={nearby.lng} latitude={nearby.lat} anchor="bottom">
            <MarkerContent>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onSelectRegion(nearby);
                }}
                className="group flex max-w-[150px] items-center gap-1.5 rounded-full border border-white/20 bg-navy-950/90 px-2.5 py-1.5 text-[11px] font-semibold text-slate-100 shadow-lg backdrop-blur-md transition-colors hover:border-gold-400/70 hover:text-gold-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-400"
                title={'Open ' + nearby.city}
              >
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-slate-300 group-hover:bg-gold-400" />
                <span className="truncate">{nearby.city}</span>
              </button>
            </MarkerContent>
          </MapMarker>
        ))}
        <MapControls position="bottom-right" showZoom showCompass className="chronos-mapcn-controls" />
      </MapcnMap>

      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 p-3 pt-[max(12px,env(safe-area-inset-top))] sm:p-5">
        <div className="pointer-events-auto flex max-w-3xl items-center justify-between gap-3 rounded-2xl border border-white/10 bg-navy-950/90 p-2.5 shadow-2xl backdrop-blur-xl sm:p-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-200 transition-colors hover:bg-white/10 hover:text-gold-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-400"
              aria-label="Return to world map"
              title="Return to world map"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <div className="truncate text-sm font-bold tracking-wide text-white sm:text-base">{region.city}</div>
              <div className="truncate text-[10px] font-medium text-slate-400 sm:text-xs">{region.country}</div>
            </div>
            <div className="hidden h-8 w-px bg-white/10 sm:block" />
            <div className="hidden items-center gap-1.5 text-xs font-semibold tabular-nums text-gold-300 sm:flex">
              <Clock3 className="h-3.5 w-3.5" />
              {localTime}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1 rounded-xl border border-white/10 bg-black/20 p-1">
            <button
              type="button"
              onClick={() => setBaseLayer('streets')}
              aria-pressed={baseLayer === 'streets'}
              title="Mapcn street map"
              className={baseLayer === 'streets'
                ? 'flex h-8 items-center gap-1.5 rounded-lg bg-gold-500/20 px-2 text-[10px] font-bold text-gold-300 sm:px-2.5'
                : 'flex h-8 items-center gap-1.5 rounded-lg px-2 text-[10px] font-bold text-slate-400 transition-colors hover:text-slate-100 sm:px-2.5'}
            >
              <Layers className="h-3.5 w-3.5" />
              <span className="hidden xs:inline">Streets</span>
            </button>
            <button
              type="button"
              onClick={() => setBaseLayer('satellite')}
              aria-pressed={baseLayer === 'satellite'}
              title="Satellite imagery"
              className={baseLayer === 'satellite'
                ? 'flex h-8 items-center gap-1.5 rounded-lg bg-gold-500/20 px-2 text-[10px] font-bold text-gold-300 sm:px-2.5'
                : 'flex h-8 items-center gap-1.5 rounded-lg px-2 text-[10px] font-bold text-slate-400 transition-colors hover:text-slate-100 sm:px-2.5'}
            >
              <Satellite className="h-3.5 w-3.5" />
              <span className="hidden xs:inline">Satellite</span>
            </button>
          </div>
        </div>
      </div>
      <div className="pointer-events-none absolute bottom-4 left-3 z-10 rounded-full border border-white/10 bg-navy-950/75 px-3 py-1.5 text-[10px] font-medium text-slate-400 backdrop-blur-md sm:bottom-5 sm:left-5">
        City detail · Mapcn
      </div>
    </div>
  );
};
