import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChevronDown } from "lucide-react";
import { bookingDisplayStatus, currentBookingRooms } from "../../lib/bookingDisplay";
import { useData } from "../../lib/data";
import type { AgendaOccupation, Booking, Semester, User } from "../../types";
import { BookingDetailsModal } from "../BookingDetailsModal";
import { bookingStatus, dateLabel, formatNumber, isEad, semesterBookings } from "./data";
import type { ReservationRow } from "./PlanningReservationTable";
import { usePlanningFilters } from "./usePlanningFilters";

type AppData = ReturnType<typeof useData>["data"];
const shiftOf = (data: AppData, booking: Booking) => data.shifts.find((item) => item.startsAt.slice(0, 5) === booking.startsAt.slice(11, 16) && item.endsAt.slice(0, 5) === booking.endsAt.slice(11, 16));
const emptyFilters = { classId: "", teacherId: "", status: "", modality: "" };
const conflictText: Record<string, string> = { Room: "Ambiente em duas ocupações no mesmo horário.", Teacher: "Instrutor em duas ocupações no mesmo horário.", ClassGroup: "Turma em duas ocupações no mesmo horário.", Class: "Turma em duas ocupações no mesmo horário." };

export function bookingRow(data: AppData, booking: Booking, occupations: AgendaOccupation[]): ReservationRow {
  const own = occupations.filter((item) => item.bookingRequestId === booking.id);
  const group = data.classes.find((item) => item.id === booking.classGroupId);
  const groupName = [...new Set([group?.code, group?.name].filter(Boolean))].join(" · ") || "Sem turma";
  return {
    key: `r${booking.id}`, date: own[0]?.date ?? booking.startsAt,
    teacher: data.teachers.find((item) => item.id === booking.teacherId)?.displayName ?? "Instrutor ausente",
    group: `${groupName}${own.length > 1 ? ` · ${own.length} datas` : ""}`,
    unit: booking.curricularUnitName ?? "UC não informada",
    modality: own.some(isEad) || booking.recurringEadWeekday != null ? "Presencial com dia EAD" : "Presencial",
    room: booking.status === "Pendente" ? "Aguardando escolha" : currentBookingRooms(booking, data.rooms),
    shift: shiftOf(data, booking)?.name ?? booking.startsAt.slice(11, 16), status: bookingStatus(bookingDisplayStatus(booking)),
  };
}

