import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Info, TriangleAlert } from "lucide-react";

export function InfoTooltip({ label, children, variant = "info" }: { label: string; children: ReactNode; variant?: "info" | "warning" }) {
  const id = useId();
  const area = useRef<HTMLSpanElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const tooltip = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ left: 12, top: 12 });

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const button = trigger.current!.getBoundingClientRect();
      const box = tooltip.current!.getBoundingClientRect();
      setPosition({
        left: Math.max(12, Math.min(button.left, window.innerWidth - box.width - 12)),
        top: Math.max(12, Math.min(button.bottom, window.innerHeight - box.height - 12)),
      });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!area.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      event.preventDefault();
      setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape, true);
    };
  }, [open]);

  return <span ref={area} className="inline-flex shrink-0" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}
    onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setOpen(false); }}>
    <button ref={trigger} type="button" aria-label={label} aria-describedby={open ? id : undefined}
      onFocus={() => setOpen(true)} onClick={() => setOpen(true)}
      className={`inline-flex h-8 w-8 items-center justify-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-skybrand-500 ${variant === "warning" ? "bg-amber-50 text-amber-800 hover:bg-amber-100" : "text-muted-ink hover:bg-action-soft hover:text-ink"}`}>
      {variant === "warning" ? <TriangleAlert size={18} aria-hidden="true" /> : <Info size={18} aria-hidden="true" />}
    </button>
    {open && <span ref={tooltip} id={id} role="tooltip" style={position}
      className="fixed z-[70] w-72 max-w-[calc(100vw-1.5rem)] max-h-[calc(100dvh-1.5rem)] overflow-y-auto break-words rounded-lg border border-line bg-surface p-3 text-left text-sm font-normal leading-relaxed text-ink shadow-lg">
      {children}
    </span>}
  </span>;
}
