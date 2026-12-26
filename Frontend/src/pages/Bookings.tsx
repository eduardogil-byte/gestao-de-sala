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
} from "lucide-react";
import { useAccessibleClasses, useData } from "../lib/data";
import { ApiError, post, read } from "../lib/api";
import { dateTimeBR, dateBR, localDate, resultMessage, roomKind } from "../lib/utils";
import { semesterBookings, weekdayShort } from "../components/planning/data";
import { bookingGroupKey, currentBookingRooms, datedBookings, groupBookings, groupDates } from "../lib/bookingGroups";
import {
  Badge,
  Card,
  Empty,
  Modal,
  Notice,
  Title,
  Checkbox,
  Field,
  SearchableSelect,
  useConfirmation,
} from "../components/UI";
import { BookingForm } from "../components/BookingForm";
import { matchingRoomResources, matchesRoomInventory, operationalRoomComputers, roomRequirementLabels, RoomPickerCard, RoomPickerSearch } from "../components/RoomPickerControls";
import { RoomChoiceFacts } from "../components/RoomChoiceFacts";
import { RoomChoiceModal, RoomDateStatus } from "../components/RoomChoiceModal";
import { BookingDetailsModal } from "../components/BookingDetailsModal";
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

function roomResourceSummary(room: Suggestion) {
  if (room.active === false) return "Sala inativa";
  const warning = room.technicalFindings?.find(item => item.status !== "Met");
  if (warning) return warning.detail;
  return room.compatible ? "Atende aos recursos pedidos" : room.incompatibility || "Recursos precisam de atenção";
}

