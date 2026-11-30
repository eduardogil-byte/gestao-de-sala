import { useEffect, useRef, useState } from "react";
import { ApiError, post, read } from "../../lib/api";
import { Modal, useConfirmation } from "../UI";
import { InfoTooltip } from "../InfoTooltip";
import { SemesterCalendar } from "../SemesterCalendar";
import { PlanningRoomPicker, canChooseRoom, roomCompatibility, type PlanningRoom } from "./PlanningRoomPicker";
import { dateLabel, formatNumber } from "./data";
import { localDate, resultMessage } from "../../lib/utils";
import type { Semester } from "../../types";

type Resource = { resourceCatalogItemId: number; quantity: number };
type Capability = { id: number; description: string; requiredHours: number; remainingHours?: number; resources?: Resource[] };
type Option = { id: number; classGroupId: number; className: string; unitName: string; plannedHours: number | null;
  weekday: number | null; isEad: boolean; flexibleEad?: boolean; pedagogicalHours?: number; capabilities: Capability[]; resources?: Resource[]; nextStartDate?: string | null; alreadyPlannedHours?: number };
type Line = { capabilityId: number; hours: number; startDate: string; roomId: number | null; needsStudentComputers: boolean; resources: Resource[]; weekdaysMask: number; useResourceOverrides: boolean; localCapabilityDescription?: string; dates?: string[] };
type CalendarDay = { date: string; kind: string; countsAsPresential: boolean; reason: string };
type Prepared = { capabilityId: number; capabilityName: string; hours: number; startDate: string; endDate: string;
  meetings: number; isEad: boolean; flexibleEad: boolean; dates: { date: string; hours: number }[]; rooms: PlanningRoom[] };
type Preview = { allowed: boolean; blocks: string[]; warnings: string[]; lines: Prepared[] };
export type PlanningEdit = { id: number; assignmentId: number; curricularCapabilityId: number | null;
  workloadHours?: number | null; startDate: string; weekdaysMask?: number | null; roomId: number | null;
  needsStudentComputers?: boolean; resources?: Resource[]; useResourceOverrides?: boolean; localCapabilityDescription?: string | null; selectedDates?: string[] | null };

