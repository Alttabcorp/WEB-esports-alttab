"use client";

import type { ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

export type LiveSection = {
  id: string;
  label: string;
  hint: string;
  items: { id: string; label: string; content: ReactNode }[];
};

/** Abas da tela Live; seções com mais de um card ganham submenu. Estado na URL. */
export function LiveSections({ sections }: { sections: LiveSection[] }) {
  const search = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const section = sections.find((s) => s.id === search.get("aba")) ?? sections[0];
  const item = section.items.find((i) => i.id === search.get("item")) ?? section.items[0];

  const go = (aba: string, sub?: string) => {
    const params = new URLSearchParams({ aba });
    if (sub) params.set("item", sub);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  return (
    <div className="space-y-4">
      <nav aria-label="Seções da Live" className="space-y-2">
        <div
          role="tablist"
          className="flex gap-1 overflow-x-auto overflow-y-hidden shadow-[inset_0_-1px_0_var(--border)]"
        >
          {sections.map((s) => {
            const active = s.id === section.id;
            return (
              <button
                key={s.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => go(s.id)}
                className={`inline-flex min-h-9 shrink-0 items-center border-b-2 px-3 py-1.5 text-sm ${
                  active
                    ? "border-[var(--alttab)] font-medium text-[var(--foreground)]"
                    : "border-transparent text-[var(--muted-strong)] hover:text-[var(--foreground)]"
                }`}
              >
                {s.label}
                {s.items.length > 1 ? (
                  <span className="ml-1.5 text-[10px] tabular text-[var(--muted)]">
                    {s.items.length}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
        {section.items.length > 1 ? (
          <div role="tablist" aria-label={section.label} className="flex flex-wrap gap-1.5">
            {section.items.map((i) => {
              const active = i.id === item.id;
              return (
                <button
                  key={i.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => go(section.id, i.id)}
                  className={`rounded-full px-3 py-1 text-xs font-medium ring-1 ${
                    active
                      ? "bg-[var(--alttab)] text-white ring-[var(--alttab)]"
                      : "text-[var(--muted-strong)] ring-[var(--border)] hover:text-[var(--foreground)]"
                  }`}
                >
                  {i.label}
                </button>
              );
            })}
          </div>
        ) : null}
        <p className="text-sm text-[var(--muted)]">{section.hint}</p>
      </nav>
      <ul className="grid gap-3" role="tabpanel">
        {item.content}
      </ul>
    </div>
  );
}