export function Bookings({
  user,
  reloadAgenda,
  focusId,
  initialCreate = false,
  initialBookingId = null,
}: {
  user: User;
  reloadAgenda: () => Promise<void>;
  focusId?: number | null;
  initialCreate?: boolean;
  initialBookingId?: number | null;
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
  const [form, setForm] = useState(initialCreate),
    [filter, setFilter] = useState(initialBookingId != null ? "Pendente" : "Todos");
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
  const [onlyCompatibleRooms, setOnlyCompatibleRooms] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(""),
    [success, setSuccess] = useState("");
  const [detailId, setDetailId] = useState<number | null>(null);
  const [roomChoiceId, setRoomChoiceId] = useState<number | null>(initialBookingId);
  const [savedId, setSavedId] = useState<number | null>(null);
  const [openGroups, setOpenGroups] = useState<string[]>([]);
  // Sem escolha do usuário: semestre vigente, senão o próximo, senão o mais recente.
  const today = localDate(new Date());
  const accessibleClasses = useAccessibleClasses(user.id, admin, setError);
  const semesterIds = new Set(accessibleClasses.map(group => group.semesterId));
  const visibleSemesters = data.semesters.filter(item => admin || semesterIds.has(item.id));
  const semesters = [...visibleSemesters].sort((a, b) => a.startDate.localeCompare(b.startDate));
  const current = semesters.find(item => item.startDate.slice(0, 10) <= today && today <= item.endDate.slice(0, 10));
  const defaultSemester = current ?? semesters.find(item => item.startDate.slice(0, 10) > today) ?? semesters.at(-1);
  const semesterId = semesterChoice === outsideSemesters || semesters.some(item => String(item.id) === semesterChoice)
    ? semesterChoice : String(defaultSemester?.id ?? "");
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
    if (roomChoiceId === null) return;
    const selected = data.bookings.find((item) => item.id === roomChoiceId);
    if (selected) {
      setRoomChoiceId(null);
      showSemesterOf(selected);
      void choose(selected);
    }
  }, [roomChoiceId, data.bookings]);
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
    setBusy(false); setError("");
  }
  function closeRoom() {
    if (confirming) return;
    availabilityRequest.current++;
    setSelectedRoom(""); setAvailability(null); setBusy(false); setError("");
  }
  function editFromRoomChoice(item: Booking) {
    closeChoice();
    formState.current = { dirty: false, busy: false };
    setReturnToRoomChoice(true);
    setEditing(item);
  }
  const freeDays = availability?.days.filter(day => day.available) ?? [];
  const unavailableDays = availability?.days.filter(day => !day.available) ?? [];
  const replaceableDays = unavailableDays.filter(day => day.canReplace);
  const teacher = (id: string | null) =>
    data.teachers.find((t) => t.id === id)?.displayName ||
    "Instrutor não identificado";
  const turma = (id: number | null) =>
    data.classes.find((c) => c.id === id)?.name || "Turma não informada";
  // Título do cartão na lista; reservas sem turma continuam identificadas pela atividade.
  const cardTitle = (b: Booking) => b.classGroupId
    ? `Turma: ${data.classes.find((c) => c.id === b.classGroupId)?.name || "não informada"}`
    : b.reason;
  function roomName(conflict: ConflictInfo) {
    return roomOptions.get(conflict.roomId ?? -1)?.name ?? suggestions.find(room => room.id === conflict.roomId)?.name ?? "Sala não informada";
  }
  function conflictText(conflict: ConflictInfo) {
    const room = roomName(conflict);
    const group = conflict.classGroupId != null ? ` para a turma ${turma(conflict.classGroupId)}` : "";
    if (conflict.teacherId === user.id) return `Você já reservou ${room}${group}.`;
    if (conflict.teacherId) return `${teacher(conflict.teacherId)} reservou ${room}${group}.`;
    return `${room} está ocupada${group}.`;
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
    setRoomSearch(""); setRoomType(""); setOnlyFreeRooms(false); setOnlyCompatibleRooms(false);
    setSuggestions([]);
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
    if (!preserveError) setError("");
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
  async function confirm(replace: boolean) {
    if (!booking || !selected || !availability || busy || confirming || technicalBlocked) return;
    const chosen = selected;
    const acceptedDates = availability.days.filter(day => day.available || (replace && day.canReplace))
      .map(day => day.start.slice(0, 10));
    if (!acceptedDates.length || (replace && !replaceableDays.length)) return;
    const excludedDates = unavailableDays.filter(day => !replace || !day.canReplace);
    const missing = excludedDates.length;
    const resourceWarnings = (chosen.technicalFindings ?? []).filter(item => item.status === "Warning");
    const moves = replaceableDays.map(day =>
      `${dateTimeBR(day.start)} — ${roomName(day.conflicts[0])} → ${chosen.name}`).join("\n");
    const lesson = replaceableDays.length === 1 ? (admin ? "a aula" : "sua aula") : (admin ? "as aulas" : "suas aulas");
    const action = replace
      ? `Mover ${lesson} para outra sala?\n${moves}`
      : `Sala: ${chosen.name}\nHorário: ${booking.startsAt.slice(11, 16)}–${booking.endsAt.slice(11, 16)}`;
    const explanation = [
      action,
      `Turma: ${turma(booking.classGroupId)}`,
      admin && `Instrutor: ${teacher(booking.teacherId)}`,
      freeDays.length > 0 && `\nDatas para reservar em ${chosen.name}:\n${freeDays.map(day => dateBR(day.start)).join(", ")}`,
      missing > 0 && `\nDatas que ficarão de fora:\n${excludedDates.map(day => dateBR(day.start)).join(", ")}`,
    ].filter(Boolean).join("\n");
    const warningsSummary = resourceWarnings.length ? `\n\nAvisos de recursos:\n${resourceWarnings.map(item => item.detail).join("\n")}` : "";
    if (!await ask({ title: replace ? "Trocar de sala" : "Confirmar reserva", message: explanation + warningsSummary,
      confirmLabel: replace ? "Confirmar troca" : `Confirmar ${acceptedDates.length} ${acceptedDates.length === 1 ? "data" : "datas"}` })) return;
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
        expectedReplacements: replace ? replaceableDays.map(({ conflicts: [original] }) =>
          ({ occupationId: original.id, roomId: original.roomId })) : undefined,
        expectedAvailableDates: replace || booking.curricularUnitId != null || booking.curricularCapabilityId != null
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
  const roomOptions = new Map(data.rooms.map((room) => [room.id, room]));
  const kindOf = (room: Suggestion) => room.kind ?? roomOptions.get(room.id)?.kind ?? "";
  const inventoryOf = (room: Suggestion) => ({ ...roomOptions.get(room.id), ...room, code: roomOptions.get(room.id)?.code,
    resources: room.resources ?? roomOptions.get(room.id)?.resources, computerGroups: room.computerGroups ?? roomOptions.get(room.id)?.computerGroups });
  const fullyCompatible = (room: Suggestion) => room.active !== false && room.compatible && !room.technicalFindings?.some(item => item.status !== "Met");
  const roomKinds = [...new Set(suggestions.map(kindOf).filter(Boolean))];
  const roomFree = (room: Suggestion) => room.roomFreeOccurrences ?? room.availableOccurrences;
  const classWarning = admin ? "A turma já tem aula neste horário." : "Sua turma já tem aula neste horário.";
  function roomStatus(room: Suggestion) {
    if (room.active === false) return "Sala inativa";
    if (room.available) return "Livre em todas as datas";
    if (roomFree(room) === room.totalOccurrences) {
      const classConflict = booking?.classGroupId != null && room.conflicts.some(c => c.classGroupId === booking.classGroupId);
      return `Sala livre. ${classConflict ? classWarning : "O instrutor já tem aula neste horário."}`;
    }
    if (roomFree(room) > 0) return `Livre em ${roomFree(room)} de ${room.totalOccurrences} datas`;
    return room.conflicts.some(c => c.roomId === room.id) ? "Sala ocupada nas datas escolhidas" : "Indisponível nas datas escolhidas";
  }
  const filteredRooms = suggestions.filter(room => matchesRoomInventory(inventoryOf(room), roomSearch) && (!roomType || kindOf(room) === roomType) &&
    (!onlyFreeRooms || roomFree(room) > 0) && (!onlyCompatibleRooms || fullyCompatible(room)))
    .sort((a, b) => Number(b.active !== false) - Number(a.active !== false) ||
      Number(b.available && fullyCompatible(b)) - Number(a.available && fullyCompatible(a)) ||
      Number(b.available) - Number(a.available) || Number(roomFree(b) > 0) - Number(roomFree(a) > 0) ||
      Number(fullyCompatible(b)) - Number(fullyCompatible(a)));
  const recommendedRoom = filteredRooms.find(room => room.available && fullyCompatible(room));
  const technicalBlocked = !!selected && !selected.compatible && selected.technicalExceptionAvailable === false;
  const roomWarnings = selected?.technicalFindings?.filter(item => item.status !== "Met") ?? [];
  const detail = data.bookings.find((item) => item.id === detailId);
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
    return currentBookingRooms(bookings, data.rooms);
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
              {visibleSemesters.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              {(outside.length > 0 || semesterId === outsideSemesters) && <option value={outsideSemesters}>{admin ? "Fora dos semestres cadastrados" : "Outras reservas"}</option>}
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
              {admin && <SearchableSelect label="Instrutor" value={teacherFilter} onChange={setTeacherFilter}
                options={[{ value: "", label: "Todos os instrutores" }, ...data.teachers.map(item => ({ value: item.id, label: item.displayName }))]} />}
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
      {detail && <BookingDetailsModal booking={detail} error={error} onClose={() => { if (!busy) setDetailId(null); }}
        actions={detail.status === "Pendente" ? <>
          <button type="button" className="btn-quiet text-[var(--color-remove-ink)]" disabled={busy} onClick={() => void discard(detail.id)}><Trash2 size={15} aria-hidden="true" />Descartar</button>
          {(admin || detail.teacherId === user.id) && <button type="button" className="btn-secondary" disabled={busy} onClick={() => {
            formState.current = { dirty: false, busy: false }; setEditing(detail); setError("");
          }}><Pencil size={15} aria-hidden="true" />Editar</button>}
          <button type="button" className="btn-primary" disabled={busy} onClick={() => { setDetailId(null); void choose(detail); }}>Escolher sala</button>
        </> : undefined} />}
      {form && <Modal title="Criar reserva" onClose={() => void closeForm()}>
        <BookingForm user={user} semesterId={semester?.id} onCancel={() => void closeForm()} onStateChange={(state) => { formState.current = state; }} onCreated={(id, qualificationWarning) => {
          setForm(false); formState.current = { dirty: false, busy: false }; setRoomChoiceId(id);
          setSuccess("Solicitação criada. Escolha uma sala e confira as datas antes de confirmar." + (qualificationWarning ? " Habilitação para esta UC não cadastrada no perfil." : ""));
        }} />
      </Modal>}
      {editing && <Modal title={`Editar solicitação #${editing.id}`} onClose={() => void closeForm()}>
        <BookingForm key={editing.id} user={user} editing={editing} onCancel={() => void closeForm()} onStateChange={(state) => { formState.current = state; }} onCreated={() => {}} onSaved={() => {
          if (returnToRoomChoice) setRoomChoiceId(editing.id);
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
          {suggestions.length > 0 && <RoomPickerSearch search={roomSearch} onSearch={setRoomSearch}
            placeholder="Nome, código, recurso ou software" type={roomType} onType={setRoomType} kinds={roomKinds} extraFilterCount={Number(onlyFreeRooms) + Number(onlyCompatibleRooms)}
            extraFilters={<><Checkbox label="Sala livre em pelo menos uma data" checked={onlyFreeRooms} onChange={setOnlyFreeRooms} />
              <Checkbox label="Somente salas compatíveis" checked={onlyCompatibleRooms} onChange={setOnlyCompatibleRooms} /></>} />}
          {error && !selectedRoom && <div className="space-y-2"><Notice message={error} /><button type="button" className="btn-secondary" disabled={busy || confirming} onClick={() => void choose(booking)}>Tentar novamente</button></div>}
          {busy && !selectedRoom && <p role="status" className="text-sm text-muted-ink">Consultando disponibilidade…</p>}
          <div className="grid gap-3 sm:grid-cols-2" aria-label="Ambientes sugeridos para a reserva">
            {filteredRooms.map(s => <RoomPickerCard key={s.id} name={s.name} code={roomOptions.get(s.id)?.code}
              selected={selectedRoom === String(s.id)} opensDialog disabled={busy || confirming}
              recommended={s.id === recommendedRoom?.id} onSelect={() => void selectRoom(String(s.id))}>
              <RoomChoiceFacts location={[kindOf(s) && roomKind(kindOf(s)), s.location].filter(Boolean).join(" · ")} seats={s.seats}
                computers={operationalRoomComputers(inventoryOf(s))}
                free={s.available} partial={roomFree(s) > 0}
                availability={roomStatus(s)}
                warning={s.compatible && !s.technicalFindings?.some(item => item.status !== "Met") && s.active !== false ? undefined : roomResourceSummary(s)}
                resources={roomRequirementLabels(s.technicalFindings ?? [], data.software)}
                resourceMatches={matchingRoomResources(inventoryOf(s), roomSearch)} />
            </RoomPickerCard>)}
          </div>
          {!suggestions.length && !busy && !error && <Empty title="Nenhuma sala cadastrada" />}
          {suggestions.length > 0 && !filteredRooms.length && <div className="space-y-2">
            <p role="status" className="muted">Nenhum ambiente corresponde aos filtros.</p>
            <button type="button" className="btn-secondary min-h-11" onClick={() => { setRoomSearch(""); setRoomType(""); setOnlyFreeRooms(false); setOnlyCompatibleRooms(false); }}>Limpar filtros</button>
          </div>}
        </div>
      </Modal>}
      {booking && selected && <RoomChoiceModal room={{ ...selected, code: roomOptions.get(selected.id)?.code }} onClose={closeRoom}
        location={[kindOf(selected) && roomKind(kindOf(selected)), selected.location].filter(Boolean).join(" · ")}
        computers={operationalRoomComputers(inventoryOf(selected))}
        warnings={roomWarnings.length ? roomWarnings.map(item => item.detail) : selected.incompatibility ? [selected.incompatibility] : []}
        warningNote={!technicalBlocked ? "Você pode confirmar a reserva com estes avisos." : undefined}
        context={<>
          <p className="break-words font-semibold text-ink">{turma(booking.classGroupId)} · {booking.students} alunos</p>
          {booking.curricularUnitName && <p className="break-words text-muted-ink">{booking.curricularUnitName}</p>}
          <p className="text-muted-ink">{dateBR(booking.startsAt)}{booking.repeatUntil && ` a ${dateBR(booking.repeatUntil)}`} · {booking.startsAt.slice(11, 16)}–{booking.endsAt.slice(11, 16)}{admin && ` · ${teacher(booking.teacherId)}`}</p>
        </>}
        actions={<>
          <button type="button" className="btn-secondary min-h-11" disabled={confirming} onClick={closeRoom}>Escolher outra sala</button>
          {replaceableDays.length > 0 && <button type="button" className={`${freeDays.length ? "btn-secondary" : "btn-primary"} min-h-11`}
            disabled={busy || confirming || technicalBlocked} onClick={() => void confirm(true)}>
            {freeDays.length ? "Reservar e trocar de sala" : "Trocar de sala"}
          </button>}
          {(!availability || freeDays.length > 0) && <button type="button" className="btn-primary min-h-11" disabled={busy || confirming || technicalBlocked || !availability} onClick={() => void confirm(false)}>
            <Check size={17} aria-hidden="true" />{confirming ? "Reservando…" : !availability ? "Reservar" : `Reservar ${freeDays.length} ${freeDays.length === 1 ? "data" : "datas"}`}
          </button>}
        </>}>
        {error && <div className="space-y-2"><Notice message={error} /><button type="button" className="btn-secondary" disabled={busy || confirming} onClick={() => void selectRoom(selectedRoom)}>Tentar novamente</button></div>}
        {busy && <p role="status" className="text-sm text-muted-ink">Verificando as datas desta sala…</p>}
        {technicalBlocked && <Notice type="info" message="Consulte os detalhes, escolha outro ambiente ou peça ao Admin para atualizar o inventário." />}
        {technicalBlocked && <button type="button" className="btn-secondary" onClick={() => editFromRoomChoice(booking)}>Editar solicitação</button>}
        {availability && <RoomDateStatus free={freeDays.length === availability.total} partial={freeDays.length > 0 || replaceableDays.length > 0}
          title={freeDays.length ? `${freeDays.length} de ${availability.total} datas para reservar` : roomStatus(selected)}
          detail={<>{availability.total} {availability.total === 1 ? "data solicitada" : "datas solicitadas"}{replaceableDays.length > 0 && ` · ${replaceableDays.length} com troca de sala`}</>}>
          {unavailableDays.length > 0 && <div className="room-choice-warning !block space-y-2"><h4 className="flex items-center gap-2 text-sm font-semibold"><AlertTriangle size={17} aria-hidden="true" />
            {freeDays.length ? "Datas que ficarão de fora" : replaceableDays.length ? "Aulas já marcadas" : "Datas indisponíveis"}</h4>
            <ul className="space-y-2 text-sm">{unavailableDays.map(day => <li key={day.start} className="break-words">
              {dateTimeBR(day.start)} — {[day.calendarReason, day.availabilityReason, ...day.conflicts.map(conflictText)].filter(Boolean).join(" ") || "Indisponível"}
            </li>)}</ul>
          </div>}
          <details className="text-sm"><summary className="min-h-11 cursor-pointer py-3 font-medium text-ink">Ver todas as datas ({availability.total})</summary>
            <ul className="space-y-2 pt-2 text-muted-ink">{availability.days.map(day => <li key={day.start}>{dateTimeBR(day.start)} · {day.available ? "Disponível" : day.canReplace ? "Pode trocar de sala" : "Indisponível"}</li>)}</ul>
          </details>
        </RoomDateStatus>}
      </RoomChoiceModal>}
    </>
  );
}
