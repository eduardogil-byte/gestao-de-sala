import { X } from "lucide-react";

export function RemoveIconButton({ label, onClick, inline = false, disabled, opensDialog }: {
  label: string;
  onClick: () => void;
  inline?: boolean;
  disabled?: boolean;
  opensDialog?: boolean;
}) {
  return <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled}
    aria-haspopup={opensDialog ? "dialog" : undefined}
    className={`group flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-[var(--color-remove-ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus)] disabled:pointer-events-none disabled:opacity-60 ${inline ? "" : "absolute right-1 top-0"}`}>
    <span className={`flex items-center justify-center border border-[var(--color-remove-line)] bg-[var(--color-remove-soft)] transition-colors group-hover:border-current group-hover:bg-[var(--color-remove-ink)] group-hover:text-surface group-focus-visible:border-current group-focus-visible:bg-[var(--color-remove-ink)] group-focus-visible:text-surface group-active:opacity-80 ${inline ? "h-full w-full rounded-control" : "h-8 w-8 rounded-lg"}`}>
      <X aria-hidden="true" size={17} strokeWidth={2.25} />
    </span>
  </button>;
}
