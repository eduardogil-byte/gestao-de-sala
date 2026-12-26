import { useEffect, useId, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { localDate, nextDate, dateBR, formatMonthWeek } from "../lib/utils";
import { Modal } from "./UI";

const names = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const day = (date: string) => new Date(`${date}T12:00:00`).getDay();
const monthLabel = (date: string) => {
  const label = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(new Date(`${date}T12:00:00`));
  return label[0].toLocaleUpperCase("pt-BR") + label.slice(1);
};
export const weekStart = (date: string) => nextDate(date, -day(date));
export const weekDates = (date: string) => Array.from({ length: 7 }, (_, index) => nextDate(weekStart(date), index));
export const recurrenceLimit = (start: string) => nextDate(start, 365);

export function WeekPicker({ value, onChange, today }: { value: string; onChange: (week: string) => void; today: string }) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(value.slice(0, 7) + "-01");
  const selected = weekStart(value);
  const selectedDays = weekDates(selected);
  const days = Array.from({ length: 42 }, (_, index) => nextDate(weekStart(view), index));
  const moveMonth = (offset: number) => {
    const date = new Date(`${view}T12:00:00`);
    date.setMonth(date.getMonth() + offset);
    setView(localDate(date));
  };
  return <>
    <button type="button" className="field min-h-11 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500" aria-label={`Selecionar semana de ${dateBR(selected)} a ${dateBR(selectedDays[6])}`} onClick={() => { setView(selected.slice(0, 7) + "-01"); setOpen(true); }}>
      {dateBR(selected)} a {dateBR(selectedDays[6])}
    </button>
    {open && <Modal title="Selecionar semana" onClose={() => setOpen(false)} width="max-w-md">
      <div className="mb-3 flex items-center justify-between gap-2">
        <button type="button" className="btn-secondary min-h-11 min-w-11 !px-2" aria-label="Mês anterior" onClick={() => moveMonth(-1)}><ChevronLeft size={18} aria-hidden="true" /></button>
        <h3 className="text-sm font-semibold text-ink">{monthLabel(view)}</h3>
        <button type="button" className="btn-secondary min-h-11 min-w-11 !px-2" aria-label="Próximo mês" onClick={() => moveMonth(1)}><ChevronRight size={18} aria-hidden="true" /></button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center">{names.map((name) => <span key={name} className="py-1 text-xs font-semibold text-muted-ink">{name}</span>)}
        {days.map((item) => <button key={item} type="button" aria-label={`${dateBR(item)}${item === today ? ", hoje" : ""}, semana de ${dateBR(weekStart(item))}`} aria-pressed={weekStart(item) === selected} onClick={() => { onChange(weekStart(item)); setOpen(false); }}
          className={`min-h-11 min-w-0 rounded-control border text-sm tabular-nums focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500 ${weekStart(item) === selected ? "border-skybrand-500 bg-sky-950 text-sky-100" : "border-line text-ink hover:border-skybrand-500"} ${item === today ? "ring-2 ring-skybrand-500 ring-inset" : ""} ${item.slice(0, 7) !== view.slice(0, 7) ? "opacity-60" : ""}`}>
          {Number(item.slice(-2))}<span className="sr-only">{item === today ? ", hoje" : ""}</span>
        </button>)}
      </div>
      <p className="mt-3 text-xs text-muted-ink">Semana selecionada: {dateBR(selected)} a {dateBR(selectedDays[6])}.</p>
    </Modal>}
  </>;
}

