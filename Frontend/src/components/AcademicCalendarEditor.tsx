import { useEffect, useRef, useState, type MutableRefObject } from "react";
import { CalendarDays, Trash2 } from "lucide-react";
import { useData } from "../lib/data";
import { post, put, read, remove } from "../lib/api";
import { dateBR, nextDate, resultMessage } from "../lib/utils";
import { Card, Field, Notice, SubmitButton, useConfirmation } from "./UI";
import { SemesterCalendar, calendarKinds as kinds, type CalendarEvent as Event } from "./SemesterCalendar";


type CloseGuard = MutableRefObject<(() => Promise<boolean>) | null>;
type Occurrence = Event & { dates: string[]; memberIds: number[] };

function groupOccurrences(events: Event[]): Occurrence[] {
  const groups = new Map<string, Event[]>();
  for (const item of events) {
    const key = item.groupId ? `group:${item.groupId}` : `event:${item.id}`;
    const members = groups.get(key) ?? [];
    members.push(item);
    groups.set(key, members);
  }
  return [...groups.values()].map(members => {
    const first = members.reduce((previous, item) => item.id < previous.id ? item : previous);
    const selected = new Set<string>();
    for (const item of members)
      for (let date = item.startDate; date <= item.endDate; date = nextDate(date, 1)) selected.add(date);
    const dates = [...selected].sort();
    return { ...first, startDate: dates[0], endDate: dates[dates.length - 1], dates, memberIds: members.map(item => item.id) };
  }).sort((a, b) => a.startDate.localeCompare(b.startDate));
}

