import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import type { AffectedZone, Incident, ReliefCenter, Resource } from '../../types/domain';
import { getCategoryColor, getPriorityMeta } from '../../utils/format';

interface IncidentMapViewProps {
  incidents?: Incident[];
  reliefCenters?: ReliefCenter[];
  resources?: Resource[];
  affectedZones?: AffectedZone[];
  showIncidents?: boolean;
  showCenters?: boolean;
  showResources?: boolean;
  showZones?: boolean;
  selectedIncidentId?: string | null;
  onSelectIncident?: (incident: Incident) => void;
  onSelectResource?: (resource: Resource) => void;
  onSelectCenter?: (center: ReliefCenter) => void;
  pickMode?: boolean;
  pickedCoords?: { lat: number; lng: number } | null;
  onPickCoords?: (lat: number, lng: number) => void;
  heightClass?: string;
}

const DEFAULT_CENTER: [number, number] = [17.4065, 78.498];

function makeMarkerIcon(color: string, shape: 'pin' | 'square' | 'diamond', label?: string): L.DivIcon {
  if (shape === 'square') {
    return L.divIcon({
      className: 'reliefnet-marker',
      html: `<div style="width:22px;height:22px;border-radius:4px;background:${color};border:2px solid #fff;box-shadow:0 2px 6px rgba(16,27,45,0.35);display:flex;align-items:center;justify-content:center;color:#fff;font-size:11px;font-weight:700;font-family:Public Sans,sans-serif;">${label || 'R'}</div>`,
      iconSize: [22, 22],
      iconAnchor: [11, 11],
    });
  }
  if (shape === 'diamond') {
    return L.divIcon({
      className: 'reliefnet-marker',
      html: `<div style="width:18px;height:18px;border-radius:3px;transform:rotate(45deg);background:${color};border:2px solid #fff;box-shadow:0 2px 6px rgba(16,27,45,0.35);"></div>`,
      iconSize: [18, 18],
      iconAnchor: [9, 9],
    });
  }
  return L.divIcon({
    className: 'reliefnet-marker',
    html: `<div style="width:24px;height:24px;border-radius:9999px;background:${color};border:2.5px solid #fff;box-shadow:0 2px 8px rgba(16,27,45,0.4);display:flex;align-items:center;justify-content:center;color:#fff;font-size:10px;font-weight:700;font-family:IBM Plex Mono,monospace;">${label || '!'}</div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  });
}

export function IncidentMapView({
  incidents = [],
  reliefCenters = [],
  resources = [],
  affectedZones = [],
  showIncidents = true,
  showCenters = true,
  showResources = true,
  showZones = true,
  selectedIncidentId = null,
  onSelectIncident,
  onSelectResource,
  onSelectCenter,
  pickMode = false,
  pickedCoords = null,
  onPickCoords,
  heightClass = 'h-[560px]',
}: IncidentMapViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const pickMarkerRef = useRef<L.Marker | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: DEFAULT_CENTER,
      zoom: 12,
      zoomControl: true,
      scrollWheelZoom: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors · Demonstration Locations',
      maxZoom: 18,
    }).addTo(map);

    layerGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const resizeTimer = window.setTimeout(() => {
      map.invalidateSize();
    }, 180);

    return () => {
      window.clearTimeout(resizeTimer);
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  // Handle pick mode clicks
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const handleClick = (e: L.LeafletMouseEvent) => {
      if (pickMode && onPickCoords) {
        onPickCoords(Number(e.latlng.lat.toFixed(5)), Number(e.latlng.lng.toFixed(5)));
      }
    };

    map.on('click', handleClick);
    return () => {
      map.off('click', handleClick);
    };
  }, [pickMode, onPickCoords]);

  // Picked coordinate marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (pickMarkerRef.current) {
      pickMarkerRef.current.remove();
      pickMarkerRef.current = null;
    }
    if (pickedCoords) {
      pickMarkerRef.current = L.marker([pickedCoords.lat, pickedCoords.lng], {
        icon: makeMarkerIcon('#EF4444', 'pin', '×'),
      }).addTo(map);
    }
  }, [pickedCoords]);

  // Render map layers
  useEffect(() => {
    const group = layerGroupRef.current;
    const map = mapRef.current;
    if (!group || !map) return;

    group.clearLayers();

    if (showZones) {
      affectedZones.forEach((zone) => {
        const stroke =
          zone.severity === 'High' ? '#EF4444' : zone.severity === 'Moderate' ? '#F59E0B' : '#3B82F6';
        L.circle([zone.centerLat, zone.centerLng], {
          radius: zone.radiusMeters,
          color: stroke,
          weight: 1.5,
          dashArray: zone.severity === 'Watch' ? '6 6' : undefined,
          fillColor: stroke,
          fillOpacity: zone.severity === 'High' ? 0.14 : 0.09,
        })
          .bindTooltip(`${zone.name} · ${zone.severity} advisory`, { sticky: true })
          .addTo(group);
      });
    }

    if (showCenters) {
      reliefCenters.forEach((center) => {
        const label =
          center.type === 'Emergency Hospital' ? 'H' : center.type === 'Command Post' ? 'C' : center.type === 'Supply Depot' ? 'S' : 'R';
        const marker = L.marker([center.latitude, center.longitude], {
          icon: makeMarkerIcon('#101B2D', 'square', label),
        }).addTo(group);
        marker.bindTooltip(`${center.name} (${center.type})`);
        marker.on('click', () => onSelectCenter?.(center));
      });
    }

    if (showResources) {
      resources.forEach((res) => {
        const color =
          res.availabilityStatus === 'Available'
            ? '#22C55E'
            : res.availabilityStatus === 'Limited'
              ? '#F59E0B'
              : '#3B82F6';
        const marker = L.marker([res.latitude, res.longitude], {
          icon: makeMarkerIcon(color, 'diamond'),
        }).addTo(group);
        marker.bindTooltip(`${res.name} · ${res.quantity} ${res.unit}`);
        marker.on('click', () => onSelectResource?.(res));
      });
    }

    if (showIncidents) {
      incidents.forEach((inc) => {
        if (inc.latitude === null || inc.longitude === null) return;
        const prioMeta = getPriorityMeta(inc.priorityRecommendation);
        const color = inc.status === 'Resolved' ? '#22C55E' : getCategoryColor(inc.category);
        const shortTag = inc.priorityRecommendation.slice(0, 1);
        const marker = L.marker([inc.latitude, inc.longitude], {
          icon: makeMarkerIcon(color, 'pin', shortTag),
        }).addTo(group);
        marker.bindTooltip(`${inc.id} · ${inc.category} (${prioMeta.label})`);
        marker.on('click', () => onSelectIncident?.(inc));

        if (selectedIncidentId && inc.id === selectedIncidentId) {
          map.setView([inc.latitude, inc.longitude], Math.max(map.getZoom(), 13), { animate: true });
        }
      });
    }
  }, [
    incidents,
    reliefCenters,
    resources,
    affectedZones,
    showIncidents,
    showCenters,
    showResources,
    showZones,
    selectedIncidentId,
    onSelectIncident,
    onSelectResource,
    onSelectCenter,
  ]);

  return (
    <div
      ref={containerRef}
      className={`w-full ${heightClass} rounded-md border border-slate-200 overflow-hidden z-0 ${pickMode ? 'cursor-crosshair' : ''}`}
      aria-label="Interactive OpenStreetMap disaster coordination map"
    />
  );
}
