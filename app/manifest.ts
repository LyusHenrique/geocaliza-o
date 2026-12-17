import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Onde estou ❤️",
    short_name: "Onde estou",
    description: "Compartilhamento privado e persistente de localização em tempo real.",
    start_url: "/",
    display: "standalone",
    background_color: "#100a10",
    theme_color: "#100a10",
    orientation: "portrait-primary",
    icons: [
      {
        src: "/icon-192.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
      },
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
      },
    ],
  };
}
