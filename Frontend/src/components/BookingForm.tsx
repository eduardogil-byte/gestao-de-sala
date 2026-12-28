import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { post, put, read } from "../lib/api";
import { localDate, nextDate, resultMessage, dateBR } from "../lib/utils";
import { useData } from "../lib/data";
import { ActivityFields, activityDefaults, updateRequirements } from "./ActivityRequirements";
import { NeedFields, defaultNeed } from "./NeedFields";
import { WeeklyCalendar, RepeatUntilCalendar, recurrenceLimit, weekStart } from "./BookingCalendars";
import { Checkbox, Field, Modal, Notice, SearchableSelect, SubmitButton, useConfirmation } from "./UI";
import { InstructorSearch } from "./InstructorSearch";
import { SearchCombobox } from "./SearchCombobox";
import { InfoTooltip } from "./InfoTooltip";
import { calendarLabels } from "./OccupationCardStatuses";
import type { CalendarEvent } from "./SemesterCalendar";
import type { Booking, Need, ResourceCatalogItem, Shift, User } from "../types";

type Resource = { resourceCatalogItemId?: number | null; name: string; category?: string; quantity: number };
type ClassConflict = { date: string; startsAt: string; endsAt: string; roomName: string; teacherName: string | null; curricularUnitName: string | null; canReplace: boolean };
type CapabilityRequirements = {
  requiresProjector: boolean; requiredComputers: number | null; minRamGb: number | null;
  studentsPerComputer?: number | null;
  resources: Resource[]; software: { softwareId?: number; name: string; requiredLicenses: number | null }[];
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
export function BookingForm({ onCreated, onSaved, onCancel, onStateChange, editing, user, semesterId }: {
  semesterId?: number;
  onCreated: (id: number, qualificationWarning: boolean) => void; onSaved?: () => void; onCancel?: () => void;
  onStateChange?: (state: { dirty: boolean; busy: boolean }) => void; editing?: Booking; user: User;
}) {
  const confirm = useConfirmation();
  const { data, reload } = useData();
  const admin = user.roles.includes("Admin");
  const [teacherId, setTeacherId] = useState(editing?.teacherId ?? "");
  const today = localDate(new Date());
  const [date, setDate] = useState(editing?.startsAt.slice(0, 10) ?? today);
  const [visibleWeek, setVisibleWeek] = useState(weekStart(date));
  const [selectedDates, setSelectedDates] = useState<string[]>(editing && editing.recurrence === "Nenhuma" && editing.repeatUntil
    ? actualDates(editing.startsAt.slice(0, 10), editing.repeatUntil, [0,1,2,3,4,5,6].filter(d => (editing.weekdaysMask & (1 << d)) !== 0))
    : [editing?.startsAt.slice(0, 10) ?? today]);
  const [shiftId, setShiftId] = useState("");
  const [changeShift, setChangeShift] = useState(false);
  const reason = editing?.reason ?? "Aula";
  const [students, setStudents] = useState(editing?.students ?? 25);
  const studentClass = useRef(editing?.classGroupId == null ? "" : String(editing.classGroupId));
  const studentsErrorId = useId();
  const studentsInvalid = !Number.isInteger(students) || students < 1 || students > 500;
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
  const [assignedOptions, setOptions] = useState<PedagogicalOption[]>([]);
  const options = useMemo(() => {
    if (semesterId == null) return assignedOptions;
    const classIds = new Set(data.classes.filter(group => group.semesterId === semesterId).map(group => group.id));
    return assignedOptions.filter(item => classIds.has(item.classGroupId));
  }, [assignedOptions, data.classes, semesterId]);
  const [optionsError, setOptionsError] = useState("");
  const [optionsBusy, setOptionsBusy] = useState(false);
  const [need, setNeed] = useState<Need>(editing ? { needsProjector: editing.needsProjector, needsTeacherComputer: editing.needsTeacherComputer, needsStudentComputers: editing.needsStudentComputers, minTier: editing.minTier, minRamGb: editing.minRamGb, needsDedicatedGpu: editing.needsDedicatedGpu, softwareIds: editing.softwareIds } : { ...defaultNeed, needsProjector: false, needsTeacherComputer: false });
  const [overrides, setOverrides] = useState(() => editing?.requirementOverrides ?? activityDefaults([]).requirementOverrides);
  const filledRequirements = useRef(editing?.requirementOverrides ? `${editing.teacherId}:${editing.classGroupId}:${editing.curricularUnitId}:${editing.curricularCapabilityId ?? ""}` : "");
  const [resourcesOpen, setResourcesOpen] = useState(false);
  const [resources, setResources] = useState<NonNullable<Booking["resources"]>>(editing?.resources ?? []);
  const [quantityDraft, setQuantityDraft] = useState<{ key: string; value: string } | null>(null);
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
      if (recurring) {
        setError("Exceção de turno só vale para uma data. Desmarque “Repetir semanalmente”.");
        return;
      }
      if (selectedDates.length > 1) {
        setError("Exceção de turno só vale para uma data. Deixe apenas um dia marcado no calendário.");
        return;
      }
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
  const requirements = classAssignments.filter(item => item.curricularUnitId === Number(unitId));
  const activityKey = `${admin ? teacherId : user.id}:${classGroupId}:${unitId}:${capabilityId}`;
  useEffect(() => {
    if (filledRequirements.current === activityKey || optionsBusy || resourceCatalogBusy || !selectedUnit ||
      (capabilityId && !capability)) return;
    const saved = editing && !filledRequirements.current && editing.curricularUnitId === Number(unitId) &&
      editing.classGroupId === Number(classGroupId) && (editing.curricularCapabilityId ?? 0) === Number(capabilityId) ? editing : undefined;
    const software = (inherited?.software ?? []).flatMap(item => {
      const softwareId = item.softwareId ?? data.software.find(s => s.name === item.name)?.id;
      return softwareId == null ? [] : [{ softwareId, requiredLicenses: item.requiredLicenses }];
    });
    const defaults = activityDefaults(requirements, inherited ? { ...inherited, software, resources: [] } : null, saved);
    const selected = defaults.requirementOverrides;
    const rows = new Map<number, NonNullable<Booking["resources"]>[number]>();
    const normalize = (text: string) => text.trim().toLocaleUpperCase("pt-BR");
    for (const resource of [...(selectedUnit.resources ?? []), ...(inherited?.resources ?? []), ...(saved?.resources ?? [])]) {
      const matches = resourceCatalog.filter(item => normalize(item.name) === normalize(resource.name) &&
        (!resource.category || normalize(item.category) === normalize(resource.category)));
      const id = resource.resourceCatalogItemId ?? (matches.length === 1 ? matches[0].id : null);
      if (id == null) {
        selected.resources.push({ name: resource.name, category: resource.category ?? "", quantity: resource.quantity });
        continue;
      }
      const item = resourceCatalog.find(r => r.id === id);
      rows.set(id, { resourceCatalogItemId: id, name: item?.name ?? resource.name, category: item?.category ?? resource.category ?? "",
        quantity: Math.max(resource.quantity, rows.get(id)?.quantity ?? 0) });
    }
    filledRequirements.current = activityKey;
    setResources([...rows.values()]);
    setOverrides(selected);
    setNeed({ needsStudentComputers: defaults.needsStudentComputers, minTier: defaults.minTier, minRamGb: defaults.minRamGb,
      softwareIds: defaults.softwareIds, needsProjector: selected.needsProjector, needsTeacherComputer: selected.needsTeacherComputer,
      needsDedicatedGpu: selected.needsDedicatedGpu });
    setPerComputer(saved?.studentsPerComputer ?? defaults.studentsPerComputer);
    setQuantityDraft(null);
  }, [activityKey, selectedUnit, capability, optionsBusy, resourceCatalogBusy, resourceCatalog, data.software, requirements, editing]);
  const resourceRows = new Map(resources.map(item => [String(item.resourceCatalogItemId), item]));
  const hasInheritedRequirements = !!inherited || need.needsStudentComputers || need.needsProjector || need.needsTeacherComputer || resources.length > 0;
  const unitAssignments = classOptions.filter((x) => String(x.curricularUnitId) === unitId);
  const selectedUnitDay = uniqueShift(unitAssignments.map((x) => x.weekday));
  useEffect(() => {
    const classes = [...new Set(options.map((item) => item.classGroupId))];
    if (!classGroupId && classes.length === 1) setClassGroupId(String(classes[0]));
    if (classGroupId) {
      const group = data.classes.find((item) => String(item.id) === classGroupId);
      if (group && studentClass.current !== classGroupId) { setStudents(group.students); studentClass.current = classGroupId; }
      if (!unitId && units.length === 1) setUnitId(String(units[0].curricularUnitId));
    }
    const activity = `${classGroupId}:${unitId}`;
    if (!classGroupId) studentClass.current = "";
    if (selectedUnit && filledActivity.current !== activity) {
      filledActivity.current = activity;
      applyClassShift(classGroupId, unitId);
      const baseDate = semester && (date < semester.startDate || date > semester.endDate)
        ? today >= semester.startDate && today <= semester.endDate ? today : semester.startDate
        : date < earliest && (!latest || earliest <= latest) ? earliest : date;
      const assignedDate = selectedUnitDay == null ? baseDate : firstSelected(baseDate, [selectedUnitDay]);
      setDate(latest && assignedDate > latest ? baseDate : assignedDate);
      setSelectedDates(assignedDate < today || latest && assignedDate > latest ? [] : [assignedDate]);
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
  const [classCheck, setClassCheck] = useState<{ key: string; conflicts: ClassConflict[]; events: Record<string, CalendarEvent>; error: string } | null>(null);
  const [checkAttempt, setCheckAttempt] = useState(0);
  const [classWarningOpen, setClassWarningOpen] = useState(false);
  const classWarningDescriptionId = useId();
  const checkDates = dates.filter(day => !(recurring && eadDay !== "" && asDay(day) === Number(eadDay)));
  const queryFrom = semester?.startDate ?? [visibleWeek, ...checkDates].sort()[0];
  const queryTo = semester?.endDate ?? [nextDate(visibleWeek, 6), ...checkDates].sort().at(-1)!;
  const checkKey = classGroupId && unitId && shift && (!admin || teacherId)
    ? JSON.stringify([classGroupId, unitId, shift.id, admin ? teacherId : user.id, queryFrom, queryTo]) : "";
  const checkingClass = !!checkKey && classCheck?.key !== checkKey;
  const currentCheck = classCheck?.key === checkKey ? classCheck : null;
  const eventDates = currentCheck?.events;
  const { unavailableDates, ownLessons } = useMemo(() => {
    const unavailableDates: Record<string, string> = {};
    const ownLessons: Record<string, string> = {};
    for (const [day, event] of Object.entries(currentCheck?.events ?? {})) {
      unavailableDates[day] = [calendarLabels[event.kind] ?? "Evento", event.description].filter(Boolean).join(" · ");
    }
    for (const item of currentCheck?.conflicts ?? []) {
      const time = `${item.startsAt.slice(11, 16)}–${item.endsAt.slice(11, 16)}`;
      if (item.canReplace && !unavailableDates[item.date]) {
        ownLessons[item.date] = `${time} · ${item.roomName}${admin ? ` · ${item.teacherName}` : ""}`;
      } else {
        unavailableDates[item.date] ??= `Aula da turma · ${time} · ${item.roomName} · ${item.teacherName || "Instrutor não identificado"}.`;
      }
    }
    return { unavailableDates, ownLessons };
  }, [currentCheck, admin]);
  const requestedClassConflicts = (currentCheck?.conflicts ?? []).filter(item => checkDates.includes(item.date) && unavailableDates[item.date]);
  const conflictingDateCount = new Set(requestedClassConflicts.map(item => item.date)).size;
  const datesWithEvents = dates.flatMap(day => {
    const event = eventDates?.[day];
    return event ? [{ day, event }] : [];
  });
  const blockedDates = new Set(Object.keys(unavailableDates));
  const allClassDatesBlocked = checkDates.length > 0 && checkDates.every(day => blockedDates.has(day));
  const classCheckError = classCheck?.key === checkKey ? classCheck.error : "";
  useEffect(() => {
    if (!checkKey) return;
    let active = true;
    setClassCheck(null);
    const [group, unit, shift, teacher, from, to] = JSON.parse(checkKey) as [string, string, number, string, string, string];
    const timer = window.setTimeout(async () => {
      try {
        const requests: Promise<ClassConflict[]>[] = [];
        for (let first = from; first <= to; first = nextDate(first, 367)) {
          const last = nextDate(first, 366);
          const params = new URLSearchParams({ classGroupId: group, curricularUnitId: unit, shiftId: String(shift),
            teacherId: teacher, from: first, to: last < to ? last : to });
          requests.push(read<ClassConflict[]>(`/bookings/class-conflicts?${params}`));
        }
        const [results, calendar] = await Promise.all([
          Promise.all(requests),
          semester ? read<{ events: CalendarEvent[] }>(`/semesters/${semester.id}/calendar`) : null,
        ]);
        if (!active) return;
        const events: Record<string, CalendarEvent> = {};
        for (const event of calendar?.events ?? []) {
          for (let day = event.startDate; day <= event.endDate; day = nextDate(day, 1)) events[day] = event;
        }
        setClassCheck({ key: checkKey, conflicts: results.flat(), events, error: "" });
      } catch (error) {
        if (active) setClassCheck({ key: checkKey, conflicts: [], events: {}, error: resultMessage(error) });
      }
    }, 200);
    return () => { active = false; window.clearTimeout(timer); };
  }, [checkKey, checkAttempt, semester?.id]);
  useEffect(() => {
    if (recurring || !currentCheck) return;
    const blocked = (date: string) => !!unavailableDates[date];
    setSelectedDates(current => current.some(blocked) ? current.filter(date => !blocked(date)) : current);
  }, [currentCheck, unavailableDates, recurring]);
  useEffect(() => {
    if (editing && teacherId === editing.teacherId && data.shifts.length && !shiftId) {
      const found = data.shifts.find((s) => s.startsAt.slice(0, 5) === editing.startsAt.slice(11, 16) && s.endsAt.slice(0, 5) === editing.endsAt.slice(11, 16));
      if (found) setShiftId(String(found.id));
    }
  }, [editing, teacherId, data.shifts, shiftId]);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (studentsInvalid) { setError("Informe uma quantidade de alunos entre 1 e 500."); return; }
    if (checkingClass || classCheckError) { setError("Aguarde a verificação da turma ou tente verificar novamente."); return; }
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
    if (filledRequirements.current !== activityKey) {
      setError("Aguarde o carregamento dos requisitos da atividade."); return;
    }
    if (officialShift != null && shift.id !== officialShift && (!exceptionConfirmed || recurring || dates.length !== 1)) {
      setError("Confirme a exceção de turno para uma única data."); return;
    }
    if (requestedClassConflicts.length) {
      setClassWarningOpen(true);
      return;
    }
    await save(shift);
  }
  async function save(shift: Shift) {
    if (busy) return;
    setClassWarningOpen(false);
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
        requirementOverrides: { ...overrides, roomKind: null },
        reason,
        lessonPlanLink: editing?.lessonPlanLink || null,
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
  return (
    <form onSubmit={submit} onInvalidCapture={(event) => {
      let section = (event.target as HTMLElement).closest("details");
      while (section) { section.open = true; section = section.parentElement?.closest("details") ?? null; }
    }} onChange={(event) => { if ((event.target as HTMLInputElement).type !== "search") setDirty(true); }} className="space-y-5 [&_input]:scroll-mb-32 [&_select]:scroll-mb-32 [&_summary]:scroll-mb-32 [&_button]:scroll-mb-32">
      {error && <div ref={errorRef} tabIndex={-1} className="rounded-control focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500"><Notice message={error} /></div>}
      <fieldset disabled={busy} className="space-y-5">
      <section aria-label="Turma e atividade" className="rounded-panel border border-line p-3 sm:p-4 space-y-3">
      <h3 className="font-semibold text-ink">Aula</h3>
      {admin && <InstructorSearch label="Buscar instrutor responsável" value={teacherId} showAllOnFocus
        teachers={data.teachers.filter(item => !item.isArchived)}
        onChange={(value) => {
          if (value === teacherId) return;
          setDirty(true); filledActivity.current = "";
          setTeacherId(value); setOptions([]); setClassGroupId(""); setUnitId(""); setCapabilityId(""); setExceptionConfirmed(false); setShiftId("");
        }} />}
      {pedagogical && optionsBusy && <p className="text-sm text-muted-ink">Carregando atribuições...</p>}
      {pedagogical && optionsError && <Notice message={optionsError} />}
      {pedagogical && (!admin || teacherId) && !optionsBusy && options.length === 0 && !optionsError &&
        <Notice type="info" message={assignedOptions.length > 0 && semesterId != null
          ? "Nenhuma turma vinculada neste semestre. Selecione outro semestre em Reservas."
          : admin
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
        {pedagogical && <SearchableSelect label="Unidade curricular" required value={unitId} disabled={!classGroupId || optionsBusy || !!optionsError}
          onChange={value => { setUnitId(value); setCapabilityId(""); }} options={[{ value: "", label: "Selecione uma UC" }, ...units.map(x => ({ value: String(x.curricularUnitId), label: x.unitName }))]} />}
        {pedagogical && <SearchableSelect label="Capacidade (opcional)" value={capabilityId} disabled={!selectedUnit} onChange={setCapabilityId}
          options={[{ value: "", label: "Sem capacidade específica" }, ...(selectedUnit?.capabilities ?? []).map(x => ({ value: String(x.id), label: x.description }))]} />}
        <Field label="Quantidade de alunos"><input type="number" className="field" inputMode="numeric" required min={1} max={500} step={1}
          value={students || ""} onChange={event => setStudents(Number(event.target.value))} aria-invalid={studentsInvalid} aria-describedby={studentsInvalid ? studentsErrorId : undefined} />
          {studentsInvalid && <span id={studentsErrorId} className="mt-1 block text-sm text-ink">Informe entre 1 e 500 alunos.</span>}
        </Field>
      </div>
      </section>
      <section aria-label="Datas e turno" className="rounded-panel border border-line p-3 sm:p-4 space-y-3">
        <div className="flex items-center gap-2"><h3 className="font-semibold text-ink">Datas e turno</h3><InfoTooltip label="Como selecionar datas">
          {recurring ? "Selecione os dias da semana e a data final da repetição." : exceptionConfirmed
            ? "Selecione uma data. Ao clicar em outro dia, você troca a data da reserva."
            : "Selecione datas da mesma semana. Ao selecionar em outra semana, as anteriores são substituídas."}
        </InfoTooltip></div>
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
        <WeeklyCalendar key={`${classGroupId}:${unitId}`} selectedDates={selectedDates} date={date} weekdays={weekdays} recurring={recurring} today={today} earliest={earliest} latest={latest}
          unavailableDates={unavailableDates} lessons={ownLessons} lessonLabel={admin ? "Aula" : "Sua aula"}
          eventDates={eventDates} loading={checkingClass || !!classCheckError} onViewChange={setVisibleWeek} onSelect={(selected) => {
          if (blockedDates.has(selected)) return;
          setDirty(true);
          if (recurring) {
            const selectedDay = asDay(selected);
            const next = weekdays.includes(selectedDay) ? weekdays.filter((item) => item !== selectedDay) : [...weekdays, selectedDay];
            setWeekdays(next);
            if (!next.includes(asDay(date)) && next.length) setDate(firstSelected(date, next));
            if (selected < date && next.includes(selectedDay)) setDate(selected);
            if (eadDay === String(selectedDay) && !next.includes(selectedDay)) setEadDay("");
          } else {
            const next = exceptionConfirmed || allClassDatesBlocked
              ? (selectedDates.includes(selected) ? [] : [selected])
              : toggleSpecificDate(selectedDates, selected);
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
          <div className="space-y-1 text-sm text-muted-ink" role="status">
            <p>{dates.length} {dates.length === 1 ? "data selecionada" : "datas selecionadas"}
              {datesWithEvents.length > 0 && ` · ${datesWithEvents.length} ${datesWithEvents.length === 1 ? "evento" : "eventos"}`}
            </p>
            {dates.length > 0 && <p>Primeira: {dateBR(dates[0])} · Última: {dateBR(dates[dates.length - 1])}</p>}
            {datesWithEvents.map(({ day, event }) => <p key={day} className="text-ink">
              {dateBR(day)} — {calendarLabels[event.kind] ?? "Evento"}. Esta data ficará de fora da reserva.
            </p>)}
          </div>
        </div>
      )}
      {untilOpen && <RepeatUntilCalendar start={start} value={repeatUntil} weekdays={weekdays} today={today} latest={latest}
        onClose={() => setUntilOpen(false)} onConfirm={(selected) => { setDirty(true); setRepeatUntil(selected); setUntilOpen(false); }} />}
      {checkingClass && <p role="status" className="text-sm text-muted-ink">Verificando aulas da turma nas datas selecionadas…</p>}
      {classCheckError && <div className="space-y-2"><Notice message={`Não foi possível verificar as aulas da turma. ${classCheckError}`} />
        <button type="button" className="btn-secondary" onClick={() => setCheckAttempt(value => value + 1)}>Verificar novamente</button></div>}
      </section>
      <section aria-label="Equipamentos, recursos e softwares" className="space-y-2">
      <details open={editing || hasInheritedRequirements ? true : undefined}>
      <summary className="min-h-11 cursor-pointer py-3 font-semibold text-ink">{hasInheritedRequirements ? "Recursos e softwares" : "Recursos adicionais (opcional)"}</summary>
      <div className="space-y-3">
      <div className="space-y-3">
        <NeedFields key={activityKey} value={need} onChange={value => {
          setDirty(true); setNeed(value); setOverrides(updateRequirements(overrides, value));
        }} software={data.software} resourcePicker
          computerFields={<ActivityFields value={overrides} computers={need.needsStudentComputers} ratio={perComputer}
            onChange={value => { setDirty(true); setOverrides(value); }} onRatio={value => { setDirty(true); setPerComputer(value); }} />}
          actions={<button type="button" className="btn-secondary min-h-11" aria-haspopup="dialog" aria-expanded={resourcesOpen} aria-controls="booking-resources"
            onClick={() => setResourcesOpen(true)}><Plus size={16} aria-hidden="true" />Adicionar recurso</button>}>
      <div className="overflow-hidden rounded-panel border border-line">
        <table className="w-full table-fixed text-left text-sm text-ink">
          <caption className="sr-only">Recursos da reserva</caption>
          <thead className="bg-canvas"><tr className="border-b border-line">
            <th scope="col" className="p-3 font-semibold">Recurso</th>
            <th scope="col" className="w-24 px-2 py-3 font-semibold sm:w-32">Quantidade</th>
            <th scope="col" className="w-14 px-1 py-3"><span className="sr-only">Ações</span></th>
          </tr></thead>
          <tbody className="divide-y divide-line bg-surface">
            {[...resourceRows.entries()].map(([key, resource]) => <tr key={key}>
              <th scope="row" className="break-words p-3 font-medium">{resource.name}
                <span className="mt-1 block text-xs font-normal text-muted-ink">{resource.category}</span>
              </th>
              <td className="px-2 py-3"><label><span className="sr-only">Quantidade de {resource.name}</span>
                <input className="field min-h-11 w-full" type="number" required min={1} max={100000} step={1} value={quantityDraft?.key === key ? quantityDraft.value : resource.quantity || ""}
                  onChange={event => {
                    setDirty(true);
                    setQuantityDraft({ key, value: event.target.value });
                    setResources(current => current.map(item => item.resourceCatalogItemId === resource.resourceCatalogItemId
                      ? { ...item, quantity: Number(event.target.value) } : item));
                  }} onBlur={() => setQuantityDraft(null)} />
              </label></td>
              <td className="px-1 py-3"><button type="button" className="btn-quiet inline-flex min-h-11 min-w-11 items-center justify-center p-2 text-[var(--color-remove-ink)]" aria-label={`Remover ${resource.name}`}
                onClick={() => { setDirty(true); setResources(current => current.filter(item => item.resourceCatalogItemId !== resource.resourceCatalogItemId)); }}><Trash2 size={18} aria-hidden="true" /></button></td>
            </tr>)}
            {!resourceRows.size && !overrides.resources.length && <tr><td colSpan={3} className="p-3 text-muted-ink">Nenhum recurso adicionado.</td></tr>}
          </tbody>
        </table>
      </div>
      {resourcesOpen && <Modal title="Adicionar recurso" width="max-w-lg" onClose={() => setResourcesOpen(false)}
        footer={<button type="button" className="btn-secondary" onClick={() => setResourcesOpen(false)}>Cancelar</button>}>
      <div id="booking-resources" className="min-h-[22rem] space-y-3" onKeyDown={event => { if (event.key === "Enter" && (event.target as HTMLElement).tagName === "INPUT") event.preventDefault(); }}>
        {resourceCatalogBusy ? <p role="status" className="muted">Carregando equipamentos e recursos…</p>
          : resourceCatalogError ? <div className="space-y-2"><Notice message={resourceCatalogError} />
            <button type="button" className="btn-secondary" onClick={() => void loadResourceCatalog()}>Tentar novamente</button></div>
          : <SearchCombobox label="Buscar equipamento ou recurso" value="" showAllOnFocus
            placeholder="Nome ou categoria do recurso" clearLabel="Limpar busca de recurso"
            resultsLabel="Equipamentos e recursos encontrados" emptyMessage="Nenhum equipamento ou recurso encontrado."
            options={resourceCatalog.filter(item => item.active && !resourceRows.has(String(item.id)))
              .map(item => ({ id: String(item.id), displayName: `${item.name} · ${item.category}` }))}
            onChange={value => {
              const item = resourceCatalog.find(item => String(item.id) === value && item.active && !resourceRows.has(String(item.id)));
              if (item) { setDirty(true); setResources(current => [...current, { resourceCatalogItemId: item.id, name: item.name, category: item.category, quantity: 1 }]); setResourcesOpen(false); }
            }} />}
        {!resourceCatalogBusy && !resourceCatalogError && !resourceCatalog.some(item => item.active && !resourceRows.has(String(item.id))) &&
          <p className="muted">Nenhum outro equipamento ou recurso disponível no catálogo.</p>}
      </div>
      </Modal>}
        </NeedFields>
      </div>
      </div>
      </details>
      </section>
      <div className="sticky bottom-0 z-10 space-y-2 border-t border-line bg-surface py-3">
      {!editing && <p className="text-sm text-muted-ink">A reserva será confirmada após escolher a sala.</p>}
      <div className={`gap-2 ${onCancel ? "grid grid-cols-[auto_minmax(0,1fr)] sm:flex sm:justify-end" : "flex justify-end"}`}>
        {onCancel && <button type="button" className="btn-secondary" disabled={busy} onClick={onCancel}>Cancelar</button>}
        <SubmitButton busy={busy} disabled={studentsInvalid || checkingClass || !!classCheckError || !dates.length}>{editing ? "Salvar alterações" : "Escolher sala"}</SubmitButton>
      </div>
      </div>
      </fieldset>
      {classWarningOpen && <Modal title="A turma já tem aula nas datas selecionadas" width="max-w-lg"
        descriptionId={classWarningDescriptionId} onClose={() => setClassWarningOpen(false)}
        footer={<div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
          <button type="button" className="btn-secondary" onClick={() => setClassWarningOpen(false)}>Voltar e ajustar</button>
          {!allClassDatesBlocked && shift && <button type="button" className="btn-primary" disabled={busy}
            onClick={() => void save(shift)}>{editing ? "Continuar e salvar" : "Continuar com as datas livres"}</button>}
        </div>}>
        <div className="space-y-4 text-sm text-ink">
          <p className="break-words font-semibold">{selectedClass?.name}</p>
          <p id={classWarningDescriptionId} className="text-muted-ink">{allClassDatesBlocked
            ? "Todas as datas presenciais selecionadas já têm aula para esta turma. Volte e ajuste as datas para continuar."
            : `${conflictingDateCount === 1 ? "Esta data ficará" : "Estas datas ficarão"} de fora da confirmação. Você pode continuar com as demais datas ou voltar para ajustar a reserva.`}</p>
          <ul aria-label="Aulas já reservadas para a turma" className="space-y-2">
            {requestedClassConflicts.map((item, index) => <li key={`${item.date}-${item.startsAt}-${index}`}
              className="space-y-1 break-words rounded-panel border border-line bg-canvas p-3">
              <p className="font-semibold">{dateBR(item.date)} · {item.startsAt.slice(11, 16)}–{item.endsAt.slice(11, 16)}</p>
              <p>{item.curricularUnitName || "UC não informada"}</p>
              <p className="text-muted-ink">Instrutor: {item.teacherName || "Não identificado"}</p>
            </li>)}
          </ul>
        </div>
      </Modal>}
    </form>
  );
}
