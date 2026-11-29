import { useEffect, useRef, useState } from "react";
import { ApiError, post, read } from "../../lib/api";
import { useConfirmation } from "../UI";
import { dateLabel, formatNumber } from "./data";
import { localDate, resultMessage } from "../../lib/utils";
import type { Semester } from "../../types";

type Resource = { resourceCatalogItemId: number; quantity: number };
type Capability = { id: number; description: string; requiredHours: number; remainingHours?: number };
type Option = { id: number; classGroupId: number; className: string; unitName: string; plannedHours: number | null;
  weekday: number | null; isEad: boolean; capabilities: Capability[]; nextStartDate?: string | null; alreadyPlannedHours?: number };
type Line = { capabilityId: number; hours: number; roomId: number | null; needsStudentComputers: boolean; resources: Resource[] };
type Suggestion = { id: number; name: string; classification: string; available: boolean; reasons: string[]; technicalExceptionAvailable?: boolean; technicalReasons?: string[] };
const canChooseRoom = (room: Suggestion) => room.available && (room.classification === "Compatible" || room.technicalExceptionAvailable === true);
type Prepared = { capabilityId: number; capabilityName: string; hours: number; startDate: string; endDate: string;
  meetings: number; isEad: boolean; flexibleEad: boolean; dates: { date: string; hours: number }[]; rooms: Suggestion[] };
