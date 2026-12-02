import Link from "next/link";

type Props = {
  stale: boolean;
  /** "inline" = texto curto; "banner" = faixa com CTA Config. */
  variant?: "inline" | "banner";
  className?: string;
};

/**
 * Indicador único de PDL desatualizado (snapshots atrás das partidas do dia).
 */
export function StaleLpHint({
  stale,
  variant = "inline",
  className = "",
}: Props) {
  if (!stale) return null;

  if (variant === "banner") {
    return (
      <div
        className={`rounded-[var(--radius)] border border-[var(--warn)]/35 bg-[var(--warn)]/10 px-3 py-2 text-sm text-[var(--foreground)] ${className}`}
        role="status"
      >
        <p>
          Elo desatualizado — PDL do dia pode estar errado.{" "}
          <Link
            href="/config"
            className="font-medium text-[var(--alttab)] hover:underline"
            prefetch={false}
          >
            Sincronizar em Config
          </Link>
        </p>
      </div>
    );
  }

  return (
    <span
      className={`text-[var(--warn)] ${className}`}
      title="Elo desatualizado — sincronize em Config para PDL do dia"
    >
      · sync
    </span>
  );
}
