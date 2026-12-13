import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Check,
  Pencil,
  Plus,
  Trash2,
  AlertTriangle,
  ChevronDown,
  Search,
  SlidersHorizontal,
  ArrowRight,
  MapPin,
  Monitor,
  Users,
} from "lucide-react";
import { useData } from "../lib/data";
import { ApiError, post, read } from "../lib/api";
import { dateTimeBR, dateBR, localDate, resultMessage, roomKind } from "../lib/utils";
import { semesterBookings, weekdayShort } from "../components/planning/data";
import { bookingGroupKey, datedBookings, groupBookings, groupDates } from "../lib/bookingGroups";
import {
  Badge,
  Card,
  Empty,
  Modal,
  Notice,
  Title,
  Checkbox,
  Field,
  useConfirmation,
} from "../components/UI";
import { BookingForm } from "../components/BookingForm";
import { RoomPickerFilters } from "../components/RoomPickerFilters";
import { RoomChoiceFacts } from "../components/RoomChoiceFacts";
import { AuditHistory } from "../components/AuditHistory";
import type {
  Booking,
  Suggestion,
  BookingAvailability,
  ConflictInfo,
  User,
} from "../types";

// Opção para reservas cujo período não cruza nenhum semestre cadastrado.
const outsideSemesters = "outside";

// Campo do cartão de reserva: nome da informação acima do valor.
function Info({ label, children, wide = false }: { label: string; children: ReactNode; wide?: boolean }) {
  return <div className={`min-w-0 ${wide ? "sm:col-span-2" : ""}`}>
    <dt className="text-xs font-semibold text-muted-ink">{label}</dt>
    <dd className="mt-0.5 break-words text-sm text-ink">{children}</dd>
  </div>;
}

function compatibilityLabel(room: Suggestion) {
  if (room.active === false) return "Inativo";
  if (room.compatible) return room.technicalFindings?.some(item => item.status === "Warning") ? "Compatível com avisos" : "Compatível";
  const findings = room.technicalFindings ?? [];
  if (findings.some(item => item.status === "UnmetCritical" || item.status === "Partial")) return "Requisitos não atendidos";
  if (findings.some(item => item.requirement === "requirements" && item.status === "Unknown")) return "Requisitos não cadastrados";
  if (findings.some(item => item.status === "Unknown")) return "Compatibilidade não comprovada";
  return "Requisitos não atendidos";
}

function roomResourceSummary(room: Suggestion) {
  if (room.active === false) return "Sala inativa";
  const warning = room.technicalFindings?.find(item => item.status !== "Met");
  if (warning) return warning.detail;
  return room.compatible ? "Atende aos recursos pedidos" : room.incompatibility || "Recursos precisam de atenção";
}

function operationalComputers(room: Suggestion) {
  return room.computerGroups?.length && room.computerGroups.every(group => group.operationalQuantity != null)
    ? room.computerGroups.reduce((sum, group) => sum + group.operationalQuantity!, 0) : null;
}

