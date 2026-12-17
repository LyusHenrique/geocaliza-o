"use client";

import {
  MapContainer,
  TileLayer,
  Marker,
  Polyline,
  Circle,
  ZoomControl,
  useMap,
  useMapEvents,
} from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useState } from "react";

type MapStyleKey = "clean" | "dark" | "satellite";

const TILE_LAYERS: Record<
  MapStyleKey,
  { label: string; url: string; attribution: string; detectRetina: boolean }
> = {
  clean: {
    label: "Clean",
    url: "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png",
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
    detectRetina: true,
  },
  dark: {
    label: "Escuro",
    url: "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png",
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
    detectRetina: true,
  },
  satellite: {
    label: "Satélite",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    attribution: "Tiles &copy; Esri",
    detectRetina: false,
  },
};

const heartIcon = L.divIcon({
  className: "heart-marker-wrap",
  html: '<div class="heart-marker"><span>♥</span></div>',
  iconSize: [42, 52],
  iconAnchor: [21, 42],
});

function MapController({
  latitude,
  longitude,
  autoCenter,
  onManualMove,
}: {
  latitude: number;
  longitude: number;
  autoCenter: boolean;
  onManualMove: () => void;
}) {
  const map = useMap();

  useMapEvents({
    dragstart: () => {
      onManualMove();
    },
  });

  useEffect(() => {
    if (autoCenter) {
      map.setView([latitude, longitude], Math.max(map.getZoom(), 16), { animate: true });
    }
  }, [latitude, longitude, autoCenter, map]);

  return null;
}

export default function LocationMap({
  latitude,
  longitude,
  accuracy,
  trail,
  autoCenter,
  onManualMove,
}: {
  latitude: number;
  longitude: number;
  accuracy: number | null;
  trail: [number, number][];
  autoCenter: boolean;
  onManualMove: () => void;
}) {
  const [mapStyle, setMapStyle] = useState<MapStyleKey>("clean");
  const layer = TILE_LAYERS[mapStyle];
  const accentColor = mapStyle === "dark" ? "#ff7299" : "#e11d6b";

  const clampedRadius =
    accuracy && Number.isFinite(accuracy)
      ? Math.min(Math.max(accuracy, 10), 500)
      : null;

  return (
    <div className="mapInner">
      <div className="mapStyleBar" role="group" aria-label="Estilo do mapa">
        {(Object.keys(TILE_LAYERS) as MapStyleKey[]).map((key) => (
          <button
            key={key}
            type="button"
            className={`mapStyleBtn ${mapStyle === key ? "active" : ""}`}
            onClick={() => setMapStyle(key)}
          >
            {TILE_LAYERS[key].label}
          </button>
        ))}
      </div>

      <MapContainer
        center={[latitude, longitude]}
        zoom={16}
        zoomControl={false}
        scrollWheelZoom
        className="realMap"
      >
        <TileLayer
          key={mapStyle}
          attribution={layer.attribution}
          url={layer.url}
          detectRetina={layer.detectRetina}
        />
        <ZoomControl position="bottomright" />
        {trail.length > 1 && (
          <Polyline
            positions={trail}
            pathOptions={{
              color: accentColor,
              weight: 4,
              opacity: 0.85,
            }}
          />
        )}
        {clampedRadius !== null && (
          <Circle
            center={[latitude, longitude]}
            radius={clampedRadius}
            pathOptions={{
              color: accentColor,
              weight: 1.5,
              opacity: 0.5,
              fillColor: accentColor,
              fillOpacity: 0.14,
            }}
          />
        )}
        <Marker position={[latitude, longitude]} icon={heartIcon} />
        <MapController
          latitude={latitude}
          longitude={longitude}
          autoCenter={autoCenter}
          onManualMove={onManualMove}
        />
      </MapContainer>
    </div>
  );
}