export function ReservationsTab({ semester, user, occupations, loading, onOpenBookings, children, composerVisible }: {
  semester: Semester; user: User; occupations: AgendaOccupation[]; loading: boolean; onOpenBookings?: (id: number) => void; children: ReactNode; composerVisible?: boolean;
}) {
  const dailyList = useRef<HTMLDetailsElement>(null);
  const { data } = useData();
  const admin = user.roles.includes("Admin");
  const [filters, setFilters] = useState(emptyFilters);
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const all = semesterBookings(data.bookings, semester).sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.id - b.id);
  const visible = all.map(booking => ({ booking, row: bookingRow(data, booking, occupations) })).filter(({ booking, row }) =>
    (!filters.classId || String(booking.classGroupId) === filters.classId) &&
    (!filters.teacherId || booking.teacherId === filters.teacherId) &&
    (!filters.status || bookingDisplayStatus(booking) === filters.status) &&
    (!filters.modality || (filters.modality === "ead") === (row.modality !== "Presencial")));
  const selected = all.find(item => item.id === selectedId);
  const selectedOccurrences = selected ? occupations.filter(item => item.bookingRequestId === selected.id) : [];
  const selectedHours = selectedOccurrences.reduce<number | null>((sum, item) => {
    const hours = data.shifts.find(shift => shift.id === item.shiftId)?.pedagogicalHours;
    return sum === null || !hours ? null : sum + hours;
  }, 0);
  const conflicts = selectedOccurrences.flatMap(item => item.conflicts.map((conflict, index) => ({
    key: `${item.id}-${index}`, date: item.date, message: conflictText[conflict] ?? conflict,
  })));
  const filterCount = Object.values(filters).filter(Boolean).length;
  const select = (label: string, key: keyof typeof filters, allLabel: string, options: [string, string][]) =>
    <label><span>{label}</span><select className="field" aria-label={`Filtrar ${label.toLowerCase()} da reserva`} value={filters[key]}
      onChange={event => setFilters(current => ({ ...current, [key]: event.target.value }))}>
      <option value="">{allLabel}</option>{options.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
    </select></label>;
  const { button: filtersButton, popover: filtersPopover, setOpen: setFiltersOpen } = usePlanningFilters({
    id: "daily-reservation-filters-panel", label: "Filtros das reservas", count: filterCount,
    onClear: () => setFilters(emptyFilters),
    onApply: () => { if (dailyList.current) dailyList.current.open = true; },
    children: <>
      {admin && select("Instrutor", "teacherId", "Todos", data.teachers.map(item => [item.id, item.displayName]))}
      {select("Turma", "classId", "Todas", data.classes.filter(item => item.semesterId === semester.id).map(item => [String(item.id), item.code || item.name]))}
      {select("Situação", "status", "Todas", ["Pendente", "Aprovada", "Rejeitada", "Cancelada"].map(item => [item, bookingStatus(item).label]))}
      {select("Modalidade", "modality", "Todas", [["presencial", "Presencial"], ["ead", "Com dia EAD"]])}
    </>,
  });
  useEffect(() => {
    if (composerVisible && dailyList.current) {
      dailyList.current.open = false;
      setFiltersOpen(false);
    }
  }, [composerVisible, setFiltersOpen]);

  return <div className="planning-request-flow">
    {children}
    {filtersPopover}
    <details ref={dailyList} className="courses-panel planning-section planning-list planning-daily-list"
      onToggle={event => { if (!event.currentTarget.open) setFiltersOpen(false); }}>
      <summary className="planning-list-heading">
        <span className="min-w-0">Reservas cotidianas <small className="block text-xs font-normal text-muted-ink" role="status">
          {filterCount ? `${visible.length} de ${all.length} reservas` : `${all.length} ${all.length === 1 ? "reserva" : "reservas"}`}
        </small></span>
        {filtersButton}
        <ChevronDown size={20} aria-hidden="true" />
      </summary>
      <div className="planning-section-body sgp-proposals planning-review-scroll" role="region" aria-label="Lista de reservas cotidianas" tabIndex={0}>
        {loading && <p role="status" className="planning-empty">Consultando ocorrências…</p>}
        {!visible.length && <p className="planning-empty">{all.length ? "Nenhuma reserva corresponde aos filtros." : "Nenhuma reserva neste semestre."}</p>}
        {visible.map(({ booking, row }) => <article key={booking.id} className="reservation-panel sgp-proposal cursor-pointer"
          onClick={event => {
            if ((event.target as HTMLElement).closest("button, a")) return;
            event.currentTarget.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')?.focus();
            setSelectedId(booking.id);
          }}>
            <header className="reservation-panel-head">
              <div className="min-w-0 [overflow-wrap:anywhere]">
                <h4 className="!text-base font-semibold">{row.group} · {booking.curricularUnitName || booking.reason || row.unit}</h4>
                <small className="!text-sm">{row.teacher} · {row.room}</small>
                <small className="!text-sm tabular-nums">{dateLabel(booking.startsAt)}{booking.repeatUntil && ` a ${dateLabel(booking.repeatUntil)}`} · {booking.startsAt.slice(11, 16)}–{booking.endsAt.slice(11, 16)}{row.modality !== "Presencial" && " · Com dia EAD"}</small>
              </div>
              <div className="planning-proposal-actions">
                <span className={`pill planning-reference-status ${row.status.tone}`}>{row.status.label}</span>
                <button type="button" className="course-secondary" aria-haspopup="dialog"
                  aria-label={`Ver detalhes da reserva de ${row.group}, ${booking.curricularUnitName || booking.reason}, ${dateLabel(booking.startsAt)}, ${booking.startsAt.slice(11, 16)}–${booking.endsAt.slice(11, 16)}, ${row.status.label}`} onClick={() => setSelectedId(booking.id)}>Ver detalhes</button>
              </div>
            </header>
          </article>)}
      </div>
    </details>
    {selected && createPortal(<BookingDetailsModal booking={selected} onClose={() => setSelectedId(null)}
      agendaDetails={<>
        {selectedHours != null && selectedHours > 0 && <p className="text-sm text-muted-ink">Carga horária reservada no semestre: <strong className="text-ink">{formatNumber(selectedHours)} h</strong></p>}
        {conflicts.length > 0 && <section aria-label="Conflitos na agenda" className="space-y-2">
          <h3 className="font-semibold text-ink">Conflitos na agenda</h3>
          <ul className="space-y-1 text-sm text-ink">{conflicts.map(item => <li key={item.key}>{dateLabel(item.date)} · {item.message}</li>)}</ul>
        </section>}
      </>}
      actions={selected.status === "Pendente" && onOpenBookings ? <button type="button" className="btn-secondary" onClick={() => onOpenBookings(selected.id)}>Abrir em Reservas</button> : undefined} />, document.body)}
  </div>;
}
