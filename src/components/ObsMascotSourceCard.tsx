"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_MASCOT_ANIM,
  labelForAnim,
  MASCOT_ANIM_OPTIONS,
  parseMascotAnim,
  type MascotAnimId,
} from "@/lib/live/mascotAnims";
import { DEFAULT_MASCOT_PUBLIC } from "@/lib/live/mascotPublic";
import { Button } from "@/components/ui";

const ObsMascotScene = dynamic(
  () =>
    import("./ObsMascotScene").then((m) => ({ default: m.ObsMascotScene })),
  {
    ssr: false,
    loading: () => (
      <p className="obs-score text-sm text-white/60">Carregando modelo…</p>
    ),
  },
);

const STORAGE_KEY = "league-persua-obs-mascot-anim";
const MODELVIEWER_URL = "https://modelviewer.lol/champions";

type MascotStatus = {
  custom: boolean;
  fileName: string;
  sizeBytes: number | null;
  modelUrl: string;
  animations: string[];
};

export function ObsMascotSourceCard() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState(false);
  const [anim, setAnim] = useState<MascotAnimId>(DEFAULT_MASCOT_ANIM);
  const [status, setStatus] = useState<MascotStatus>({
    custom: false,
    fileName: "ornn.glb",
    sizeBytes: null,
    modelUrl: DEFAULT_MASCOT_PUBLIC,
    animations: MASCOT_ANIM_OPTIONS.map((o) => o.id),
  });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const refreshStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/live/mascot", { cache: "no-store" });
      const json = (await res.json()) as MascotStatus & { error?: string };
      if (!res.ok) {
        setMsg(json.error ?? "Falha ao ler mascote");
        return;
      }
      setStatus({
        custom: json.custom,
        fileName: json.fileName,
        sizeBytes: json.sizeBytes,
        modelUrl: json.modelUrl,
        animations:
          json.animations?.length > 0
            ? json.animations
            : MASCOT_ANIM_OPTIONS.map((o) => o.id),
      });
      setMsg(null);
    } catch {
      setMsg("Sem conexão");
    }
  }, []);

  useEffect(() => {
    setOrigin(window.location.origin);
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) setAnim(parseMascotAnim(saved));
    } catch {
      // ignore
    }
    void refreshStatus();
  }, [refreshStatus]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, anim);
    } catch {
      // ignore
    }
  }, [anim]);

  // Se a anim salva não existe no modelo novo, cai na primeira.
  useEffect(() => {
    if (status.animations.length && !status.animations.includes(anim)) {
      setAnim(status.animations[0] ?? DEFAULT_MASCOT_ANIM);
    }
  }, [status.animations, anim]);

  const path = useMemo(
    () => `/overlay/mascot?anim=${encodeURIComponent(anim)}`,
    [anim],
  );
  const url = origin ? `${origin}${path}` : path;

  const copy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Copie a URL:", url);
    }
  }, [url]);

  const onUpload = useCallback(
    async (file: File | null) => {
      if (!file) return;
      setBusy(true);
      setMsg(null);
      try {
        const body = new FormData();
        body.set("file", file);
        const res = await fetch("/api/live/mascot", {
          method: "POST",
          body,
        });
        const json = (await res.json()) as {
          error?: string;
          animations?: string[];
        };
        if (!res.ok) {
          setMsg(json.error ?? "Upload falhou");
          return;
        }
        await refreshStatus();
        if (json.animations?.[0]) setAnim(json.animations[0]);
        setMsg(`Modelo ativo: ${file.name}`);
      } catch {
        setMsg("Erro de rede no upload");
      } finally {
        setBusy(false);
        if (fileRef.current) fileRef.current.value = "";
      }
    },
    [refreshStatus],
  );

  const onReset = useCallback(async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/live/mascot", { method: "DELETE" });
      if (!res.ok) {
        const json = (await res.json()) as { error?: string };
        setMsg(json.error ?? "Falha ao restaurar");
        return;
      }
      await refreshStatus();
      setAnim(DEFAULT_MASCOT_ANIM);
      setMsg("Voltou para Ornn padrão");
    } catch {
      setMsg("Erro ao restaurar");
    } finally {
      setBusy(false);
    }
  }, [refreshStatus]);

  const sizeLabel =
    status.sizeBytes != null
      ? `${(status.sizeBytes / (1024 * 1024)).toFixed(1)} MB`
      : null;

  return (
    <li className="overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-sm)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-[var(--foreground)]">
            Mascote 3D
          </p>
          <p className="text-xs text-[var(--muted)]">
            {status.custom
              ? `Ativo: ${status.fileName}${sizeLabel ? ` · ${sizeLabel}` : ""}`
              : "Padrão: Ornn · envie um .glb para trocar"}
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant={copied ? "secondary" : "primary"}
          onClick={() => void copy()}
        >
          {copied ? "Copiado" : "Copiar URL"}
        </Button>
      </div>

      <div className="space-y-2 border-b border-[var(--border)] bg-[var(--surface-2)] px-3 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept=".glb,model/gltf-binary"
            className="hidden"
            onChange={(e) => void onUpload(e.target.files?.[0] ?? null)}
          />
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() => fileRef.current?.click()}
          >
            {busy ? "…" : "Enviar .glb"}
          </Button>
          {status.custom ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => void onReset()}
            >
              Restaurar Ornn
            </Button>
          ) : null}
          <a
            href={MODELVIEWER_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm font-medium text-[var(--alttab)] hover:underline"
          >
            Baixar champs (modelviewer.lol) →
          </a>
        </div>
        <p className="text-[11px] text-[var(--muted)]">
          Baixe o .glb no site, depois envie aqui. Máx. 40 MB. A URL do OBS não
          muda — só o modelo.
        </p>
        <p className="text-[11px] text-[var(--muted)]">
          Em partida, reage com 2–4 s de atraso: provoca no abate, dança no
          multikill e na vitória, ri na assistência, forja enquanto você
          renasce. A animação escolhida abaixo é a base. Para desligar, adicione{" "}
          <span className="font-mono">&amp;react=0</span> à URL.
        </p>
        {msg ? (
          <p className="text-[11px] text-[var(--muted-strong)]">{msg}</p>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] bg-[var(--surface-2)] px-3 py-2">
        <label className="sr-only" htmlFor="obs-mascot-anim">
          Animação
        </label>
        <select
          id="obs-mascot-anim"
          className="min-h-9 min-w-[12rem] flex-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-sm text-[var(--foreground)]"
          value={anim}
          onChange={(e) => setAnim(parseMascotAnim(e.target.value))}
        >
          {status.animations.map((id) => (
            <option key={id} value={id}>
              {labelForAnim(id)}
            </option>
          ))}
        </select>
      </div>

      <div
        className="relative flex min-h-[16rem] items-center justify-center"
        style={{
          backgroundImage:
            "radial-gradient(ellipse at 30% 20%, rgba(4,122,138,0.18), transparent 55%), linear-gradient(45deg, #1a1d22 25%, transparent 25%), linear-gradient(-45deg, #1a1d22 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #1a1d22 75%), linear-gradient(-45deg, transparent 75%, #1a1d22 75%)",
          backgroundSize: "auto, 16px 16px, 16px 16px, 16px 16px, 16px 16px",
          backgroundPosition: "0 0, 0 0, 0 8px, 8px -8px, -8px 0",
          backgroundColor: "#0d0f12",
        }}
        aria-label="Prévia: mascote 3D"
      >
        <ObsMascotScene
          key={status.modelUrl}
          anim={anim}
          modelUrl={status.modelUrl}
          heightClass="h-64 w-full"
        />
      </div>

      <div className="space-y-1 border-t border-[var(--border)] bg-[var(--surface-2)] px-3 py-2">
        <p className="break-all font-mono text-[11px] text-[var(--muted-strong)]">
          {url}
        </p>
        <p className="text-[10px] text-[var(--muted)]">
          Tamanho sugerido: 720 × 720 · upload persiste no servidor
        </p>
      </div>
    </li>
  );
}
