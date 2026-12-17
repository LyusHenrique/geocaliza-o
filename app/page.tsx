 "use client";
import { useEffect, useRef, useState } from "react";

type Session = { sessionId: string; ownerToken: string; viewerUrl: string; expiresAt: string };
const fmt = (date: string) => new Date(date).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

export default function Home() {
  const [session, setSession] = useState<Session | null>(null);
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState("Crie um link privado para começar.");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const watchId = useRef<number | null>(null);
  const sessionRef = useRef<Session | null>(null);

  useEffect(() => {
    const raw = localStorage.getItem("onde-estou-session");
    if (raw) { try { const saved = JSON.parse(raw) as Session; setSession(saved); sessionRef.current = saved; setMessage("Sessão encontrada neste aparelho."); } catch {} }
    return () => { if (watchId.current !== null) navigator.geolocation?.clearWatch(watchId.current); };
  }, []);

  async function api(body: object) {
    const res = await fetch("/api/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Ocorreu um erro.");
    return data;
  }
  async function create() {
    setError(""); setMessage("Criando seu link privado...");
    try {
      const data = await api({ action: "create" });
      const next = { sessionId: data.sessionId, ownerToken: data.ownerToken, viewerUrl: data.viewerUrl, expiresAt: data.expiresAt };
      setSession(next); sessionRef.current = next;
      localStorage.setItem("onde-estou-session", JSON.stringify(next));
      setMessage("Link criado. Agora ative sua localização.");
    } catch (e) { setError(e instanceof Error ? e.message : "Erro ao criar link."); }
  }
  function start() {
    const current = sessionRef.current;
    if (!current) { setError("Crie um link privado primeiro."); return; }
    setError("");
    if (!("geolocation" in navigator)) { setError("Este navegador não oferece suporte à localização."); return; }
    setMessage("Aguardando autorização de localização...");
    watchId.current = navigator.geolocation.watchPosition(async (pos) => {
      try {
        await api({ action: "update", sessionId: current.sessionId, ownerToken: current.ownerToken,
          latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy: pos.coords.accuracy });
        setRunning(true); setMessage("Sua localização está sendo compartilhada.");
      } catch (e) { setError(e instanceof Error ? e.message : "Falha ao atualizar."); stopWatch(); }
    }, (err) => {
      setRunning(false);
      const msgs: Record<number,string> = { 1: "Permita o acesso à localização nas configurações do navegador.", 2: "Não foi possível determinar sua localização.", 3: "A localização demorou demais. Tente novamente." };
      setError(msgs[err.code] || "Não foi possível acessar a localização.");
    }, { enableHighAccuracy: true, maximumAge: 3000, timeout: 20000 });
  }
  function stopWatch() {
    if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
    watchId.current = null; setRunning(false);
  }
  async function stop() {
    const current = sessionRef.current;
    stopWatch(); setError("");
    if (!current) return;
    try {
      await api({ action: "stop", sessionId: current.sessionId, ownerToken: current.ownerToken });
      localStorage.removeItem("onde-estou-session"); setSession(null); sessionRef.current = null;
      setMessage("Compartilhamento encerrado. O link não mostra mais sua localização.");
    } catch (e) { setError(e instanceof Error ? e.message : "Não foi possível encerrar."); }
  }
  async function copy() {
    if (!session) return;
    try { await navigator.clipboard.writeText(session.viewerUrl); setCopied(true); setTimeout(() => setCopied(false), 2200); }
    catch { setError("Não foi possível copiar automaticamente. Selecione e copie o link."); }
  }
  async function share() {
    if (!session) return;
    if (navigator.share) { try { await navigator.share({ title: "Onde estou ❤️", text: "Acompanhe minha localização por este link privado:", url: session.viewerUrl }); } catch {} }
    else copy();
  }

  return <main className="shell">
    <header className="top"><div className="brand"><span className="brandIcon">♥</span> Onde estou ❤️</div><span className="pill">PRIVADO · 24 HORAS</span></header>
    <section className="hero"><div className="eyebrow">Mesmo longe, pertinho do coração</div><h1>Deixe quem você ama pertinho.</h1><p>Um jeitinho carinhoso de mostrar por onde você está. Ela acompanha seu caminho por um link, sem instalar nada.</p></section>
    <section className="panel stack">
      <div className="status"><span className={`dot ${running ? "live" : ""}`}></span>{running ? "Compartilhamento ativo" : "Compartilhamento pausado"}</div>
      {!session ? <button className="btn primary" onClick={create}>Criar meu link privado</button> : <>
        <div className="field"><label>Link privado para enviar a ela</label><div className="linkbox">{session.viewerUrl}</div></div>
        <div className="actions"><button className="btn primary" onClick={share}>Enviar pelo WhatsApp / compartilhar</button><button className="btn secondary" onClick={copy}>{copied ? "Link copiado ✓" : "Copiar link"}</button></div>
        <div className="note">Este link é secreto. Qualquer pessoa que o receber poderá ver sua localização enquanto o compartilhamento estiver ativo.</div>
        {!running ? <button className="btn primary" onClick={start}>Ativar minha localização</button> : <button className="btn secondary" onClick={stopWatch}>Pausar atualizações neste aparelho</button>}
        <button className="btn danger" onClick={stop}>Encerrar e invalidar o link</button>
        <div className="note">Link válido até {fmt(session.expiresAt)}. Para continuar depois, crie um novo link.</div>
      </>}
      <div className="status">{message}</div>
      {error && <div className="error">{error}</div>}
    </section>
    <div className="footer">Sua localização só é enviada depois da sua autorização. O navegador pode interromper atualizações quando a tela é bloqueada ou o aparelho economiza bateria. Mantenha esta página aberta para maior continuidade.<br/>Cada quilômetro fica mais leve quando alguém espera por você. ❤️</div>
  </main>;
}