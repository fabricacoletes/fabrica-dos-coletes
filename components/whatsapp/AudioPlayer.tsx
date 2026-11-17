"use client";

import { useRef, useState } from "react";

function tempo(segundos: number) {
  if (!Number.isFinite(segundos) || segundos < 0) return "--:--";
  const total = Math.floor(segundos);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

export default function AudioPlayer({ src }: { src: string }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [tocando, setTocando] = useState(false);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState(false);
  const [atual, setAtual] = useState(0);
  const [duracao, setDuracao] = useState(0);
  const [velocidade, setVelocidade] = useState(1);

  function atualizarDuracao() {
    const el = audio.current;
    if (el && Number.isFinite(el.duration)) setDuracao(el.duration);
  }

  async function alternar() {
    const el = audio.current;
    if (!el) return;
    if (!el.paused) { el.pause(); return; }
    setErro(false);
    setCarregando(true);
    try { await el.play(); }
    catch { setErro(true); setTocando(false); }
    finally { setCarregando(false); }
  }

  return <div className="wa-audio-player" role="group" aria-label="Reprodutor de áudio">
    <audio ref={audio} src={src} preload="metadata"
      onLoadedMetadata={atualizarDuracao} onDurationChange={atualizarDuracao}
      onTimeUpdate={e => { setAtual(e.currentTarget.currentTime); atualizarDuracao(); }}
      onPlay={e => {
        document.querySelectorAll("audio").forEach(outro => { if (outro !== e.currentTarget) outro.pause(); });
        e.currentTarget.playbackRate = velocidade;
        setTocando(true); setErro(false);
      }}
      onPlaying={() => setCarregando(false)}
      onWaiting={() => setCarregando(true)}
      onPause={() => { setTocando(false); setCarregando(false); }}
      onEnded={() => { setTocando(false); setCarregando(false); }}
      onError={() => { setErro(true); setTocando(false); setCarregando(false); }}
    />
    <div className="wa-audio-controls">
      <button type="button" className="wa-audio-play" onClick={alternar}
        aria-label={tocando ? "Pausar áudio" : "Reproduzir áudio"} title={tocando ? "Pausar" : "Reproduzir"} data-ui-action="neutral">
        {tocando ? <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h4v14H7zm6 0h4v14h-4z" /></svg>
          : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>}
      </button>
      <div className="wa-audio-track">
        <input type="range" aria-label="Posição do áudio" min={0} max={duracao || 1} step={0.1}
          value={Math.min(atual, duracao || 1)} disabled={!duracao || erro}
          onChange={e => { const valor = Number(e.target.value); if (audio.current) audio.current.currentTime = valor; setAtual(valor); }} />
        <div className="wa-audio-times"><span>{tempo(atual)}</span><span>{carregando ? "Carregando…" : duracao ? tempo(duracao) : "--:--"}</span></div>
      </div>
      <button type="button" className="wa-audio-speed" title="Alterar velocidade de reprodução"
        aria-label={`Velocidade ${velocidade} vezes. Alterar velocidade`}
        onClick={() => { const proxima = velocidade === 1 ? 1.5 : velocidade === 1.5 ? 2 : 1; setVelocidade(proxima); if (audio.current) audio.current.playbackRate = proxima; }} data-ui-action="neutral">
        {String(velocidade).replace(".", ",")}×
      </button>
    </div>
    {erro && <div className="wa-audio-error" role="status">Não foi possível reproduzir o áudio.
      <button type="button" onClick={() => { setErro(false); audio.current?.load(); }} data-ui-action="neutral">Tentar novamente</button>
      <a href={src} target="_blank" rel="noopener noreferrer">Abrir áudio</a>
    </div>}
  </div>;
}