export function PlanningComposer({ planId, semester, editing, onSaved, onCancel }: {
  planId: number; semester: Semester; editing?: PlanningEdit | null; onSaved: () => Promise<void>; onCancel: () => void;
}) {
  const confirm = useConfirmation();
  const [options, setOptions] = useState<Option[]>([]);
  const [catalog, setCatalog] = useState<{ id: number; name: string; active: boolean }[]>([]);
  const [classId, setClassId] = useState("");
  const [assignmentId, setAssignmentId] = useState("");
  const [startDate, setStartDate] = useState(semester.startDate > localDate(new Date()) ? semester.startDate : localDate(new Date()) <= semester.endDate ? localDate(new Date()) : semester.startDate);
  const [mask, setMask] = useState(2);
  const [lines, setLines] = useState<Line[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [datePreview, setDatePreview] = useState<Preview | null>(null);
  const [datesLoading, setDatesLoading] = useState(false);
  const [datesError, setDatesError] = useState("");
  const dateRequest = useRef(0);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [calendarId, setCalendarId] = useState<number | null>(null);
  const [calendarDays, setCalendarDays] = useState<CalendarDay[]>([]);
  const [calendarDates, setCalendarDates] = useState<string[]>([]);
  const [calendarLoading, setCalendarLoading] = useState(false);
  const [calendarError, setCalendarError] = useState("");
  const calendarRequest = useRef(0);
  const [roomPickerId, setRoomPickerId] = useState<number | null>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const generation = useRef(0);
  const active = useRef(true);
  const option = options.find(o => String(o.id) === assignmentId);
  const classes = [...new Map(options.map(o => [o.classGroupId, o.className])).entries()];
  useEffect(() => {
    active.current = true;
    let current = true;
    Promise.all([read<Option[]>(`/semester-plans/options?semesterId=${semester.id}`), read<typeof catalog>("/resource-catalog")])
      .then(([rows, resources]) => { if (current) { setOptions(rows); setCatalog(resources.filter(r => r.active)); } })
      .catch(cause => { if (current) setError(resultMessage(cause)); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; active.current = false; generation.current++; calendarRequest.current++; };
  }, [semester.id]);
  useEffect(() => {
    if (!options.length) return;
    const item = options.find(o => o.id === editing?.assignmentId);
    if (item && editing) {
      setClassId(String(item.classGroupId)); setAssignmentId(String(item.id));
      setStartDate(editing.startDate); setMask(editing.weekdaysMask ?? 2);
      const defaults = editing.localCapabilityDescription ? item.resources ?? [] : item.capabilities.find(c => c.id === editing.curricularCapabilityId)?.resources ?? [];
      const inherited = new Map(defaults.map(r => [r.resourceCatalogItemId, { ...r }]));
      for (const resource of editing.resources ?? []) inherited.set(resource.resourceCatalogItemId, {
        ...resource, quantity: Math.max(resource.quantity, inherited.get(resource.resourceCatalogItemId)?.quantity ?? 0)
      });
      const resources = editing.useResourceOverrides ? editing.resources ?? [] : [...inherited.values()];
      setLines([{ capabilityId: editing.curricularCapabilityId ?? -editing.id, hours: editing.workloadHours!, roomId: editing.roomId,
        startDate: editing.startDate,
        localCapabilityDescription: editing.localCapabilityDescription ?? undefined,
        needsStudentComputers: editing.needsStudentComputers ?? false, resources,
        dates: editing.selectedDates ?? undefined,
        weekdaysMask: editing.weekdaysMask ?? 2, useResourceOverrides: true }]);
      setPreview(null); setError("");
    } else if (!editing && options.length === 1) chooseUnit(String(options[0].id));
  }, [editing?.id, options]);
  function invalidate() { generation.current++; dateRequest.current++; setPreview(null); setDatePreview(null); setDatesError(""); setError(""); }
  function chooseUnit(value: string) {
    invalidate(); setAssignmentId(value);
    const item = options.find(o => String(o.id) === value);
    const firstDate = item?.nextStartDate ? (item.nextStartDate <= semester.endDate ? item.nextStartDate : semester.endDate) : startDate;
    if (item) { setClassId(String(item.classGroupId)); setMask(1 << (item.weekday ?? 1));
      if (item.nextStartDate) setStartDate(item.nextStartDate <= semester.endDate ? item.nextStartDate : semester.endDate);
    }
    setLines(item?.capabilities.map(c => ({ capabilityId: c.id, hours: c.requiredHours, startDate: firstDate, roomId: null,
      needsStudentComputers: false, resources: (c.resources ?? []).map(r => ({ ...r })),
      weekdaysMask: 1 << (item.weekday ?? 1), useResourceOverrides: true })) ?? []);
  }
  function update(id: number, value: Partial<Line>) { invalidate(); setLines(old => old.map(l => l.capabilityId === id ? { ...l, ...value } : l)); }
  const hoursPerMeeting = option?.pedagogicalHours ?? 4;
  const requiredMeetings = (line: Line) => option?.flexibleEad ? 0 : Math.ceil(line.hours / hoursPerMeeting);
  const calendarLine = lines.find(line => line.capabilityId === calendarId);
  const roomLine = preview?.lines.find(line => line.capabilityId === roomPickerId);
  function closeCalendar() { calendarRequest.current++; setCalendarId(null); }
  async function openCalendar(line: Line) {
    if (!option) return;
    const request = ++calendarRequest.current;
    setCalendarId(line.capabilityId); setCalendarDates(line.dates ?? datePreview?.lines.find(item => item.capabilityId === line.capabilityId)?.dates.map(day => day.date) ?? []);
    setCalendarDays([]); setCalendarError(""); setCalendarLoading(true);
    try {
      const result = await read<{ dates: CalendarDay[] }>(`/academic-calendar/preview?semesterId=${semester.id}&from=${line.startDate}&to=${semester.endDate}&weekdaysMask=62&classGroupId=${option.classGroupId}`);
      if (active.current && request === calendarRequest.current) setCalendarDays(result.dates);
    } catch (cause) { if (active.current && request === calendarRequest.current) setCalendarError(resultMessage(cause)); }
    finally { if (active.current && request === calendarRequest.current) setCalendarLoading(false); }
  }
  function applyCalendar() {
    if (!calendarLine || !calendarDates.length) return;
    update(calendarLine.capabilityId, { dates: [...calendarDates].sort(), weekdaysMask: calendarDates.reduce((days, date) => days | (1 << new Date(`${date}T12:00:00`).getDay()), 0) });
    closeCalendar();
  }
  function addCapability() {
    if (!option) return;
    invalidate();
    setLines(old => [...old, { capabilityId: Math.min(0, ...old.map(l => l.capabilityId)) - 1,
      localCapabilityDescription: "", hours: 4, roomId: null, needsStudentComputers: false,
      startDate: old[old.length - 1]?.startDate ?? startDate,
      weekdaysMask: old[old.length - 1]?.weekdaysMask ?? mask, useResourceOverrides: true,
      resources: (option.resources ?? []).map(r => ({ ...r })) }]);
  }
  const payload = () => ({ assignmentId: Number(assignmentId), startDate: lines.filter(line => line.hours > 0).map(line => line.startDate).sort()[0] ?? startDate, weekdaysMask: mask,
    lines: lines.filter(l => l.hours > 0).map(l => ({ ...l, resources: l.resources.filter(r => r.resourceCatalogItemId > 0) })), replaceProposalId: editing?.id ?? null });
  const datePayload = JSON.stringify(payload());
  useEffect(() => {
    if (!option || preview || option.flexibleEad || !lines.some(line => line.hours > 0) ||
      lines.some(line => line.hours > 0 && (!line.startDate || !line.weekdaysMask || line.capabilityId < 0 && !line.localCapabilityDescription?.trim()))) {
      setDatesLoading(false);
      return;
    }
    const request = ++dateRequest.current;
    setDatesLoading(true);
    const timer = window.setTimeout(() => {
      post<Preview>(`/semester-plans/${planId}/prepare?includeRooms=false`, JSON.parse(datePayload))
        .then(result => { if (request === dateRequest.current) { setDatePreview(result); setDatesError(result.blocks.join(" ")); } })
        .catch(cause => { if (request === dateRequest.current) setDatesError(resultMessage(cause)); })
        .finally(() => { if (request === dateRequest.current) setDatesLoading(false); });
    }, 250);
    return () => { window.clearTimeout(timer); dateRequest.current++; };
  }, [datePayload, planId, option?.flexibleEad, preview]);
  async function check() {
    if (busy) return;
    setBusy(true); setError(""); setPreview(null);
    const request = ++generation.current;
    try {
      const result = await post<Preview>(`/semester-plans/${planId}/prepare`, payload());
      if (!active.current || request !== generation.current) return;
      setPreview(result);
      setLines(old => old.map(line => {
        const prepared = result.lines.find(l => l.capabilityId === line.capabilityId);
        const selected = prepared?.rooms.find(r => r.id === line.roomId && canChooseRoom(r))
          ?? prepared?.rooms.find(r => r.classification === "Compatible" && r.available)
          ?? prepared?.rooms.find(canChooseRoom);
        return { ...line, roomId: selected?.id ?? null };
      }));
      if (!result.allowed) { setError(result.blocks.join(" ")); requestAnimationFrame(() => errorRef.current?.focus()); }
    } catch (cause) { if (active.current) { setError(resultMessage(cause)); requestAnimationFrame(() => errorRef.current?.focus()); } }
    finally { if (active.current) setBusy(false); }
  }
  async function save(submit: boolean) {
    if (busy || !preview?.allowed) return;
    setBusy(true); setError("");
    try {
      const send = (acceptedTechnicalReasons?: string[]) => post(`/semester-plans/${planId}/prepared`, { ...payload(), submit, acceptedTechnicalReasons });
      try { await send(); }
      catch (cause) {
        const reasons = cause instanceof ApiError ? (cause.details as { technicalReasons?: string[] })?.technicalReasons : undefined;
        if (!reasons?.length) throw cause;
        if (!await confirm({ title: "Confira os avisos dos ambientes", message: `Os ambientes selecionados não atendem a todos os requisitos:\n${reasons.map(r => `• ${r}`).join("\n")}\nDeseja continuar mesmo assim?`, confirmLabel: "Aceitar avisos e continuar" }) || !active.current) return;
        await send(reasons);
      }
      if (active.current) {
      setPreview(null); await onSaved(); onCancel();
    } }
    catch (cause) { if (active.current) { setError(resultMessage(cause)); requestAnimationFrame(() => errorRef.current?.focus()); } }
    finally { if (active.current) setBusy(false); }
  }
  const canSave = preview?.allowed && preview.lines.every(l => l.isEad || lines.find(row => row.capabilityId === l.capabilityId)?.roomId);
  return <section className="courses-panel planning-section planning-composer" aria-label="Preparar proposta">
    <div className="curriculum-section-head"><div><h3>{preview ? "Conferir e enviar" : editing ? "Corrigir planejamento" : "Planejar minhas aulas"}</h3></div></div>
    {loading ? <p role="status">Carregando UCs atribuídas…</p> : <>
      {error && <div ref={errorRef} role="alert" tabIndex={-1} className="course-error">{error}</div>}
      {!options.length && <p>Nenhuma UC ativa atribuída neste semestre. Solicite a atribuição ao Admin.</p>}
      <fieldset disabled={busy} hidden={preview !== null} className="planning-composer-fields">
        <div className="grade-filters">
          <label>Turma<select value={classId} onChange={e => { setClassId(e.target.value); const units = options.filter(o => String(o.classGroupId) === e.target.value); chooseUnit(units.length === 1 ? String(units[0].id) : ""); }}><option value="">Selecione</option>{classes.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
          <label>UC<select value={assignmentId} onChange={e => chooseUnit(e.target.value)}><option value="">Selecione</option>{options.filter(o => String(o.classGroupId) === classId).map(o => <option key={o.id} value={o.id}>{o.unitName}</option>)}</select></label>
        </div>
        {option && <>
          <div className="planning-workload-summary"><p><strong>{formatNumber(lines.reduce((sum, l) => sum + (Number(l.hours) || 0), 0))} h</strong> de {option.plannedHours ?? "—"} h · {option.alreadyPlannedHours ?? 0} h já planejadas{option.isEad && " · EAD sem sala"}</p>
            <InfoTooltip label="Sobre a distribuição da CH">As capacidades seguem a ordem da lista. Use 0 h para planejar depois. Cada encontro usa {formatNumber(hoursPerMeeting)} h do turno; o último pode ter CH parcial.</InfoTooltip></div>
          {datesError && <p role="alert" className="course-error">{datesError}</p>}
          {!lines.length && <p className="academic-note">Esta UC ainda não tem capacidades. Adicione uma para começar.</p>}
          {lines.map(line => <article className="planning-capability" key={line.capabilityId}>
            <div className="planning-capability-main">{line.capabilityId < 0
              ? <label>Descrição da capacidade adicional<input type="text" autoFocus maxLength={300} value={line.localCapabilityDescription ?? ""} onChange={e => update(line.capabilityId, { localCapabilityDescription: e.target.value })} /></label>
              : <strong>{option.capabilities.find(c => c.id === line.capabilityId)?.description ?? `Capacidade ${line.capabilityId}`}</strong>}
              <div className="planning-capability-hours"><label>CH planejada<input type="number" min="0" max="10000" step="0.01" value={line.hours} onChange={e => update(line.capabilityId, { hours: Number(e.target.value) })} /></label>
                {!option.flexibleEad && <label>A partir de<input type="date" value={line.startDate} min={semester.startDate} max={semester.endDate} onChange={e => update(line.capabilityId, { startDate: e.target.value })} /></label>}
                <p className="planning-days-summary planning-meeting-count">{option.flexibleEad ? "Sem horário fixo" : line.dates ? `${line.dates.length} de ${requiredMeetings(line)} encontros` : `${requiredMeetings(line)} ${requiredMeetings(line) === 1 ? "encontro estimado" : "encontros estimados"}`}</p>
                {!option.flexibleEad && line.hours > 0 && <><p className="planning-days-summary planning-selected-days" aria-live="polite">{datesLoading ? "Calculando datas…" :
                  (line.dates ?? datePreview?.lines.find(item => item.capabilityId === line.capabilityId)?.dates.map(day => day.date) ?? []).map(dateLabel).join(", ") || "Nenhuma data sugerida"}</p>
                  <button type="button" className="planning-text-button" disabled={datesLoading || !line.startDate || !line.dates && !datePreview?.lines.some(item => item.capabilityId === line.capabilityId)} onClick={() => void openCalendar(line)}>Escolher dias</button></>}
              </div></div>
            {line.capabilityId < 0 && <div className="planning-local-capability"><button type="button" className="course-secondary" onClick={() => { invalidate(); setLines(old => old.filter(l => l.capabilityId !== line.capabilityId)); }}>Remover capacidade adicional</button></div>}
            {!option.flexibleEad && <div className="planning-weekday-settings">
            <fieldset className="planning-weekday-choices"><legend>{option.weekday != null ? "Dia definido na atribuição" : "Repetir por dia da semana"}</legend>{["Seg", "Ter", "Qua", "Qui", "Sex"].map((day, i) => <label key={day}><input type="checkbox" disabled={option.weekday != null} checked={!!(line.weekdaysMask & (1 << (i + 1)))} onChange={() => update(line.capabilityId, { weekdaysMask: line.weekdaysMask ^ (1 << (i + 1)), dates: undefined })} />{day}</label>)}</fieldset>
            {lines.length > 1 && line === lines[0] && option.weekday == null && <button type="button" className="planning-text-button" onClick={() => { invalidate(); setLines(old => old.map(l => ({ ...l, weekdaysMask: line.weekdaysMask, dates: undefined }))); }}>Usar estes dias nas outras capacidades</button>}
            </div>}
            {!option.isEad && <details className="planning-capability-resources"><summary>Recursos{line.resources.length ? ` (${line.resources.length})` : " adicionais"}{line.needsStudentComputers && " · computadores por aluno"}</summary>
              {line.resources.map((resource, index) => <div className="planning-resource" key={index}>
                <label>Recurso<select value={resource.resourceCatalogItemId} onChange={e => update(line.capabilityId, { resources: line.resources.map((r, i) => i === index ? { ...r, resourceCatalogItemId: Number(e.target.value) } : r) })}><option value="0">Selecione</option>{catalog.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
                <label>Quantidade<input type="number" min="1" max="100000" value={resource.quantity} onChange={e => update(line.capabilityId, { resources: line.resources.map((r, i) => i === index ? { ...r, quantity: Number(e.target.value) } : r) })} /></label>
                <button type="button" className="course-secondary" onClick={() => update(line.capabilityId, { resources: line.resources.filter((_, i) => i !== index) })}>Remover</button>
              </div>)}
              <button type="button" className="course-secondary" onClick={() => update(line.capabilityId, { resources: [...line.resources, { resourceCatalogItemId: 0, quantity: 1 }] })}>Adicionar recurso</button>
              <details><summary>Computadores para os alunos</summary><label className="planning-checkbox"><input type="checkbox" checked={line.needsStudentComputers} onChange={e => update(line.capabilityId, { needsStudentComputers: e.target.checked })} />Um computador por aluno</label></details>
            </details>}
          </article>)}
          <button type="button" className="course-secondary" disabled={lines.length >= 100} onClick={addCapability}>Adicionar capacidade</button>
        </>}
        {!preview && <button type="button" className="course-primary" disabled={!option || !lines.some(l => l.hours > 0) || lines.some(l => l.hours > 0 && (!l.weekdaysMask || l.capabilityId < 0 && !l.localCapabilityDescription?.trim()))} onClick={() => void check()}>{busy ? "Conferindo…" : "Conferir datas e ambientes"}</button>}
      </fieldset>
      {preview && <div className="planning-conference">
        <h4>Conferência do planejamento</h4>
        {preview.warnings.map((message, i) => <p key={i} className="academic-note" role="status">{message}</p>)}
        {preview.lines.map(line => <article key={line.capabilityId} className="planning-capability">
          <strong>{line.capabilityName} · {formatNumber(line.hours)} h</strong>
          <p>{line.flexibleEad ? "EAD sem horário fixo" : `${line.meetings} encontro(s) · ${dateLabel(line.startDate)} a ${dateLabel(line.endDate)}`}</p>
          {line.isEad ? <p>EAD · sem sala</p> : <div className="planning-room-summary">
            <div><span className="planning-days-summary">Sala sugerida</span><strong>{line.rooms.find(room => room.id === lines.find(row => row.capabilityId === line.capabilityId)?.roomId)?.name ?? "Nenhuma sala disponível"}</strong>
              {line.rooms.filter(room => room.id === lines.find(row => row.capabilityId === line.capabilityId)?.roomId).map(room => <p key={room.id} className="planning-days-summary">{roomCompatibility(room)} · Livre em todas as datas</p>)}</div>
            <button type="button" className="course-secondary" disabled={busy} onClick={() => setRoomPickerId(line.capabilityId)}>Escolher sala</button>
          </div>}
          <details><summary>Datas e justificativas</summary><ul>{line.dates.map(d => <li key={d.date}>{dateLabel(d.date)} · {formatNumber(d.hours)} h pedagógicas</li>)}</ul>{line.rooms.filter(r => r.reasons.length).map(room => <p key={room.id}><strong>{room.name}:</strong> {room.reasons.join("; ")}</p>)}</details>
        </article>)}
        <div className="sgp-actions"><button type="button" className="course-secondary" disabled={busy} onClick={() => setPreview(null)}>Voltar ao preenchimento</button><button type="button" className="course-secondary" disabled={busy || !canSave} onClick={() => void save(false)}>Salvar rascunho</button><button type="button" className="course-primary" disabled={busy || !canSave} onClick={() => void save(true)}>{busy ? "Salvando…" : "Enviar para revisão"}</button></div>
      </div>}
      {editing && <button type="button" className="course-secondary" disabled={busy} onClick={onCancel}>Cancelar correção</button>}
      {calendarLine && <Modal title="Escolher dias" onClose={closeCalendar} width="max-w-lg">
        <div className="space-y-4">
          <p className="text-sm text-muted-ink">{calendarLine.dates ? "Datas escolhidas" : "Sugestão do sistema"}</p>
          <p className="text-sm text-ink" role="status">{calendarDates.length} de {requiredMeetings(calendarLine)} encontros · {formatNumber(calendarLine.hours)} h</p>
          {option?.weekday != null && <p className="text-sm text-muted-ink">Dia fixo da atribuição: {["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"][option.weekday]}.</p>}
          {calendarLoading ? <p role="status" className="text-sm text-muted-ink">Consultando calendário…</p> : calendarError ? <div className="space-y-3"><p role="alert" className="text-sm text-ink">{calendarError}</p><button type="button" className="btn-secondary" onClick={() => void openCalendar(calendarLine)}>Tentar novamente</button></div> :
            <SemesterCalendar start={calendarLine.startDate} end={semester.endDate} selected={calendarDates} disabled={false} initialDate={calendarDates[0]}
              events={calendarDays.filter(day => !day.countsAsPresential).map((day, index) => ({ id: index, startDate: day.date, endDate: day.date, kind: day.kind, description: day.reason }))}
              isDateDisabled={date => {
                const day = calendarDays.find(item => item.date === date);
                return !day || !(option?.isEad ? day.countsAsPresential || day.kind === "Ead" : day.countsAsPresential) ||
                  option?.weekday != null && new Date(`${date}T12:00:00`).getDay() !== option.weekday ||
                  !calendarDates.includes(date) && calendarDates.length >= requiredMeetings(calendarLine);
              }}
              onToggle={date => setCalendarDates(old => old.includes(date) ? old.filter(item => item !== date) : [...old, date])} />}
          <div className="flex flex-wrap justify-end gap-2"><button type="button" className="btn-secondary" onClick={() => setCalendarDates([])}>Limpar seleção</button><button type="button" className="btn-secondary" onClick={closeCalendar}>Cancelar</button><button type="button" className="btn-primary" disabled={calendarLoading || !!calendarError || calendarDates.length !== requiredMeetings(calendarLine) || calendarDates.some(date => date < calendarLine.startDate || !calendarDays.some(day => day.date === date && (option?.isEad ? day.countsAsPresential || day.kind === "Ead" : day.countsAsPresential)))} onClick={applyCalendar}>Aplicar dias</button></div>
        </div>
      </Modal>}
      {roomLine && <PlanningRoomPicker rooms={roomLine.rooms} selected={lines.find(line => line.capabilityId === roomLine.capabilityId)?.roomId ?? null}
        context={`${roomLine.capabilityName} · ${roomLine.meetings} encontros · ${dateLabel(roomLine.startDate)} a ${dateLabel(roomLine.endDate)}`}
        onClose={() => setRoomPickerId(null)} onSelect={id => { setLines(old => old.map(line => line.capabilityId === roomLine.capabilityId ? { ...line, roomId: id } : line)); setRoomPickerId(null); }} />}
    </>}
  </section>;
}
