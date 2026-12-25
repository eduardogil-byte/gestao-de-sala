import { useState, type ReactNode } from "react";
import { Plus, X } from "lucide-react";
import type { Need, Software } from "../types";
import { Checkbox, Field, Modal } from "./UI";
import { SearchCombobox } from "./SearchCombobox";

export const defaultNeed: Need = {
  needsProjector: true,
  needsTeacherComputer: true,
  needsStudentComputers: false,
  minTier: "Basico",
  minRamGb: 0,
  needsDedicatedGpu: false,
  softwareIds: [],
};

export function NeedFields({ value, onChange, software, resourcePicker = false, computerFields, actions, children, licenses }: {
  value: Need; onChange: (next: Need) => void; software: Software[]; resourcePicker?: boolean; computerFields?: ReactNode; actions?: ReactNode; children?: ReactNode; licenses?: { softwareId: number; requiredLicenses: number | null }[];
}) {
  const [adding, setAdding] = useState(false);
  const [ramDraft, setRamDraft] = useState<string | null>(null);
  const set = <K extends keyof Need>(key: K, next: Need[K]) => onChange({ ...value, [key]: next });
  const softwareIds = value.softwareIds;
  const available = software.filter(item => !softwareIds.includes(item.id));
  const hasComputers = value.needsStudentComputers;
  return <div className="space-y-4">
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      {!resourcePicker && <Checkbox label="Projetor" checked={value.needsProjector} onChange={(next) => set("needsProjector", next)} />}
      {!resourcePicker && <Checkbox label="Computador do instrutor" checked={value.needsTeacherComputer} onChange={(next) => set("needsTeacherComputer", next)} />}
      <Checkbox label={resourcePicker ? "Computador para alunos" : "Computadores para alunos"} checked={hasComputers}
        onChange={next => onChange(next ? { ...value, needsStudentComputers: true } : {
          ...value, needsStudentComputers: false, minTier: "Basico", minRamGb: 0, needsDedicatedGpu: false,
          softwareIds: resourcePicker ? [] : value.softwareIds,
        })} />
      {!resourcePicker && <Checkbox label="GPU dedicada" checked={value.needsDedicatedGpu}
        onChange={next => set("needsDedicatedGpu", next)} disabled={!hasComputers} />}
    </div>
    {(hasComputers || (resourcePicker && softwareIds.length > 0)) && <div className="grid grid-cols-2 gap-3">
      <Field label="Potência mínima"><select className="field" value={value.minTier} onChange={event => set("minTier", event.target.value)}>
        <option value="Basico">Básico</option><option value="Intermediario">Intermediário</option><option value="Alto">Alto</option>
      </select></Field>
      <Field label="RAM mínima (GB)"><input className="field" type="number" min={0} max={512} step="1" placeholder="0"
        value={ramDraft ?? (value.minRamGb || "")} onChange={event => {
          setRamDraft(event.target.value);
          set("minRamGb", Number(event.target.value));
        }} onBlur={() => setRamDraft(null)} /></Field>
    </div>}
    {resourcePicker && (value.needsProjector || value.needsTeacherComputer || value.needsDedicatedGpu) && (
      <div className="flex flex-wrap gap-2">
        {([
          ["needsProjector", "Projetor"],
          ["needsTeacherComputer", "Computador do instrutor"],
          ["needsDedicatedGpu", "GPU dedicada"],
        ] as const).map(([key, label]) => value[key] && (
          <button type="button" key={key} className="pill border border-line bg-surface text-ink gap-2"
            aria-label={`Remover requisito de ${label}`} onClick={() => set(key, false)}>
            {label} <X size={14} aria-hidden="true" />
          </button>
        ))}
      </div>
    )}
    {computerFields}
    {resourcePicker ? <div className="space-y-2">
      <p className="field-label">Softwares necessários</p>
      {softwareIds.length ? <ul className="flex flex-wrap gap-2">{softwareIds.map((id) => {
        const count = licenses?.find(item => item.softwareId === id)?.requiredLicenses;
        const name = software.find(item => item.id === id)?.name ?? `Software #${id}`;
        return <li key={id} className="pill border border-line bg-surface text-ink gap-2">{name}
          {count != null && <span className="text-xs text-muted-ink">{count} licenças</span>}
          <button type="button" aria-label={`Remover ${name}`} className="rounded p-1 hover:bg-white/10" onClick={() => set("softwareIds", value.softwareIds.filter(selected => selected !== id))}><X size={14} aria-hidden="true" /></button>
        </li>;
      })}</ul> : <p className="muted">Nenhum software selecionado.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn-secondary min-h-11" aria-haspopup="dialog" onClick={() => setAdding(true)}><Plus size={16} aria-hidden="true" /> Adicionar software</button>
        {actions}
      </div>
      {adding && <Modal title="Adicionar software" width="max-w-lg" onClose={() => setAdding(false)}
        footer={<button type="button" className="btn-secondary" onClick={() => setAdding(false)}>Cancelar</button>}>
        <div className="min-h-[22rem]" onKeyDown={event => { if (event.key === "Enter" && (event.target as HTMLElement).tagName === "INPUT") event.preventDefault(); }}>
        {available.length ? <SearchCombobox label="Buscar software do catálogo" showAllOnFocus placeholder="Nome do software"
          clearLabel="Limpar busca de software" resultsLabel="Softwares encontrados" emptyMessage="Nenhum software encontrado."
          options={available.map((item) => ({ id: String(item.id), displayName: item.name }))} value="" onChange={(id) => {
          if (id && available.some(item => item.id === Number(id))) { onChange({ ...value, softwareIds: [...value.softwareIds, Number(id)], needsStudentComputers: true }); setAdding(false); }
        }} /> : <p className="muted">Nenhum software disponível no catálogo.</p>}
        </div>
      </Modal>}
      {children}
    </div> : software.length > 0 && <div>
      <p className="field-label mb-2">Programas necessários</p>
      <div className="grid sm:grid-cols-2 gap-2 p-3 bg-slate-50 border border-slate-100 rounded-xl max-h-36 overflow-y-auto">
        {software.map((item) => <Checkbox key={item.id} label={item.name} checked={value.softwareIds.includes(item.id)}
          onChange={(selected) => onChange({ ...value, softwareIds: selected ? [...value.softwareIds, item.id] : value.softwareIds.filter((id) => id !== item.id), needsStudentComputers: selected || value.needsStudentComputers })} />)}
      </div>
      <p className="text-xs text-slate-500 mt-2">A seleção de softwares exige computadores compatíveis para os alunos, mesmo se a caixa de computadores não estiver marcada.</p>
    </div>}
  </div>;
}