export function WeeklyCalendar({ date, weekdays, recurring, onSelect, today, selectedDates, earliest = today, latest, unavailableDates = {}, lessons = {}, lessonLabel = "Sua aula", eventDates, loading = false, onViewChange }: {
  selectedDates?: string[]; date: string; weekdays: number[]; recurring: boolean; onSelect: (date: string) => void; today: string;
  earliest?: string; latest?: string;
  unavailableDates?: Record<string, string>; eventDates?: Record<string, unknown>; loading?: boolean; onViewChange?: (week: string) => void;
  lessons?: Record<string, string>; lessonLabel?: string;
}) {
  const [view, setView] = useState(weekStart(date));
  const [reasonDate, setReasonDate] = useState<string | null>(null);
  const reasonId = useId();
  useEffect(() => setView(weekStart(date)), [date]);
  useEffect(() => { onViewChange?.(view); }, [view, onViewChange]);
  useEffect(() => setReasonDate(null), [view]);
  const days = weekDates(view);
  return <section className="col-span-full rounded-panel border border-line bg-surface p-3 sm:p-4" aria-label="Calendário semanal">
    <p className="text-sm font-semibold text-ink text-center mb-2" aria-live="polite">{formatMonthWeek(view)}</p>
    <div className="flex items-center justify-between gap-2 mb-3">
      <button type="button" className="btn-secondary !px-2" aria-label="Semana anterior" disabled={view <= weekStart(earliest)} onClick={() => setView(nextDate(view, -7))}><ChevronLeft size={18} aria-hidden="true" /></button>
      <h3 className="text-sm font-semibold text-ink text-center">{monthLabel(days[0])}{days[0].slice(0, 7) !== days[6].slice(0, 7) ? ` – ${monthLabel(days[6])}` : ""}</h3>
      <button type="button" className="btn-secondary !px-2" aria-label="Próxima semana" disabled={!!latest && days[6] >= latest} onClick={() => setView(nextDate(view, 7))}><ChevronRight size={18} aria-hidden="true" /></button>
    </div>
    <div className="relative">
    <div className="grid grid-cols-7 gap-1 sm:gap-2" aria-busy={loading}>{days.map((item) => {
      const reason = unavailableDates[item];
      const lesson = !reason && lessons[item];
      const description = reason || lesson;
      const event = !!eventDates?.[item];
      const selected = !reason && (recurring ? weekdays.includes(day(item)) && item >= date : (selectedDates ?? [date]).includes(item));
      return <button key={item} type="button" aria-label={`${names[day(item)]}, ${dateBR(item)}${description ? `, ${lesson ? lessonLabel : event ? "evento" : "ocupado"}: ${description}` : ""}`} aria-pressed={selected} aria-disabled={!!reason || undefined}
        aria-describedby={description && reasonDate === item ? reasonId : undefined}
        disabled={loading || (!event && (item < earliest || (!!latest && item > latest)))} onClick={() => { if (!reason) onSelect(item); else setReasonDate(item); }}
        onMouseEnter={() => setReasonDate(description ? item : null)} onMouseLeave={() => setReasonDate(null)}
        onFocus={() => setReasonDate(description ? item : null)} onBlur={() => setReasonDate(null)}
        onKeyDown={event => { if (event.key === "Escape" && reasonDate) { event.stopPropagation(); setReasonDate(null); } }}
        className={`disabled:opacity-40 min-w-0 min-h-14 sm:min-h-16 rounded-control border text-center text-xs sm:text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500 ${reason ? "border-line bg-canvas text-muted-ink cursor-not-allowed" : selected ? "border-skybrand-500 bg-sky-950 text-sky-100" : "border-line text-ink hover:border-skybrand-500"}`}>
        <span className="block font-medium">{names[day(item)]}</span><span className="block text-base font-bold tabular-nums">{Number(item.slice(-2))}</span>
        {reason ? <span className={`block text-[9px] sm:text-xs font-semibold ${event ? "text-ink underline decoration-amber-500 decoration-2 underline-offset-2" : ""}`}>{event ? "Evento" : "Ocupado"}</span> :
          lesson ? <span className="block text-[10px] font-semibold underline decoration-skybrand-500 underline-offset-2 sm:text-xs">{lessonLabel}</span> :
          item === today && <span className="block text-[10px] font-semibold">Hoje</span>}
      </button>;
    })}</div>
    {reasonDate && (unavailableDates[reasonDate] || lessons[reasonDate]) && <p id={reasonId} role="tooltip" className="pointer-events-none absolute left-0 right-0 top-full z-20 mt-2 rounded-control border border-line bg-surface p-3 text-sm text-ink shadow-lg">{unavailableDates[reasonDate] || lessons[reasonDate]}</p>}
    </div>
    {recurring && <p className="mt-2 text-xs text-muted-ink">Selecione os dias da semana que deseja repetir. A data inicial deve fazer parte da seleção.</p>}
  </section>;
}

export function RepeatUntilCalendar({ start, value, weekdays, today, latest, onClose, onConfirm }: {
  start: string; value: string; weekdays: number[]; today: string; latest?: string; onClose: () => void; onConfirm: (date: string) => void;
}) {
  const limit = recurrenceLimit(start);
  const max = latest && latest < limit ? latest : limit;
  const [draft, setDraft] = useState(value >= start && value <= max ? value : start);
  const [view, setView] = useState((value >= start && value <= max ? value : start).slice(0, 7) + "-01");
  const first = weekStart(view);
  const days = Array.from({ length: 42 }, (_, index) => nextDate(first, index));
  return <Modal title="Repetir até" onClose={onClose} width="max-w-md">
    <div className="flex items-center justify-between gap-2 mb-3">
      <button type="button" className="btn-secondary !px-2" aria-label="Mês anterior" disabled={view.slice(0, 7) <= start.slice(0, 7)} onClick={() => setView(nextDate(view, -1).slice(0, 7) + "-01")}><ChevronLeft size={18} aria-hidden="true" /></button>
      <h3 className="text-sm font-semibold text-ink">{monthLabel(view)}</h3>
      <button type="button" className="btn-secondary !px-2" aria-label="Próximo mês" disabled={view.slice(0, 7) >= max.slice(0, 7)} onClick={() => { const d = new Date(`${view}T12:00:00`); d.setMonth(d.getMonth() + 1); setView(localDate(d)); }}><ChevronRight size={18} aria-hidden="true" /></button>
    </div>
    <div className="grid grid-cols-7 gap-1 text-center">{names.map((name) => <span key={name} className="text-xs font-semibold text-muted-ink py-1">{name}</span>)}
      {days.map((item) => <button key={item} type="button" disabled={item < start || item > max} aria-label={dateBR(item)} aria-pressed={item === draft} onClick={() => setDraft(item)}
        className={`min-h-10 rounded-control border text-sm tabular-nums focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500 disabled:opacity-30 ${item === draft ? "border-skybrand-500 bg-sky-950 text-sky-100" : weekdays.includes(day(item)) ? "border-skybrand-500 text-ink" : "border-transparent text-ink hover:border-line"} ${item === today ? "ring-2 ring-skybrand-500 ring-inset" : ""} ${item.slice(0, 7) !== view.slice(0, 7) ? "opacity-60" : ""}`}>
        {Number(item.slice(-2))}{item === today && <span className="sr-only">, hoje</span>}
      </button>)}
    </div>
    <p className="mt-3 text-xs text-muted-ink">Dias contornados seguem a seleção semanal. Limite: {dateBR(max)}.</p>
    <div className="mt-4 flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={onClose}>Cancelar</button><button type="button" className="btn-primary" onClick={() => onConfirm(draft)}>Aplicar data</button></div>
  </Modal>;
}