export function Bookings({
  user,
  reloadAgenda,
  focusId,
}: {
  user: User;
  reloadAgenda: () => Promise<void>;
  focusId?: number | null;
}) {
  const { data, reload } = useData();
  const ask = useConfirmation();
  const admin = user.roles.includes("Admin");
  const formState = useRef({ dirty: false, busy: false });
  const suggestionsRequest = useRef(0);
  const availabilityRequest = useRef(0);
  const [semesterChoice, setSemesterChoice] = useState("");
  const [query, setQuery] = useState("");
  const [teacherFilter, setTeacherFilter] = useState("");
  const [from, setFrom] = useState("");
  const [until, setUntil] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [form, setForm] = useState(false),
    [filter, setFilter] = useState("Todos");
  const [editing, setEditing] = useState<Booking | null>(null);
  const [returnToRoomChoice, setReturnToRoomChoice] = useState(false);
  const [booking, setBooking] = useState<Booking | null>(null),
    [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [selectedRoom, setSelectedRoom] = useState(""),
    [availability, setAvailability] = useState<BookingAvailability | null>(
      null,
    );
  const [roomSearch, setRoomSearch] = useState("");
  const [roomType, setRoomType] = useState("");
  const [onlyFreeRooms, setOnlyFreeRooms] = useState(false);
  const [replace, setReplace] = useState(false),
    [busy, setBusy] = useState(false);
  const [error, setError] = useState(""),
    [success, setSuccess] = useState("");
  const [detailId, setDetailId] = useState<number | null>(null);
  const [createdId, setCreatedId] = useState<number | null>(null);
  const [savedId, setSavedId] = useState<number | null>(null);
  const [openGroups, setOpenGroups] = useState<string[]>([]);
  // Sem escolha do usuário: semestre vigente, senão o próximo, senão o mais recente.
  const today = localDate(new Date());
  const semesters = [...data.semesters].sort((a, b) => a.startDate.localeCompare(b.startDate));
  const defaultSemester = semesters.find((item) => item.endDate.slice(0, 10) >= today) ?? semesters[semesters.length - 1];
  const semesterId = semesterChoice || String(defaultSemester?.id ?? "");
  const semester = semesters.find((item) => String(item.id) === semesterId);
  const outside = data.bookings.filter((item) => !semesters.some((period) => semesterBookings([item], period).length));
  const scoped = !semesters.length ? data.bookings : semester ? semesterBookings(data.bookings, semester) : outside;
  function changeSemester(value: string) {
    setSemesterChoice(value); setFrom(""); setUntil("");
  }
  /** Mantém visível na lista uma reserva aberta por outra tela, criada ou editada. */
  function showSemesterOf(item: Booking) {
    const matches = semesters.filter((period) => semesterBookings([item], period).length);
    if (matches.some((period) => String(period.id) === semesterId)) return;
    changeSemester(matches.length ? String(matches[0].id) : outsideSemesters);
  }
  useEffect(() => {
    if (!focusId) return;
    setFilter("Todos");
    setQuery(""); setTeacherFilter(""); setFrom(""); setUntil("");
    const focused = data.bookings.find((item) => item.id === focusId);
    if (focused) {
      showSemesterOf(focused);
      const key = bookingGroupKey(focused);
      setOpenGroups((current) => current.includes(key) ? current : [...current, key]);
    }
    const timer = window.setTimeout(() => document.getElementById("booking-" + focusId)?.scrollIntoView({ block: "center" }), 0);
    return () => window.clearTimeout(timer);
  }, [focusId, data.bookings]);
  useEffect(() => {
    if (createdId === null) return;
    const created = data.bookings.find((item) => item.id === createdId);
    if (created) {
      setCreatedId(null);
      showSemesterOf(created);
      void choose(created);
    }
  }, [createdId, data.bookings]);
  useEffect(() => {
    if (savedId === null) return;
    const saved = data.bookings.find((item) => item.id === savedId);
    if (saved) {
      setSavedId(null);
      showSemesterOf(saved);
    }
  }, [savedId, data.bookings]);
  async function closeForm() {
    if (formState.current.busy) return;
    if (formState.current.dirty && !await ask({ title: "Descartar alterações?",
      message: "Os dados preenchidos ainda não foram salvos. Deseja descartar as alterações?",
      confirmLabel: "Descartar alterações", danger: true })) return;
    setForm(false); setEditing(null); setReturnToRoomChoice(false); formState.current = { dirty: false, busy: false };
  }
  function closeChoice() {
    if (confirming) return;
    suggestionsRequest.current++; availabilityRequest.current++;
    setBooking(null); setAvailability(null); setSuggestions([]); setSelectedRoom("");
    setReplace(false); setBusy(false); setError("");
  }
  function closeRoom() {
    if (confirming) return;
    availabilityRequest.current++;
    setSelectedRoom(""); setAvailability(null); setReplace(false); setBusy(false); setError("");
  }
  function editFromRoomChoice(item: Booking) {
    closeChoice();
    formState.current = { dirty: false, busy: false };
    setReturnToRoomChoice(true);
    setEditing(item);
  }
  const acceptedDates =
    availability?.days
      .filter(
        (d) =>
          d.available ||
          (replace &&
            booking?.classGroupId != null &&
            !d.calendarReason &&
            !d.availabilityReason &&
            d.conflicts.length === 1 &&
            d.conflicts[0].teacherId === booking.teacherId &&
            d.conflicts[0].classGroupId === booking.classGroupId),
      )
      .map((d) => d.start.slice(0, 10)) ?? [];
  const teacher = (id: string | null) =>
    data.teachers.find((t) => t.id === id)?.displayName ||
    "Instrutor não identificado";
  const turma = (id: number | null) =>
    data.classes.find((c) => c.id === id)?.name || "Turma não informada";
  // Título do cartão na lista; reservas sem turma continuam identificadas pela atividade.
  const cardTitle = (b: Booking) => b.classGroupId
    ? `Turma: ${data.classes.find((c) => c.id === b.classGroupId)?.name || "não informada"}`
    : b.reason;
  function conflicts(list: ConflictInfo[]) {
    return list
      .map(
        (c) =>
          `${dateBR(c.startsAt)} — ${teacher(c.teacherId)} / ${turma(c.classGroupId)}`,
      )
      .join("; ");
  }
  async function choose(b: Booking) {
    if (b.status !== "Pendente") return;
    const request = ++suggestionsRequest.current;
    availabilityRequest.current++;
    setBooking(b);
    setBusy(true);
    setError("");
    setAvailability(null);
    setSelectedRoom("");
    setRoomSearch(""); setRoomType(""); setOnlyFreeRooms(false);
    setSuggestions([]);
    setReplace(false);
    try {
      const found = await read<Suggestion[]>(`/bookings/${b.id}/suggestions`);
      if (request === suggestionsRequest.current) setSuggestions(found);
    } catch (e) {
      if (request === suggestionsRequest.current) setError(resultMessage(e));
    } finally {
      if (request === suggestionsRequest.current) setBusy(false);
    }
  }
  async function selectRoom(id: string, preserveError = false) {
    if (!booking) return;
    const request = ++availabilityRequest.current;
    setSelectedRoom(id);
    setAvailability(null);
    if (!preserveError) { setError(""); setReplace(false); }
    if (!id) return;
    setBusy(true);
    try {
      const found = await read<BookingAvailability>(
          `/bookings/${booking.id}/availability?roomId=${id}`,
        );
      if (request === availabilityRequest.current) setAvailability(found);
    } catch (e) {
      if (request === availabilityRequest.current)
        setError((current) => preserveError && current ? `${current} Não foi possível atualizar a disponibilidade: ${resultMessage(e)}` : resultMessage(e));
    } finally {
      if (request === availabilityRequest.current) setBusy(false);
    }
  }
  async function confirm() {
    if (!booking || !selectedRoom || !availability || busy || confirming || !acceptedDates.length) return;
    const chosen = suggestions.find((s) => s.id === Number(selectedRoom));
    if (!chosen) return;
    const missing = availability.total - acceptedDates.length;
    const excludedDates = availability.days.filter((day) => !acceptedDates.includes(day.start.slice(0, 10)));
    const resourceWarnings = (chosen.technicalFindings ?? []).filter(item => item.status === "Warning");
    const explanation = `Sala: ${chosen.name}\nTurma: ${turma(booking.classGroupId)}\n${admin ? `Instrutor: ${teacher(booking.teacherId)}\n` : ""}Horário: ${booking.startsAt.slice(11, 16)}–${booking.endsAt.slice(11, 16)}\n\n${acceptedDates.length} data(s) para confirmar:\n${acceptedDates.map(dateBR).join(", ")}${missing ? `\n\n${missing} data(s) ficarão de fora:\n${excludedDates.map((day) => dateBR(day.start)).join(", ")}` : ""}${replace ? "\n\nAs alocações elegíveis deste instrutor e desta turma serão substituídas nas datas selecionadas." : ""}`;
    const warningsSummary = resourceWarnings.length ? `\n\nAvisos de recursos:\n${resourceWarnings.map(item => item.detail).join("\n")}` : "";
    if (!await ask({ title: "Confirmar reserva", message: explanation + warningsSummary, confirmLabel: `Confirmar ${acceptedDates.length} ${acceptedDates.length === 1 ? "data" : "datas"}` })) return;
    setConfirming(true);
    setBusy(true);
    setError("");
    try {
      const send = (acceptedTechnicalReasons?: string[]) => post<{
        reservedCount: number;
        unavailableDates: unknown[];
        replacedOccupationIds: number[];
        technicalWarnings?: string[];
      }>(`/bookings/${booking.id}/confirm`, {
        acceptedTechnicalReasons,
        roomId: Number(selectedRoom),
        confirmPartial: missing > 0,
        replaceOwnClassBooking: replace,
        expectedAvailableDates: booking.curricularUnitId != null || booking.curricularCapabilityId != null
          ? acceptedDates
          : undefined,
      });
      let result;
      try { result = await send(); }
      catch (error) {
        const reasons = error instanceof ApiError ? (error.details as { technicalReasons?: string[] })?.technicalReasons : undefined;
        if (!reasons?.length) throw error;
        const accepted = await ask({ title: "Este ambiente não atende a todos os requisitos",
          message: `A sala selecionada apresenta as seguintes incompatibilidades:\n${reasons.map(r => `\u2022 ${r}`).join("\n")}\nVocê deseja confirmar a reserva mesmo assim?`, confirmLabel: "Confirmar mesmo assim" });
        if (!accepted) return;
        result = await send(reasons);
      }
      await reload();
      await reloadAgenda();
      setBooking(null);
      setAvailability(null);
      setSuccess(
        [
          result.reservedCount === 1 ? "1 data confirmada." : `${result.reservedCount} datas confirmadas.`,
          result.unavailableDates.length > 0 && `Ficaram de fora: ${result.unavailableDates.length}.`,
          result.replacedOccupationIds.length > 0 && `Alocações substituídas: ${result.replacedOccupationIds.length}.`,
          ...(result.technicalWarnings ?? []).map(warning => `Aviso: ${warning}`),
        ].filter(Boolean).join(" "),
      );
    } catch (e) {
      const technical = e instanceof ApiError ? (e.details as { findings?: Suggestion["technicalFindings"] })?.findings : undefined;
      setError([resultMessage(e), ...(technical ?? []).filter(item => item.status !== "Met").map(item => item.detail)].join(" "));
      if (booking) await selectRoom(selectedRoom, true);
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }
  async function discard(id: number) {
    if (!await ask({ title: "Descartar solicitação", message: "Esta solicitação ainda não confirmada será descartada. As reservas já confirmadas não serão alteradas.", confirmLabel: "Descartar solicitação", danger: true }))
      return;
    setBusy(true);
    try {
      await post(`/bookings/${id}/reject`);
      await reload();
      setSuccess("Solicitação descartada.");
    } catch (e) {
      setError(resultMessage(e));
    } finally {
      setBusy(false);
    }
  }
  const order: Record<string, number> = { Pendente: 0, Aprovada: 1, Rejeitada: 2 };
  const labels: Record<string, string> = { Todos: "Todas", Pendente: "Aguardando sala", Aprovada: "Confirmada", Rejeitada: "Descartada" };
  const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR");
  const matching = scoped.filter((b) => (!teacherFilter || b.teacherId === teacherFilter) &&
    (!from || (b.repeatUntil ?? b.startsAt.slice(0, 10)) >= from) && (!until || b.startsAt.slice(0, 10) <= until) &&
    normalize([b.reason, turma(b.classGroupId), data.classes.find(c => c.id === b.classGroupId)?.code,
      b.curricularUnitName, b.curricularCapabilityDescription, data.rooms.find(r => r.id === b.approvedRoomId)?.name,
      ...(b.occurrences ?? []).filter(item => !item.cancelledAtUtc).map(item => item.roomName),
      admin ? teacher(b.teacherId) : ""].filter(Boolean).join(" ")).includes(normalize(query.trim())));
  const list = matching.filter((b) => filter === "Todos" || b.status === filter)
    .sort((a, b) => (order[a.status] ?? 3) - (order[b.status] ?? 3) || a.startsAt.localeCompare(b.startsAt));
  const selected = suggestions.find((s) => s.id === Number(selectedRoom));
  const possiblyAvailable = acceptedDates.length;
  const roomOptions = new Map(data.rooms.map((room) => [room.id, room]));
  const kindOf = (room: Suggestion) => room.kind ?? roomOptions.get(room.id)?.kind ?? "";
  const roomKinds = [...new Set(suggestions.map(kindOf).filter(Boolean))];
  const normalizeRoomSearch = (value: string) => value.toLocaleLowerCase("pt-BR").normalize("NFD").replace(/\p{M}/gu, "");
  const filteredRooms = suggestions.filter(room => normalizeRoomSearch(`${roomOptions.get(room.id)?.code ?? ""} ${room.name} ${room.location}`)
    .includes(normalizeRoomSearch(roomSearch.trim())) && (!roomType || kindOf(room) === roomType) &&
    (!onlyFreeRooms || room.availableOccurrences > 0))
    .sort((a, b) => Number(b.active !== false) - Number(a.active !== false) ||
      Number(b.available) - Number(a.available) || Number(b.availableOccurrences > 0) - Number(a.availableOccurrences > 0) ||
      Number(b.compatible) - Number(a.compatible));
  const recommendedRoom = suggestions.find(room => room.active !== false && room.available && room.compatible &&
    !room.technicalFindings?.some(item => item.status !== "Met"));
  const technicalBlocked = !!selected && !selected.compatible && selected.technicalExceptionAvailable === false;
  const roomWarnings = selected?.technicalFindings?.filter(item => item.status !== "Met") ?? [];
  const detail = data.bookings.find((item) => item.id === detailId);
  const detailClass = data.classes.find((item) => item.id === detail?.classGroupId);
  const detailResources = detail ? [detail.needsProjector && "Projetor", detail.needsTeacherComputer && "Computador do instrutor",
    detail.needsStudentComputers && "Computadores para alunos", detail.needsDedicatedGpu && "GPU dedicada",
    (detail.needsStudentComputers || detail.softwareIds.length > 0) && detail.minRamGb > 0 && `${detail.minRamGb} GB RAM`,
    ...detail.softwareIds.map(id => data.software.find(item => item.id === id)?.name ?? "Software registrado"),
    ...(detail.resources ?? []).map(item => `${item.quantity} × ${item.name} · ${item.category}`)].filter(Boolean) : [];
  const replaceable = availability?.days.some((day) => booking?.classGroupId != null && !day.calendarReason &&
    !day.availabilityReason && day.conflicts.length === 1 && day.conflicts[0].teacherId === booking.teacherId &&
    day.conflicts[0].classGroupId === booking.classGroupId) ?? false;
  const unavailableDays = availability?.days.filter((day) => !acceptedDates.includes(day.start.slice(0, 10))) ?? [];
  const filterCount = Number(!!teacherFilter) + Number(!!from) + Number(!!until);
  const clearFilters = () => { setFilter("Todos"); setQuery(""); setTeacherFilter(""); setFrom(""); setUntil(""); };
  const fieldGrid = "grid min-w-0 flex-1 gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-4";
  const subjectFields = (b: Booking) => <>
    {b.curricularUnitId && <Info label="Unidade curricular" wide>{b.curricularUnitName || "Unidade curricular registrada"}</Info>}
    {b.curricularCapabilityId != null && b.curricularCapabilityDescription && <Info label="Capacidade" wide>{b.curricularCapabilityDescription}</Info>}
  </>;
  const allocationFields = (b: Booking) => <>
    {admin && <Info label="Instrutor">{teacher(b.teacherId)}</Info>}
    {b.approvedRoomId && <Info label="Sala">{currentRooms([b])}</Info>}
    {b.classGroupId && b.reason !== "Aula" && <Info label="Atividade">{b.reason}</Info>}
  </>;
  function currentRooms(bookings: Booking[]) {
    const names = bookings.flatMap(item => item.occurrences !== undefined
      ? item.occurrences.filter(occurrence => !occurrence.cancelledAtUtc).map(occurrence => occurrence.roomName)
      : item.approvedRoomId ? [roomOptions.get(item.approvedRoomId)?.name ?? "Sala registrada"] : []);
    return [...new Set(names)].join(", ") || (bookings.some(item => item.status === "Aprovada") ? "Nenhuma data ativa" : "Nenhuma sala confirmada");
  }
  function renderBooking(b: Booking) {
    return <article key={b.id} onClick={(event) => {
        if ((event.target as HTMLElement).closest("button, a")) return;
        event.currentTarget.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')?.focus();
        setDetailId(b.id); setError("");
      }}><Card className={`card-interactive cursor-pointer p-4 sm:p-5 ${focusId === b.id ? "ring-2 ring-skybrand-500" : ""}`}>
        <span id={`booking-${b.id}`} />
        <div className="flex flex-col items-start gap-2 sm:flex-row sm:justify-between sm:gap-3">
          <div className="min-w-0 w-full flex-1 space-y-1 sm:w-auto">
            <h2 className="break-words font-semibold text-ink"><button type="button" aria-haspopup="dialog"
              aria-label={`Abrir detalhes da reserva #${b.id}: ${cardTitle(b)}`}
              className="rounded text-left underline decoration-line underline-offset-4 hover:decoration-current focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500"
              onClick={(event) => { event.currentTarget.focus(); setDetailId(b.id); setError(""); }}>{cardTitle(b)}</button></h2>
          </div>
          <Badge status={b.status} label={labels[b.status]} />
        </div>
        <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <dl className={fieldGrid}>
          {subjectFields(b)}
          <Info label={b.repeatUntil ? "Período" : "Data"}><span className="tabular-nums">{dateBR(b.startsAt)}{b.repeatUntil && ` a ${dateBR(b.repeatUntil)}`}</span></Info>
          <Info label="Horário"><span className="tabular-nums">{b.startsAt.slice(11, 16)}–{b.endsAt.slice(11, 16)}</span></Info>
          {b.recurrence !== "Nenhuma" && <Info label="Repetição">Semanal: {["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].filter((_, day) => b.weekdaysMask ? (b.weekdaysMask & (1 << day)) !== 0 : day === new Date(b.startsAt).getDay()).join(", ")}</Info>}
          {b.recurrence === "Nenhuma" && b.repeatUntil && <Info label="Repetição">Datas específicas no período</Info>}
          {allocationFields(b)}
        </dl>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
          {b.status === "Pendente" && <button type="button" className="btn-primary" disabled={busy} onClick={() => void choose(b)}>Escolher sala</button>}
        </div>
        </div>
      </Card></article>;
  }
  return (
    <>
      <Title title={admin ? "Reservas de salas" : "Minhas reservas"}
        subtitle={admin ? "Acompanhe as reservas por turma e instrutor." : "Confira suas salas e conclua as reservas que aguardam escolha."}
        action={<button type="button" className="btn-primary" onClick={() => {
          formState.current = { dirty: false, busy: false }; setForm(true); setError("");
        }}><Plus size={17} aria-hidden="true" />Nova reserva</button>} />
      {error && !booking && !detail && <div className="mb-4"><Notice message={error} onClose={() => setError("")} /></div>}
      {success && <div className="mb-4"><Notice type="success" message={success} onClose={() => setSuccess("")} /></div>}
      <Card className="mb-5 space-y-4 p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          {semesters.length > 0 && <label className="min-w-0 sm:w-64"><span className="field-label">Semestre</span>
            <select className="field" value={semesterId} onChange={(event) => changeSemester(event.target.value)}>
              {[...semesters].reverse().map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              {(outside.length > 0 || semesterId === outsideSemesters) && <option value={outsideSemesters}>Fora dos semestres cadastrados</option>}
            </select>
          </label>}
          <label className="relative min-w-0 flex-1"><span className="field-label">Buscar reserva</span>
            <Search size={17} aria-hidden="true" className="absolute bottom-3 left-3 text-muted-ink" />
            <input type="search" className="field !pl-10" value={query} onChange={(event) => setQuery(event.target.value)}
              placeholder={admin ? "Turma, UC, sala ou instrutor" : "Turma, UC ou sala"} />
          </label>
          <details className="relative sm:shrink-0">
            <summary className="btn-secondary min-h-11 cursor-pointer list-none"><SlidersHorizontal size={17} aria-hidden="true" />Filtros{filterCount > 0 && <span>({filterCount})</span>}<ChevronDown size={16} aria-hidden="true" /></summary>
            <div className="mt-3 space-y-3 rounded-panel border border-line bg-surface p-4 sm:absolute sm:right-0 sm:z-20 sm:w-80 sm:shadow-soft">
              {admin && <Field label="Instrutor"><select className="field" value={teacherFilter} onChange={(event) => setTeacherFilter(event.target.value)}>
                <option value="">Todos os instrutores</option>{data.teachers.map((item) => <option key={item.id} value={item.id}>{item.displayName}</option>)}
              </select></Field>}
              <Field label="Período a partir de"><input type="date" className="field" value={from} min={semester?.startDate.slice(0, 10)} max={until || semester?.endDate.slice(0, 10)} onChange={(event) => setFrom(event.target.value)} /></Field>
              <Field label="Período até"><input type="date" className="field" value={until} min={from || semester?.startDate.slice(0, 10)} max={semester?.endDate.slice(0, 10)} onChange={(event) => setUntil(event.target.value)} /></Field>
              <button type="button" className="btn-quiet" onClick={clearFilters}>Limpar filtros</button>
            </div>
          </details>
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar reservas por situação">
          {["Todos", "Pendente", "Aprovada", "Rejeitada"].map((status) => <button key={status} type="button" aria-pressed={filter === status}
            onClick={() => setFilter(status)} className={filter === status ? "btn-primary" : "btn-secondary"}>
            {status === "Aprovada" ? "Confirmadas" : status === "Rejeitada" ? "Descartadas" : labels[status]}
            <span className="tabular-nums">({status === "Todos" ? matching.length : matching.filter(b => b.status === status).length})</span>
          </button>)}
        </div>
      </Card>
      {semester && <p className="mb-1 text-sm text-muted-ink">{semester.name}: {dateBR(semester.startDate)} a {dateBR(semester.endDate)}</p>}
      <p role="status" className="mb-3 text-sm text-muted-ink">{list.length} {list.length === 1 ? "reserva encontrada" : "reservas encontradas"}</p>
      {!list.length ? <Card className="p-4"><Empty title={data.bookings.length ? "Nenhuma reserva encontrada" : "Sem reservas"}
        text={data.bookings.length ? scoped.length ? "Ajuste a busca ou os filtros para encontrar a reserva." : "Não há reservas neste semestre. Selecione outro semestre." : "Crie uma reserva para organizar os espaços da sua turma."} />
        {scoped.length > 0 && <div className="flex justify-center pb-4"><button type="button" className="btn-secondary" onClick={clearFilters}>Limpar filtros</button></div>}
      </Card> : <div className="grid gap-3">{groupBookings(list).map(({ key, items }) => {
        if (items.length === 1) return renderBooking(items[0]);
        const [first] = items;
        const dates = groupDates(items);
        const title = cardTitle(first);
        return <section key={key} aria-label={`Reservas agrupadas: ${title}`} className="min-w-0 space-y-3">
          <Card className="p-4 sm:p-5">
            <div className="flex flex-col items-start gap-2 sm:flex-row sm:justify-between sm:gap-3">
              <div className="min-w-0 w-full flex-1 space-y-1 sm:w-auto">
                <h2 className="break-words font-semibold text-ink">{title}</h2>
              </div>
              <Badge status={first.status} label={labels[first.status]} />
            </div>
            <dl className={`mt-3 ${fieldGrid}`}>
              {subjectFields(first)}
              <Info label="Quantidade">{dates.length} {dates.length === 1 ? "data solicitada" : "datas solicitadas"} em {items.length} reservas</Info>
              <Info label="Horário"><span className="tabular-nums">{first.startsAt.slice(11, 16)}–{first.endsAt.slice(11, 16)}</span></Info>
              {admin && <Info label="Instrutor">{teacher(first.teacherId)}</Info>}
              {first.approvedRoomId && <Info label="Salas">{currentRooms(items)}</Info>}
              {first.classGroupId && first.reason !== "Aula" && <Info label="Atividade">{first.reason}</Info>}
            </dl>
            <details className="group mt-3" open={openGroups.includes(key)} onToggle={(event) => {
              const open = event.currentTarget.open;
              setOpenGroups((current) => open === current.includes(key) ? current : open ? [...current, key] : current.filter((item) => item !== key));
            }}>
              <summary className="btn-quiet min-h-11 cursor-pointer list-none">Datas solicitadas ({dates.length})<ChevronDown size={16} aria-hidden="true" className="group-open:rotate-180" /></summary>
              <p className="mt-2 text-xs text-muted-ink">Selecione uma data para ver os detalhes e as ações da reserva.</p>
              <ul aria-label="Datas solicitadas" className="mt-2 flex flex-wrap gap-2">{datedBookings(items).map(({ date, item, first: isFirst }) =>
                <li key={`${item.id}-${date}`} id={isFirst ? `booking-${item.id}` : undefined}>
                  <button type="button" aria-haspopup="dialog" aria-label={`Abrir detalhes da reserva #${item.id}: ${weekdayShort(date)}, ${dateBR(date)}`}
                    className={`min-h-11 rounded-panel border border-line bg-canvas px-3 py-1 text-sm tabular-nums text-ink hover:border-current focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500 ${focusId === item.id ? "ring-2 ring-skybrand-500" : ""}`}
                    onClick={(event) => { event.currentTarget.focus(); setDetailId(item.id); setError(""); }}>{weekdayShort(date)}, {dateBR(date)}</button>
                </li>)}</ul>
            </details>
          </Card>
        </section>;
      })}</div>}
      {detail && <Modal title={`Detalhes da reserva #${detail.id}`} width="max-w-3xl" onClose={() => { if (!busy) setDetailId(null); }}>
        <div className="space-y-5">
          {error && <Notice message={error} />}
          <div className="space-y-2">
            <Badge status={detail.status} label={labels[detail.status]} />
            <h3 className="break-words font-semibold text-ink">{detailClass?.code && `${detailClass.code} · `}{turma(detail.classGroupId)}</h3>
            {detail.curricularUnitId && <p className="break-words text-sm text-ink">{detail.curricularUnitName || "Unidade curricular registrada"}</p>}
            {detail.curricularCapabilityId != null && detail.curricularCapabilityDescription && <p className="break-words text-sm text-muted-ink">{detail.curricularCapabilityDescription}</p>}
          </div>
          <dl className="grid gap-4 rounded-panel border border-line bg-canvas p-4 text-sm sm:grid-cols-2">
            <div className="min-w-0"><dt className="text-muted-ink">Instrutor responsável</dt><dd className="break-words font-medium text-ink">{teacher(detail.teacherId)}</dd></div>
            <div className="min-w-0"><dt className="text-muted-ink">Sala atual</dt><dd className="break-words font-medium text-ink">{detail.status === "Pendente" ? "Aguardando escolha" : currentRooms([detail])}</dd></div>
            {detail.approvedRoomId && detail.occurrences?.some(item => item.roomId !== detail.approvedRoomId) && <div className="min-w-0"><dt className="text-muted-ink">Sala aprovada inicialmente</dt><dd className="break-words font-medium text-ink">{roomOptions.get(detail.approvedRoomId)?.name ?? "Sala registrada"}</dd></div>}
            <div className="min-w-0"><dt className="text-muted-ink">Período solicitado</dt><dd className="break-words font-medium text-ink">{dateBR(detail.startsAt)}{detail.repeatUntil && ` a ${dateBR(detail.repeatUntil)}`}</dd></div>
            <div><dt className="text-muted-ink">Horário</dt><dd className="font-medium text-ink">{detail.startsAt.slice(11, 16)}–{detail.endsAt.slice(11, 16)}</dd></div>
            <div><dt className="text-muted-ink">Alunos</dt><dd className="font-medium text-ink">{detail.students}</dd></div>
            <div className="min-w-0"><dt className="text-muted-ink">Semestre</dt><dd className="break-words font-medium text-ink">{data.semesters.find(item => item.id === detailClass?.semesterId)?.name ?? "Não informado"}</dd></div>
            <div className="min-w-0"><dt className="text-muted-ink">Frequência</dt><dd className="break-words font-medium text-ink">{detail.recurrence === "Nenhuma" ? detail.repeatUntil ? "Datas específicas" : "Data única" : `Semanal: ${["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].filter((_, day) => detail.weekdaysMask ? (detail.weekdaysMask & (1 << day)) !== 0 : day === new Date(detail.startsAt).getDay()).join(", ")}`}</dd></div>
            {detail.recurringEadWeekday != null && <div><dt className="text-muted-ink">Dia com EAD</dt><dd className="font-medium text-ink">{["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"][detail.recurringEadWeekday]}</dd></div>}
            <div className="min-w-0"><dt className="text-muted-ink">Atividade</dt><dd className="break-words font-medium text-ink">{detail.reason}</dd></div>
          </dl>
          {!!detail.occurrences?.length && <section aria-label="Salas por data" className="space-y-2">
            <h3 className="font-semibold text-ink">Salas por data</h3>
            <div className="overflow-hidden rounded-panel border border-line">
              <table className="w-full table-fixed text-left text-sm text-ink">
                <caption className="sr-only">Sala atual de cada data da reserva</caption>
                <thead className="bg-canvas"><tr className="border-b border-line"><th scope="col" className="w-28 p-3 sm:w-40">Data e horário</th><th scope="col" className="p-3">Sala atual</th></tr></thead>
                <tbody className="divide-y divide-line bg-surface">{detail.occurrences.map(item => <tr key={item.id}>
                  <th scope="row" className="p-3 align-top font-medium tabular-nums">{dateBR(item.startsAt)}<span className="mt-1 block text-xs font-normal text-muted-ink">{item.startsAt.slice(11, 16)}–{item.endsAt.slice(11, 16)}</span></th>
                  <td className="break-words p-3">{item.roomName}<span className="mt-1 block text-xs text-muted-ink">{item.cancelledAtUtc ? "Cancelada / liberada" : item.dayStatus === "Ead" ? "EAD · Sala mantida" : item.dayStatus === "NaoLetivo" ? "Não letivo · Sala mantida" : "Confirmada"}</span></td>
                </tr>)}</tbody>
              </table>
            </div>
          </section>}
          <section aria-label="Recursos solicitados" className="space-y-2 text-sm">
            <h3 className="font-semibold text-ink">Recursos solicitados</h3>
            <p className="break-words text-muted-ink">{detailResources.join(", ") || "Nenhum recurso adicional solicitado."}</p>
            {(detail.needsStudentComputers || detail.softwareIds.length > 0) && <p className="text-muted-ink">Potência mínima: {detail.minTier === "Alto" ? "Alta" : detail.minTier === "Intermediario" ? "Intermediária" : "Básica"}. {detail.studentsPerComputer} aluno(s) por computador.</p>}
            {detail.lessonPlanLink && /^https?:\/\//i.test(detail.lessonPlanLink) && <a href={detail.lessonPlanLink} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center rounded font-medium text-ink underline">Abrir plano de ensino</a>}
          </section>
          <details aria-label="Histórico da reserva" className="border-t border-line pt-3">
            <summary className="min-h-11 cursor-pointer rounded py-3 font-semibold text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500">Histórico da reserva</summary>
            <div className="pt-3 [overflow-wrap:anywhere]"><AuditHistory key={`${detail.id}-${detail.version}-${detail.status}`} type="Booking" id={detail.id} scrollable={false} /></div>
          </details>
          {detail.status === "Pendente" && <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-4">
              <button type="button" className="btn-quiet text-[var(--color-remove-ink)]" disabled={busy} onClick={() => void discard(detail.id)}><Trash2 size={15} aria-hidden="true" />Descartar</button>
              {(admin || detail.teacherId === user.id) && <button type="button" className="btn-secondary" disabled={busy} onClick={() => {
                formState.current = { dirty: false, busy: false }; setEditing(detail); setError("");
              }}><Pencil size={15} aria-hidden="true" />Editar</button>}
              <button type="button" className="btn-primary" disabled={busy} onClick={() => { setDetailId(null); void choose(detail); }}>Escolher sala</button>
          </div>}
        </div>
      </Modal>}
      {form && <Modal title="Criar reserva" onClose={() => void closeForm()}>
        <BookingForm user={user} onCancel={() => void closeForm()} onStateChange={(state) => { formState.current = state; }} onCreated={(id, qualificationWarning) => {
          setForm(false); formState.current = { dirty: false, busy: false }; setCreatedId(id);
          setSuccess("Solicitação criada. Escolha uma sala e confira as datas antes de confirmar." + (qualificationWarning ? " Habilitação para esta UC não cadastrada no perfil." : ""));
        }} />
      </Modal>}
      {editing && <Modal title={`Editar solicitação #${editing.id}`} onClose={() => void closeForm()}>
        <BookingForm key={editing.id} user={user} editing={editing} onCancel={() => void closeForm()} onStateChange={(state) => { formState.current = state; }} onCreated={() => {}} onSaved={() => {
          if (returnToRoomChoice) setCreatedId(editing.id);
          else setSavedId(editing.id);
          setEditing(null); formState.current = { dirty: false, busy: false }; setBooking(null); setAvailability(null); setSuggestions([]);
          setReturnToRoomChoice(false);
          setSuccess("Solicitação atualizada.");
        }} />
      </Modal>}
      {booking && <Modal title="Escolher sala" width="max-w-4xl" onClose={closeChoice}>
        <div className="space-y-5">
          <div className="flex items-center justify-between gap-3 rounded-panel border border-line bg-canvas p-4 text-sm">
            <div className="min-w-0 space-y-1 break-words">
              <h3 className="font-semibold text-ink">{turma(booking.classGroupId)}</h3>
              {booking.curricularUnitName && <p className="text-ink">{booking.curricularUnitName}</p>}
              <p className="text-muted-ink">{dateBR(booking.startsAt)}{booking.repeatUntil && ` a ${dateBR(booking.repeatUntil)}`} · {booking.startsAt.slice(11, 16)}–{booking.endsAt.slice(11, 16)} · {booking.students} alunos</p>
              {admin && <p className="text-muted-ink">Instrutor: {teacher(booking.teacherId)}</p>}
            </div>
            {(admin || booking.teacherId === user.id) && <button type="button" aria-haspopup="dialog" className="btn-secondary min-h-11 shrink-0" disabled={busy || confirming} onClick={() => editFromRoomChoice(booking)}>
              <Pencil size={15} aria-hidden="true" />Editar
            </button>}
          </div>
          {suggestions.length > 0 && <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
            <Field label="Buscar sala"><input type="search" className="field" placeholder="Nome, código ou localização" value={roomSearch} onChange={event => setRoomSearch(event.target.value)} /></Field>
            <RoomPickerFilters count={Number(!!roomType) + Number(onlyFreeRooms)}>
                <Field label="Tipo de sala"><select className="field" value={roomType} onChange={event => setRoomType(event.target.value)}>
                  <option value="">Todos os tipos</option>{roomKinds.map(kind => <option key={kind} value={kind}>{roomKind(kind)}</option>)}
                </select></Field>
                <Checkbox label="Com pelo menos uma data disponível" checked={onlyFreeRooms} onChange={setOnlyFreeRooms} />
            </RoomPickerFilters>
          </div>}
          {error && !selectedRoom && <div className="space-y-2"><Notice message={error} /><button type="button" className="btn-secondary" disabled={busy || confirming} onClick={() => void choose(booking)}>Tentar novamente</button></div>}
          {busy && !selectedRoom && <p role="status" className="text-sm text-muted-ink">Consultando disponibilidade…</p>}
          <div className="grid gap-3 sm:grid-cols-2" aria-label="Ambientes sugeridos para a reserva">
            {filteredRooms.map((s) => <button key={s.id} type="button" aria-haspopup="dialog" aria-expanded={selectedRoom === String(s.id)} disabled={busy || confirming}
              onClick={() => void selectRoom(String(s.id))}
              className={`room-choice min-w-0 space-y-3 rounded-panel border bg-surface p-4 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500 ${selectedRoom === String(s.id) ? "border-skybrand-500 bg-canvas ring-1 ring-skybrand-500" : "border-line hover:border-skybrand-500"}`}>
              <p className="break-words text-lg font-semibold text-ink">{roomOptions.get(s.id)?.code && `${roomOptions.get(s.id)?.code} · `}{s.name}</p>
              {s.id === recommendedRoom?.id && <span className="inline-block rounded-control border border-line bg-canvas px-2 py-1 text-sm font-medium text-ink">Recomendada</span>}
              <RoomChoiceFacts location={[kindOf(s) && roomKind(kindOf(s)), s.location].filter(Boolean).join(" · ")} seats={s.seats}
                computers={operationalComputers(s)}
                free={s.available} partial={s.availableOccurrences > 0}
                availability={s.available ? "Livre em todas as datas" : s.availableOccurrences > 0 ? `Livre em ${s.availableOccurrences} de ${s.totalOccurrences} datas` : "Indisponível nas datas escolhidas"}
                warning={s.compatible && !s.technicalFindings?.some(item => item.status !== "Met") && s.active !== false ? undefined : roomResourceSummary(s)}
                resources={(s.technicalFindings ?? []).flatMap(item => {
                  const label = item.requirement === "projector" ? "Projetor" : item.requirement === "teacherComputer" ? "PC do instrutor" :
                    item.requirement === "computers" ? "Computadores" : item.requirement.startsWith("resource:") ? item.requirement.split(":").slice(2).join(":") :
                    item.requirement.startsWith("software:") ? data.software.find(software => software.id === Number(item.requirement.split(":")[1]))?.name : undefined;
                  return label ? [{ label, met: item.status === "Met" }] : [];
                })} />
              <span className="room-choice-action">Ver sala<ArrowRight size={18} aria-hidden="true" /></span>
            </button>)}
          </div>
          {!suggestions.length && !busy && !error && <Empty title="Nenhuma sala cadastrada" />}
          {suggestions.length > 0 && !filteredRooms.length && <div className="space-y-2">
            <p role="status" className="muted">Nenhum ambiente corresponde aos filtros.</p>
            <button type="button" className="btn-secondary min-h-11" onClick={() => { setRoomSearch(""); setRoomType(""); setOnlyFreeRooms(false); }}>Limpar filtros</button>
          </div>}
        </div>
      </Modal>}
      {booking && selected && <Modal title={selected.name} width="max-w-2xl" onClose={closeRoom} initialFocus="dialog">
          <section className="room-choice space-y-4" aria-label="Detalhes da sala selecionada">
            <div className="space-y-3">
              <p className="flex items-start gap-2 text-sm text-muted-ink"><MapPin size={17} className="mt-0.5 shrink-0" aria-hidden="true" /><span className="min-w-0 break-words">{[kindOf(selected) && roomKind(kindOf(selected)), selected.location].filter(Boolean).join(" · ") || "Localização não informada"}</span></p>
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-panel border border-line bg-canvas p-3"><span className="flex items-center gap-2 text-sm text-muted-ink"><Users size={17} aria-hidden="true" />Lugares</span><strong className="mt-1 block text-2xl tabular-nums text-ink">{selected.seats}</strong></div>
                <div className="rounded-panel border border-line bg-canvas p-3"><span className="flex items-center gap-2 text-sm text-muted-ink"><Monitor size={17} className="shrink-0" aria-hidden="true" />PCs disponíveis</span><strong className={`mt-1 block text-ink ${operationalComputers(selected) == null ? "text-sm" : "text-2xl tabular-nums"}`}>{operationalComputers(selected) ?? "Não informado"}</strong></div>
              </div>
              <div className="space-y-1 border-b border-line pb-3 text-sm">
                <p className="break-words font-semibold text-ink">{turma(booking.classGroupId)} · {booking.students} alunos</p>
                {booking.curricularUnitName && <p className="break-words text-muted-ink">{booking.curricularUnitName}</p>}
                <p className="text-muted-ink">{dateBR(booking.startsAt)}{booking.repeatUntil && ` a ${dateBR(booking.repeatUntil)}`} · {booking.startsAt.slice(11, 16)}–{booking.endsAt.slice(11, 16)}{admin && ` · ${teacher(booking.teacherId)}`}</p>
              </div>
            </div>
            {error && <div className="space-y-2"><Notice message={error} /><button type="button" className="btn-secondary" disabled={busy || confirming} onClick={() => void selectRoom(selectedRoom)}>Tentar novamente</button></div>}
            {busy && <p role="status" className="text-sm text-muted-ink">Verificando as datas desta sala…</p>}
            {technicalBlocked && <Notice type="info" message="Consulte os detalhes, escolha outro ambiente ou peça ao Admin para atualizar o inventário." />}
            {technicalBlocked && <button type="button" className="btn-secondary" onClick={() => editFromRoomChoice(booking)}>Editar solicitação</button>}
            {availability && <div className="space-y-3 rounded-panel border border-line p-4">
              <p role="status" className={`room-choice-status ${acceptedDates.length === availability.total ? "is-free" : acceptedDates.length > 0 ? "is-partial" : "is-unavailable"}`}>
                {acceptedDates.length === availability.total ? <Check size={19} aria-hidden="true" /> : <AlertTriangle size={19} aria-hidden="true" />}
                <span><strong className="block text-lg">{acceptedDates.length} de {availability.total} datas para reservar</strong><span className="block text-sm font-normal">{availability.total} {availability.total === 1 ? "data solicitada" : "datas solicitadas"}{unavailableDays.length > 0 && ` · ${unavailableDays.length} ${unavailableDays.length === 1 ? "indisponível" : "indisponíveis"}`}</span></span>
              </p>
              {unavailableDays.length > 0 && <p className="text-sm text-ink">Apenas {acceptedDates.length} de {availability.total} datas serão reservadas nesta confirmação.</p>}
              {replace && acceptedDates.length > availability.available && <p className="text-sm text-ink">{acceptedDates.length - availability.available} data(s) incluem a substituição de alocações do instrutor desta turma.</p>}
              {unavailableDays.length > 0 && <div className="room-choice-warning !block space-y-2"><h4 className="flex items-center gap-2 text-sm font-semibold"><AlertTriangle size={17} aria-hidden="true" />Datas que ficarão de fora</h4>
                <ul className="space-y-2 text-sm">{unavailableDays.map((day) => <li key={day.start} className="break-words">{dateTimeBR(day.start)}: {day.calendarReason ? `${day.calendarReason}${day.conflicts.length ? `; Ocupada: ${conflicts(day.conflicts)}` : ""}` : day.availabilityReason || `Ocupada: ${conflicts(day.conflicts)}`}</li>)}</ul>
              </div>}
              <details className="text-sm"><summary className="min-h-11 cursor-pointer py-3 font-medium text-ink">Ver todas as datas ({availability.total})</summary>
                <ul className="space-y-2 pt-2 text-muted-ink">{availability.days.map((day) => <li key={day.start}>{dateTimeBR(day.start)} · {acceptedDates.includes(day.start.slice(0, 10)) ? day.available ? "Disponível" : "Substituição de alocação" : "Indisponível"}</li>)}</ul>
              </details>
            </div>}
            {(roomWarnings.length > 0 || selected.incompatibility) && <div role="status" className="room-choice-warning !block space-y-2">
              <h4 className="flex items-center gap-2 font-semibold"><AlertTriangle size={17} aria-hidden="true" />Avisos de recursos</h4>
              <ul className="list-disc space-y-2 pl-5">{roomWarnings.length ? roomWarnings.map((item, index) => <li key={index}>{item.detail}</li>) : <li>{selected.incompatibility}</li>}</ul>
              {!technicalBlocked && <p>Você pode confirmar a reserva com estes avisos.</p>}
            </div>}
            {replaceable && <Checkbox label={admin ? `Substituir alocações de ${teacher(booking.teacherId)} nesta mesma turma` : "Substituir minhas alocações nesta mesma turma"} checked={replace} onChange={setReplace} />}
            {replace && <Notice type="info" message="Somente alocações elegíveis deste instrutor e desta turma serão substituídas. As reservas dos demais instrutores serão preservadas." />}
            {availability && possiblyAvailable === 0 && <p role="status" className="text-sm text-muted-ink">Nenhuma data pode ser confirmada nesta sala. Escolha outra opção ou revise as datas da solicitação.</p>}
            {!!selected.technicalFindings?.some(item => item.status === "Met" && item.requirement !== "seats" && item.requirement !== "active") && <section className="space-y-2" aria-label="Recursos para esta aula">
              <h3 className="text-sm font-semibold text-ink">Recursos para esta aula</h3>
              <ul className="divide-y divide-line rounded-panel border border-line bg-canvas px-3">{selected.technicalFindings.filter(item => item.status === "Met" && item.requirement !== "seats" && item.requirement !== "active").map((item, index) => <li key={index} className="flex items-start gap-2 py-3 text-sm text-ink"><Check size={17} className="mt-0.5 shrink-0" aria-hidden="true" /><span className="min-w-0 break-words">{item.detail}</span></li>)}</ul>
            </section>}
            <details className="group rounded-panel border border-line p-4">
              <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 font-semibold text-ink">Ver detalhes técnicos<ChevronDown size={18} aria-hidden="true" className="shrink-0 group-open:rotate-180" /></summary>
              <div className="space-y-4 text-sm break-words">
                <p className="text-muted-ink">{[selected.location, `${selected.seats} lugares`, selected.purpose].filter(Boolean).join(" · ")}</p>
                <section>
                  <h3 className="font-semibold text-ink">{compatibilityLabel(selected)}</h3>
                  {selected.technicalFindings?.length ? <ul className="mt-2 space-y-1 text-muted-ink">
                    {selected.technicalFindings.map((finding, index) => <li key={`${finding.requirement}-${index}`}>
                      {finding.status === "Met" ? "Atendido" : finding.status === "Warning" ? "Aviso" : finding.status === "Unknown" ? "Não comprovado" : "Não atendido"}: {finding.detail}
                    </li>)}
                  </ul> : selected.incompatibility && <p className="muted">{selected.incompatibility}</p>}
                </section>
                <section className="border-t border-line pt-3 space-y-2">
                  <h3 className="font-semibold text-ink">Equipamentos e recursos</h3>
                  {(selected.hasProjector || selected.hasTeacherComputer) && <p className="muted">{[selected.hasProjector && "Projetor", selected.hasTeacherComputer && "Computador do instrutor"].filter(Boolean).join(" · ")}</p>}
                  {selected.resources?.map((item, index) => <p className="muted" key={`${item.name}-${index}`}>{item.name}: {item.quantity} cadastrado(s) · {item.operationalQuantity == null ? "quantidade operacional não informada" : `${item.operationalQuantity} operacional(is)`}</p>)}
                  {!selected.resources?.length && !selected.hasProjector && !selected.hasTeacherComputer && <p className="muted">Nenhum recurso informado.</p>}
                </section>
                <section className="border-t border-line pt-3 space-y-2">
                  <h3 className="font-semibold text-ink">Computadores e softwares</h3>
                  {selected.computerGroups.length ? selected.computerGroups.map((group, index) => <p className="muted" key={index}>
                    {group.quantity} computadores · {group.operationalQuantity == null ? "operacionais não informados" : `${group.operationalQuantity} operacionais`} · {group.ramGb} GB RAM<br />
                    {group.software.map(software => `${software.name} (${software.installedQuantity})`).join(", ") || "Sem softwares cadastrados"}
                  </p>) : <p className="muted">Sem computadores cadastrados.</p>}
                </section>
              </div>
            </details>
            <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
              <button type="button" className="btn-secondary min-h-11" disabled={confirming} onClick={closeRoom}>Escolher outra sala</button>
              <button type="button" className="btn-primary min-h-11" disabled={busy || confirming || technicalBlocked || !availability || possiblyAvailable === 0} onClick={() => void confirm()}>
                <Check size={17} aria-hidden="true" />{confirming ? "Reservando…" : `Reservar ${possiblyAvailable} ${possiblyAvailable === 1 ? "data" : "datas"}`}
              </button>
            </div>
          </section>
      </Modal>}
    </>
  );
}
