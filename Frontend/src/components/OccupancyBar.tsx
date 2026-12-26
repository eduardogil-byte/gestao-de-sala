import { useId, useLayoutEffect, useRef, useState } from "react";
import { shiftColor, stackedOccupation, type RoomIndicator } from "../lib/occupancyIndicators";

const number = (value: number) => new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 }).format(value);

export function OccupancyBar({ room }: { room: RoomIndicator }) {
  const [active, setActive] = useState<number | null>(null);
  const tooltipId = useId();
  const chart = useRef<HTMLDivElement>(null);
  const tooltip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (active === null) return;
    const place = () => {
      if (!chart.current || !tooltip.current) return;
      const bounds = chart.current.getBoundingClientRect();
      const box = tooltip.current;
      box.style.width = `${bounds.width}px`;
      box.style.left = `${bounds.left}px`;
      const above = bounds.top - box.offsetHeight - 12;
      box.style.top = `${above >= 0 ? above : bounds.bottom + 12}px`;
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [active]);
  const bar = stackedOccupation(room);
  if (!bar) return <p className="text-sm text-muted-ink">Distribuição sem base comprovada de capacidade.</p>;
  const summary = [...bar.segments.map((segment) => `${segment.name}: ${number(segment.hours)} h`),
    `Livre: ${number(room.availableHours!)} h`].join("; ");
  const shift = room.shifts.find(item => item.shiftId === active);
  const show = (id: number) => ({ onMouseEnter: () => setActive(id), onFocus: () => setActive(id), onBlur: () => setActive(null), onClick: () => setActive(id), "aria-describedby": active === id ? tooltipId : undefined });
  return <div ref={chart} onMouseLeave={event => { if (!event.currentTarget.contains(document.activeElement)) setActive(null); }} onKeyDown={event => { if (event.key === "Escape") setActive(null); }}>
    {shift && <div ref={tooltip} id={tooltipId} role="tooltip" className="pointer-events-none fixed z-30 max-w-sm rounded-lg border border-line bg-surface p-3 text-sm text-ink shadow-lg">
      <p className="font-semibold">{shift.shiftName} · Ocupação: {shift.capacityHours !== null && shift.capacityHours > 0 && shift.occupancyPercent !== null ? `${number(shift.occupancyPercent)}%` : "Não informada"}</p>
      <p className="mt-1">{number(shift.occupiedHours)} h ocupadas · {shift.availableHours === null ? "Horas disponíveis não informadas" : `${number(shift.availableHours)} h disponíveis`}</p>
    </div>}
    <div role="group" aria-label={`${room.roomName} · ${summary}`} className="flex min-h-6 overflow-hidden rounded-full border border-line">
      {bar.segments.map((segment) => <button type="button" key={segment.id} {...show(segment.id)} aria-label={`Detalhes do turno ${segment.name}`} className="min-w-0 shrink-0 border-r border-surface last:border-r-0 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink"
        style={{ width: `${segment.percent}%`, backgroundColor: shiftColor(segment.name) }} />)}
      <span title={`Livre: ${number(bar.freePercent)}%`} style={{ width: `${bar.freePercent}%`, backgroundColor: "var(--color-shift-free)", backgroundImage: "repeating-linear-gradient(135deg, transparent, transparent 4px, var(--color-line) 4px, var(--color-line) 5px)" }} />
    </div>
    <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-ink" aria-label="Distribuição na capacidade total">
      {bar.segments.map((segment) => <li key={segment.id}><button type="button" {...show(segment.id)} className="flex min-h-11 items-center gap-2 rounded px-1 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500">
        <span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-sm" style={{ backgroundColor: shiftColor(segment.name) }} />
        {segment.name}: {number(segment.hours)} h
      </button></li>)}
      <li className="flex items-center gap-2"><span aria-hidden="true" className="h-3 w-3 rounded-sm border border-line" style={{ backgroundColor: "var(--color-shift-free)" }} />Livre: {number(room.availableHours!)} h</li>
    </ul>
  </div>;
}
