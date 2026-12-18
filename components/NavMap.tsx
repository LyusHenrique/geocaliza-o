"use client";

import {
  MapContainer,
  TileLayer,
  Marker,
  Polyline,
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

const destIcon = L.divIcon({
  className: "dest-marker-wrap",
  html: '<div class="dest-marker"><svg width="28" height="28" viewBox="0 0 24 24" fill="#e5486d" stroke="#ffffff" stroke-width="2"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3" fill="#ffffff"/></svg></div>',
  iconSize: [28, 30],
  iconAnchor: [14, 28],
});

function buildDriverIcon(heading: number | null) {
  const rot = heading != null && Number.isFinite(heading) ? Math.round(heading) : null;
  const html =
    rot !== null
      ? `<div class="driver-marker" style="transform: rotate(${rot}deg)"><svg width="28" height="28" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#2563eb" stroke="#ffffff" stroke-width="2.5"/><path d="M12 5.5l4.2 10.5-4.2-2.3L7.8 16z" fill="#ffffff"/></svg></div>`
      : `<div class="driver-marker"><div class="driver-dot"></div></div>`;
  return L.divIcon({
    className: "driver-marker-wrap",
    html,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

function NavMapController({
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
      map.setView([latitude, longitude], Math.max(map.getZoom(), 17), { animate: true });
    }
  }, [latitude, longitude, autoCenter, map]);

  return null;
}

export default function NavMap({
  latitude,
  longitude,
  heading,
  destLat,
  destLon,
  polyline,
}: {
  latitude: number;
  longitude: number;
  heading: number | null;
  destLat: number;
  destLon: number;
  polyline: [number, number][];
}) {
  const [mapStyle, setMapStyle] = useState<MapStyleKey>("clean");
  const [autoCenter, setAutoCenter] = useState(true);
  const layer = TILE_LAYERS[mapStyle];
  const driverIcon = buildDriverIcon(heading);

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

      {!autoCenter && (
        <button
          type="button"
          className="mapRecenterFloat"
          onClick={() => setAutoCenter(true)}
        >
          Centralizar
        </button>
      )}

      <MapContainer
        center={[latitude, longitude]}
        zoom={17}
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
        {polyline.length > 1 && (
          <>
            <Polyline
              positions={polyline}
              pathOptions={{ color: "#1d4ed8", weight: 8, opacity: 0.35 }}
            />
            <Polyline
              positions={polyline}
              pathOptions={{ color: "#3b82f6", weight: 5, opacity: 0.95 }}
            />
          </>
        )}
        <Marker position={[destLat, destLon]} icon={destIcon} />
        <Marker position={[latitude, longitude]} icon={driverIcon} />
        <NavMapController
          latitude={latitude}
          longitude={longitude}
          autoCenter={autoCenter}
          onManualMove={() => setAutoCenter(false)}
        />
      </MapContainer>
    </div>
  );
}
