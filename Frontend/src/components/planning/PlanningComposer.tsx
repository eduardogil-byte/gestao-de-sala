import { useEffect, useRef, useState, type MutableRefObject } from "react";
import { ArrowDown, ArrowUp, Check, ChevronDown, Plus, Trash2, X } from "lucide-react";
import { ApiError, post, read } from "../../lib/api";
import { Field, Modal, Notice, SearchableSelect, useConfirmation } from "../UI";
import { InfoTooltip } from "../InfoTooltip";
import { PlanningMessages } from "./PlanningMessages";
import { ActivityFields, activityDefaults, updateRequirements } from "../ActivityRequirements";
import { NeedFields } from "../NeedFields";
import { SearchCombobox } from "../SearchCombobox";
import { SemesterCalendar } from "../SemesterCalendar";
import { PlanningRoomPicker, canChooseRoom, roomCompatibility, type PlanningRoom } from "./PlanningRoomPicker";
import { dateLabel, formatNumber } from "./data";
import { useData } from "../../lib/data";
import { localDate, resultMessage } from "../../lib/utils";
import type { ActivityRequirements, Need, ResourceCatalogItem, Semester } from "../../types";

type Resource = { resourceCatalogItemId: number; quantity: number };
type InheritedCapabilityNeed = { requiresProjector: boolean; requiredComputers: number | null;
  studentsPerComputer?: number | null;
  minRamGb: number | null; resources: ActivityRequirements["resources"]; software: { softwareId: number; requiredLicenses: number | null }[] };
type Capability = { id: number; description: string; requiredHours: number; remainingHours?: number; resources?: Resource[]; inheritedNeeds?: InheritedCapabilityNeed | null };
type Option = { id: number; classGroupId: number; curricularUnitId: number; className: string; students: number; unitName: string; plannedHours: number | null;
  weekday: number | null; shiftId?: number | null; isEad: boolean; flexibleEad?: boolean; pedagogicalHours?: number; capabilities: Capability[]; resources?: Resource[];
  assignmentNeeds?: Need; nextStartDate?: string | null; alreadyPlannedHours?: number; shiftWarning?: string | null };
type ComputerRequirements = Pick<Need, "needsStudentComputers" | "minTier" | "minRamGb" | "softwareIds"> & { studentsPerComputer: number; requirementOverrides: ActivityRequirements };
function lineRequirements(option: Option, capabilityId: number, saved?: Partial<ComputerRequirements>) {
  const capability = option.capabilities.find(item => item.id === capabilityId);
  if (saved?.requirementOverrides) {
    return {
      needsStudentComputers: saved.needsStudentComputers ?? false, studentsPerComputer: saved.studentsPerComputer ?? 1,
      minTier: saved.minTier ?? "Basico", minRamGb: saved.minRamGb ?? 0, softwareIds: saved.softwareIds ?? [],
      requirementOverrides: saved.requirementOverrides,
    };
  }
  const defaults = activityDefaults([option.assignmentNeeds ?? {}], capability?.inheritedNeeds, saved);
  return { ...defaults, studentsPerComputer: saved?.studentsPerComputer ?? defaults.studentsPerComputer };
}
type Line = ComputerRequirements & { capabilityId: number; hours: number; startDate: string; roomId: number | null;
  resources: Resource[]; weekdaysMask: number; useResourceOverrides: boolean; localCapabilityDescription?: string; dates?: string[] };
type DraftForm = { students?: number; startDate: string; weekdaysMask: number; lines: Line[]; replaceProposalId: number | null };
export type PersonalPlanningDraft = { id: number; version: number; assignmentId: number; classGroupId: number; className: string; unitName: string;
  updatedAtUtc: string; form: DraftForm };
export type PlanningCloseGuard = MutableRefObject<(() => Promise<boolean>) | null>;
type CalendarDay = { date: string; kind: string; countsAsPresential: boolean; reason: string; unavailable?: boolean; availabilityReason?: string | null };
type Prepared = { capabilityId: number; capabilityName: string; hours: number; startDate: string; endDate: string;
  meetings: number; isEad: boolean; flexibleEad: boolean; dates: { date: string; hours: number }[]; rooms: PlanningRoom[] };
type Preview = { allowed: boolean; blocks: string[]; warnings: string[]; lines: Prepared[] };
export type PlanningEdit = Partial<ComputerRequirements> & { id: number; assignmentId: number; curricularCapabilityId: number | null;
  workloadHours?: number | null; startDate: string; weekdaysMask?: number | null; roomId: number | null;
  resources?: Resource[]; useResourceOverrides?: boolean; localCapabilityDescription?: string | null; selectedDates?: string[] | null;
  students?: number; rejectionReason?: string | null };
type SavedCapability = { id: number; classGroupId: number; curricularUnitId: number | null; status: string;
  curricularCapabilityId: number | null; registeredCapabilityId?: number | null;
  capabilityName?: string | null; localCapabilityDescription?: string | null; workloadHours?: number | null;
  roomId: number | null; roomName: string; shiftName: string; startDate: string; endDate: string;
  selectedDates?: string[] | null; weekdaysMask?: number | null; isEad?: boolean; flexibleEad?: boolean };
const weekdayNames = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const capabilityDescriptionKey = (description: string) => description.trim().replace(/\s+/g, " ").toUpperCase();
const savedCapabilityName = (item: SavedCapability) => item.localCapabilityDescription || item.capabilityName || `Capacidade da proposta ${item.id}`;
const savedRoomName = (item: SavedCapability) => item.isEad ? "EAD · sem sala" : item.roomId == null ? "Sala não informada" : item.roomName;
const dateRange = (start: string, end: string) => start === end ? dateLabel(start) : `${dateLabel(start)} a ${dateLabel(end)}`;
const lessonDays = (dates: string[]) => weekdayNames.filter((_, day) =>
  dates.some(date => new Date(`${date}T12:00:00`).getDay() === day)).join(" · ");
const confirmedForUnit = (items: SavedCapability[], option: Option) => items.filter(item =>
  item.classGroupId === option.classGroupId && item.curricularUnitId === option.curricularUnitId &&
  (item.status === "Aprovada" || item.status === "Publicada"));

export function ProposalRejectionReason({ reason }: { reason?: string | null }) {
  return reason ? <section className="space-y-1 rounded-panel border border-line bg-canvas p-4 text-ink">
    <h3 className="text-sm font-semibold">Motivo da devolução</h3>
    <p className="whitespace-pre-wrap text-base leading-relaxed [overflow-wrap:anywhere]">{reason}</p>
  </section> : null;
}

