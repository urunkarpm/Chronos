import React, { useEffect, useState, memo, lazy, Suspense } from 'react';
import { motion } from 'framer-motion';
import { Satellite, Layers } from 'lucide-react';
import { TimeRegion, MapProjection, MapTileTheme } from '../types';
import { playUISound } from '../utils/timeUtils';
import { MapLibreFlatMap } from './MapLibreFlatMap';
import { CityDetailMap } from './CityDetailMap';

const LazyGlobe = lazy(() => import('./Globe').then((module) => ({ default: module.Globe })));

interface MapProps {
  visibleRegions: TimeRegion[];
  pinnedRegionId: string | null;
  userRegionId?: string | null;
  userCountryCode?: string | null;
  onSelectRegion: (region: TimeRegion) => void;
  onResetMap: () => void;
  is24Hour: boolean;
  currentTime: Date;
  resetTrigger?: number;
  mapProjection?: MapProjection;
  mapTheme?: MapTileTheme;
  onToggleMapTheme?: (theme: MapTileTheme) => void;
  soundEnabled?: boolean;
  showSatellites?: boolean;
  onToggleSatellites?: (val: boolean) => void;
  isExploreMode?: boolean;
}

export const MapComponent: React.FC<MapProps> = ({
  visibleRegions,
  pinnedRegionId,
  userRegionId,
  userCountryCode,
  onSelectRegion,
  onResetMap,
  is24Hour,
  currentTime,
  resetTrigger,
  mapProjection = 'flat',
  mapTheme = 'satellite',
  onToggleMapTheme,
  soundEnabled = true,
  showSatellites,
  onToggleSatellites,
  isExploreMode = false,
}) => {
  const [hasLoadedGlobe, setHasLoadedGlobe] = useState(mapProjection === 'globe');

  useEffect(() => {
    if (mapProjection === 'globe' && !hasLoadedGlobe) setHasLoadedGlobe(true);
  }, [mapProjection, hasLoadedGlobe]);

  const selectedRegion = pinnedRegionId
    ? visibleRegions.find((region) => region.id === pinnedRegionId) || null
    : null;

  return (
    <div className="relative w-full h-full overflow-hidden bg-navy-950 select-none">
      <div
        className="absolute inset-0 w-full h-full z-0 transition-opacity duration-[300ms]"
        style={{ opacity: mapProjection === 'flat' ? 1 : 0, pointerEvents: mapProjection === 'flat' ? 'auto' : 'none' }}
      >
        <MapLibreFlatMap
          visibleRegions={visibleRegions}
          pinnedRegionId={pinnedRegionId}
          userRegionId={userRegionId}
          userCountryCode={userCountryCode}
          onSelectRegion={onSelectRegion}
          onResetMap={onResetMap}
          is24Hour={is24Hour}
          currentTime={currentTime}
          resetTrigger={resetTrigger}
          mapTheme={mapTheme}
        />
        <div className="absolute inset-0 pointer-events-none bg-radial-gradient from-transparent via-transparent to-navy-950/50" />
        {!isExploreMode && onToggleMapTheme && (
          <div className="absolute top-[calc(76px+env(safe-area-inset-top))] sm:top-[84px] left-2.5 sm:left-6 z-20 pointer-events-auto animate-in fade-in duration-300">
            <div className="flex items-center p-0.5 sm:p-1 bg-navy-950/85 backdrop-blur-md border border-slate-700/60 rounded-xl shadow-xl">
              <button
                type="button"
                onClick={() => { if (soundEnabled) playUISound('click'); onToggleMapTheme('satellite'); }}
                className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-lg transition-all duration-200 ${mapTheme === 'satellite' ? 'bg-gold-500/25 text-gold-300 border border-gold-500/60 shadow-sm' : 'text-slate-400 hover:text-slate-200'}`}
                title="Satellite Imagery View"
              >
                <Satellite className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden xs:inline">Satellite</span>
              </button>
              <button
                type="button"
                onClick={() => { if (soundEnabled) playUISound('click'); onToggleMapTheme('dark'); }}
                className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-lg transition-all duration-200 ${mapTheme === 'dark' ? 'bg-gold-500/25 text-gold-300 border border-gold-500/60 shadow-sm' : 'text-slate-400 hover:text-slate-200'}`}
                title="Midnight Tactical Vector View"
              >
                <Layers className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden xs:inline">Midnight</span>
              </button>
            </div>
          </div>
        )}
      </div>

      <motion.div
        className="absolute inset-0 w-full h-full z-10"
        initial={false}
        animate={{
          opacity: mapProjection === 'globe' ? 1 : 0,
          scale: mapProjection === 'globe' ? 1 : 0.96,
          pointerEvents: mapProjection === 'globe' ? 'auto' : 'none',
        }}
        transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
      >
        {hasLoadedGlobe && (
          <Suspense fallback={null}>
            <LazyGlobe
              visibleRegions={visibleRegions}
              pinnedRegionId={pinnedRegionId}
              userRegionId={userRegionId}
              onSelectRegion={onSelectRegion}
              onResetMap={onResetMap}
              is24Hour={is24Hour}
              currentTime={currentTime}
              showSatellites={showSatellites}
              onToggleSatellites={onToggleSatellites}
              isExploreMode={isExploreMode}
              isActive={mapProjection === 'globe'}
            />
          </Suspense>
        )}
      </motion.div>

      {mapProjection === 'flat' && selectedRegion && (
        <motion.div
          className="absolute inset-0 z-30 h-full w-full"
          initial={{ opacity: 0, scale: 1.025 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.7, delay: 0.22, ease: [0.16, 1, 0.3, 1] }}
          aria-label={`Detailed map of ${selectedRegion.city}`}
        >
          <CityDetailMap
            key={selectedRegion.id}
            region={selectedRegion}
            visibleRegions={visibleRegions}
            currentTime={currentTime}
            is24Hour={is24Hour}
            mapTheme={mapTheme}
            onClose={onResetMap}
            onSelectRegion={onSelectRegion}
            onToggleMapTheme={onToggleMapTheme}
          />
        </motion.div>
      )}
    </div>
  );
};

export const Map = memo(MapComponent);
