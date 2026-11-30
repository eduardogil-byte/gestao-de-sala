import { useEffect, useRef, useState } from "react";
import { ApiError, post, read } from "../../lib/api";
import { useConfirmation } from "../UI";
import { dateLabel, formatNumber } from "./data";
import { localDate, resultMessage } from "../../lib/utils";
import type { Semester } from "../../types";

type Resource = { resourceCatalogItemId: number; quantity: number };
type Capability = { id: number; description: string; requiredHours: number; remainingHours?: number; resources?: Resource[] };
type Option = { id: number; classGroupId: number; className: string; unitName: string; plannedHours: number | null;
  weekday: number | null; isEad: boolean; capabilities: Capability[]; resources?: Resource[]; nextStartDate?: string | null; alreadyPlannedHours?: number };
type Line = { capabilityId: number; hours: number; roomId: number | null; needsStudentComputers: boolean; resources: Resource[]; weekdaysMask: number; useResourceOverrides: boolean; localCapabilityDescription?: string };
type Suggestion = { id: number; name: string; classification: string; available: boolean; reasons: string[]; technicalExceptionAvailable?: boolean; technicalReasons?: string[] };
const canChooseRoom = (room: Suggestion) => room.available && (room.classification === "Compatible" || room.technicalExceptionAvailable === true);
type Prepared = { capabilityId: number; capabilityName: string; hours: number; startDate: string; endDate: string;
  meetings: number; isEad: boolean; flexibleEad: boolean; dates: { date: string; hours: number }[]; rooms: Suggestion[] };
