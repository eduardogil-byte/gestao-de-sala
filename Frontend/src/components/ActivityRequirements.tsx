import type { ActivityRequirements, Need } from "../types";
import { Field } from "./UI";

type Defaults = {
  requiredComputers: number | null;
  studentsPerComputer?: number | null;
  requiresProjector: boolean;
  minRamGb: number | null;
  software: ActivityRequirements["software"];
  resources: ActivityRequirements["resources"];
};

export function activityDefaults(assignments: Partial<Need>[], capability?: Defaults | null, saved?: Partial<Need>) {
  const needs = [...assignments, saved];
  const software = capability?.software ?? [];
  const softwareIds = [...new Set([...software.map(s => s.softwareId), ...needs.flatMap(n => n?.softwareIds ?? [])])];
  const minTier = needs.some(n => n?.minTier === "Alto") ? "Alto" : needs.some(n => n?.minTier === "Intermediario") ? "Intermediario" : "Basico";
  const minRamGb = Math.max(capability?.minRamGb ?? 0, ...needs.map(n => n?.minRamGb ?? 0));
  const requirementOverrides: ActivityRequirements = {
    requiredComputers: capability?.requiredComputers ?? null,
    needsProjector: !!capability?.requiresProjector || needs.some(n => n?.needsProjector),
    needsTeacherComputer: needs.some(n => n?.needsTeacherComputer),
    needsDedicatedGpu: needs.some(n => n?.needsDedicatedGpu),
    software, resources: capability?.resources ?? [],
  };
  const needsStudentComputers = !!capability?.studentsPerComputer || !!requirementOverrides.requiredComputers || softwareIds.length > 0 ||
    minRamGb > 0 || minTier !== "Basico" || requirementOverrides.needsDedicatedGpu || needs.some(n => n?.needsStudentComputers);
  return { needsStudentComputers, studentsPerComputer: capability?.studentsPerComputer ?? 1, minRamGb, minTier, softwareIds, requirementOverrides };
}

export function updateRequirements(current: ActivityRequirements, need: Need): ActivityRequirements {
  return {
    ...current, needsProjector: need.needsProjector, needsTeacherComputer: need.needsTeacherComputer,
    needsDedicatedGpu: need.needsDedicatedGpu,
    requiredComputers: need.needsStudentComputers ? current.requiredComputers : null,
    software: current.software.filter(item => need.softwareIds.includes(item.softwareId)),
  };
}

export function StudentsPerComputerField({ value, onChange, required, label = "Alunos por computador" }: {
  value: number | null; onChange: (value: number | null) => void; required: boolean; label?: string;
}) {
  return <Field label={label}>
    <input className="field" type="number" inputMode="numeric" min={1} max={20} step={1} required={required}
      value={value ?? ""} onChange={event => onChange(event.target.value === "" ? null : Number(event.target.value))} />
  </Field>;
}

export function ActivityFields({ value, onChange, computers, ratio, onRatio }: {
  value: ActivityRequirements; onChange: (value: ActivityRequirements) => void;
  computers: boolean; ratio: number; onRatio: (value: number) => void;
}) {
  return <>
    {computers && (value.requiredComputers != null ? <Field label="Computadores necessários">
      <input className="field" type="number" min={1} max={100000} required value={value.requiredComputers || ""}
        onChange={event => onChange({ ...value, requiredComputers: Number(event.target.value) })} />
    </Field> : <StudentsPerComputerField label="Alunos por computador (1, dupla ou grupo)" required
      value={ratio || null} onChange={count => onRatio(count ?? 0)} />)}
    {value.resources.map((resource, index) => <div className="flex items-end gap-2" key={index}>
      <Field label={resource.name}>
        <input className="field" type="number" min={1} max={100000} required value={resource.quantity || ""}
          onChange={event => onChange({ ...value, resources: value.resources.map((item, i) =>
            i === index ? { ...item, quantity: Number(event.target.value) } : item) })} />
      </Field>
      <button type="button" className="btn-secondary" onClick={() => onChange({ ...value,
        resources: value.resources.filter((_, i) => i !== index) })}>Remover</button>
    </div>)}
  </>;
}
