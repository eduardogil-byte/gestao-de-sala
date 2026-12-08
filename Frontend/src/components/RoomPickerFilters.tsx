import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ChevronDown, SlidersHorizontal } from "lucide-react";

export function RoomPickerFilters({ count, children }: { count: number; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const area = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const close = () => { setOpen(false); trigger.current?.focus(); };
  useEffect(() => {
    if (!open) return;
    area.current?.querySelector<HTMLElement>("select, input")?.focus();
    const outside = (event: PointerEvent) => {
      if (!area.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  return <div ref={area} className="relative shrink-0" onBlur={event => {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node)) setOpen(false);
  }} onKeyDown={event => {
    if (open && event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); }
  }}>
    <button ref={trigger} type="button" className="btn-secondary min-h-11" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>
      <SlidersHorizontal size={17} aria-hidden="true" />Filtros{count > 0 && <span>({count})</span>}
      <ChevronDown size={16} aria-hidden="true" className={open ? "rotate-180" : ""} />
    </button>
    {open && <div id={id} role="region" aria-label="Filtros de salas" className="absolute right-0 top-full z-20 mt-2 w-[min(20rem,calc(100vw-3.5rem))] space-y-4 rounded-panel border border-line bg-surface p-4 text-ink shadow-soft">
      {children}
      <div className="flex justify-end"><button type="button" className="btn-primary" onClick={close}>Concluir</button></div>
    </div>}
  </div>;
}
