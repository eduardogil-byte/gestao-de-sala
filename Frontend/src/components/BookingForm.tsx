import { useEffect, useMemo, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { post, put, read } from "../lib/api";
import { localDate, nextDate, resultMessage, dateBR, roomKind } from "../lib/utils";
import { useData } from "../lib/data";
import { NeedFields, defaultNeed } from "./NeedFields";
import { WeeklyCalendar, RepeatUntilCalendar, recurrenceLimit, weekStart } from "./BookingCalendars";
import { Checkbox, Field, Modal, Notice, SearchableSelect, SubmitButton, useConfirmation } from "./UI";
import type { Booking, Need, ResourceCatalogItem, Shift, User } from "../types";

type Resource = { name: string; quantity: number };
type ClassConflict = { date: string; startsAt: string; endsAt: string; roomName: string; teacherName: string | null; canReplace: boolean };
type CapabilityRequirements = {
  roomKind: string | null; requiresProjector: boolean; requiredComputers: number | null; minRamGb: number | null;
  resources: Resource[]; software: { name: string; requiredLicenses: number | null }[];
};
type PedagogicalOption = {
  classGroupId: number; className: string; students: number;
  curricularUnitId: number; unitName: string; weekday: number | null;
  preferredShiftId: number | null; qualificationWarning: boolean;
  resources?: Resource[];
  capabilities: { id: number; description: string; requirements?: CapabilityRequirements | null }[];
};

const names = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const asDay = (d: string) => new Date(`${d}T12:00:00`).getDay();
export function toggleSpecificDate(dates: string[], selected: string) {
  const sameWeek = dates.filter(d => weekStart(d) === weekStart(selected));
  return sameWeek.includes(selected) ? sameWeek.filter(d => d !== selected) : [...sameWeek, selected].sort();
}
export function uniqueShift(ids: (number | null | undefined)[]) {
  const found = [...new Set(ids.filter((id): id is number => id != null))];
  return found.length === 1 ? found[0] : null;
}
export function firstSelected(date: string, days: number[]) {
  for (let i = 0; i < 7; i++) {
    const candidate = nextDate(date, i);
    if (days.includes(asDay(candidate))) return candidate;
  }
  return date;
}
export function actualDates(from: string, to: string, days: number[]) {
  const found: string[] = [];
  for (let d = from, i = 0; d <= to && i < 367; d = nextDate(d, 1), i++)
    if (days.includes(asDay(d))) found.push(d);
  return found;
}
export function BookingForm({ onCreated, onSaved, onCancel, onStateChange, editing, user }: {
  onCreated: (id: number, qualificationWarning: boolean) => void; onSaved?: () => void; onCancel?: () => void;
  onStateChange?: (state: { dirty: boolean; busy: boolean }) => void; editing?: Booking; user: User;
}) {
  const confirm = useConfirmation();
  const { data, reload } = useData();
  const admin = user.roles.includes("Admin");
  const [teacherId, setTeacherId] = useState(editing?.teacherId ?? "");
  const today = localDate(new Date());
  const [date, setDate] = useState(editing?.startsAt.slice(0, 10) ?? today);
  const [selectedDates, setSelectedDates] = useState<string[]>(editing && editing.recurrence === "Nenhuma" && editing.repeatUntil
    ? actualDates(editing.startsAt.slice(0, 10), editing.repeatUntil, [0,1,2,3,4,5,6].filter(d => (editing.weekdaysMask & (1 << d)) !== 0))
    : [editing?.startsAt.slice(0, 10) ?? today]);
  const [shiftId, setShiftId] = useState("");
  const [changeShift, setChangeShift] = useState(false);
  const reason = editing?.reason ?? "Aula";
  const [students, setStudents] = useState(editing?.students ?? 25);
  const [recurring, setRecurring] = useState(editing?.recurrence === "Semanal");
  const [weekdays, setWeekdays] = useState<number[]>(editing?.recurrence === "Semanal" ? [0, 1, 2, 3, 4, 5, 6].filter((day) => (editing.weekdaysMask & (1 << day)) !== 0) : [asDay(editing?.startsAt.slice(0, 10) ?? today)]);
  const [repeatUntil, setRepeatUntil] = useState(editing?.repeatUntil ?? nextDate(today, 28));
  const [untilOpen, setUntilOpen] = useState(false);
  const [eadDay, setEadDay] = useState(editing?.recurringEadWeekday == null ? "" : String(editing.recurringEadWeekday));
  const [perComputer, setPerComputer] = useState(editing?.studentsPerComputer ?? 1);
  const [classGroupId, setClassGroupId] = useState(editing?.classGroupId == null ? "" : String(editing.classGroupId));
  const pedagogical = true;
  const [unitId, setUnitId] = useState(editing?.curricularUnitId == null ? "" : String(editing.curricularUnitId));
  const [capabilityId, setCapabilityId] = useState(editing?.curricularCapabilityId == null ? "" : String(editing.curricularCapabilityId));
  const filledActivity = useRef(editing ? `${editing.classGroupId}:${editing.curricularUnitId}` : "");
  const [options, setOptions] = useState<PedagogicalOption[]>([]);
  const [optionsError, setOptionsError] = useState("");
  const [optionsBusy, setOptionsBusy] = useState(false);
  const [lessonPlanLink, setLessonPlanLink] = useState(editing?.lessonPlanLink ?? "");
  const [need, setNeed] = useState<Need>(editing ? { needsProjector: editing.needsProjector, needsTeacherComputer: editing.needsTeacherComputer, needsStudentComputers: editing.needsStudentComputers, minTier: editing.minTier, minRamGb: editing.minRamGb, needsDedicatedGpu: editing.needsDedicatedGpu, softwareIds: editing.softwareIds } : { ...defaultNeed, needsProjector: false, needsTeacherComputer: false });
  const [resourcesOpen, setResourcesOpen] = useState(false);
  const [resources, setResources] = useState<NonNullable<Booking["resources"]>>(editing?.resources ?? []);
  const [resourceCatalog, setResourceCatalog] = useState<ResourceCatalogItem[]>([]);
  const [resourceCatalogError, setResourceCatalogError] = useState("");
  const [resourceCatalogBusy, setResourceCatalogBusy] = useState(false);
  async function loadResourceCatalog() {
    setResourceCatalogBusy(true); setResourceCatalogError("");
    try { setResourceCatalog(await read<ResourceCatalogItem[]>("/resource-catalog")); }
    catch (error) { setResourceCatalogError(resultMessage(error)); }
    finally { setResourceCatalogBusy(false); }
  }
  useEffect(() => { void loadResourceCatalog(); }, []);
  const [exceptionConfirmed, setExceptionConfirmed] = useState(editing?.turnExceptionConfirmed ?? false);
  const selectedClass = data.classes.find((group) => group.id === Number(classGroupId));
  const semester = data.semesters.find((item) => item.id === selectedClass?.semesterId);
  const earliest = semester && semester.startDate > today ? semester.startDate : today;
  const latest = semester?.endDate;
  const officialShift = selectedClass?.shiftId;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);
  const [dirty, setDirty] = useState(false);
  useEffect(() => { onStateChange?.({ dirty, busy }); }, [dirty, busy, onStateChange]);
  const classAssignments = data.assignments.filter((assignment) => assignment.classGroupId === Number(classGroupId) &&
    assignment.teacherId === (admin ? teacherId : user.id) && assignment.endedAtUtc == null &&
    (!pedagogical || !unitId || assignment.curricularUnitId === Number(unitId)));
  const identifiedShift = uniqueShift(classAssignments.map((assignment) => assignment.preferredShiftId)) ??
    uniqueShift(classAssignments.filter((assignment) => assignment.weekday == null || assignment.weekday === asDay(date)).map((assignment) => assignment.preferredShiftId));
  function applyClassShift(groupId: string, curricularUnitId = "") {
    const official = data.classes.find((group) => group.id === Number(groupId))?.shiftId;
    setExceptionConfirmed(false);
    if (official != null) { setShiftId(String(official)); return; }
    const candidates = data.assignments.filter((assignment) => assignment.classGroupId === Number(groupId) &&
      assignment.teacherId === (admin ? teacherId : user.id) && assignment.endedAtUtc == null &&
      (!curricularUnitId || assignment.curricularUnitId === Number(curricularUnitId)));
    const found = uniqueShift(candidates.map((assignment) => assignment.preferredShiftId)) ??
      uniqueShift(candidates.filter((assignment) => assignment.weekday == null || assignment.weekday === asDay(date)).map((assignment) => assignment.preferredShiftId));
    if (found != null && (!shiftId || !candidates.some((assignment) => assignment.preferredShiftId === Number(shiftId)))) setShiftId(String(found));
  }
  async function chooseShift(next: string) {
    if (next === String(shift?.id)) return;
    if (officialShift != null && next !== String(officialShift)) {
      if (recurring || selectedDates.length !== 1) { setError("Exceção de turno só é permitida para uma data. Desative a recorrência."); return; }
      const group = data.classes.find((item) => item.id === Number(classGroupId));
      const oldName = data.shifts.find((item) => item.id === officialShift)?.name?.toLowerCase() ?? "identificado";
      const newName = data.shifts.find((item) => String(item.id) === next)?.name?.toLowerCase() ?? "selecionado";
      const accepted = await confirm({ title: "Alterar turno da turma?", message: `A turma ${group?.code ? `${group.code} — ` : ""}${group?.name ?? "selecionada"} está cadastrada no turno da ${oldName}. Deseja realizar esta reserva excepcionalmente no turno da ${newName}?`, confirmLabel: "Confirmar alteração" });
      if (!accepted) return;
      setExceptionConfirmed(true);
    }
    else setExceptionConfirmed(false);
    setShiftId(next);
    setChangeShift(false);
    setError("");
  }
  useEffect(() => {
    if (!pedagogical || (admin && !teacherId)) { setOptions([]); setOptionsBusy(false); return; }
    let active = true;
    setOptionsError("");
    setOptionsBusy(true);
    void read<PedagogicalOption[]>(`/bookings/pedagogical-options${admin ? `?teacherId=${encodeURIComponent(teacherId)}` : ""}`)
      .then((rows) => { if (active) setOptions(rows); }).catch((e) => { if (active) setOptionsError(resultMessage(e)); })
      .finally(() => { if (active) setOptionsBusy(false); });
    return () => { active = false; };
  }, [pedagogical, admin, teacherId]);
  const classOptions = options.filter((x) => String(x.classGroupId) === classGroupId);
  const units = classOptions.filter((x, i, all) =>
    all.findIndex((a) => a.curricularUnitId === x.curricularUnitId) === i);
  const selectedUnit = classOptions.find((x) => String(x.curricularUnitId) === unitId);
  const capability = selectedUnit?.capabilities.find((item) => String(item.id) === capabilityId);
  const inherited = capability?.requirements;
  const unitAssignments = classOptions.filter((x) => String(x.curricularUnitId) === unitId);
  const selectedUnitDay = uniqueShift(unitAssignments.map((x) => x.weekday));
  useEffect(() => {
    const classes = [...new Set(options.map((item) => item.classGroupId))];
    if (!classGroupId && classes.length === 1) setClassGroupId(String(classes[0]));
    if (classGroupId) {
      const group = data.classes.find((item) => String(item.id) === classGroupId);
      if (group) setStudents(group.students);
      if (!unitId && units.length === 1) setUnitId(String(units[0].curricularUnitId));
    }
    const activity = `${classGroupId}:${unitId}`;
    if (selectedUnit && filledActivity.current !== activity) {
      filledActivity.current = activity;
      applyClassShift(classGroupId, unitId);
      const baseDate = date < earliest || (latest && date > latest) ? earliest : date;
      const assignedDate = selectedUnitDay == null ? baseDate : firstSelected(baseDate, [selectedUnitDay]);
      setDate(latest && assignedDate > latest ? baseDate : assignedDate);
      setSelectedDates(latest && assignedDate > latest ? [] : [assignedDate]);
      setWeekdays(selectedUnitDay == null ? [asDay(assignedDate)] : [selectedUnitDay]);
      const end = nextDate(assignedDate, 28);
      setRepeatUntil(latest && end > latest ? latest : end);
    }
  }, [options, classGroupId, unitId, earliest, latest]);
  const start =
    recurring && weekdays.length ? firstSelected(date, weekdays) : selectedDates[0] ?? date;
  const dates = useMemo(
    () => (recurring ? actualDates(start, repeatUntil, weekdays) : selectedDates),
    [recurring, start, repeatUntil, weekdays, selectedDates],
  );
  const shift: Shift | undefined =
    data.shifts.find((s) => String(s.id) === shiftId);
  const [classCheck, setClassCheck] = useState<{ key: string; conflicts: ClassConflict[]; error: string } | null>(null);
  const [conflictModal, setConflictModal] = useState(false);
  const [checkAttempt, setCheckAttempt] = useState(0);
  const checkDates = dates.filter(day => !(recurring && eadDay !== "" && asDay(day) === Number(eadDay)));
  const checkKey = classGroupId && unitId && shift && checkDates.length && (!admin || teacherId)
    ? JSON.stringify([classGroupId, unitId, shift.id, admin ? teacherId : user.id, checkDates]) : "";
  const checkingClass = !!checkKey && classCheck?.key !== checkKey;
  const classConflicts = classCheck?.key === checkKey ? classCheck.conflicts : [];
  const blockedDates = new Set(classConflicts.filter(item => !item.canReplace || classConflicts.filter(other => other.date === item.date).length > 1).map(item => item.date));
  const allClassDatesBlocked = checkDates.length > 0 && checkDates.every(day => blockedDates.has(day));
  const classCheckError = classCheck?.key === checkKey ? classCheck.error : "";
  useEffect(() => {
    setConflictModal(false);
    if (!checkKey) return;
    let active = true;
    setClassCheck(null);
    const [group, unit, shift, teacher, selected] = JSON.parse(checkKey) as [string, string, number, string, string[]];
    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({ classGroupId: group, curricularUnitId: unit, shiftId: String(shift),
          teacherId: teacher, from: selected[0], to: selected[selected.length - 1] });
        const found = await read<ClassConflict[]>(`/bookings/class-conflicts?${params}`);
        if (!active) return;
        const conflicts = found.filter(item => selected.includes(item.date));
        setClassCheck({ key: checkKey, conflicts, error: "" });
        setConflictModal(conflicts.length > 0);
      } catch (error) {
        if (active) setClassCheck({ key: checkKey, conflicts: [], error: resultMessage(error) });
      }
    }, 200);
    return () => { active = false; window.clearTimeout(timer); };
  }, [checkKey, checkAttempt]);
  useEffect(() => {
    if (editing && data.shifts.length && !shiftId) {
      const found = data.shifts.find((s) => s.startsAt.slice(0, 5) === editing.startsAt.slice(11, 16) && s.endsAt.slice(0, 5) === editing.endsAt.slice(11, 16));
      if (found) setShiftId(String(found.id));
    }
  }, [editing, data.shifts, shiftId]);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (checkingClass || classCheckError) { setError("Aguarde a verificação da turma ou tente verificar novamente."); return; }
    if (allClassDatesBlocked) { setConflictModal(true); return; }
    if (!dates.length || dates.some(d => d < today)) { setError("Selecione datas válidas a partir de hoje."); return; }
    if (semester && (dates.some((day) => day < semester.startDate || day > semester.endDate) || (recurring && repeatUntil > semester.endDate))) {
      setError(`Selecione datas do semestre ${semester.name}, de ${dateBR(semester.startDate)} a ${dateBR(semester.endDate)}.`); return;
    }
    if (!shift) {
      setError("Selecione um turno. Se a turma estiver sem turno, peça ao Admin para configurar a oferta.");
      return;
    }
    if (admin && !teacherId) { setError("Selecione o instrutor responsável."); return; }
    if (recurring && (!dates.length || repeatUntil < start || repeatUntil > recurrenceLimit(start))) {
      setError("Selecione dias e um término válido para a recorrência.");
      return;
    }
    if (pedagogical && (!classGroupId || !unitId)) {
      setError("Selecione turma e UC.");
      return;
    }
    if (officialShift != null && shift.id !== officialShift && (!exceptionConfirmed || recurring || dates.length !== 1)) {
      setError("Confirme a exceção de turno para uma única data."); return;
    }
    setBusy(true);
    try {
      const payload = {
        teacherId: admin ? teacherId : null,
        classGroupId: classGroupId ? Number(classGroupId) : null,
        curricularUnitId: pedagogical ? Number(unitId) : null,
        curricularCapabilityId: capabilityId ? Number(capabilityId) : null,
        startsAt: `${start}T${shift.startsAt.slice(0, 8)}`,
        endsAt: `${start}T${shift.endsAt.slice(0, 8)}`,
        students,
        recurrence: recurring ? "Semanal" : "Nenhuma",
        weekdaysMask: recurring
          ? weekdays.reduce((n, d) => n | (1 << d), 0)
          : selectedDates.length > 1 ? selectedDates.reduce((n, d) => n | (1 << asDay(d)), 0) : 0,
        repeatUntil: recurring ? repeatUntil : selectedDates.length > 1 ? selectedDates[selectedDates.length - 1] : null,
        recurringEadWeekday: recurring && eadDay !== "" ? Number(eadDay) : null,
        studentsPerComputer: perComputer,
        reason,
        lessonPlanLink: lessonPlanLink || null,
        turnExceptionConfirmed: exceptionConfirmed,
        resources: resources.map(({ resourceCatalogItemId, quantity }) => ({ resourceCatalogItemId, quantity })),
        ...(!need.needsStudentComputers && need.softwareIds.length === 0
            ? { ...need, minRamGb: 0, minTier: "Basico", needsDedicatedGpu: false }
            : need),
      };
      const created = editing
        ? await put<{ id: number; qualificationWarning: boolean }>(`/bookings/${editing.id}`, { booking: payload, version: editing.version })
        : await post<{ id: number; qualificationWarning: boolean }>("/bookings", payload);
      await reload();
      if (editing) onSaved?.();
      else onCreated(created.id, created.qualificationWarning);
    } catch (err) {
      setError(resultMessage(err));
    } finally {
      setBusy(false);
    }
  }
  const resourceSummary = [need.needsProjector && "Projetor", need.needsTeacherComputer && "Computador do instrutor",
    need.needsStudentComputers && "Computadores para alunos",
    (need.needsStudentComputers || need.softwareIds.length > 0) && need.minRamGb > 0 && `${need.minRamGb} GB RAM`,
    (need.needsStudentComputers || need.softwareIds.length > 0) && need.needsDedicatedGpu && "GPU dedicada",
    ...need.softwareIds.map(id => data.software.find(item => item.id === id)?.name ?? "Software selecionado")].filter(Boolean).join(", ");
  const inheritedSummary = [inherited?.roomKind && roomKind(inherited.roomKind), inherited?.requiresProjector && "Projetor",
    inherited?.requiredComputers && `${inherited.requiredComputers} computadores`, inherited?.minRamGb && `${inherited.minRamGb} GB RAM`,
    ...(selectedUnit?.resources ?? []).map(item => `${item.quantity} × ${item.name}`),
    ...(inherited?.resources ?? []).map(item => `${item.quantity} × ${item.name}`),
    ...(inherited?.software ?? []).map(item => item.requiredLicenses ? `${item.name} (${item.requiredLicenses} licenças)` : item.name),
    classAssignments.some(item => item.needsProjector) && "Projetor",
    classAssignments.some(item => item.needsTeacherComputer) && "Computador do instrutor",
    classAssignments.some(item => item.needsStudentComputers) && "Computadores para alunos",
    classAssignments.some(item => item.needsDedicatedGpu) && "GPU dedicada",
    ...classAssignments.filter(item => item.minRamGb > 0).map(item => `${item.minRamGb} GB RAM`),
    ...classAssignments.filter(item => item.minTier !== "Basico" && item.minTier).map(item => `Desempenho ${item.minTier.toLocaleLowerCase("pt-BR")}`),
    ...classAssignments.flatMap(item => (item.softwareIds ?? []).map(id => data.software.find(software => software.id === id)?.name ?? `Software #${id}`))
  ].filter(Boolean);
  return (
    <form onSubmit={submit} onInvalidCapture={(event) => {
      let section = (event.target as HTMLElement).closest("details");
      while (section) { section.open = true; section = section.parentElement?.closest("details") ?? null; }
    }} onChange={(event) => { if ((event.target as HTMLInputElement).type !== "search") setDirty(true); }} className="space-y-5 [&_input]:scroll-mb-32 [&_select]:scroll-mb-32 [&_summary]:scroll-mb-32 [&_button]:scroll-mb-32">
      {!editing && <ol aria-label="Etapas da reserva" className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-ink">
        <li aria-current="step" className="font-semibold text-ink">1. Dados da aula</li><li>2. Escolher sala</li><li>3. Confirmar</li>
      </ol>}
      {error && <div ref={errorRef} tabIndex={-1} className="rounded-control focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500"><Notice message={error} /></div>}
      <fieldset disabled={busy} className="space-y-5">
      <section aria-label="Turma e atividade" className="space-y-3">
      <h3 className="font-semibold text-ink">Turma e atividade</h3>
      {admin && <SearchableSelect label="Instrutor responsável" required value={teacherId}
        options={[{ value: "", label: "Selecione um instrutor" }, ...data.teachers.map((teacher) => ({ value: teacher.id, label: teacher.displayName }))]}
        disabled={!!editing}
        onChange={(value) => {
          setTeacherId(value); setOptions([]); setClassGroupId(""); setUnitId(""); setCapabilityId(""); setExceptionConfirmed(false); setShiftId("");
        }} />}
      {pedagogical && optionsBusy && <p className="text-sm text-muted-ink">Carregando atribuições...</p>}
      {pedagogical && optionsError && <Notice message={optionsError} />}
      {pedagogical && (!admin || teacherId) && !optionsBusy && options.length === 0 && !optionsError &&
        <Notice type="info" message={admin
          ? "Não há turmas e UCs vinculadas ao instrutor selecionado. Defina o responsável pela UC na turma."
          : "Não há turmas e UCs vinculadas ao seu perfil. Solicite o vínculo ao administrador."} />}
      <div className="grid sm:grid-cols-2 gap-3">
        <SearchableSelect label="Turma"
          value={classGroupId} required={pedagogical}
          disabled={optionsBusy || !!optionsError || (admin && !teacherId)}
          onChange={(value) => {
              setClassGroupId(value);
              setUnitId(""); setCapabilityId("");
              applyClassShift(value);
              const c = data.classes.find(
                (c) => String(c.id) === value,
              );
              if (c) setStudents(c.students);
            }} options={[{ value: "", label: pedagogical ? "Selecione uma turma" : "Sem turma vinculada" },
              ...(pedagogical ? data.classes.filter((c) => options.some((x) => x.classGroupId === c.id)) : data.classes)
                .map((c) => ({ value: String(c.id), label: [c.code, c.name, data.semesters.find(item => item.id === c.semesterId)?.name,
                  data.shifts.find((s) => s.id === c.shiftId)?.name].filter(Boolean).join(" · ") }))]} />
        {pedagogical && <Field label="Unidade curricular">
          <select className="field" required value={unitId} disabled={!classGroupId || optionsBusy || !!optionsError} onChange={(e) => {
            setUnitId(e.target.value); setCapabilityId("");
          }}>
            <option value="">Selecione uma UC</option>
            {units.map((x) => <option key={x.curricularUnitId} value={x.curricularUnitId}>{x.unitName}</option>)}
          </select>
        </Field>}
        {pedagogical && <Field label="Capacidade (opcional)">
          <select className="field" value={capabilityId} disabled={!selectedUnit} onChange={(e) => setCapabilityId(e.target.value)}>
            <option value="">Sem capacidade específica</option>
            {selectedUnit?.capabilities.map((x) => <option key={x.id} value={x.id}>{x.description}</option>)}
          </select>
        </Field>}
        {pedagogical && selectedUnit?.qualificationWarning &&
          <Notice type="info" message="Habilitação para esta UC não cadastrada no perfil. A reserva pode prosseguir." />}
        <p className="self-end py-2 text-sm text-muted-ink">Alunos: <strong className="font-medium text-ink">{classGroupId ? students : "Selecione uma turma"}</strong></p>
      </div>
      </section>
      <section aria-label="Datas e turno" className="space-y-3">
        <h3 className="font-semibold text-ink">Datas e turno</h3>
        {shift && !changeShift ? <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-ink"><strong>{shift.name}</strong> · {shift.startsAt.slice(0, 5)}–{shift.endsAt.slice(0, 5)}{exceptionConfirmed ? " · Exceção" : ""}</p>
          {data.shifts.length > 1 && <button type="button" className="btn-quiet" onClick={() => setChangeShift(true)}>Alterar turno</button>}
        </div> : <Field label="Turno completo">
          <select
            className="field"
            value={shiftId}
            onChange={(e) => void chooseShift(e.target.value)}
            required
          >
            <option value="">Selecione um turno</option>
            {data.shifts.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} · {s.startsAt.slice(0, 5)}–{s.endsAt.slice(0, 5)}
              </option>
            ))}
          </select>
        </Field>}
        {semester && <p className="text-sm text-muted-ink">{semester.name}: {dateBR(semester.startDate)} a {dateBR(semester.endDate)}</p>}
        {selectedUnit && <p className="text-sm text-muted-ink">{selectedUnitDay == null
          ? unitAssignments.every((item) => item.weekday == null) ? "Selecione as datas da reserva." : "Há mais de um dia atribuído; selecione as datas correspondentes."
          : `Dia atribuído: ${names[selectedUnitDay]}.`}</p>}
      <Checkbox
        label="Repetir semanalmente"
        checked={recurring}
        onChange={(value) => { if (value && exceptionConfirmed) { setError("Exceção de turno não pode ser recorrente. Volte ao turno oficial para repetir."); return; } if (!value) setSelectedDates([date]); setRecurring(value); }}
      />
      <p className="text-sm text-muted-ink">{recurring ? "Selecione os dias da semana que deseja repetir e informe até quando." : "Datas específicas: selecione uma ou mais datas da mesma semana. Escolher outra semana substitui a seleção anterior."}</p>
        <WeeklyCalendar selectedDates={selectedDates} date={date} weekdays={weekdays} recurring={recurring} today={today} earliest={earliest} latest={latest} onSelect={async (selected) => {
          if (!recurring && selectedDates.length > 0 && weekStart(selectedDates[0]) !== weekStart(selected) &&
            !await confirm({ title: "Substituir as datas selecionadas?", message: "As datas avulsas são selecionadas em uma semana por vez. Ao escolher esta data, a seleção da semana anterior será substituída.", confirmLabel: "Substituir datas" })) return;
          setDirty(true);
          if (recurring) {
            const selectedDay = asDay(selected);
            const next = weekdays.includes(selectedDay) ? weekdays.filter((item) => item !== selectedDay) : [...weekdays, selectedDay];
            setWeekdays(next);
            if (!next.includes(asDay(date)) && next.length) setDate(firstSelected(date, next));
            if (selected < date && next.includes(selectedDay)) setDate(selected);
            if (eadDay === String(selectedDay) && !next.includes(selectedDay)) setEadDay("");
          } else {
            const next = toggleSpecificDate(selectedDates, selected);
            if (exceptionConfirmed && next.length > 1) { setError("Exceção de turno permite somente uma data."); return; }
            setSelectedDates(next); setDate(next[0] ?? selected);
            setWeekdays(next.map(asDay));
          }
          if (repeatUntil < selected) setRepeatUntil(selected);
          if (repeatUntil > recurrenceLimit(selected)) setRepeatUntil(recurrenceLimit(selected));
          setError("");
        }} />
      {!recurring && <p className="text-sm text-muted-ink" role="status">Datas selecionadas: {selectedDates.length ? selectedDates.map(dateBR).join(", ") : "Nenhuma"}.</p>}
      {recurring && (
        <div className="bg-surface rounded-xl border border-line p-4 space-y-3">
          <button type="button" className="field text-left" aria-label="Repetir até" aria-haspopup="dialog" onClick={() => setUntilOpen(true)}>
            <span className="field-label !mb-0">Repetir até</span>{dateBR(repeatUntil)}
          </button>
          <details open={eadDay !== "" || undefined}><summary className="cursor-pointer py-2 text-sm text-muted-ink">Configurar dia EAD</summary><Field label="Dia com EAD semanal (opcional)">
            <select
              className="field"
              value={eadDay}
              onChange={(e) => setEadDay(e.target.value)}
            >
              <option value="">Todos os dias presenciais</option>
              {weekdays.map((d) => (
                <option key={d} value={d}>
                  {names[d]} — EAD
                </option>
              ))}
            </select>
          </Field></details>
          <p className="text-xs text-muted-ink" role="status">
            {dates.length} data(s) solicitada(s). A disponibilidade das salas será verificada na próxima etapa. {" "}
            {dates.length > 0
              ? `Primeira: ${dateBR(dates[0])}. Última: ${dateBR(dates[dates.length - 1])}.`
              : "Nenhum encontro neste período."}
          </p>
        </div>
      )}
      {untilOpen && <RepeatUntilCalendar start={start} value={repeatUntil} weekdays={weekdays} today={today} latest={latest}
        onClose={() => setUntilOpen(false)} onConfirm={(selected) => { setDirty(true); setRepeatUntil(selected); setUntilOpen(false); }} />}
      {checkingClass && <p role="status" className="text-sm text-muted-ink">Verificando aulas da turma nas datas selecionadas…</p>}
      {classCheckError && <div className="space-y-2"><Notice message={`Não foi possível verificar as aulas da turma. ${classCheckError}`} />
        <button type="button" className="btn-secondary" onClick={() => setCheckAttempt(value => value + 1)}>Verificar novamente</button></div>}
      {classConflicts.length > 0 && <div className="space-y-2">
        <Notice type="info" message={allClassDatesBlocked ? "A turma já possui aula em todas as datas selecionadas neste horário. Escolha outras datas para continuar." : "A turma já possui aula em parte das datas selecionadas. Confira os conflitos antes de escolher a sala."} />
        <button type="button" className="btn-secondary" onClick={() => setConflictModal(true)}>Ver aulas já agendadas</button>
      </div>}
      {conflictModal && classConflicts.length > 0 && <Modal title="A turma já possui aula neste horário" width="max-w-lg" onClose={() => setConflictModal(false)}>
        <div className="space-y-4">
          <p className="break-words font-semibold text-ink">{selectedClass?.name}</p>
          <p className="text-sm text-muted-ink">{allClassDatesBlocked
            ? "Não é possível escolher uma sala para estas datas, pois a turma já tem aula no mesmo horário. Escolha outras datas para continuar."
            : "As datas com conflito não poderão receber uma nova reserva. Você pode escolher outras datas ou continuar para consultar as datas livres. Alocações elegíveis do próprio instrutor podem ser substituídas na escolha da sala."}</p>
          <ul className="space-y-3" aria-label="Aulas já agendadas">
            {classConflicts.map((item, index) => <li key={`${item.startsAt}-${index}`} className="rounded-panel border border-line bg-surface p-3 text-sm">
              <p className="font-semibold text-ink">{dateBR(item.date)} · {item.startsAt.slice(11, 16)}–{item.endsAt.slice(11, 16)}</p>
              <p className="break-words text-muted-ink">Instrutor: <strong className="font-medium text-ink">{item.teacherName || "Instrutor não identificado"}</strong></p>
              <p className="break-words text-muted-ink">Ambiente: <span className="text-ink">{item.roomName}</span></p>
            </li>)}
          </ul>
          <button type="button" className="btn-primary min-h-11 w-full" onClick={() => setConflictModal(false)}>Revisar datas</button>
        </div>
      </Modal>}
      </section>
      <section aria-label="Equipamentos, recursos e softwares" className="space-y-2">
      {inheritedSummary.length > 0 && <p className="break-words text-sm text-muted-ink"><strong className="text-ink">Da UC, capacidade ou atribuição:</strong> {[...new Set(inheritedSummary)].join(", ")}</p>}
      <details open={editing ? true : undefined}>
      <summary className="min-h-11 cursor-pointer py-3 font-semibold text-ink">Recursos adicionais (opcional)</summary>
      <div className="space-y-3">
      {(resourceSummary || resources.length === 0) && <p className="break-words text-sm text-muted-ink">{resourceSummary ? `Nesta reserva: ${resourceSummary}` : "Nenhum recurso adicional selecionado."}</p>}
      {resources.map(resource => <div key={resource.resourceCatalogItemId} className="grid gap-3 rounded-panel border border-line p-3 sm:grid-cols-[1fr_8rem_auto] sm:items-end">
        <p className="min-w-0 break-words font-medium text-ink">{resource.name} <span className="text-sm font-normal text-muted-ink">· {resource.category}</span></p>
        <Field label={`Quantidade de ${resource.name}`}><input className="field" type="number" required min={1} max={100000} step={1} value={resource.quantity || ""}
          onChange={event => setResources(current => current.map(item => item.resourceCatalogItemId === resource.resourceCatalogItemId
            ? { ...item, quantity: Number(event.target.value) } : item))} /></Field>
        <button type="button" className="btn-quiet min-h-11 text-[var(--color-remove-ink)]" aria-label={`Remover ${resource.name}`}
          onClick={() => { setDirty(true); setResources(current => current.filter(item => item.resourceCatalogItemId !== resource.resourceCatalogItemId)); }}>Remover</button>
      </div>)}
      <button type="button" className="btn-secondary min-h-11" aria-expanded={resourcesOpen} aria-controls="booking-resources"
        onClick={() => setResourcesOpen(open => !open)}><Plus size={16} aria-hidden="true" />Adicionar recurso</button>
      <div id="booking-resources" hidden={!resourcesOpen} className="border-t border-line pt-4 space-y-3">
        {resourceCatalogBusy ? <p role="status" className="muted">Carregando equipamentos e recursos…</p>
          : resourceCatalogError ? <div className="space-y-2"><Notice message={resourceCatalogError} />
            <button type="button" className="btn-secondary" onClick={() => void loadResourceCatalog()}>Tentar novamente</button></div>
          : <SearchableSelect label="Equipamento ou recurso" value="" searchThreshold={0}
            options={[{ value: "", label: "Selecione para adicionar" }, ...resourceCatalog.filter(item => item.active && !resources.some(resource => resource.resourceCatalogItemId === item.id))
              .map(item => ({ value: String(item.id), label: `${item.name} · ${item.category}` }))]}
            onChange={value => {
              const item = resourceCatalog.find(item => String(item.id) === value);
              if (item) { setDirty(true); setResources(current => [...current, { resourceCatalogItemId: item.id, name: item.name, category: item.category, quantity: 1 }]); }
            }} />}
        {!resourceCatalogBusy && !resourceCatalogError && !resourceCatalog.some(item => item.active && !resources.some(resource => resource.resourceCatalogItemId === item.id)) &&
          <p className="muted">Nenhum outro equipamento ou recurso disponível no catálogo.</p>}
      </div>
      <details><summary className="min-h-11 cursor-pointer py-3 text-sm font-medium text-ink">Computadores, projetor e softwares</summary><div className="border-t border-line pt-4 space-y-3">
        <NeedFields value={need} onChange={(value) => { setDirty(true); setNeed(value); }} software={data.software} resourcePicker />
        {(need.needsStudentComputers || need.softwareIds.length > 0) && (
          <Field label="Alunos por computador (1, dupla ou grupo)">
            <input
              type="number"
              className="field"
              min="1"
              max="20"
              value={perComputer}
              onChange={(e) => setPerComputer(Number(e.target.value))}
            />
          </Field>
        )}
      </div>
      </details>
      </div>
      </details>
      <details><summary className="min-h-11 cursor-pointer rounded py-3 text-sm font-medium text-muted-ink">Informações adicionais</summary>
      <Field label="Link do plano de ensino (opcional)">
        <input
          type="url"
          className="field"
          placeholder="https://..."
          value={lessonPlanLink}
          onChange={(e) => setLessonPlanLink(e.target.value)}
        />
      </Field>
      </details>
      </section>
      <div className="sticky bottom-0 z-10 space-y-2 border-t border-line bg-surface py-3">
      {!editing && <p className="text-sm text-muted-ink">A reserva será confirmada após escolher a sala.</p>}
      <div className={`gap-2 ${onCancel ? "grid grid-cols-[auto_minmax(0,1fr)] sm:flex sm:justify-end" : "flex justify-end"}`}>
        {onCancel && <button type="button" className="btn-secondary" disabled={busy} onClick={onCancel}>Cancelar</button>}
        <SubmitButton busy={busy} disabled={checkingClass || !!classCheckError || allClassDatesBlocked}>{editing ? "Salvar alterações" : "Escolher sala"}</SubmitButton>
      </div>
      </div>
      </fieldset>
    </form>
  );
}
