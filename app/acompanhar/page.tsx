 "use client";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

const LocationMap = dynamic(() => import("./LocationMap"), { ssr: false, loading: () => <div className="mapLoading">Carregando o mapa…</div> });

type Loc = { latitude: number; longitude: number; accuracy: number | null; updated_at: string; waiting?: boolean };
export default function Follow() {
  const [token, setToken] = useState("");
  const [loc, setLoc] = useState<Loc | null>(null);
  const [error, setError] = useState("");
  const [last, setLast] = useState("");
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("t") || "";
    setToken(t);
    if (!t) { setError("Link inválido. Peça um novo link para quem está compartilhando."); return; }
    let alive = true;
    const poll = async () => {
      try {
        const res = await fetch(`/api/session?t=${encodeURIComponent(t)}`, { cache: "no-store" });
        const data = await res.json();
        if (!res.ok) { if (alive) { setError(data.error || "Compartilhamento indisponível."); setLoc(null); } return; }
        if (alive) { setError(""); setLoc(data); if (data.updated_at) setLast(data.updated_at); }
      } catch { if (alive) setError("Sem conexão. Tentando novamente..."); }
    };
    poll();
    const timer = window.setInterval(poll, 3000);
    return () => { alive = false; window.clearInterval(timer); };
  }, []);
  const hasPosition = !!loc && !loc.waiting && loc.latitude != null;
  const mapsLink = hasPosition ? `https://www.google.com/maps?q=${loc!.latitude},${loc!.longitude}` : "#";
  return <main className="shell">
    <header className="top"><div className="brand"><span className="brandIcon">♥</span> Onde estou ❤️</div><span className="pill">ACESSO PRIVADO</span></header>
    <section className="hero"><div className="eyebrow">Um pedacinho do caminho até você</div><h1>Acompanhe meus passos. ❤️</h1><p>Enquanto estiver compartilhando, você consegue ver onde estou — como se eu deixasse um pedacinho do meu caminho com você.</p></section>
    <section className="panel stack">
      <div className="status"><span className={`dot ${hasPosition ? "live" : ""}`}></span>{hasPosition ? "Localização recebida" : "Aguardando localização"}</div>
      {error ? <div className="error">{error}</div> : loc?.waiting ? <p className="note">O link está ativo. Aguardando a primeira localização do aparelho...</p> : null}
      {hasPosition && <>
        <div className="mapWrap"><LocationMap latitude={loc!.latitude} longitude={loc!.longitude} /></div>
        <div className="infoGrid"><div className="info"><small>Última atualização</small><strong>{last ? new Date(last).toLocaleTimeString("pt-BR") : "—"}</strong></div><div className="info"><small>Precisão aproximada</small><strong>{loc?.accuracy ? `± ${Math.round(loc.accuracy)} metros` : "Indisponível"}</strong></div></div>
        <a className="btn primary" href={mapsLink} target="_blank" rel="noreferrer" style={{display:"block",textAlign:"center",textDecoration:"none"}}>Abrir rota no Google Maps</a>
      </>}
      <div className="note">A posição é consultada automaticamente a cada 3 segundos. O mapa pode levar alguns instantes para acompanhar o movimento.</div>
    </section>
    <div className="footer">Se a posição parar de atualizar, talvez o celular tenha pausado o compartilhamento. Peça para eu abrir a página novamente. Com carinho, de onde eu estiver. ❤️</div>
  </main>;
}