type Preview = { allowed: boolean; blocks: string[]; warnings: string[]; lines: Prepared[] };
export type PlanningEdit = { id: number; assignmentId: number; curricularCapabilityId: number | null;
  workloadHours?: number | null; startDate: string; weekdaysMask?: number | null; roomId: number | null;
  needsStudentComputers?: boolean; resources?: Resource[]; useResourceOverrides?: boolean; localCapabilityDescription?: string | null };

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
      const defaults = editing.localCapabilityDescription ? item.resources ?? [] : item.capabilities.find(c => c.id === editing.curricularCapabilityId)?.resources ?? [];
      const inherited = new Map(defaults.map(r => [r.resourceCatalogItemId, { ...r }]));
      for (const resource of editing.resources ?? []) inherited.set(resource.resourceCatalogItemId, {
        ...resource, quantity: Math.max(resource.quantity, inherited.get(resource.resourceCatalogItemId)?.quantity ?? 0)
      });
      const resources = editing.useResourceOverrides ? editing.resources ?? [] : [...inherited.values()];
      setLines([{ capabilityId: editing.curricularCapabilityId ?? -editing.id, hours: editing.workloadHours!, roomId: editing.roomId,
        localCapabilityDescription: editing.localCapabilityDescription ?? undefined,
        needsStudentComputers: editing.needsStudentComputers ?? false, resources,
        weekdaysMask: editing.weekdaysMask ?? 2, useResourceOverrides: true }]);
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
    setLines(item?.capabilities.map(c => ({ capabilityId: c.id, hours: c.requiredHours, roomId: null,
      needsStudentComputers: false, resources: (c.resources ?? []).map(r => ({ ...r })),
      weekdaysMask: 1 << (item.weekday ?? 1), useResourceOverrides: true })) ?? []);
  }
  function update(id: number, value: Partial<Line>) { invalidate(); setLines(old => old.map(l => l.capabilityId === id ? { ...l, ...value } : l)); }
  function addCapability() {
    if (!option) return;
    invalidate();
    setLines(old => [...old, { capabilityId: Math.min(0, ...old.map(l => l.capabilityId)) - 1,
      localCapabilityDescription: "", hours: 4, roomId: null, needsStudentComputers: false,
      weekdaysMask: old[old.length - 1]?.weekdaysMask ?? mask, useResourceOverrides: true,
      resources: (option.resources ?? []).map(r => ({ ...r })) }]);
  }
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
    <div className="curriculum-section-head"><div><h3>{preview ? "Conferir e enviar" : editing ? "Corrigir planejamento" : "Planejar minhas aulas"}</h3><p>{preview ? "Confira os encontros e os ambientes antes de enviar ao Admin." : "Escolha a turma e a UC. Ajuste as capacidades; o sistema calcula as datas."}</p></div></div>
    {loading ? <p role="status">Carregando UCs atribuídas…</p> : <>
      {error && <div ref={errorRef} role="alert" tabIndex={-1} className="course-error">{error}</div>}
      {!options.length && <p>Nenhuma UC ativa atribuída neste semestre. Solicite a atribuição ao Admin.</p>}
      <fieldset disabled={busy} hidden={preview !== null} className="planning-composer-fields">
        <div className="grade-filters">
          <label>Turma<select value={classId} onChange={e => { setClassId(e.target.value); const units = options.filter(o => String(o.classGroupId) === e.target.value); chooseUnit(units.length === 1 ? String(units[0].id) : ""); }}><option value="">Selecione</option>{classes.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
          <label>UC atribuída<select value={assignmentId} onChange={e => chooseUnit(e.target.value)}><option value="">Selecione</option>{options.filter(o => String(o.classGroupId) === classId).map(o => <option key={o.id} value={o.id}>{o.unitName}</option>)}</select></label>
          <label>Primeira data disponível<input type="date" value={startDate} min={semester.startDate} max={semester.endDate} onChange={e => { invalidate(); setStartDate(e.target.value); }} /></label>
        </div>
        {option && <>
          <p className="academic-note">{option.isEad ? "EAD, sem ocupação de sala." : "Presencial, 4 h por encontro quando o turno não tem configuração própria."} Planejando <strong>{formatNumber(lines.reduce((sum, l) => sum + (Number(l.hours) || 0), 0))} h</strong> de {option.plannedHours ?? "—"} h da UC. Já planejadas: {option.alreadyPlannedHours ?? 0} h.</p>
          <p className="academic-note">As capacidades seguem a ordem abaixo. Use 0 h para planejar uma capacidade depois.</p>
          {!lines.length && <p className="academic-note">Esta UC ainda não tem capacidades. Adicione uma para começar.</p>}
          {lines.map(line => <article className="planning-capability" key={line.capabilityId}>
            <div className="planning-capability-main">{line.capabilityId < 0
              ? <label>Descrição da capacidade adicional<input type="text" autoFocus maxLength={300} value={line.localCapabilityDescription ?? ""} onChange={e => update(line.capabilityId, { localCapabilityDescription: e.target.value })} /></label>
              : <strong>{option.capabilities.find(c => c.id === line.capabilityId)?.description ?? `Capacidade ${line.capabilityId}`}</strong>}
              <label>CH planejada<input type="number" min="0" max="10000" step="4" value={line.hours} onChange={e => update(line.capabilityId, { hours: Number(e.target.value) })} /></label></div>
            {line.capabilityId < 0 && <div className="planning-local-capability"><p className="academic-note">Somente neste planejamento. Após salvar, você pode solicitar o cadastro na UC.</p><button type="button" className="course-secondary" onClick={() => { invalidate(); setLines(old => old.filter(l => l.capabilityId !== line.capabilityId)); }}>Remover capacidade adicional</button></div>}
            <fieldset className="planning-weekday-choices"><legend>Dias desta capacidade{option.weekday != null && " (definidos na atribuição)"}</legend>{["Seg", "Ter", "Qua", "Qui", "Sex"].map((day, i) => <label key={day}><input type="checkbox" disabled={option.weekday != null} checked={!!(line.weekdaysMask & (1 << (i + 1)))} onChange={() => update(line.capabilityId, { weekdaysMask: line.weekdaysMask ^ (1 << (i + 1)) })} />{day}</label>)}</fieldset>
            {lines.length > 1 && line === lines[0] && option.weekday == null && <button type="button" className="planning-text-button" onClick={() => { invalidate(); setLines(old => old.map(l => ({ ...l, weekdaysMask: line.weekdaysMask }))); }}>Usar estes dias nas outras capacidades</button>}
            {!option.isEad && <div className="planning-capability-resources"><h4>Recursos desta capacidade</h4><p className="academic-note">Preenchidos pelo cadastro do Admin. Ajustes e remoções valem somente neste planejamento.</p>
              {!line.resources.length && <p className="academic-note">Nenhum recurso selecionado.</p>}
              {line.resources.map((resource, index) => <div className="planning-resource" key={index}>
                <label>Recurso<select value={resource.resourceCatalogItemId} onChange={e => update(line.capabilityId, { resources: line.resources.map((r, i) => i === index ? { ...r, resourceCatalogItemId: Number(e.target.value) } : r) })}><option value="0">Selecione</option>{catalog.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
                <label>Quantidade<input type="number" min="1" max="100000" value={resource.quantity} onChange={e => update(line.capabilityId, { resources: line.resources.map((r, i) => i === index ? { ...r, quantity: Number(e.target.value) } : r) })} /></label>
                <button type="button" className="course-secondary" onClick={() => update(line.capabilityId, { resources: line.resources.filter((_, i) => i !== index) })}>Remover</button>
              </div>)}
              <button type="button" className="course-secondary" onClick={() => update(line.capabilityId, { resources: [...line.resources, { resourceCatalogItemId: 0, quantity: 1 }] })}>Adicionar recurso</button>
              <details><summary>Computadores para os alunos</summary><label className="planning-checkbox"><input type="checkbox" checked={line.needsStudentComputers} onChange={e => update(line.capabilityId, { needsStudentComputers: e.target.checked })} />Um computador por aluno</label></details>
            </div>}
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
          {line.isEad ? <p>EAD · sem sala</p> : <label>Ambiente sugerido<select disabled={busy} value={lines.find(l => l.capabilityId === line.capabilityId)?.roomId ?? ""} onChange={e => setLines(old => old.map(l => l.capabilityId === line.capabilityId ? { ...l, roomId: Number(e.target.value) || null } : l))}><option value="">Selecione um ambiente disponível</option>{line.rooms.map(room => <option key={room.id} value={room.id} disabled={!canChooseRoom(room)}>{room.name} · {room.available ? "Livre" : "Ocupado"} · {room.classification === "Compatible" ? "Compatível" : room.technicalExceptionAvailable ? "Com avisos" : room.classification === "Partial" ? "Parcial" : "Incompatível"}</option>)}</select></label>}
          <details><summary>Datas e justificativas</summary><ul>{line.dates.map(d => <li key={d.date}>{dateLabel(d.date)} · {formatNumber(d.hours)} h pedagógicas</li>)}</ul>{line.rooms.filter(r => r.reasons.length).map(room => <p key={room.id}><strong>{room.name}:</strong> {room.reasons.join("; ")}</p>)}</details>
        </article>)}
        <div className="sgp-actions"><button type="button" className="course-secondary" disabled={busy} onClick={() => setPreview(null)}>Voltar ao preenchimento</button><button type="button" className="course-secondary" disabled={busy || !canSave} onClick={() => void save(false)}>Salvar rascunho</button><button type="button" className="course-primary" disabled={busy || !canSave} onClick={() => void save(true)}>{busy ? "Salvando…" : "Enviar para revisão"}</button></div>
      </div>}
      {editing && <button type="button" className="course-secondary" disabled={busy} onClick={onCancel}>Cancelar correção</button>}
    </>}
  </section>;
}
