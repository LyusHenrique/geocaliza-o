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
  {
    label: string;
    url: string;
    attribution: string;
    className: string;
    maxNativeZoom: number;
    maxZoom: number;
  }
> = {
  clean: {
    label: "Mapa",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
    attribution: "Tiles &copy; Esri",
    className: "cleanTiles",
    maxNativeZoom: 18,
    maxZoom: 19,
  },
  dark: {
    label: "Escuro",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
    attribution: "Tiles &copy; Esri",
    className: "darkTiles",
    maxNativeZoom: 18,
    maxZoom: 19,
  },
  satellite: {
    label: "Satélite",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    attribution: "Tiles &copy; Esri",
    className: "",
    maxNativeZoom: 18,
    maxZoom: 19,
  },
};

const heartIcon = L.divIcon({
  className: "heart-marker-wrap",
  html: '<div class="heart-marker"><svg width="28" height="28" viewBox="0 0 24 24" fill="#e5486d" stroke="#ffffff" stroke-width="1.6" stroke-linejoin="round"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg></div>',
  iconSize: [36, 36],
  iconAnchor: [18, 22],
});

const destIcon = L.divIcon({
  className: "dest-marker-wrap",
  html: '<div class="dest-marker"><svg width="26" height="26" viewBox="0 0 24 24" fill="#141417" stroke="#ffffff" stroke-width="2"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3" fill="#ffffff"/></svg></div>',
  iconSize: [28, 30],
  iconAnchor: [14, 28],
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
  destination,
  autoCenter,
  onManualMove,
}: {
  latitude: number;
  longitude: number;
  accuracy: number | null;
  trail: [number, number][];
  destination?: {
    name: string;
    lat: number;
    lon: number;
    route: [number, number][];
  } | null;
  autoCenter: boolean;
  onManualMove: () => void;
}) {
  const [mapStyle, setMapStyle] = useState<MapStyleKey>("clean");
  const layer = TILE_LAYERS[mapStyle];
  const accentColor = "#e5486d";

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
        maxZoom={19}
        zoomControl={false}
        scrollWheelZoom
        className="realMap"
      >
        <TileLayer
          key={mapStyle}
          attribution={layer.attribution}
          url={layer.url}
          className={layer.className}
          maxNativeZoom={layer.maxNativeZoom}
          maxZoom={layer.maxZoom}
        />
        {mapStyle === "satellite" && (
          <TileLayer
            url="https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}"
            maxNativeZoom={18}
            maxZoom={19}
            opacity={0.85}
          />
        )}
        <ZoomControl position="bottomright" />
        {destination && destination.route.length > 1 && (
          <Polyline
            positions={destination.route}
            pathOptions={{
              color: "#3b82f6",
              weight: 4.5,
              opacity: 0.72,
              dashArray: "6 8",
            }}
          />
        )}
        {trail.length > 1 && (
          <Polyline
            positions={trail}
            pathOptions={{
              color: accentColor,
              weight: 3.5,
              opacity: 0.9,
            }}
          />
        )}
        {clampedRadius !== null && (
          <Circle
            center={[latitude, longitude]}
            radius={clampedRadius}
            pathOptions={{
              color: accentColor,
              weight: 1,
              opacity: 0.45,
              fillColor: accentColor,
              fillOpacity: 0.12,
            }}
          />
        )}
        {destination && (
          <Marker position={[destination.lat, destination.lon]} icon={destIcon} />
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
