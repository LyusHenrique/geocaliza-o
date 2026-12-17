 "use client";

import { MapContainer, TileLayer, Marker, useMap } from "react-leaflet";
import L from "leaflet";
import { useEffect } from "react";

const heartIcon = L.divIcon({
  className: "heart-marker-wrap",
  html: '<div class="heart-marker"><span>♥</span></div>',
  iconSize: [42, 52],
  iconAnchor: [21, 42]
});

function Recenter({ latitude, longitude }: { latitude: number; longitude: number }) {
  const map = useMap();
  useEffect(() => {
    map.setView([latitude, longitude], Math.max(map.getZoom(), 16), { animate: true });
  }, [latitude, longitude, map]);
  return null;
}

export default function LocationMap({ latitude, longitude }: { latitude: number; longitude: number }) {
  return (
    <MapContainer center={[latitude, longitude]} zoom={16} scrollWheelZoom className="realMap">
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <Marker position={[latitude, longitude]} icon={heartIcon} />
      <Recenter latitude={latitude} longitude={longitude} />
    </MapContainer>
  );
}