export function PlanningComposer({ planId, semester, editing, draft, closeGuard, savedCapabilities, onSaved, onCancel, onDraftSaved }: {
  planId: number; semester: Semester; editing?: PlanningEdit | null; savedCapabilities: SavedCapability[];
  draft?: PersonalPlanningDraft | null; closeGuard?: PlanningCloseGuard;
  onSaved: (submitted: boolean) => Promise<void>; onCancel: () => void;
  onDraftSaved?: (id: number) => void;
}) {
  const { data } = useData();
  const confirm = useConfirmation();
  const [options, setOptions] = useState<Option[]>([]);
  const [catalog, setCatalog] = useState<ResourceCatalogItem[]>([]);
  const [classId, setClassId] = useState("");
  const [assignmentId, setAssignmentId] = useState("");
  const [students, setStudents] = useState<number | null>(null);
  const [startDate, setStartDate] = useState(semester.startDate > localDate(new Date()) ? semester.startDate : localDate(new Date()) <= semester.endDate ? localDate(new Date()) : semester.startDate);
  const [mask, setMask] = useState(2);
  const [lines, setLines] = useState<Line[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [step, setStep] = useState(0);
  const stepTitle = useRef<HTMLHeadingElement>(null);
  const stepFocusPending = useRef(false);
  const [datePreview, setDatePreview] = useState<{ payload: string; result: Preview } | null>(null);
  const [datesLoading, setDatesLoading] = useState(false);
  const [datesError, setDatesError] = useState<string | string[]>("");
  const [dateRevision, setDateRevision] = useState(0);
  const dateRequest = useRef(0);
  const [busy, setBusy] = useState(false);
  const [personalDraft, setPersonalDraft] = useState(draft ? { id: draft.id, version: draft.version } : null);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const leaveAnswer = useRef<((allow: boolean) => void) | null>(null);
  const baseline = useRef("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | string[]>("");
  const [calendarId, setCalendarId] = useState<number | null>(null);
  const [calendarDays, setCalendarDays] = useState<CalendarDay[]>([]);
  const [calendarDates, setCalendarDates] = useState<string[]>([]);
  const [calendarLoading, setCalendarLoading] = useState(false);
  const [calendarError, setCalendarError] = useState("");
  const calendarRequest = useRef(0);
  const [roomPickerId, setRoomPickerId] = useState<number | null>(null);
  const [resourcePickerOpen, setResourcePickerOpen] = useState(false);
  const [resourceEditor, setResourceEditor] = useState<{ capabilityId: number; index: number; resourceId: string; quantity: string } | null>(null);
  const [resourceError, setResourceError] = useState("");
  const [capabilityDraft, setCapabilityDraft] = useState<Line | null>(null);
  const [detailSelection, setDetailSelection] = useState<{ id: number; source: "review" | "saved" } | null>(null);
  const [capabilityError, setCapabilityError] = useState("");
  const errorRef = useRef<HTMLDivElement>(null);
  const addCapabilityButton = useRef<HTMLButtonElement>(null);
  const generation = useRef(0);
  const active = useRef(true);
  const option = options.find(o => String(o.id) === assignmentId);
  const validStudents = students !== null && Number.isInteger(students) && students >= 1 && students <= 500;
  const confirmedCapabilities = option ? confirmedForUnit(savedCapabilities, option) : [];
  const classOptions = [...new Map(options.map(o => [o.classGroupId, o.className]))].map(([id, name]) => {
    const group = data.classes.find(item => item.id === id);
    const shift = data.shifts.find(item => item.id === group?.shiftId);
    return { value: String(id), label: [group?.code, name, shift?.name || "Turno não informado"].filter(Boolean).join(" · ") };
  });
  const classStudents = (item: Option) => item.students ?? data.classes.find(group => group.id === item.classGroupId)?.students ?? null;
  useEffect(() => {
    active.current = true;
    let current = true;
    Promise.all([read<Option[]>(`/semester-plans/options?semesterId=${semester.id}`), read<ResourceCatalogItem[]>("/resource-catalog")])
      .then(([rows, resources]) => { if (current) { setOptions(rows); setCatalog(resources.filter(r => r.active)); } })
      .catch(cause => { if (current) setError(resultMessage(cause)); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; active.current = false; generation.current++; calendarRequest.current++; };
  }, [semester.id]);
  useEffect(() => {
    if (!options.length) return;
    if (draft) {
      const item = options.find(o => o.id === draft.assignmentId);
      if (!item) { setError("A atribuição deste rascunho não está mais disponível."); return; }
      const count = draft.form.students ?? classStudents(item);
      setStudents(count);
      setClassId(String(item.classGroupId)); setAssignmentId(String(item.id));
      setStartDate(draft.form.startDate); setMask(draft.form.weekdaysMask); setLines(draft.form.lines.map(line => line.requirementOverrides ? line :
        { ...line, ...lineRequirements(item, line.capabilityId, line) }));
      baseline.current = JSON.stringify({ students: count, ...draft.form });
      goToStep(1);
      return;
    }
    const item = options.find(o => o.id === editing?.assignmentId);
    if (item && editing) {
      const count = editing.students ?? classStudents(item);
      setStudents(count);
      setClassId(String(item.classGroupId)); setAssignmentId(String(item.id));
      setStartDate(editing.startDate); setMask(editing.weekdaysMask ?? 2);
      const defaults = editing.curricularCapabilityId == null ? item.resources ?? [] : item.capabilities.find(c => c.id === editing.curricularCapabilityId)?.resources ?? [];
      const inherited = new Map(defaults.map(r => [r.resourceCatalogItemId, { ...r }]));
      for (const resource of editing.resources ?? []) inherited.set(resource.resourceCatalogItemId, {
        ...resource, quantity: Math.max(resource.quantity, inherited.get(resource.resourceCatalogItemId)?.quantity ?? 0)
      });
      const resources = editing.useResourceOverrides ? editing.resources ?? [] : [...inherited.values()];
      const initialLines: Line[] = [{ capabilityId: editing.curricularCapabilityId ?? -editing.id, hours: editing.workloadHours!, roomId: editing.roomId,
        startDate: editing.startDate,
        localCapabilityDescription: editing.localCapabilityDescription ?? undefined,
        ...lineRequirements(item, editing.curricularCapabilityId ?? -editing.id, editing), resources,
        dates: editing.selectedDates ?? undefined,
        weekdaysMask: editing.weekdaysMask ?? 2, useResourceOverrides: true }];
      setLines(initialLines);
      baseline.current = JSON.stringify({ students: count, startDate: editing.startDate, weekdaysMask: editing.weekdaysMask ?? 2, lines: initialLines, replaceProposalId: editing.id });
      setPreview(null); setError(""); goToStep(1);
    } else if (!editing && options.length === 1) chooseUnit(String(options[0].id));
  }, [editing?.id, draft?.id, options]);
  useEffect(() => {
    if (!loading && stepFocusPending.current) {
      stepFocusPending.current = false;
      stepTitle.current?.focus();
    }
  }, [step, loading]);
  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);
  function goToStep(next: number) {
    stepFocusPending.current = true;
    setStep(next);
  }
  function invalidate() { generation.current++; dateRequest.current++; setDateRevision(value => value + 1); setPreview(null); setDatePreview(null); setDatesError(""); setError(""); }
  function chooseUnit(value: string) {
    invalidate(); setAssignmentId(value);
    const item = options.find(o => String(o.id) === value);
    setStudents(item ? classStudents(item) : null);
    const firstDate = item?.nextStartDate ? (item.nextStartDate <= semester.endDate ? item.nextStartDate : semester.endDate) : startDate;
    if (item) { setClassId(String(item.classGroupId)); setMask(1 << (item.weekday ?? 1));
      if (item.nextStartDate) setStartDate(item.nextStartDate <= semester.endDate ? item.nextStartDate : semester.endDate);
    }
    const confirmed = item ? confirmedForUnit(savedCapabilities, item) : [];
    const confirmedIds = new Set(confirmed.flatMap(capability => [capability.curricularCapabilityId, capability.registeredCapabilityId]));
    const confirmedNames = new Set(confirmed.map(capability => capabilityDescriptionKey(capability.localCapabilityDescription ?? capability.capabilityName ?? "")));
    setLines(item?.capabilities.filter(c => !confirmedIds.has(c.id) && !confirmedNames.has(capabilityDescriptionKey(c.description)))
      .map(c => ({ capabilityId: c.id, hours: c.requiredHours, startDate: firstDate, roomId: null,
      ...lineRequirements(item, c.id), resources: (c.resources ?? []).map(r => ({ ...r })),
      weekdaysMask: 1 << (item.weekday ?? 1), useResourceOverrides: true })) ?? []);
  }
  function update(id: number, value: Partial<Line>) { if (capabilityDraft?.capabilityId === id) { setCapabilityDraft(old => old ? { ...old, ...value } : old); return; } invalidate(); setLines(old => old.map(l => l.capabilityId === id ? { ...l, ...value } : l)); }
  function moveCapability(index: number, direction: -1 | 1) {
    const destination = index + direction;
    if (destination < 0 || destination >= lines.length) return;
    const reordered = [...lines];
    [reordered[index], reordered[destination]] = [reordered[destination], reordered[index]];
    invalidate();
    setLines(reordered);
  }
  const availableResources = resourcePickerOpen && capabilityDraft
    ? catalog.filter(item => !capabilityDraft.resources.some(resource => resource.resourceCatalogItemId === item.id))
    : [];
  function addResource(value: string) {
    const item = availableResources.find(resource => String(resource.id) === value);
    if (!item || !capabilityDraft) return;
    setCapabilityError("");
    update(capabilityDraft.capabilityId, {
      resources: [...capabilityDraft.resources, { resourceCatalogItemId: item.id, quantity: 1 }],
    });
    setResourcePickerOpen(false);
  }
  function openResource(line: Line, index: number) {
    const resource = line.resources[index];
    setResourceError("");
    setResourceEditor({ capabilityId: line.capabilityId, index, resourceId: String(resource.resourceCatalogItemId), quantity: String(resource.quantity) });
  }
  function saveResource() {
    if (!resourceEditor) return;
    const line = capabilityDraft?.capabilityId === resourceEditor.capabilityId ? capabilityDraft : lines.find(item => item.capabilityId === resourceEditor.capabilityId);
    const resourceId = Number(resourceEditor.resourceId);
    const quantity = Number(resourceEditor.quantity);
    if (!line || !catalog.some(item => item.id === resourceId) || !Number.isInteger(quantity) || quantity < 1 || quantity > 100000) {
      setResourceError("Escolha um recurso e informe uma quantidade inteira entre 1 e 100000."); return;
    }
    if (line.resources.some((item, index) => index !== resourceEditor.index && item.resourceCatalogItemId === resourceId)) {
      setResourceError("Este recurso já está na lista. Ajuste a quantidade no item existente."); return;
    }
    const resource = { resourceCatalogItemId: resourceId, quantity };
    update(line.capabilityId, { resources: line.resources.map((item, index) => index === resourceEditor.index ? resource : item) });
    setResourceEditor(null);
  }
  function toggleWeekday(id: number, day: number) {
    if (capabilityDraft?.capabilityId === id) { setCapabilityDraft({ ...capabilityDraft, weekdaysMask: capabilityDraft.weekdaysMask ^ (1 << day), dates: undefined }); return; }
    invalidate();
    setLines(old => old.map(line => line.capabilityId === id
      ? { ...line, weekdaysMask: line.weekdaysMask ^ (1 << day), dates: undefined }
      : line));
  }
  const hoursPerMeeting = option?.pedagogicalHours ?? 4;
  const requiredMeetings = (line: Line) => option?.flexibleEad ? 0 : Math.ceil(line.hours / hoursPerMeeting);
  function changeHours(line: Line, hours: number) {
    const next = { ...line, hours };
    update(line.capabilityId, requiredMeetings(line) === requiredMeetings(next) ? { hours } : { hours, dates: undefined });
  }
  const datesFor = (line: Line) => line.dates ?? (datePreview?.payload === datePayload
    ? datePreview.result.lines.find(item => item.capabilityId === line.capabilityId)?.dates.map(day => day.date) ?? []
    : []);
  const meetingPeriod = (line: Line) => {
    const dates = datesFor(line);
    if (!dates.length) return "Sem datas definidas";
    const first = dateLabel(dates[0]);
    return dates.length === 1 ? first : `${first} a ${dateLabel(dates[dates.length - 1])}`;
  };
  const capabilityName = (line: Line) => line.localCapabilityDescription || option?.capabilities.find(c => c.id === line.capabilityId)?.description || "Nova capacidade";
  const capabilityDays = (line: Line) => {
    if (option?.flexibleEad) return "Sem horário fixo";
    const days = line.dates?.length ? line.dates.reduce((mask, date) => mask | (1 << new Date(`${date}T12:00:00`).getDay()), 0) : line.weekdaysMask;
    return ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].filter((_, day) => days & (1 << day)).join(" · ") || "Dias não definidos";
  };
  const calendarLine = capabilityDraft?.capabilityId === calendarId ? capabilityDraft : lines.find(line => line.capabilityId === calendarId);
  const calendarMeetingCount = calendarLine ? requiredMeetings(calendarLine) : 0;
  const calendarMeetingDifference = calendarMeetingCount - calendarDates.length;
  const otherSelectedDates = new Set(lines.filter(line => line.capabilityId !== calendarId && line.hours > 0)
    .flatMap(line => line.dates ?? []));
  function canSelectCalendarDate(date: string) {
    const day = calendarDays.find(item => item.date === date);
    return !!calendarLine && date >= calendarLine.startDate && !!day && !day.unavailable && !otherSelectedDates.has(date) &&
      (day.countsAsPresential || (option?.isEad === true && day.kind === "Ead")) &&
      (option?.weekday == null || new Date(`${date}T12:00:00`).getDay() === option.weekday);
  }
  const roomLine = preview?.lines.find(line => line.capabilityId === roomPickerId);
  const roomShift = data.shifts.find(shift => shift.id === option?.shiftId);
  const reviewDetail = detailSelection?.source === "review" ? preview?.lines.find(line => line.capabilityId === detailSelection.id) : undefined;
  const savedDetail = detailSelection?.source === "saved" ? confirmedCapabilities.find(item => item.id === detailSelection.id) : undefined;
  const selectedRoom = (line: Prepared) => line.rooms.find(room => room.id === lines.find(row => row.capabilityId === line.capabilityId)?.roomId);
  const preparedDays = (line: Prepared) => line.flexibleEad ? "Sem horário fixo" :
    lessonDays(line.dates.map(item => item.date)) || "Dias não definidos";
  const savedDates = savedDetail?.selectedDates ?? [];
  const reviewRoom = reviewDetail && selectedRoom(reviewDetail);
  const detail = reviewDetail ? {
    name: reviewDetail.capabilityName, hours: reviewDetail.hours, meetings: reviewDetail.flexibleEad ? null : reviewDetail.meetings,
    days: preparedDays(reviewDetail), dates: reviewDetail.flexibleEad ? [] : reviewDetail.dates,
    period: reviewDetail.flexibleEad ? null : dateRange(reviewDetail.startDate, reviewDetail.endDate),
    room: reviewDetail.isEad ? "EAD · sem sala" : reviewRoom?.name ?? "Nenhuma sala disponível",
  } : savedDetail ? {
    name: savedCapabilityName(savedDetail), hours: savedDetail.workloadHours,
    meetings: !savedDetail.flexibleEad && savedDates.length > 0 ? savedDates.length : null,
    days: savedDetail.flexibleEad ? "Sem horário fixo" : lessonDays(savedDates) ||
      weekdayNames.filter((_, day) => ((savedDetail.weekdaysMask ?? 0) & (1 << day)) !== 0).join(" · "),
    dates: savedDetail.flexibleEad ? [] : savedDates.map(date => ({ date, hours: null })),
    period: savedDetail.flexibleEad ? null : dateRange(savedDetail.startDate, savedDetail.endDate),
    room: savedRoomName(savedDetail),
  } : null;
  function closeCalendar() { calendarRequest.current++; setCalendarId(null); }
  async function openCalendar(line: Line) {
    if (!option) return;
    const request = ++calendarRequest.current;
    setCalendarId(line.capabilityId); setCalendarDates(datesFor(line));
    setCalendarDays([]); setCalendarError(""); setCalendarLoading(true);
    try {
      const result = await read<{ dates: CalendarDay[] }>(`/academic-calendar/preview?semesterId=${semester.id}&from=${line.startDate}&to=${semester.endDate}&weekdaysMask=62&classGroupId=${option.classGroupId}&assignmentId=${option.id}`);
      if (active.current && request === calendarRequest.current) {
        setCalendarDays(result.dates);
        setCalendarDates(old => old.filter(date => !result.dates.some(day => day.date === date && day.unavailable)));
      }
    } catch (cause) { if (active.current && request === calendarRequest.current) setCalendarError(resultMessage(cause)); }
    finally { if (active.current && request === calendarRequest.current) setCalendarLoading(false); }
  }
  function applyCalendar() {
    if (!calendarLine || !calendarDates.length) return;
    update(calendarLine.capabilityId, { dates: [...calendarDates].sort(), weekdaysMask: calendarDates.reduce((days, date) => days | (1 << new Date(`${date}T12:00:00`).getDay()), 0) });
    closeCalendar();
  }
  function saveCapability() {
    if (!option || !capabilityDraft) return;
    const description = (capabilityDraft.localCapabilityDescription ?? option.capabilities.find(c => c.id === capabilityDraft.capabilityId)?.description ?? "").trim();
    const hours = capabilityDraft.hours;
    if (!description || description.length > 300 || !Number.isFinite(hours) || hours < 0 || hours > 10000 || Math.abs(hours * 100 - Math.round(hours * 100)) > .000001) {
      setCapabilityError("Informe a descrição e uma carga horária válida, com até duas casas decimais."); return;
    }
    const { requiredComputers, resources: extraResources } = capabilityDraft.requirementOverrides;
    if (requiredComputers != null && (!Number.isInteger(requiredComputers) || requiredComputers < 1 || requiredComputers > 100000)) {
      setCapabilityError("Informe a quantidade de computadores."); return;
    }
    if ([...extraResources, ...capabilityDraft.resources].some(resource => !Number.isInteger(resource.quantity) || resource.quantity < 1 || resource.quantity > 100000)) {
      setCapabilityError("Informe uma quantidade inteira entre 1 e 100000 para cada recurso."); return;
    }
    if (!Number.isInteger(capabilityDraft.studentsPerComputer) || capabilityDraft.studentsPerComputer < 1 || capabilityDraft.studentsPerComputer > 20 ||
      !Number.isInteger(capabilityDraft.minRamGb) || capabilityDraft.minRamGb < 0 || capabilityDraft.minRamGb > 512) {
      setCapabilityError("Informe de 1 a 20 alunos por computador e RAM de 0 a 512 GB."); return;
    }
    if (lines.some(line => line.capabilityId !== capabilityDraft.capabilityId && (line.localCapabilityDescription ?? option.capabilities.find(c => c.id === line.capabilityId)?.description ?? "").trim().toLocaleLowerCase() === description.toLocaleLowerCase())) {
      setCapabilityError("Esta capacidade já está na lista."); return;
    }
    const catalogDescription = option.capabilities.find(c => c.id === capabilityDraft.capabilityId)?.description;
    const saved = { ...capabilityDraft, localCapabilityDescription: capabilityDraft.localCapabilityDescription === undefined && description === catalogDescription ? undefined : description };
    invalidate();
    setLines(old => old.some(line => line.capabilityId === saved.capabilityId) ? old.map(line => line.capabilityId === saved.capabilityId ? saved : line) : [...old, saved]);
    setCapabilityDraft(null);
  }
  const previewLines = !capabilityDraft ? lines : lines.some(line => line.capabilityId === capabilityDraft.capabilityId)
    ? lines.map(line => line.capabilityId === capabilityDraft.capabilityId ? capabilityDraft : line)
    : [...lines, capabilityDraft];
  const payload = (source = lines) => ({ assignmentId: Number(assignmentId), students, startDate: source.filter(line => line.hours > 0).map(line => line.startDate).sort()[0] ?? startDate, weekdaysMask: mask,
    lines: source.filter(l => l.hours > 0).map(l => ({
      ...l, requirementOverrides: { ...l.requirementOverrides, roomKind: null },
      resources: l.resources.filter(r => r.resourceCatalogItemId > 0),
    })), replaceProposalId: editing?.id ?? draft?.form.replaceProposalId ?? null });
  const draftForm: DraftForm = { students: students ?? undefined, startDate, weekdaysMask: mask, lines, replaceProposalId: editing?.id ?? draft?.form.replaceProposalId ?? null };
  const dirty = !!assignmentId && JSON.stringify(draftForm) !== baseline.current;
  async function persistDraft() {
    if (!option || !validStudents || busy) return false;
    setBusy(true); setError("");
    try {
      const saved = await post<{ id: number; version: number }>(`/semester-plans/${planId}/drafts`, {
        assignmentId: Number(assignmentId), form: draftForm, draftId: personalDraft?.id, version: personalDraft?.version,
      });
      setPersonalDraft(saved); baseline.current = JSON.stringify(draftForm); onDraftSaved?.(saved.id);
      return true;
    } catch (cause) { setError(resultMessage(cause)); return false; }
    finally { setBusy(false); }
  }
  function answerLeave(allow: boolean) {
    leaveAnswer.current?.(allow); leaveAnswer.current = null; setLeaveOpen(false);
  }
  function requestLeave(): Promise<boolean> {
    if (busy || leaveAnswer.current) return Promise.resolve(false);
    if (!dirty) return Promise.resolve(true);
    return new Promise(resolve => { leaveAnswer.current = resolve; setLeaveOpen(true); });
  }
  useEffect(() => {
    if (closeGuard) closeGuard.current = requestLeave;
    return () => { if (closeGuard) closeGuard.current = null; };
  });
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  useEffect(() => () => { leaveAnswer.current?.(false); }, []);
  async function cancelComposer() { if (await requestLeave()) onCancel(); }
  const datePayload = JSON.stringify(payload(previewLines));
  useEffect(() => {
    if (!option || !validStudents || preview || option.flexibleEad || !previewLines.some(line => line.hours > 0) ||
      previewLines.some(line => line.hours > 0 && (!line.startDate || !line.weekdaysMask || line.capabilityId < 0 && !line.localCapabilityDescription?.trim()))) {
      setDatesLoading(false);
      return;
    }
    const request = ++dateRequest.current;
    setDatesLoading(true);
    const timer = window.setTimeout(() => {
      post<Preview>(`/semester-plans/${planId}/prepare?includeRooms=false`, JSON.parse(datePayload))
          .then(result => { if (request === dateRequest.current) { setDatePreview({ payload: datePayload, result }); setDatesError(result.blocks.length ? result.blocks : ""); } })
        .catch(cause => { if (request === dateRequest.current) setDatesError(resultMessage(cause)); })
        .finally(() => { if (request === dateRequest.current) setDatesLoading(false); });
    }, 250);
    return () => { window.clearTimeout(timer); dateRequest.current++; };
  }, [datePayload, dateRevision, planId, option?.flexibleEad, preview, validStudents]);
  async function check() {
    if (busy) return;
    setBusy(true); setError(""); setPreview(null);
    const request = ++generation.current;
    try {
      const result = await post<Preview>(`/semester-plans/${planId}/prepare`, payload());
      if (!active.current || request !== generation.current) return;
      if (!result.allowed) { setError(result.blocks); return; }
      setPreview(result);
      goToStep(2);
      setLines(old => old.map(line => {
        const prepared = result.lines.find(l => l.capabilityId === line.capabilityId);
        const selected = prepared?.rooms.find(r => r.id === line.roomId && canChooseRoom(r))
          ?? prepared?.rooms.find(r => r.classification === "Compatible" && r.available)
          ?? prepared?.rooms.find(canChooseRoom);
        return { ...line, roomId: selected?.id ?? null };
      }));
    } catch (cause) { if (active.current) setError(resultMessage(cause)); }
    finally { if (active.current) setBusy(false); }
  }
  async function save(submit: boolean) {
    if (!submit) { if (await persistDraft()) await onSaved(false); return; }
    if (busy || !preview?.allowed) return;
    setBusy(true); setError("");
    try {
      const reviewedLines = lines.map(line => {
        const prepared = preview.lines.find(item => item.capabilityId === line.capabilityId);
        return prepared && !prepared.flexibleEad ? { ...line, dates: prepared.dates.map(day => day.date) } : line;
      });
      const send = (acceptedTechnicalReasons?: string[]) => post(`/semester-plans/${planId}/prepared`, { ...payload(reviewedLines), submit, acceptedTechnicalReasons,
        draftId: personalDraft?.id, draftVersion: personalDraft?.version });
      try { await send(); }
      catch (cause) {
        const reasons = cause instanceof ApiError ? (cause.details as { technicalReasons?: string[] })?.technicalReasons : undefined;
        if (!reasons?.length) throw cause;
        if (!await confirm({ title: "Confira os avisos dos ambientes", message: `Os ambientes selecionados não atendem a todos os requisitos:\n${reasons.map(r => `• ${r}`).join("\n")}\nDeseja continuar mesmo assim?`, confirmLabel: "Aceitar avisos e continuar" }) || !active.current) return;
        await send(reasons);
      }
      if (active.current) {
      setPreview(null); await onSaved(submit); onCancel();
    } }
    catch (cause) {
      const blocks = cause instanceof ApiError ? (cause.details as { blocks?: string[] })?.blocks : undefined;
      if (active.current) setError(blocks?.length ? blocks : resultMessage(cause));
    }
    finally { if (active.current) setBusy(false); }
  }
  const canSave = preview?.allowed && preview.lines.every(l => l.isEad || lines.find(row => row.capabilityId === l.capabilityId)?.roomId);
  const canCheck = !!option && validStudents && lines.some(l => l.hours > 0) && !lines.some(l =>
    !Number.isFinite(l.hours) || l.hours < 0 || l.hours > 10000 || l.hours > 0 &&
    (!option.flexibleEad && (!l.startDate || l.startDate < semester.startDate || l.startDate > semester.endDate || !l.weekdaysMask) || (l.capabilityId < 0 || l.localCapabilityDescription !== undefined) && !l.localCapabilityDescription?.trim()));
  const stepLabels = ["Escolher a UC", "Organizar as aulas", "Conferir e enviar"];
  const reviewWarnings = preview?.warnings.filter(message => message !== option?.shiftWarning &&
    message !== "A UC não consta nas habilitações do instrutor; confira com a coordenação.") ?? [];
  return <section className={`courses-panel planning-section planning-composer planning-composer-step-${step}`} aria-label="Preparar proposta">
    <ol className="planning-flow-steps" aria-label="Etapas do preenchimento">{stepLabels.map((label, index) =>
      <li key={label} className={index < step ? "is-done" : ""} aria-current={step === index ? "step" : undefined}><span aria-hidden="true">{index < step ? <Check size={16} /> : index + 1}</span>{label}</li>)}</ol>
    <header className="planning-step-heading">
      <div className="planning-step-title-row"><h3 ref={stepTitle} tabIndex={-1} className="planning-step-title">{stepLabels[step]}</h3>
        {step === 0 && option?.shiftWarning && <InfoTooltip variant="warning" label="Aviso sobre o turno da UC">{option.shiftWarning}</InfoTooltip>}
        {step === 2 && reviewWarnings.length > 0 && <InfoTooltip variant="warning" label={`Avisos do planejamento (${reviewWarnings.length})`}><ul className="space-y-2">{reviewWarnings.map((message, index) => <li key={index}>{message}</li>)}</ul></InfoTooltip>}
      </div>
      {step > 0 && option && <p className="planning-step-context">{option.className}<span>{option.unitName}</span></p>}
    </header>
    {loading ? <p role="status">Carregando UCs atribuídas…</p> : <>
      {error && <div className="mt-3"><Notice focusRef={errorRef} message={<PlanningMessages messages={error} />} /></div>}
      {!options.length && <p>Nenhuma UC ativa atribuída neste semestre. Solicite a atribuição ao Admin.</p>}
      <fieldset disabled={busy} hidden={step === 2} className="planning-composer-fields">
        <div hidden={step !== 0} className="planning-unit-step">
        <div className="grade-filters planning-class-unit-fields">
          <SearchableSelect label="Turma" value={classId} onChange={value => { setClassId(value); const units = options.filter(o => String(o.classGroupId) === value); chooseUnit(units.length === 1 ? String(units[0].id) : ""); }} options={[{ value: "", label: "Selecione" }, ...classOptions]} />
          <SearchableSelect label="UC" value={assignmentId} onChange={chooseUnit} options={[{ value: "", label: "Selecione" }, ...options.filter(o => String(o.classGroupId) === classId).map(o => ({ value: String(o.id), label: o.unitName }))]} />
          <label><span>Aluno</span>
            <input type="number" inputMode="numeric" min={1} max={500} step={1} required disabled={!option}
              value={students ?? ""} aria-invalid={!!option && !validStudents}
              onChange={event => {
                invalidate();
                setStudents(event.target.value === "" ? null : Number(event.target.value));
              }} />
            {option && !validStudents && <span className="text-ink">Informe de 1 a 500 alunos.</span>}
          </label>
        </div>
        </div>
        <div hidden={step !== 1}>
        {option && <>
          <div className="planning-workload-summary"><p><strong>{formatNumber(lines.reduce((sum, l) => sum + (Number(l.hours) || 0), 0))} h</strong> de {option.plannedHours ?? "—"} h · {option.alreadyPlannedHours ?? 0} h já planejadas{option.isEad && " · EAD sem sala"}</p>
            <InfoTooltip label="Sobre a distribuição da CH">A ordem da lista orienta as sugestões de datas. Use 0 h para planejar uma capacidade depois. A duração dos encontros segue o turno, e o último pode ser mais curto.</InfoTooltip></div>
          <div className="planning-capability-list" role="region" aria-label="Capacidades planejadas" tabIndex={0}>
          {!error && datesError && <div className="col-span-full min-w-0">
            <Notice message={<PlanningMessages messages={datesError} />} />
          </div>}
          {confirmedCapabilities.length > 0 && <details key={`${option.classGroupId}:${option.curricularUnitId}`} className="group col-start-1 min-w-0 rounded-panel border border-line bg-surface px-3">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-control py-2 text-sm font-semibold text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500">
              Aprovadas e publicadas ({confirmedCapabilities.length})<ChevronDown size={16} className="shrink-0 group-open:rotate-180" aria-hidden="true" />
            </summary>
            <ul className="space-y-2 pb-3">
              {confirmedCapabilities.map(item => <li key={item.id} className="planning-review-capability">
                <button type="button" className="planning-review-capability-summary" aria-haspopup="dialog" onClick={() => setDetailSelection({ id: item.id, source: "saved" })}>
                  <span className="planning-review-capability-name"><strong>{savedCapabilityName(item)}</strong>{item.workloadHours != null && <span>{formatNumber(item.workloadHours)} h</span>}</span>
                  <span className="planning-review-capability-meta">{savedRoomName(item)} · {item.flexibleEad ? "Sem horário fixo" : dateRange(item.startDate, item.endDate)} · {item.status}</span>
                </button>
              </li>)}
            </ul>
          </details>}
          {!lines.length && <p className="academic-note col-span-full">{confirmedCapabilities.length > 0 ? "Nenhuma capacidade nova para planejar." : "Esta UC ainda não tem capacidades. Adicione uma para começar."}</p>}
          {lines.map((line, index) => <div className="planning-capability-row" key={line.capabilityId}>
            <button type="button" className="planning-capability-summary planning-capability-edit" aria-label={`Editar capacidade: ${capabilityName(line)}`} onClick={() => {
              setCapabilityError(""); setCapabilityDraft({ ...line, resources: line.resources.map(r => ({ ...r })) });
            }}>
              <strong>{capabilityName(line)}</strong><span>{formatNumber(line.hours)} h</span>
              <small>{option.flexibleEad ? "Sem horário fixo" : `${capabilityDays(line)} · ${meetingPeriod(line)}`}</small>
            </button>
            <div className="flex items-center justify-self-start">
              {lines.length > 1 && <>
                <button type="button" className="btn-quiet min-h-11 min-w-11 px-0" aria-label={`Subir capacidade: ${capabilityName(line)}`} title="Subir" disabled={index === 0} onClick={() => moveCapability(index, -1)}><ArrowUp size={18} aria-hidden="true" /></button>
                <button type="button" className="btn-quiet min-h-11 min-w-11 px-0" aria-label={`Descer capacidade: ${capabilityName(line)}`} title="Descer" disabled={index === lines.length - 1} onClick={() => moveCapability(index, 1)}><ArrowDown size={18} aria-hidden="true" /></button>
              </>}
              {line.capabilityId < 0 && <button type="button" className="planning-icon-button" aria-label={`Excluir capacidade: ${line.localCapabilityDescription}`} onClick={() => { invalidate(); setLines(old => old.filter(l => l.capabilityId !== line.capabilityId)); addCapabilityButton.current?.focus(); }}><Trash2 size={18} aria-hidden="true" /></button>}
            </div>
          </div>)}
          </div>
        </>}

        </div>
      </fieldset>
      {step === 0 && <footer className="planning-composer-footer"><div className="sgp-actions">{editing && <button type="button" className="course-secondary planning-cancel-correction" disabled={busy} onClick={() => void cancelComposer()}><X size={16} aria-hidden="true" />Cancelar correção</button>}<button type="button" className="course-primary" disabled={busy || !option || !validStudents} onClick={() => goToStep(1)}>Continuar</button></div></footer>}
      {step === 1 && <footer className="planning-composer-footer">
        {option && <div className="planning-add-capability"><button ref={addCapabilityButton} type="button" className="course-secondary" disabled={busy || lines.length >= 100} onClick={() => { setCapabilityError(""); setCapabilityDraft({ capabilityId: Math.min(0, ...lines.map(l => l.capabilityId)) - 1, localCapabilityDescription: "", hours: 4,
          startDate: lines[lines.length - 1]?.startDate ?? startDate, weekdaysMask: lines[lines.length - 1]?.weekdaysMask ?? mask,
          roomId: null, ...lineRequirements(option, -1), useResourceOverrides: true, resources: (option.resources ?? []).map(r => ({ ...r })) }); }}>Nova capacidade</button></div>}
        <div className="sgp-actions"><div className="planning-secondary-actions">{editing && <button type="button" className="course-secondary planning-cancel-correction" disabled={busy} onClick={() => void cancelComposer()}><X size={16} aria-hidden="true" />Cancelar correção</button>}<button type="button" className="course-secondary" disabled={busy} onClick={() => goToStep(0)}>Voltar</button><button type="button" className="course-secondary" disabled={busy || !option} onClick={() => void save(false)}>Salvar rascunho</button></div>
        <button type="button" className="course-primary" disabled={busy || !canCheck} onClick={() => void check()}>{busy ? "Conferindo…" : "Conferir aulas e salas"}</button></div>
      </footer>}
      {preview && <div className="planning-conference" role="region" aria-label="Capacidades para conferir e enviar" tabIndex={0}>
        {preview.lines.map(line => <article key={line.capabilityId} className="planning-review-capability">
          <button type="button" className="planning-review-capability-summary" aria-label={`Detalhes da capacidade: ${line.capabilityName}`} onClick={() => setDetailSelection({ id: line.capabilityId, source: "review" })}>
            <span className="planning-review-capability-name"><strong>{line.capabilityName}</strong><span>{formatNumber(line.hours)} h</span></span>
            <span className="planning-review-capability-meta">{line.flexibleEad ? "Sem horário fixo" : `${line.meetings} ${line.meetings === 1 ? "encontro" : "encontros"} · ${preparedDays(line)}`}</span>
            {!line.flexibleEad && line.dates.length > 0 && <span className="planning-review-capability-dates text-sm" aria-label="Período dos encontros">
              {dateLabel(line.dates[0].date)}{line.dates.length > 1 ? ` a ${dateLabel(line.dates[line.dates.length - 1].date)}` : ""}
            </span>}
            <span className="planning-review-capability-room">{line.isEad ? "EAD · sem sala" : `Sala sugerida: ${selectedRoom(line)?.name ?? "Nenhuma sala disponível"}`}</span>
          </button>
          {!line.isEad && <button type="button" className="course-secondary" disabled={busy} onClick={() => setRoomPickerId(line.capabilityId)}>Escolher sala</button>}
        </article>)}
      </div>}
      {preview && <footer className="planning-composer-footer planning-review-footer"><div className="sgp-actions">
        <div className="planning-secondary-actions">{editing && <button type="button" className="course-secondary planning-cancel-correction" disabled={busy} onClick={() => void cancelComposer()}><X size={16} aria-hidden="true" />Cancelar correção</button>}<button type="button" className="course-secondary" disabled={busy} onClick={() => { setPreview(null); goToStep(1); }}>Voltar</button><button type="button" className="course-secondary" disabled={busy || !option} onClick={() => void save(false)}>Salvar rascunho</button></div>
        <button type="button" className="course-primary" disabled={busy || !canSave} onClick={() => void save(true)}>{busy ? "Salvando…" : "Enviar para revisão"}</button>
      </div></footer>}
      {detail && <Modal title="Detalhes da capacidade" onClose={() => setDetailSelection(null)} width="max-w-2xl"
        footer={<div className="flex flex-wrap justify-end gap-3"><button type="button" className="course-secondary" onClick={() => setDetailSelection(null)}>Fechar</button>
          {reviewDetail && !reviewDetail.isEad && <button type="button" className="course-primary" disabled={busy} onClick={() => { setRoomPickerId(reviewDetail.capabilityId); setDetailSelection(null); }}>Escolher sala</button>}</div>}>
        <div className="planning-capability-detail">
          <div className="planning-capability-detail-intro">
            <p className="planning-capability-description">{detail.name}</p>
            {savedDetail && <p className="planning-capability-context">{savedDetail.status}{!savedDetail.flexibleEad && ` · ${savedDetail.shiftName}`}</p>}
          </div>
          {(detail.hours != null || detail.meetings != null) && <dl className="planning-capability-facts">
            {detail.hours != null && <div><dt>Horas planejadas</dt><dd>{formatNumber(detail.hours)} h</dd></div>}
            {detail.meetings != null && <div><dt>Encontros</dt><dd>{detail.meetings}</dd></div>}
          </dl>}
          <section className="planning-capability-detail-section"><h3>Dias das aulas</h3>{detail.days && <p>{detail.days}</p>}
            {detail.period && <p>{detail.period}</p>}
            {detail.dates.length > 0 && <details className="planning-capability-dates"><summary>Ver todas as datas ({detail.dates.length})</summary><ul>{detail.dates.map(day => <li key={day.date}>{dateLabel(day.date)}{day.hours != null && ` · ${formatNumber(day.hours)} h`}</li>)}</ul></details>}
          </section>
          <section className="planning-capability-detail-section"><h3>{savedDetail ? "Sala" : "Sala sugerida"}</h3><p>{detail.room}</p>
            {reviewRoom && <><p className="planning-capability-note">{roomCompatibility(reviewRoom)} · {reviewRoom.available ? "Livre em todas as datas" : "Indisponível nas datas escolhidas"}</p>
              {reviewRoom.reasons.length > 0 && <PlanningMessages messages={reviewRoom.reasons} />}</>}
          </section>
        </div>
      </Modal>}
      {capabilityDraft && option && <Modal title={lines.some(l => l.capabilityId === capabilityDraft.capabilityId) ? "Editar capacidade" : "Nova capacidade"} onClose={() => setCapabilityDraft(null)} width="max-w-2xl">
        <div className="planning-capability-modal planning-resource-form min-w-0 w-full">
          {editing && capabilityDraft.capabilityId === (editing.curricularCapabilityId ?? -editing.id) && (
            <ProposalRejectionReason reason={editing.rejectionReason} />
          )}
          {((line: Line) => <>              <label>Descrição da capacidade<input type="text" autoFocus maxLength={300} value={line.localCapabilityDescription ?? option.capabilities.find(c => c.id === line.capabilityId)?.description ?? ""} onChange={e => update(line.capabilityId, { localCapabilityDescription: e.target.value })} /></label>
            <div className="planning-capability-main">
              <div className="planning-capability-hours"><label>Horas planejadas<input type="number" min="0" max="10000" step="4" value={line.hours || ""} onChange={e => changeHours(line, Number(e.target.value))} /></label>
                {!option.flexibleEad && <label>A partir de<input type="date" value={line.startDate} min={semester.startDate} max={semester.endDate} onChange={e => update(line.capabilityId, { startDate: e.target.value })} /></label>}
                <p className="planning-days-summary planning-meeting-count">{option.flexibleEad ? "Sem horário fixo" : line.dates ? `${line.dates.length} de ${requiredMeetings(line)} encontros` : `${requiredMeetings(line)} ${requiredMeetings(line) === 1 ? "encontro estimado" : "encontros estimados"}`}</p>
                {!option.flexibleEad && line.hours > 0 && <><p className="planning-days-summary planning-selected-days" aria-live="polite">{datesLoading ? "Calculando datas…" :
                  !line.weekdaysMask ? "Selecione ao menos um dia da semana." :
                  datesFor(line).length
                    ? `${datesFor(line).length} ${datesFor(line).length === 1 ? "encontro" : "encontros"} · ${dateLabel(datesFor(line)[0])} a ${dateLabel(datesFor(line)[datesFor(line).length - 1])}`
                    : "Nenhuma data sugerida"}</p>
                  <button type="button" className="planning-text-button" disabled={busy || (!line.dates && datesLoading) || !line.startDate || line.startDate < semester.startDate || line.startDate > semester.endDate} onClick={() => void openCalendar(line)}>Escolher dias</button></>}
              </div></div>
            {!option.flexibleEad && <div className="planning-weekday-settings">
            <fieldset className="planning-weekday-choices"><legend>{option.weekday != null ? "Dia definido na atribuição" : "Repetir por dia da semana"}</legend>{["Seg", "Ter", "Qua", "Qui", "Sex"].map((day, i) => <label key={day}><input type="checkbox" disabled={option.weekday != null} checked={!!(line.weekdaysMask & (1 << (i + 1)))} onChange={() => toggleWeekday(line.capabilityId, i + 1)} />{day}</label>)}</fieldset>

            </div>}
            <div className="planning-adjustments">

              {!option.flexibleEad && datesFor(line).length > 0 && <details className="planning-all-dates"><summary>Ver todas as datas ({datesFor(line).length})</summary><div className="flex flex-wrap gap-2">{datesFor(line).map(date => <span className="planning-date-chip" key={date}>{dateLabel(date)}</span>)}</div></details>}
            {!option.isEad && <details open className="planning-capability-resources" aria-label="Recursos da capacidade">
              <summary>Recursos ({line.resources.length})</summary>
              <NeedFields value={{ ...line, ...line.requirementOverrides }} software={data.software} resourcePicker
                onChange={need => {
                  setCapabilityError("");
                  const { needsStudentComputers, minTier, minRamGb, softwareIds } = need;
                  update(line.capabilityId, { needsStudentComputers, minTier, minRamGb, softwareIds,
                    requirementOverrides: updateRequirements(line.requirementOverrides, need) });
                }}
                computerFields={<ActivityFields value={line.requirementOverrides} computers={line.needsStudentComputers}
                  ratio={line.studentsPerComputer} onChange={requirementOverrides => update(line.capabilityId, { requirementOverrides })}
                  onRatio={studentsPerComputer => update(line.capabilityId, { studentsPerComputer })} />}
                actions={<button type="button" className="btn-secondary min-h-11" aria-haspopup="dialog" aria-expanded={resourcePickerOpen}
                  onClick={() => setResourcePickerOpen(true)}><Plus size={16} aria-hidden="true" />Adicionar recurso</button>}>
              {line.resources.length > 0 && <div className="w-full min-w-0 overflow-hidden rounded-panel border border-line">
                <table className="planning-capability-resource-table w-full table-fixed text-left text-sm text-ink">
                  <caption className="sr-only">Recursos da capacidade</caption>
                  <thead className="bg-canvas"><tr className="border-b border-line"><th scope="col" className="p-3 font-semibold">Recurso</th><th scope="col" className="w-28 px-2 py-3 font-semibold">Quantidade</th><th scope="col" className="w-14 px-1 py-3"><span className="sr-only">Ações</span></th></tr></thead>
                  <tbody className="divide-y divide-line bg-surface">{line.resources.map((resource, index) => <tr key={resource.resourceCatalogItemId}>
                    <th scope="row" className="break-words p-3 font-medium"><button type="button" className="min-h-11 text-left" aria-label={`Detalhes do recurso ${catalog.find(r => r.id === resource.resourceCatalogItemId)?.name ?? "indisponível"}`} onClick={() => openResource(line, index)}>{catalog.find(r => r.id === resource.resourceCatalogItemId)?.name ?? "Recurso indisponível"}</button></th>
                    <td className="px-2 py-3"><input aria-label={`Quantidade de ${catalog.find(r => r.id === resource.resourceCatalogItemId)?.name ?? "recurso"}`} type="number" min={1} max={100000} step={1} required value={resource.quantity || ""} onChange={event => { setCapabilityError(""); update(line.capabilityId, { resources: line.resources.map((item, i) => i === index ? { ...item, quantity: Number(event.target.value) } : item) }); }} /></td>
                    <td className="px-1 py-3"><button type="button" className="planning-icon-button" aria-label={`Remover recurso ${catalog.find(r => r.id === resource.resourceCatalogItemId)?.name ?? "indisponível"}`} onClick={() => update(line.capabilityId, { resources: line.resources.filter((_, i) => i !== index) })}><Trash2 size={18} aria-hidden="true" /></button></td>
                  </tr>)}</tbody>
                </table>
              </div>}
              {!line.resources.length && <p className="planning-days-summary">Nenhum recurso adicionado.</p>}
              </NeedFields>
            </details>}
            </div>
          </>)(capabilityDraft)}
          {capabilityError && <p role="alert" className="course-error">{capabilityError}</p>}
          <div className="sgp-actions">
            {lines.some(line => line.capabilityId === capabilityDraft.capabilityId) && <button type="button" className="course-secondary planning-delete-capability" disabled={busy} onClick={() => {
              invalidate(); setLines(old => old.filter(line => line.capabilityId !== capabilityDraft.capabilityId)); setCapabilityDraft(null); addCapabilityButton.current?.focus();
            }}><Trash2 size={18} aria-hidden="true" />Excluir capacidade</button>}
            <button type="button" className="course-secondary" onClick={() => setCapabilityDraft(null)}>Cancelar</button><button type="button" className="course-primary" onClick={saveCapability}>Salvar capacidade</button>
          </div>
        </div>
      </Modal>}
      {resourcePickerOpen && capabilityDraft && <Modal title="Adicionar recurso" width="max-w-lg" onClose={() => setResourcePickerOpen(false)}
        footer={<button type="button" className="btn-secondary" onClick={() => setResourcePickerOpen(false)}>Cancelar</button>}>
        <div className="min-h-[22rem] space-y-3">
          {availableResources.length > 0
            ? <SearchCombobox label="Buscar equipamento ou recurso" value="" showAllOnFocus
              placeholder="Nome ou categoria do recurso" clearLabel="Limpar busca de recurso"
              resultsLabel="Equipamentos e recursos encontrados" emptyMessage="Nenhum equipamento ou recurso encontrado."
              options={availableResources.map(item => ({ id: String(item.id), displayName: `${item.name} · ${item.category}` }))}
              onChange={addResource} />
            : <p role="status" className="text-sm text-muted-ink">Nenhum outro equipamento ou recurso disponível no catálogo.</p>}
        </div>
      </Modal>}
      {resourceEditor && <Modal title="Detalhes do recurso" onClose={() => setResourceEditor(null)} width="max-w-lg">
        <form className="planning-resource-form" onSubmit={event => { event.preventDefault(); saveResource(); }}>
          <label>Recurso<select required value={resourceEditor.resourceId} onChange={event => { setResourceError(""); setResourceEditor({ ...resourceEditor, resourceId: event.target.value }); }}><option value="">Selecione</option>{catalog.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label>Quantidade<input type="number" required min="1" max="100000" step="1" value={resourceEditor.quantity} onChange={event => { setResourceError(""); setResourceEditor({ ...resourceEditor, quantity: event.target.value }); }} /></label>
          {resourceError && <p role="alert" className="course-error">{resourceError}</p>}
          <div className="sgp-actions"><button type="button" className="course-secondary" onClick={() => setResourceEditor(null)}>Cancelar</button><button type="submit" className="course-primary">Salvar recurso</button></div>
        </form>
      </Modal>}
      {calendarLine && <Modal title="Escolher dias" onClose={closeCalendar} width="max-w-lg">
        <div className="space-y-4">
          <p className="text-sm text-muted-ink">{calendarLine.dates ? "Datas escolhidas" : "Sugestão do sistema"}</p>
          <p className="text-sm text-ink" role="status">
            {calendarDates.length} de {calendarMeetingCount} encontros · {formatNumber(calendarLine.hours)} h
            {calendarMeetingDifference > 0 && ` · Selecione mais ${calendarMeetingDifference}`}
            {calendarMeetingDifference < 0 && ` · Remova ${-calendarMeetingDifference}`}
          </p>
          {option?.weekday != null && <p className="text-sm text-muted-ink">Dia fixo da atribuição: {["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"][option.weekday]}.</p>}
          {calendarLoading ? <p role="status" className="text-sm text-muted-ink">Consultando calendário…</p> : calendarError ? <div className="space-y-3"><p role="alert" className="text-sm text-ink">{calendarError}</p><button type="button" className="btn-secondary" onClick={() => void openCalendar(calendarLine)}>Tentar novamente</button></div> :
            <SemesterCalendar start={calendarLine.startDate} end={semester.endDate} selected={calendarDates} disabled={false} initialDate={calendarDates[0]}
              events={calendarDays.filter(day => day.unavailable || !day.countsAsPresential).map((day, index) => ({ id: index, startDate: day.date, endDate: day.date, kind: day.unavailable ? "Unavailable" : day.kind, description: day.availabilityReason ?? day.reason }))}
              isDateDisabled={date => !calendarDates.includes(date) &&
                (!canSelectCalendarDate(date) || calendarMeetingDifference <= 0)}
              onToggle={date => setCalendarDates(old => old.includes(date) ? old.filter(item => item !== date) : [...old, date])} />}
          {calendarDays.some(day => day.unavailable) && <details className="text-sm text-muted-ink"><summary className="min-h-11 cursor-pointer py-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500">Ver horários indisponíveis</summary><ul className="space-y-2">{calendarDays.filter(day => day.unavailable).map(day => <li key={day.date}>{dateLabel(day.date)}: {day.availabilityReason}</li>)}</ul></details>}
          <div className="flex flex-wrap justify-end gap-2"><button type="button" className="btn-secondary" onClick={() => setCalendarDates([])}>Limpar seleção</button><button type="button" className="btn-secondary" onClick={closeCalendar}>Cancelar</button><button type="button" className="btn-primary" disabled={calendarLoading || !!calendarError || calendarMeetingDifference !== 0 || calendarDates.some(date => !canSelectCalendarDate(date))} onClick={applyCalendar}>Aplicar dias</button></div>
        </div>
      </Modal>}
      {roomLine && option && <PlanningRoomPicker inspectBeforeChoice dates={roomLine.dates.map(day => day.date)} rooms={roomLine.rooms} selected={lines.find(line => line.capabilityId === roomLine.capabilityId)?.roomId ?? null}
        context={<>
          <p className="break-words font-semibold text-ink">{option.className} · {students} alunos</p>
          <p className="break-words text-muted-ink">{option.unitName} · {roomLine.capabilityName}</p>
          <p className="text-muted-ink">{dateRange(roomLine.startDate, roomLine.endDate)}{roomShift && ` · ${roomShift.startsAt.slice(0, 5)}–${roomShift.endsAt.slice(0, 5)}`}</p>
        </>}
        onClose={() => setRoomPickerId(null)} onSelect={id => { setLines(old => old.map(line => line.capabilityId === roomLine.capabilityId ? { ...line, roomId: id } : line)); setRoomPickerId(null); }} />}
    </>}
    {leaveOpen && <Modal title="Salvar rascunho?" onClose={() => { if (!busy) answerLeave(false); }}>
      <p className="text-sm text-ink">Há alterações no planejamento. Salve para continuar depois.</p>
      {error && <div className="mt-3"><Notice message={<PlanningMessages messages={error} />} /></div>}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => answerLeave(false)}>Continuar editando</button>
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => answerLeave(true)}>Descartar alterações</button>
        <button type="button" className="btn-primary" disabled={busy || !option || !validStudents} onClick={async () => { if (await persistDraft()) answerLeave(true); }}>Salvar rascunho</button>
      </div>
    </Modal>}
  </section>;
}
