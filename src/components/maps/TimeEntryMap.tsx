import { useEffect, useMemo, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useLanguage } from '../../contexts/LanguageContext';
import { TimeEntryRecord, TimeEntryType, WorkplaceRecord } from '../../types/domain';
import {
  formatCoordinatesPT,
  formatDateTimePT,
  formatGpsStatusLabel,
  formatTimeEntryLabel,
} from '../../utils/formatters';

interface TimeEntryMapProps {
  entries: TimeEntryRecord[];
  selectedEntryId: string | null;
  workplaces: WorkplaceRecord[];
  showAllFiltered: boolean;
  onSelectEntry?: (entryId: string) => void;
}

const PIN_COLOR_BY_TYPE: Record<TimeEntryType, string> = {
  ENTRADA: '#059669',
  PAUSA_INICIO: '#ea580c',
  PAUSA_FIM: '#2563eb',
  TRANSFERENCIA_OBRA: '#0284c7',
  SAIDA: '#e11d48',
};

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function createPinIcon(type: TimeEntryType, isSelected: boolean): L.DivIcon {
  const color = PIN_COLOR_BY_TYPE[type];
  const size = isSelected ? 34 : 26;
  const ring = isSelected
    ? '<circle cx="17" cy="17" r="15" fill="none" stroke="#0f172a" stroke-width="2.5" />'
    : '';
  const cx = isSelected ? 17 : 13;
  const r = isSelected ? 10 : 8;

  return L.divIcon({
    className: 'ponto-digital-map-pin',
    html: `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" style="display:block;filter:drop-shadow(0 3px 6px rgba(15,23,42,0.35));">${ring}<circle cx="${cx}" cy="${cx}" r="${r}" fill="${color}" stroke="#ffffff" stroke-width="2.5" /></svg>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -size / 2],
  });
}

export function TimeEntryMap({
  entries,
  selectedEntryId,
  workplaces,
  showAllFiltered,
  onSelectEntry,
}: TimeEntryMapProps) {
  const { language, tx } = useLanguage();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  const mappableEntries = useMemo(
    () => entries.filter((e) => typeof e.latitude === 'number' && typeof e.longitude === 'number'),
    [entries]
  );

  const selectedEntry = useMemo(
    () => mappableEntries.find((e) => e.id === selectedEntryId) ?? mappableEntries[0] ?? null,
    [mappableEntries, selectedEntryId]
  );

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [38.7223, -9.1393], // Lisboa
      zoom: 12,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    const resizeTimer = window.setTimeout(() => {
      map.invalidateSize();
    }, 150);

    const observer =
      typeof ResizeObserver !== 'undefined' && containerRef.current
        ? new ResizeObserver(() => {
            map.invalidateSize();
          })
        : null;
    if (observer && containerRef.current) {
      observer.observe(containerRef.current);
    }

    return () => {
      window.clearTimeout(resizeTimer);
      observer?.disconnect();
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    const boundsPoints: L.LatLngExpression[] = [];

    // Desenhar perímetros dos locais de trabalho configurados
    for (const wp of workplaces) {
      if (!wp.active || typeof wp.latitude !== 'number' || typeof wp.longitude !== 'number') {
        continue;
      }
      const center: L.LatLngExpression = [wp.latitude, wp.longitude];
      const circle = L.circle(center, {
        radius: wp.radiusMeters,
        color: '#0f172a',
        weight: 1.5,
        dashArray: '5 5',
        fillColor: '#64748b',
        fillOpacity: 0.08,
      });
      circle.bindPopup(
        `<div style="font-family:sans-serif;font-size:12px;">
          <strong>${escapeHtml(wp.name)}</strong><br/>
          ${escapeHtml(tx('Perímetro autorizado:', 'Authorized perimeter:'))} ${wp.radiusMeters} m${
            wp.address || wp.city
              ? `<br/>${escapeHtml([wp.address, wp.city].filter(Boolean).join(' · '))}`
              : ''
          }
        </div>`
      );
      circle.addTo(group);
    }

    const entriesToPlot = showAllFiltered ? mappableEntries : selectedEntry ? [selectedEntry] : [];

    let selectedMarker: L.Marker | null = null;

    for (const entry of entriesToPlot) {
      const lat = entry.latitude as number;
      const lng = entry.longitude as number;
      const isSelected = selectedEntry?.id === entry.id;
      const pos: L.LatLngExpression = [lat, lng];
      boundsPoints.push(pos);

      if (typeof entry.accuracyMeters === 'number' && entry.accuracyMeters > 0) {
        L.circle(pos, {
          radius: entry.accuracyMeters,
          color: isSelected ? '#4f46e5' : '#94a3b8',
          weight: isSelected ? 2 : 1,
          dashArray: '4 4',
          fillColor: '#4f46e5',
          fillOpacity: isSelected ? 0.12 : 0.05,
        }).addTo(group);
      }

      const marker = L.marker(pos, {
        icon: createPinIcon(entry.type, isSelected),
        zIndexOffset: isSelected ? 1000 : 100,
      });

      const accuracyLabel =
        typeof entry.accuracyMeters === 'number' ? `±${entry.accuracyMeters} m` : '—';
      const gpsLabel = formatGpsStatusLabel(
        entry.gpsStatus,
        entry.workplaceName,
        entry.distanceMeters,
        language
      );

      marker.bindPopup(
        `<div style="font-family:sans-serif;font-size:12px;line-height:1.45;min-width:190px;">
          <div style="font-weight:700;color:#0f172a;">${escapeHtml(entry.employeeName)}</div>
          <div style="font-weight:600;color:${PIN_COLOR_BY_TYPE[entry.type]};">${escapeHtml(formatTimeEntryLabel(entry.type, language))}</div>
          <div style="margin-top:4px;color:#334155;">${escapeHtml(formatDateTimePT(entry.recordedAtIso, language))}</div>
          <div style="font-family:monospace;font-size:11px;color:#475569;">${escapeHtml(formatCoordinatesPT(lat, lng))} (${escapeHtml(accuracyLabel)})</div>
          <div style="margin-top:2px;font-size:11px;color:#475569;">${escapeHtml(gpsLabel)}</div>
        </div>`
      );

      marker.on('click', () => {
        onSelectEntry?.(entry.id);
      });

      marker.addTo(group);
      if (isSelected) {
        selectedMarker = marker;
      }
    }

    if (selectedEntry && !showAllFiltered) {
      map.setView([selectedEntry.latitude as number, selectedEntry.longitude as number], 17, {
        animate: true,
      });
      selectedMarker?.openPopup();
    } else if (boundsPoints.length === 1) {
      map.setView(boundsPoints[0], 17, { animate: true });
      selectedMarker?.openPopup();
    } else if (boundsPoints.length > 1) {
      map.fitBounds(L.latLngBounds(boundsPoints), { padding: [44, 44], maxZoom: 17 });
      selectedMarker?.openPopup();
    } else {
      const firstWp = workplaces.find(
        (w) => w.active && typeof w.latitude === 'number' && typeof w.longitude === 'number'
      );
      if (
        firstWp &&
        typeof firstWp.latitude === 'number' &&
        typeof firstWp.longitude === 'number'
      ) {
        map.setView([firstWp.latitude, firstWp.longitude], 15);
      }
    }
  }, [language, mappableEntries, onSelectEntry, selectedEntry, showAllFiltered, tx, workplaces]);

  return (
    <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
      <div ref={containerRef} className="h-[360px] w-full z-0" />
      {mappableEntries.length === 0 && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-slate-900/15 p-4 text-center backdrop-blur-[1px]">
          <div className="rounded-xl border border-slate-200 bg-white/95 px-4 py-3 text-xs font-medium text-slate-700 shadow-sm">
            {tx(
              'Sem marcações com coordenadas GPS para apresentar nos filtros selecionados.',
              'No punches with GPS coordinates found for the selected filters.'
            )}
          </div>
        </div>
      )}
    </div>
  );
}
