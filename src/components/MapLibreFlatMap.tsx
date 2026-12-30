import React, { useEffect, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { Map as MapLibreMap, Marker } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { TimeRegion, MapTileTheme } from '../types';
import { formatTimeInZone, calculateTerminatorLine, escapeHtml } from '../utils/timeUtils';

interface MapLibreFlatMapProps {
  visibleRegions: TimeRegion[];
  pinnedRegionId: string | null;
  userRegionId?: string | null;
  userCountryCode?: string | null;
  onSelectRegion: (region: TimeRegion) => void;
  onResetMap: () => void;
  is24Hour: boolean;
  currentTime: Date;
  resetTrigger?: number;
  mapTheme: MapTileTheme;
}

const DEFAULT_CENTER: [number, number] = [0, 20];
const DEFAULT_ZOOM = 1.65;

export const themeStyle = (theme: MapTileTheme): maplibregl.StyleSpecification => {
  const satellite = theme === 'satellite';
  const baseTiles = satellite
    ? 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
    : 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}';
  const labelTiles = satellite
    ? 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}'
    : 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}';

  return {
    version: 8,
    sources: {
      chronosBase: {
        type: 'raster',
        tiles: [baseTiles],
        tileSize: 256,
        attribution: satellite
          ? '&copy; Esri, Maxar, Earthstar Geographics'
          : '&copy; Esri, HERE, Garmin, FAO, NOAA, USGS',
      },
      chronosLabels: {
        type: 'raster',
        tiles: [labelTiles],
        tileSize: 256,
        attribution: satellite ? '&copy; Esri Boundaries & Places' : '&copy; Esri Dark Canvas Reference',
      },
    },
    layers: [
      { id: 'chronos-base', type: 'raster', source: 'chronosBase', paint: { 'raster-fade-duration': 120 } },
      { id: 'chronos-labels', type: 'raster', source: 'chronosLabels', paint: { 'raster-opacity': 0.92, 'raster-fade-duration': 120 } },
    ],
  };
};

type MarkerEntry = { marker: Marker; element: HTMLDivElement; html: string };

