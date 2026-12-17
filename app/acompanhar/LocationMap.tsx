"use client";

import { MapContainer, TileLayer, Marker, Polyline, Circle, useMap, useMapEvents } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect } from "react";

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
  const clampedRadius =
    accuracy && Number.isFinite(accuracy)
      ? Math.min(Math.max(accuracy, 10), 500)
      : null;

  return (
    <MapContainer center={[latitude, longitude]} zoom={16} scrollWheelZoom className="realMap">
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      {trail.length > 1 && (
        <Polyline
          positions={trail}
          pathOptions={{
            color: "#ff7299",
            weight: 4,
            opacity: 0.78,
          }}
        />
      )}
      {clampedRadius !== null && (
        <Circle
          center={[latitude, longitude]}
          radius={clampedRadius}
          pathOptions={{
            color: "#ff7299",
            weight: 1,
            opacity: 0.45,
            fillColor: "#ff7299",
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
  );
}