type Preview = { allowed: boolean; blocks: string[]; warnings: string[]; lines: Prepared[] };
export type PlanningEdit = { id: number; assignmentId: number; curricularCapabilityId: number | null;
  workloadHours?: number | null; startDate: string; weekdaysMask?: number | null; roomId: number | null;
  needsStudentComputers?: boolean; resources?: Resource[] };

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
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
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
    return () => { current = false; active.current = false; generation.current++; };
  }, [semester.id]);
  useEffect(() => {
    if (!options.length) return;
    const item = options.find(o => o.id === editing?.assignmentId);
    if (item && editing) {
      setClassId(String(item.classGroupId)); setAssignmentId(String(item.id));
      setStartDate(editing.startDate); setMask(editing.weekdaysMask ?? 2);
      setLines([{ capabilityId: editing.curricularCapabilityId!, hours: editing.workloadHours!, roomId: editing.roomId,
        needsStudentComputers: editing.needsStudentComputers ?? false, resources: editing.resources ?? [] }]);
      setPreview(null); setError("");
    } else if (!editing && options.length === 1) chooseUnit(String(options[0].id));
  }, [editing?.id, options]);
  function invalidate() { generation.current++; setPreview(null); setError(""); }
  function chooseUnit(value: string) {
    invalidate(); setAssignmentId(value);
    const item = options.find(o => String(o.id) === value);
    if (item) { setClassId(String(item.classGroupId)); setMask(1 << (item.weekday ?? 1));
      if (item.nextStartDate) setStartDate(item.nextStartDate <= semester.endDate ? item.nextStartDate : semester.endDate);
    }
    setLines(item?.capabilities.map(c => ({ capabilityId: c.id, hours: c.remainingHours ?? c.requiredHours, roomId: null, needsStudentComputers: false, resources: [] })) ?? []);
  }
  function update(id: number, value: Partial<Line>) { invalidate(); setLines(old => old.map(l => l.capabilityId === id ? { ...l, ...value } : l)); }
  const payload = () => ({ assignmentId: Number(assignmentId), startDate, weekdaysMask: mask,
    lines: lines.filter(l => l.hours > 0).map(l => ({ ...l, resources: l.resources.filter(r => r.resourceCatalogItemId > 0) })), replaceProposalId: editing?.id ?? null });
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
    <div className="curriculum-section-head"><div><h3>{editing ? "Corrigir proposta" : "Planejar minhas aulas"}</h3><p>Escolha a UC, confira a carga e envie para revisão. As datas são calculadas pelo calendário letivo.</p></div></div>
    {loading ? <p role="status">Carregando UCs atribuídas…</p> : <>
      {error && <div ref={errorRef} role="alert" tabIndex={-1} className="course-error">{error}</div>}
      {!options.length && <p>Nenhuma UC ativa atribuída neste semestre. Solicite a atribuição ao Admin.</p>}
      <fieldset disabled={busy} className="planning-composer-fields">
        <div className="grade-filters">
          <label>Turma<select value={classId} onChange={e => { setClassId(e.target.value); const units = options.filter(o => String(o.classGroupId) === e.target.value); chooseUnit(units.length === 1 ? String(units[0].id) : ""); }}><option value="">Selecione</option>{classes.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
          <label>UC atribuída<select value={assignmentId} onChange={e => chooseUnit(e.target.value)}><option value="">Selecione</option>{options.filter(o => String(o.classGroupId) === classId).map(o => <option key={o.id} value={o.id}>{o.unitName}</option>)}</select></label>
          <label>Primeira data disponível<input type="date" value={startDate} min={semester.startDate} max={semester.endDate} onChange={e => { invalidate(); setStartDate(e.target.value); }} /></label>
        </div>
        {option && <>
          <fieldset className="planning-weekday-choices"><legend>Dias da semana {option.weekday != null && "· definidos na atribuição"}</legend>{["Seg", "Ter", "Qua", "Qui", "Sex"].map((day, i) => <label key={day}><input type="checkbox" disabled={option.weekday != null} checked={!!(mask & (1 << (i + 1)))} onChange={() => { invalidate(); setMask(old => old ^ (1 << (i + 1))); }} />{day}</label>)}</fieldset>
          <p className="academic-note">{option.isEad ? "EAD · não ocupa ambiente físico." : "Presencial · um turno por encontro."} CH desta proposta: <strong>{formatNumber(lines.reduce((sum, l) => sum + (Number(l.hours) || 0), 0))} h</strong>. UC: {option.plannedHours ?? "—"} h · já planejadas: {option.alreadyPlannedHours ?? 0} h. Capacidades seguem a ordem abaixo; use 0 h para deixá-las para uma complementação.</p>
          {!lines.length && <p className="course-error">Cadastre as capacidades da UC antes de planejar.</p>}
          {lines.map(line => <article className="planning-capability" key={line.capabilityId}>
            <div className="planning-capability-main"><strong>{option.capabilities.find(c => c.id === line.capabilityId)?.description ?? `Capacidade ${line.capabilityId}`}</strong><label>CH planejada<input type="number" min="0" max="10000" step="0.01" value={line.hours} onChange={e => update(line.capabilityId, { hours: Number(e.target.value) })} /></label></div>
            {!option.isEad && <details><summary>Recursos adicionais</summary><p className="academic-note">Os requisitos da UC, da capacidade e da atribuição já serão considerados, como nas reservas.</p>
              <label className="planning-checkbox"><input type="checkbox" checked={line.needsStudentComputers} onChange={e => update(line.capabilityId, { needsStudentComputers: e.target.checked })} />Um computador por aluno</label>
              {line.resources.map((resource, index) => <div className="planning-resource" key={index}>
                <label>Recurso<select value={resource.resourceCatalogItemId} onChange={e => update(line.capabilityId, { resources: line.resources.map((r, i) => i === index ? { ...r, resourceCatalogItemId: Number(e.target.value) } : r) })}><option value="0">Selecione</option>{catalog.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
                <label>Quantidade<input type="number" min="1" max="100000" value={resource.quantity} onChange={e => update(line.capabilityId, { resources: line.resources.map((r, i) => i === index ? { ...r, quantity: Number(e.target.value) } : r) })} /></label>
                <button type="button" className="course-secondary" onClick={() => update(line.capabilityId, { resources: line.resources.filter((_, i) => i !== index) })}>Remover</button>
              </div>)}
              <button type="button" className="course-secondary" onClick={() => update(line.capabilityId, { resources: [...line.resources, { resourceCatalogItemId: 0, quantity: 1 }] })}>Adicionar recurso</button>
            </details>}
          </article>)}
        </>}
        {!preview && <button type="button" className="course-primary" disabled={!option || !mask || !lines.some(l => l.hours > 0)} onClick={() => void check()}>{busy ? "Conferindo…" : "Conferir datas e ambientes"}</button>}
      </fieldset>
      {preview && <div className="planning-conference">
        <h4>Conferência do planejamento</h4>
        {preview.warnings.map((message, i) => <p key={i} className="academic-note" role="status">{message}</p>)}
        {preview.lines.map(line => <article key={line.capabilityId} className="planning-capability">
          <strong>{line.capabilityName} · {formatNumber(line.hours)} h</strong>
          <p>{line.flexibleEad ? "EAD sem horário fixo" : `${line.meetings} encontro(s) · ${dateLabel(line.startDate)} a ${dateLabel(line.endDate)}`}</p>
          {line.isEad ? <p>EAD · sem sala</p> : <label>Ambiente sugerido<select disabled={busy} value={lines.find(l => l.capabilityId === line.capabilityId)?.roomId ?? ""} onChange={e => setLines(old => old.map(l => l.capabilityId === line.capabilityId ? { ...l, roomId: Number(e.target.value) || null } : l))}><option value="">Selecione um ambiente disponível</option>{line.rooms.map(room => <option key={room.id} value={room.id} disabled={!canChooseRoom(room)}>{room.name} · {room.available ? "Livre" : "Ocupado"} · {room.classification === "Compatible" ? "Compatível" : room.technicalExceptionAvailable ? "Com avisos" : room.classification === "Partial" ? "Parcial" : "Incompatível"}</option>)}</select></label>}
          <details><summary>Datas e justificativas</summary><ul>{line.dates.map(d => <li key={d.date}>{dateLabel(d.date)} · {formatNumber(d.hours)} h pedagógicas</li>)}</ul>{line.rooms.filter(r => r.reasons.length).map(room => <p key={room.id}><strong>{room.name}:</strong> {room.reasons.join("; ")}</p>)}</details>
        </article>)}
        <div className="sgp-actions"><button type="button" className="course-secondary" disabled={busy} onClick={() => setPreview(null)}>Voltar ao preenchimento</button><button type="button" className="course-secondary" disabled={busy || !canSave} onClick={() => void save(false)}>Salvar rascunho</button><button type="button" className="course-primary" disabled={busy || !canSave} onClick={() => void save(true)}>{busy ? "Salvando…" : "Enviar para revisão"}</button></div>
      </div>}
      {editing && <button type="button" className="course-secondary" disabled={busy} onClick={onCancel}>Cancelar correção</button>}
    </>}
  </section>;
}