export function AcademicCalendarEditor({ semesterId: fixedSemesterId, closeGuardRef, readOnly = false }: { semesterId?: number; closeGuardRef?: CloseGuard; readOnly?: boolean } = {}) {
  const { data } = useData();
  const [semesterId, setSemesterId] = useState("");
  const semester = data.semesters.find((item) => item.id === (fixedSemesterId ?? Number(semesterId)));
  if (fixedSemesterId !== undefined) return semester ? <CalendarForm key={semester.id} semester={semester} closeGuardRef={closeGuardRef} readOnly={readOnly} /> : <Notice message="Semestre não encontrado." />;
  return <Card className="p-5 mb-6"><details>
    <summary className="cursor-pointer font-semibold text-ink"><CalendarDays aria-hidden="true" size={19} className="inline mr-2" />Calendário letivo</summary>
    <div className="mt-4 space-y-4">
      <Field label="Semestre do calendário"><select className="field" value={semesterId} onChange={(event) => setSemesterId(event.target.value)}>
        <option value="">Selecione</option>{data.semesters.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></Field>
      {semester && <CalendarForm key={semester.id} semester={semester} />}
    </div>
  </details></Card>;
}

function CalendarForm({ semester, closeGuardRef, readOnly = false }: { semester: { id: number; startDate: string; endDate: string }; closeGuardRef?: CloseGuard; readOnly?: boolean }) {
  const confirm = useConfirmation();
  const empty = { kind: "Holiday", description: "" };
  const [draft, setDraft] = useState(empty);
  const [formOpen, setFormOpen] = useState(false);
  const [selectedDates, setSelectedDates] = useState<string[]>([]);
  const baseline = useRef(JSON.stringify(empty));
  const baselineDates = useRef("[]");
  const [editing, setEditing] = useState<number | null>(null);
  const [events, setEvents] = useState<Event[]>([]);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const deleting = useRef(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const path = `/semesters/${semester.id}/calendar`;
  const occurrences = groupOccurrences(events);
  const editingOccurrence = occurrences.find(item => item.id === editing);
  const editingIds = new Set(editingOccurrence?.memberIds ?? []);
  const selectedEvents = occurrences.filter(item => item.dates.some(date => selectedDates.includes(date)));
  const canDiscard = async () => !busy && (readOnly || !formOpen || (editing === null && selectedEvents.length > 0) || (JSON.stringify(draft) === baseline.current && JSON.stringify(selectedDates) === baselineDates.current) || await confirm({
    title: "Descartar alterações?", message: "As alterações não salvas serão perdidas.", confirmLabel: "Descartar", danger: true,
  }));
  useEffect(() => {
    if (!closeGuardRef) return;
    closeGuardRef.current = canDiscard;
    return () => { closeGuardRef.current = null; };
  }, [closeGuardRef, busy, formOpen, draft, selectedDates, confirm]);
  async function openForm(item?: Occurrence) {
    if (!await canDiscard()) return;
    const next = item ? { kind: item.kind, description: item.description } : empty;
    const dates = item?.dates ?? [];
    setDraft(next); baseline.current = JSON.stringify(next); baselineDates.current = JSON.stringify(dates);
    setEditing(item?.id ?? null); setSelectedDates(dates); setFormOpen(true); setError(""); setSuccess("");
  }
  async function toggleDate(date: string) {
    if (busy) return;
    if (editing !== null && events.some(item => !editingIds.has(item.id) && date >= item.startDate && date <= item.endDate)) return;
    const next = selectedDates.includes(date) ? selectedDates.filter((item) => item !== date) : [...selectedDates, date].sort();
    setSelectedDates(next); setFormOpen(editing !== null || !!next.length); setError(""); setSuccess("");
  }
  async function cancelForm() {
    if (!await canDiscard()) return;
    setFormOpen(false); setSelectedDates([]); setDraft(empty); baseline.current = JSON.stringify(empty); baselineDates.current = "[]"; setEditing(null); setError("");
  }
  useEffect(() => {
    let active = true;
    read<{ events: Event[] }>(path).then((value) => { if (active) { setEvents(value.events); setReady(true); } })
      .catch((cause) => { if (active) setError(resultMessage(cause)); });
    return () => { active = false; };
  }, [path]);
  async function save(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError(""); setSuccess("");
    try {
      const input = { ...draft, description: draft.description.trim() };
      if (!selectedDates.length) throw new Error("Selecione pelo menos uma data no calendário.");
      if (editing) {
        const updated = await put<Event[]>(`${path}/events/${editing}/dates`, { ...input, dates: selectedDates });
        setEvents((items) => [...items.filter(item => !editingIds.has(item.id)), ...updated]);
      } else {
        if (!selectedDates.length || selectedEvents.length) throw new Error("Selecione apenas datas sem ocorrência para cadastrar.");
        const created = await post<Event[]>(`${path}/events/batch`, { dates: selectedDates, kind: input.kind, description: input.description });
        setEvents((items) => [...items, ...created]);
      }
      setEditing(null); setSelectedDates([]); setDraft(empty); baseline.current = JSON.stringify(empty); baselineDates.current = "[]"; setFormOpen(false); setSuccess("Calendário atualizado.");
    } catch (cause) { setError(resultMessage(cause)); }
    finally { setBusy(false); }
  }
  async function deleteOccurrence() {
    if (readOnly || editing === null || busy || deleting.current) return;
    const item = editingOccurrence;
    if (!item) return;
    deleting.current = true;
    setBusy(true); setError(""); setSuccess("");
    try {
      const dates = item.dates.map(dateBR).join(", ");
      if (!await confirm({ title: "Excluir ocorrência", message: `Excluir a ocorrência nas datas ${dates}? Esta ação remove todo o conjunto do calendário e não pode ser desfeita. Reservas existentes serão preservadas.`, confirmLabel: "Excluir ocorrência", danger: true })) return;
      await remove(`${path}/events/${item.id}`);
      setEvents(items => items.filter(event => !editingIds.has(event.id)));
      setEditing(null); setSelectedDates([]); setDraft(empty);
      baseline.current = JSON.stringify(empty); baselineDates.current = "[]";
      setFormOpen(false); setSuccess("Ocorrência excluída.");
    } catch (cause) { setError(resultMessage(cause)); }
    finally { deleting.current = false; setBusy(false); }
  }
  const dateSummary = selectedDates.length > 0 && <div className="space-y-2" aria-live="polite">
    <p className="font-medium text-ink">{selectedDates.length === 1 ? "Data" : `${selectedDates.length} datas selecionadas`}</p>
    <p className="text-sm text-muted-ink break-words">{selectedDates.map(dateBR).join(', ')}</p>
  </div>;
  const occurrenceForm = <form onSubmit={save}><fieldset disabled={busy} className="space-y-3 rounded-lg border border-line p-4">
    <legend className="font-semibold text-ink mb-3">{editing !== null ? "Editar ocorrência" : "Ocorrência das datas selecionadas"}</legend>
    <div className="grid sm:grid-cols-2 gap-3">
      <Field label="Tipo de ocorrência"><select className="field" value={draft.kind} onChange={(event) => setDraft({ ...draft, kind: event.target.value })}>{Object.entries(kinds).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
      <Field label="Descrição (opcional)"><input className="field" maxLength={250} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} /></Field>
    </div>
    <div className="flex flex-wrap justify-end gap-2">
      {editing !== null && <button type="button" disabled={busy}
        className="btn-secondary mr-auto min-h-11 border-[var(--color-remove-line)] text-[var(--color-remove-ink)] hover:bg-[var(--color-remove-soft)] hover:border-[var(--color-remove-line)] focus-visible:outline-[var(--color-remove-ink)]"
        onClick={() => void deleteOccurrence()}><Trash2 size={18} aria-hidden="true" />Excluir ocorrência</button>}
      <button type="button" className="btn-secondary" onClick={() => void cancelForm()}>Cancelar</button><SubmitButton busy={busy}>Salvar ocorrência</SubmitButton>
    </div>
  </fieldset></form>;
  return <div className="space-y-4">
    {error && <Notice message={error} />}{success && <Notice type="success" message={success} />}
    {!ready && !error && <p role="status" className="muted">Carregando calendário…</p>}
    {ready && <>
      <SemesterCalendar key={editing ?? "consulta"} initialDate={editingOccurrence?.startDate}
        start={semester.startDate} end={semester.endDate} selected={selectedDates} events={events} disabled={busy}
        isDateDisabled={editing !== null ? date => events.some(item => !editingIds.has(item.id) && date >= item.startDate && date <= item.endDate) : undefined}
        onToggle={(date) => void toggleDate(date)} />
      {dateSummary}
      {editing === null && selectedEvents.map((item) => <div key={item.id} className="rounded-lg border border-line bg-canvas p-3 space-y-2"><p className="text-sm text-muted-ink break-words">{item.dates.map(dateBR).join(", ")}</p><dl className="text-sm space-y-2"><div><dt className="text-muted-ink">Tipo de ocorrência</dt><dd className="font-medium text-ink">{kinds[item.kind as keyof typeof kinds] ?? item.kind}</dd></div><div><dt className="text-muted-ink">Descrição</dt><dd className="text-ink">{item.description.trim() || "Sem descrição"}</dd></div></dl>{!readOnly && <button type="button" className="btn-secondary" disabled={busy} onClick={() => void openForm(item)}>Editar ocorrência</button>}</div>)}
      {!readOnly && editing === null && !!selectedEvents.length && <p className="text-sm text-muted-ink">Para cadastrar uma nova ocorrência, selecione somente datas sem ocorrência. Use Editar ocorrência para alterar um registro existente.</p>}
      {!readOnly && formOpen && (editing !== null || !selectedEvents.length) && occurrenceForm}
      <details className="rounded-lg border border-line p-3"><summary className="cursor-pointer font-medium text-ink">Ocorrências cadastradas ({occurrences.length})</summary>
      <ul className="mt-3 space-y-2">{occurrences.map((item) => <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line p-3">
        <span className="text-sm text-ink break-words">{item.dates.map(dateBR).join(", ")} · {kinds[item.kind as keyof typeof kinds] ?? item.kind} · {item.description.trim() || "Sem descrição"}</span>
        {!readOnly && <button type="button" className="btn-secondary" disabled={busy} onClick={() => void openForm(item)}>Editar</button>}
      </li>)}</ul>
      {!events.length && <p className="muted mt-3">Nenhuma ocorrência cadastrada.</p>}
      </details>
    </>}
  </div>;
}
