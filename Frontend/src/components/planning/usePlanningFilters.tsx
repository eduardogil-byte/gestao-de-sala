import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, SlidersHorizontal } from "lucide-react";

export function usePlanningFilters({ id, label, count, onClear, onApply, children, enabled = true }: {
  id: string; label: string; count: number; onClear: () => void; onApply: () => void; children: ReactNode; enabled?: boolean;
}) {
  const [isOpen, setOpen] = useState(false);
  const open = isOpen && enabled;
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: 12, top: 12 });

  useEffect(() => { if (!enabled) setOpen(false); }, [enabled]);
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const button = buttonRef.current?.getBoundingClientRect();
      const panel = panelRef.current?.getBoundingClientRect();
      if (!button || !panel) return;
      setPosition({
        left: Math.max(12, Math.min(button.right - panel.width, window.innerWidth - panel.width - 12)),
        top: Math.max(12, Math.min(button.bottom + 8, window.innerHeight - panel.height - 12)),
      });
    };
    place();
    panelRef.current?.querySelector("select")?.focus();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      if (!panelRef.current?.contains(event.target as Node) && !buttonRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); setOpen(false); buttonRef.current?.focus(); }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("focusin", outside); document.removeEventListener("keydown", escape); };
  }, [open]);

  const button = <button ref={buttonRef} type="button" className="btn-secondary planning-filter-button" aria-label={count ? `${label}, ${count} selecionados` : label}
    aria-expanded={open} aria-controls={id} onClick={event => { event.preventDefault(); event.stopPropagation(); setOpen(current => !current); }}>
    <SlidersHorizontal size={17} aria-hidden="true" />Filtros
    {count > 0 && <span className="rounded-full bg-canvas px-2 py-0.5 text-xs text-ink">{count}<span className="sr-only"> selecionados</span></span>}
    <ChevronDown size={16} aria-hidden="true" className={`transition-transform ${open ? "rotate-180" : ""}`} />
  </button>;
  const popover = open && <div ref={panelRef} id={id} role="region" aria-label={label} style={position}
    className="planning-filters-popover fixed z-30 w-80 max-w-[calc(100vw-1.5rem)] max-h-[calc(100dvh-1.5rem)] overflow-y-auto overscroll-contain space-y-4 rounded-panel border border-line bg-surface p-4 text-ink shadow-soft">
    <div className="planning-modal-fields grid gap-4" role="group" aria-label={label}>{children}</div>
    <div className="flex items-center justify-between gap-3 border-t border-line pt-3">
      <button type="button" className="btn-quiet" disabled={!count} onClick={onClear}>Limpar filtros</button>
      <button type="button" className="btn-primary" onClick={() => { setOpen(false); onApply(); buttonRef.current?.focus(); }}>Concluir</button>
    </div>
  </div>;
  return { button, popover, setOpen };
}