export const MapLibreFlatMap: React.FC<MapLibreFlatMapProps> = ({
  visibleRegions,
  pinnedRegionId,
  userRegionId,
  userCountryCode,
  onSelectRegion,
  onResetMap,
  is24Hour,
  currentTime,
  resetTrigger,
  mapTheme,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markersRef = useRef<Map<string, MarkerEntry>>(new Map());
  const regionsRef = useRef(visibleRegions);
  const onSelectRef = useRef(onSelectRegion);
  const onResetRef = useRef(onResetMap);
  const themeRef = useRef(mapTheme);
  regionsRef.current = visibleRegions;
  onSelectRef.current = onSelectRegion;
  onResetRef.current = onResetMap;

  const targetRegion = pinnedRegionId
    ? visibleRegions.find((region) => region.id === pinnedRegionId) || null
    : (userRegionId ? visibleRegions.find((region) => region.id === userRegionId) : null) ||
      (userCountryCode
        ? visibleRegions.find((region) => region.countryCode.toUpperCase() === userCountryCode.toUpperCase())
        : null) ||
      visibleRegions[0] ||
      null;
  const targetKey = targetRegion
    ? `${targetRegion.id}:${targetRegion.lat}:${targetRegion.lng}:${pinnedRegionId ? 'pinned' : 'home'}`
    : 'world';

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: themeStyle(mapTheme),
      center: DEFAULT_CENTER,
      zoom: DEFAULT_ZOOM,
      minZoom: 1.2,
      maxZoom: 18,
      renderWorldCopies: true,
      attributionControl: false,
      cooperativeGestures: false,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      maxPitch: 0,
      fadeDuration: 120,
      trackResize: true,
    });

    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
    mapRef.current = map;

    const handleBackgroundClick = (event: maplibregl.MapMouseEvent) => {
      const target = event.originalEvent.target as HTMLElement | null;
      if (target?.closest('.chronos-city-marker')) return;
      onResetRef.current();
    };
    map.on('click', handleBackgroundClick);

    // MapLibre owns its render surface. Resize only when the actual map box changes.
    let resizeFrame = 0;
    const resizeObserver = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
          cancelAnimationFrame(resizeFrame);
          resizeFrame = requestAnimationFrame(() => {
            if (mapRef.current === map) map.resize();
          });
        })
      : null;
    if (resizeObserver && containerRef.current) resizeObserver.observe(containerRef.current);

    return () => {
      resizeObserver?.disconnect();
      cancelAnimationFrame(resizeFrame);
      map.off('click', handleBackgroundClick);
      markersRef.current.forEach(({ marker }) => marker.remove());
      markersRef.current.clear();
      map.remove();
      mapRef.current = null;
    };
  // The map instance is intentionally created once; theme changes are handled separately.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || themeRef.current === mapTheme) return;
    themeRef.current = mapTheme;
    map.setStyle(themeStyle(mapTheme));
  }, [mapTheme]);

  // Navigate only when the selected destination changes; ordinary React updates never move the camera.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const navigate = () => {
      if (mapRef.current !== map) return;
      const isMobile = window.matchMedia('(max-width: 767px)').matches;
      if (!targetRegion) {
        map.flyTo({ center: DEFAULT_CENTER, zoom: DEFAULT_ZOOM, duration: 850, essential: true });
        return;
      }
      const pinned = Boolean(pinnedRegionId);
      const zoom = pinned ? (isMobile ? 5.4 : 6.1) : (isMobile ? 2.4 : 3.1);
      const offset: [number, number] = pinned
        ? (isMobile ? [0, -42] : [-170, 0])
        : [0, 0];
      map.flyTo({
        center: [targetRegion.lng, targetRegion.lat],
        zoom,
        offset,
        duration: 850,
        essential: true,
      });
    };

    if (map.isStyleLoaded()) navigate();
    else map.once('load', navigate);
    return () => { map.off('load', navigate); };
  }, [targetKey, pinnedRegionId, resetTrigger]);

  // Keep city markers as lightweight HTML overlays above the WebGL map.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const activeIds = new Set(visibleRegions.map((region) => region.id));

    for (const [id, entry] of markersRef.current) {
      if (!activeIds.has(id)) {
        entry.marker.remove();
        markersRef.current.delete(id);
      }
    }

    visibleRegions.forEach((region) => {
      const pinned = region.id === pinnedRegionId;
      const time = formatTimeInZone(region.timezone, currentTime, is24Hour).hoursMinutes;
      const flag = escapeHtml(region.countryCode.toLowerCase());
      const city = escapeHtml(region.city);
      const country = escapeHtml(region.country);
      const html = `
        <div class="flex flex-col items-center select-none cursor-pointer" data-region-id="${escapeHtml(region.id)}">
          <div class="flex items-center gap-1.5 rounded-full border px-2.5 py-1 shadow-lg whitespace-nowrap backdrop-blur-md ${pinned
            ? 'bg-navy-900/95 text-gold-400 border-gold-400 shadow-[0_0_18px_rgba(251,191,36,0.28)]'
            : 'bg-navy-950/90 text-slate-100 border-white/15'}">
            <img src="https://flagcdn.com/w40/${flag}.png" class="w-4 h-3 rounded-sm object-cover shrink-0" alt="${country}" />
            <span class="font-sans text-[11px] font-semibold tracking-wide">${city}</span>
            <span class="font-sans text-[11px] font-bold text-gold-400 tabular-nums">${escapeHtml(time)}</span>
          </div>
          <div class="w-2 h-2 -mt-1 rotate-45 border-r border-b ${pinned ? 'bg-navy-900 border-gold-400' : 'bg-navy-950 border-white/15'}"></div>
        </div>
      `;

      const existing = markersRef.current.get(region.id);
      if (existing) {
        existing.marker.setLngLat([region.lng, region.lat]);
        if (existing.html !== html) {
          existing.element.innerHTML = html;
          existing.html = html;
        }
        return;
      }

      const markerElement = document.createElement('div');
      markerElement.className = 'chronos-city-marker';
      markerElement.innerHTML = html;
      markerElement.addEventListener('click', (event) => {
        event.stopPropagation();
        const latest = regionsRef.current.find((candidate) => candidate.id === region.id);
        if (latest) onSelectRef.current(latest);
      });
      const marker = new maplibregl.Marker({ element: markerElement, anchor: 'bottom' })
        .setLngLat([region.lng, region.lat])
        .addTo(map);
      markersRef.current.set(region.id, { marker, element: markerElement, html });
    });
  }, [visibleRegions, pinnedRegionId, currentTime, is24Hour]);

  // Update solar day/night overlay in a native WebGL source rather than rebuilding DOM/SVG paths.
  const terminatorStep = Math.floor(currentTime.getTime() / 30000);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const updateOverlay = () => {
      if (mapRef.current !== map || !map.isStyleLoaded()) return;
      const { line, nightPolygon } = calculateTerminatorLine(currentTime);
      const lineCoordinates = line.map(([lat, lng]) => [lng, lat]);
      const polarLat = nightPolygon[nightPolygon.length - 2][0];
      const polygonCoordinates = line
        .filter(([, lng]) => lng >= -180 && lng <= 180)
        .map(([lat, lng]) => [lng, lat]);
      polygonCoordinates.push([180, polarLat], [-180, polarLat]);
      const lineData: GeoJSON.Feature<GeoJSON.LineString> = {
        type: 'Feature',
        properties: {},
        geometry: { type: 'LineString', coordinates: lineCoordinates },
      };
      const fillData: GeoJSON.Feature<GeoJSON.Polygon> = {
        type: 'Feature',
        properties: {},
        geometry: { type: 'Polygon', coordinates: [[...polygonCoordinates, polygonCoordinates[0]]] },
      };

      const lineSource = map.getSource('chronos-terminator-line') as maplibregl.GeoJSONSource | undefined;
      if (lineSource) lineSource.setData(lineData);
      else {
        map.addSource('chronos-terminator-line', { type: 'geojson', data: lineData });
        map.addLayer({
          id: 'chronos-terminator-line',
          type: 'line',
          source: 'chronos-terminator-line',
          paint: { 'line-color': mapTheme === 'satellite' ? '#F3E5AB' : '#FBBF24', 'line-width': 2.2, 'line-opacity': 0.9, 'line-dasharray': [3, 2] },
        });
      }

      const fillSource = map.getSource('chronos-night-fill') as maplibregl.GeoJSONSource | undefined;
      if (fillSource) fillSource.setData(fillData);
      else {
        map.addSource('chronos-night-fill', { type: 'geojson', data: fillData });
        map.addLayer({
          id: 'chronos-night-fill',
          type: 'fill',
          source: 'chronos-night-fill',
          paint: { 'fill-color': mapTheme === 'satellite' ? '#020617' : '#000000', 'fill-opacity': mapTheme === 'satellite' ? 0.48 : 0.38 },
        }, 'chronos-labels');
      }
    };

    if (map.isStyleLoaded()) updateOverlay();
    else map.once('style.load', updateOverlay);
    return () => { map.off('style.load', updateOverlay); };
  }, [terminatorStep, mapTheme]);

  return (
    <div
      ref={containerRef}
      className="chronos-maplibre w-full h-full"
      style={{ touchAction: 'none', overscrollBehavior: 'contain', background: '#05070e' }}
      aria-label="Interactive world map"
    />
  );
};

