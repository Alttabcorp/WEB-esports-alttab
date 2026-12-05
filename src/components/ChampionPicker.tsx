"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChampionIcon } from "./ChampionIcon";

export type ChampionPickerOption = { id: number; key: string; name: string };

type Props = {
  champions: ChampionPickerOption[];
  value: number | null;
  onChange: (id: number | null) => void;
  ddragonVersion: string;
  idToKey?: Record<number, string>;
  /** Aparecem primeiro (ex.: seus campeões mais jogados). */
  pinnedIds?: number[];
  pinnedLabel?: string;
  /** Mostra "Nenhum" para limpar (ex.: campo opcional "Contra"). */
  allowClear?: boolean;
  placeholder?: string;
  /** "lg" para o seletor principal, "sm" para campos de formulário. */
  size?: "sm" | "lg";
  label?: string;
};

function normalize(s: string) {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase();
}

export function ChampionPicker({
  champions,
  value,
  onChange,
  ddragonVersion,
  idToKey = {},
  pinnedIds = [],
  pinnedLabel = "Seus campeões",
  allowClear = false,
  placeholder = "Escolher campeão",
  size = "sm",
  label = "Campeão",
}: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selected = champions.find((c) => c.id === value) ?? null;

  const { pinned, rest } = useMemo(() => {
    const q = normalize(query);
    const match = (c: ChampionPickerOption) =>
      !q || normalize(c.name).includes(q) || normalize(c.key).includes(q);
    const pinnedSet = new Set(pinnedIds);
    const pinnedList = pinnedIds
      .map((id) => champions.find((c) => c.id === id))
      .filter((c): c is ChampionPickerOption => Boolean(c) && match(c!));
    const restList = champions.filter((c) => match(c) && (q || !pinnedSet.has(c.id)));
    // Na busca, tudo numa lista só (pinned já está dentro de rest).
    return q ? { pinned: [], rest: restList } : { pinned: pinnedList, rest: restList };
  }, [champions, pinnedIds, query]);

  const flat = useMemo(() => [...pinned, ...rest], [pinned, rest]);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  function pick(id: number | null) {
    onChange(id);
    setOpen(false);
    setQuery("");
    setCursor(0);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      setOpen(false);
    } else if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      e.preventDefault();
      setCursor((c) => Math.min(flat.length - 1, c + (e.key === "ArrowDown" ? 6 : 1)));
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      e.preventDefault();
      setCursor((c) => Math.max(0, c - (e.key === "ArrowUp" ? 6 : 1)));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const c = flat[cursor];
      if (c) pick(c.id);
    }
  }

  const iconSize = size === "lg" ? 40 : 28;

  const renderTile = (c: ChampionPickerOption, index: number) => {
    const active = c.id === value;
    const focused = index === cursor;
    return (
      <li key={c.id}>
        <button
          type="button"
          onClick={() => pick(c.id)}
          onMouseEnter={() => setCursor(index)}
          title={c.name}
          className={`flex w-full flex-col items-center gap-1 rounded-[var(--radius)] p-1.5 text-center transition ${
            active
              ? "bg-[var(--alttab)]/15 ring-1 ring-[var(--alttab)]"
              : focused
                ? "bg-[var(--surface-2)] ring-1 ring-[var(--border-strong)]"
                : "hover:bg-[var(--surface-2)]"
          }`}
        >
          <ChampionIcon
            ddragonVersion={ddragonVersion}
            championId={c.id}
            nameOrKey={c.key}
            idToKey={idToKey}
            alt=""
            width={44}
            height={44}
            className="rounded-md"
          />
          <span className="w-full truncate text-[11px] leading-tight text-[var(--foreground)]">
            {c.name}
          </span>
        </button>
      </li>
    );
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label}
        onClick={() => setOpen((o) => !o)}
        className={`flex w-full items-center gap-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-2)] text-left transition hover:border-[var(--border-strong)] ${
          size === "lg" ? "max-w-xs px-2 py-1.5" : "px-2 py-1.5"
        }`}
      >
        {selected ? (
          <ChampionIcon
            ddragonVersion={ddragonVersion}
            championId={selected.id}
            nameOrKey={selected.key}
            idToKey={idToKey}
            alt=""
            width={iconSize}
            height={iconSize}
            className="rounded-md"
          />
        ) : (
          <span
            className="inline-block rounded-md bg-[var(--surface)] ring-1 ring-[var(--border)]"
            style={{ width: iconSize, height: iconSize }}
          />
        )}
        <span
          className={`min-w-0 flex-1 truncate ${
            size === "lg" ? "text-base font-semibold" : "text-sm"
          } ${selected ? "text-[var(--foreground)]" : "text-[var(--muted)]"}`}
        >
          {selected?.name ?? placeholder}
        </span>
        <span aria-hidden className="text-xs text-[var(--muted)]">
          ▾
        </span>
      </button>

      {open ? (
        <div
          className="absolute left-0 z-30 mt-1 w-[min(28rem,90vw)] rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--surface)] p-2 shadow-[var(--shadow-md,0_8px_24px_rgba(0,0,0,0.25))]"
          onKeyDown={onKeyDown}
        >
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setCursor(0);
            }}
            placeholder="Buscar campeão…"
            aria-label="Buscar campeão"
            className="mb-2 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-sm outline-none focus:border-[var(--alttab)]"
          />
          <div className="max-h-80 overflow-y-auto pr-0.5" role="listbox">
            {allowClear && !query ? (
              <button
                type="button"
                onClick={() => pick(null)}
                className="mb-2 w-full rounded-[var(--radius)] px-2 py-1.5 text-left text-xs text-[var(--muted-strong)] hover:bg-[var(--surface-2)]"
              >
                Nenhum
              </button>
            ) : null}
            {pinned.length ? (
              <>
                <p className="data-label mb-1 px-1">{pinnedLabel}</p>
                <ul className="mb-2 grid grid-cols-6 gap-1">
                  {pinned.map((c, i) => renderTile(c, i))}
                </ul>
                <p className="data-label mb-1 px-1">Todos</p>
              </>
            ) : null}
            {rest.length ? (
              <ul className="grid grid-cols-6 gap-1">
                {rest.map((c, i) => renderTile(c, pinned.length + i))}
              </ul>
            ) : (
              <p className="px-1 py-3 text-sm text-[var(--muted)]">
                Nenhum campeão com “{query}”.
              </p>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
