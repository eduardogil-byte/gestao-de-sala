import { InfoTooltip } from "../components/InfoTooltip";
import { InstitutionalShifts } from "../components/InstitutionalShifts";
import { RemoveIconButton } from "../components/RemoveIconButton";
import { useEffect, useRef, useState } from "react";
import {
  Plus,
  AlertTriangle,
  Search,
  SlidersHorizontal,
  ChevronDown,
  CalendarDays,
} from "lucide-react";
import { useData } from "../lib/data";
import { post, put, read, remove } from "../lib/api";
import { dateBR, resultMessage } from "../lib/utils";
import { semesterDates } from "../lib/semesterDates";
import { nextCatalogCode } from "../lib/pedagogicalCatalog";
import { AcademicCalendarEditor } from "../components/AcademicCalendarEditor";
import { ClassContinuationForm } from "../components/ClassContinuationForm";
import { InstructorSearch } from "../components/InstructorSearch";
import {
  Card,
  Empty,
  Field,
  Notice,
  SearchableSelect,
  SubmitButton,
  Title,
  Modal,
  useConfirmation,
} from "../components/UI";
import type { ClassGroup, ClassSemesterHistory, Course, CourseModule, CurricularUnit, User } from "../types";

type UnitResource = { resourceCatalogItemId: number; name: string; category: string; quantity: number };
type UnitOffer = { curricularUnitId: number; deliveryMode: "Presencial" | "Ead";
  eadScheduleMode: "SemHorarioFixo" | "HorarioDefinido" | null };
type ClassUnits = { legacyWithoutModule: boolean; presentialHours: number; eadHours: number;
  links?: { assignments: number; bookings: number; occupations: number; plans: number } | null;
  previousUnits?: { curricularUnitId: number; code: string; name: string }[];
  availableUnits?: { curricularUnitId: number; code: string; name: string }[] | null;
  unitsWithoutHours: number; units: (UnitOffer & { code: string; name: string; plannedHours: number | null;
    resources: UnitResource[]; teacherId: string | null; qualificationWarning?: boolean })[] };
type EligibleTeacher = { teacherId: string; displayName: string; qualificationWarning?: boolean };
type ShiftPreview = { classId: number; currentShiftId: number | null; currentShiftName: string | null;
  shiftId: number; shiftName: string; links: { label: string; count: number }[]; previewToken: string };

export function Academic({ user, onPlanning, onAgenda }: { user: User; onPlanning?: () => void; onAgenda?: (classId: number, semesterId: number) => void }) {
  const admin = user.roles.includes("Admin");
  const confirm = useConfirmation();
  const createBaseline = useRef("");
  const { data, reload, refreshRevision } = useData();
  const [myClassIds, setMyClassIds] = useState<number[]>([]);
  useEffect(() => {
    if (admin) return;
    let active = true;
    setMyClassIds([]);
    read<{ classGroupId: number }[]>("/bookings/pedagogical-options")
      .then(rows => { if (active) setMyClassIds(rows.map(row => row.classGroupId)); })
      .catch(cause => { if (active) setError(resultMessage(cause)); });
    return () => { active = false; };
  }, [admin, user.id, data.assignments]);
  const [tab, setTab] = useState<"classes" | "semesters">("classes");
  const [query, setQuery] = useState("");
  const [semesterFilter, setSemesterFilter] = useState("");
  const [shiftFilter, setShiftFilter] = useState("");
  const [courseFilter, setCourseFilter] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filtersRef = useRef<HTMLDivElement>(null);
  const filtersButtonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!filtersOpen) return;
    filtersRef.current?.querySelector("select")?.focus();
    const dismiss = (event: PointerEvent) => {
      if (!filtersRef.current?.contains(event.target as Node)) setFiltersOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setFiltersOpen(false); filtersButtonRef.current?.focus(); }
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", dismiss); document.removeEventListener("keydown", escape); };
  }, [filtersOpen]);
  const [createModal, setCreateModal] = useState<"class" | "semester" | null>(null);
  const [calendarSemesterId, setCalendarSemesterId] = useState<number | null>(null);
  const calendarCloseGuard = useRef<(() => Promise<boolean>) | null>(null);
  const [year, setYear] = useState(new Date().getFullYear());
  const [term, setTerm] = useState(new Date().getMonth() < 6 ? 1 : 2);
  const [semester, setSemester] = useState(() => semesterDates(year, term));
  const [cls, setCls] = useState({ semesterId: "", code: "", name: "", students: 30, shiftId: "",
    courseId: "", courseModuleId: "" });
  const [courses, setCourses] = useState<Course[]>([]);
  const [modules, setModules] = useState<CourseModule[]>([]);
  const [units, setUnits] = useState<CurricularUnit[]>([]);
  const [unitResources, setUnitResources] = useState<Record<number, UnitResource[]>>({});
  const [unitOfferings, setUnitOfferings] = useState<UnitOffer[]>([]);
  const [expandedClassId, setExpandedClassId] = useState<number | null>(null);
  const [classUnits, setClassUnits] = useState<ClassUnits | null>(null);
  const [unitSelection, setUnitSelection] = useState<number[] | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkTeacherId, setBulkTeacherId] = useState("");
  const [bulkError, setBulkError] = useState("");
  const [classUnitsError, setClassUnitsError] = useState("");
  const [continuingClass, setContinuingClass] = useState<ClassGroup | null>(null);
  const [classHistory, setClassHistory] = useState<ClassSemesterHistory[]>([]);
  const [historyError, setHistoryError] = useState("");
  const [historyBusy, setHistoryBusy] = useState(false);
  const [historyRetry, setHistoryRetry] = useState(0);
  useEffect(() => {
    setClassHistory([]); setHistoryError(""); setHistoryBusy(false);
    if (expandedClassId === null) return;
    let active = true;
    setHistoryBusy(true);
    read<ClassSemesterHistory[]>(`/classes/${expandedClassId}/history`)
      .then((rows) => { if (active) setClassHistory(rows); })
      .catch((reason) => { if (active) setHistoryError(resultMessage(reason)); })
      .finally(() => { if (active) setHistoryBusy(false); });
    return () => { active = false; };
  }, [expandedClassId, historyRetry, refreshRevision]);
  const [classModuleName, setClassModuleName] = useState("");
  const [assignmentClassId, setAssignmentClassId] = useState("");
  const [assignmentUnitId, setAssignmentUnitId] = useState("");
  const [assignmentTeacherId, setAssignmentTeacherId] = useState("");
  const [offeredUnits, setOfferedUnits] = useState<ClassUnits | null>(null);
  const [eligibleTeachers, setEligibleTeachers] = useState<EligibleTeacher[]>([]);
  const [eligibleLoading, setEligibleLoading] = useState(false);
  const [offeringError, setOfferingError] = useState("");
  const [academicLoading, setAcademicLoading] = useState(false);
  const [academicError, setAcademicError] = useState("");
  const [editingClass, setEditingClass] = useState<{ id: number; code: string; name: string; students: number; shiftId: string; courseId: string; courseModuleId: string } | null>(null);
  const editingOriginal = data.classes.find((item) => item.id === editingClass?.id);
  const editingCurriculumChanged = !!editingClass && (
    editingClass.courseId !== String(editingOriginal?.courseId ?? "") ||
    editingClass.courseModuleId !== String(editingOriginal?.courseModuleId ?? ""));
  const [editModules, setEditModules] = useState<CourseModule[]>([]);
  const [editModulesBusy, setEditModulesBusy] = useState(false);
  const [editModulesError, setEditModulesError] = useState("");
  useEffect(() => {
    setEditModules([]); setEditModulesError(""); setEditModulesBusy(false);
    if (!editingClass?.courseId) return;
    let active = true;
    setEditModulesBusy(true);
    read<CourseModule[]>(`/courses/${editingClass.courseId}/modules`)
      .then((items) => { if (active) setEditModules(items); })
      .catch((reason) => { if (active) setEditModulesError(resultMessage(reason)); })
      .finally(() => { if (active) setEditModulesBusy(false); });
    return () => { active = false; };
  }, [editingClass?.id, editingClass?.courseId, refreshRevision]);
  const [action, setAction] = useState("");
  const [error, setError] = useState("");
  const [shiftPreview, setShiftPreview] = useState<ShiftPreview | null>(null);
  const [shiftError, setShiftError] = useState("");
  const [success, setSuccess] = useState("");
  useEffect(() => {
    let active = true;
    read<Course[]>("/courses").then((items) => { if (active) { setCourses(items); setAcademicError(""); } })
      .catch((cause) => { if (active) setAcademicError(resultMessage(cause)); });
    return () => { active = false; };
  }, [refreshRevision]);
  useEffect(() => {
    setClassUnits(null); setClassUnitsError("");
    setClassModuleName("");
    if (expandedClassId === null) return;
    let active = true;
    const group = data.classes.find((item) => item.id === expandedClassId);
    if (group?.courseId && group.courseModuleId) {
      setClassModuleName("Carregando…");
      read<CourseModule[]>(`/courses/${group.courseId}/modules`)
        .then((items) => { if (active) setClassModuleName(items.find((item) => item.id === group.courseModuleId)?.name ?? "Não encontrado"); })
        .catch(() => { if (active) setClassModuleName("Não foi possível carregar"); });
    }
    read<ClassUnits>(`/classes/${expandedClassId}/units`)
      .then((value) => { if (active) setClassUnits(value); })
      .catch((cause) => { if (active) setClassUnitsError(resultMessage(cause)); });
    return () => { active = false; };
  }, [expandedClassId, refreshRevision]);
  useEffect(() => {
    setAssignmentUnitId(""); setAssignmentTeacherId(""); setEligibleTeachers([]);
  }, [assignmentClassId]);
  useEffect(() => {
    setOfferedUnits(null);
    if (!assignmentClassId) return;
    let active = true;
    read<ClassUnits>(`/classes/${assignmentClassId}/units`)
      .then((value) => { if (active) setOfferedUnits(value); })
      .catch((cause) => { if (active) setOfferingError(resultMessage(cause)); });
    return () => { active = false; };
  }, [assignmentClassId, refreshRevision]);
  useEffect(() => {
    setAssignmentTeacherId("");
  }, [assignmentClassId, assignmentUnitId, admin]);
  useEffect(() => {
    setEligibleTeachers([]);
    setEligibleLoading(false);
    if (!assignmentClassId || !assignmentUnitId || !admin) return;
    let active = true;
    setEligibleLoading(true);
    read<EligibleTeacher[]>(`/classes/${assignmentClassId}/units/${assignmentUnitId}/eligible-teachers`)
      .then((value) => { if (active) setEligibleTeachers(value); })
      .catch((cause) => { if (active) setOfferingError(resultMessage(cause)); })
      .finally(() => { if (active) setEligibleLoading(false); });
    return () => { active = false; };
  }, [assignmentClassId, assignmentUnitId, admin, refreshRevision]);
  async function addUnitToClass(classId: number, unit: NonNullable<ClassUnits["availableUnits"]>[number]) {
    if (action) return;
    setAction("add-unit"); setClassUnitsError(""); setSuccess("");
    try {
      await post(`/classes/${classId}/units/${unit.curricularUnitId}`);
      const updated = await read<ClassUnits>(`/classes/${classId}/units`);
      setClassUnits(updated);
      if (Number(assignmentClassId) === classId) setOfferedUnits(updated);
      setSuccess(`${unit.name} incluída na turma.`);
    } catch (cause) { setClassUnitsError(resultMessage(cause)); }
    finally { setAction(""); }
  }
  async function removeUnitFromClass(classId: number, unit: ClassUnits["units"][number]) {
    if (action || !await confirm({ title: "Retirar UC da turma?",
      message: `Retirar “${unit.name}” desta turma? A UC continuará no catálogo. A atribuição de instrutor desta UC na turma será encerrada, se houver.`,
      confirmLabel: "Retirar UC", danger: true })) return;

    setAction("remove-unit"); setClassUnitsError(""); setSuccess("");
    try {
      await remove(`/classes/${classId}/units/${unit.curricularUnitId}`);
      const updated = await read<ClassUnits>(`/classes/${classId}/units`);
      setClassUnits(updated);
      if (Number(assignmentClassId) === classId) setOfferedUnits(updated);
      await reload();
      setSuccess(`${unit.name} retirada da turma.`);
    } catch (cause) { setClassUnitsError(resultMessage(cause)); }
    finally { setAction(""); }
  }
  async function assignOfferedUnit() {
    if (!assignmentClassId || !assignmentUnitId || !assignmentTeacherId || action) return;
    setAction("offered-unit"); setOfferingError(""); setSuccess("");
    try {
      const previousTeacher = offeredUnits?.units.find(unit => String(unit.curricularUnitId) === assignmentUnitId)?.teacherId;
      if (previousTeacher && previousTeacher !== assignmentTeacherId && !await confirm({ title: "Alterar instrutor?", message: "O novo instrutor será usado nas próximas reservas e propostas. Ocupações já confirmadas e o histórico serão preservados.", confirmLabel: "Alterar instrutor" })) return;
      await put(`/classes/${assignmentClassId}/units/${assignmentUnitId}/teacher`, { teacherId: assignmentTeacherId });
      const updated = await read<ClassUnits>(`/classes/${assignmentClassId}/units`);
      await reload();
      setOfferedUnits(updated);
      if (expandedClassId === Number(assignmentClassId)) setClassUnits(updated);
      setAssignmentTeacherId("");
      setAssignmentUnitId("");
    } catch (cause) { setOfferingError(resultMessage(cause)); }
    finally { setAction(""); }
  }
  function toggleUnit(id: number) {
    setUnitSelection(current => current?.includes(id) ? current.filter(value => value !== id) : [...(current ?? []), id]);
  }
  async function assignSelectedUnits() {
    if (!expandedClassId || !unitSelection?.length || !bulkTeacherId || action) return;
    setAction("bulk-instructor"); setBulkError(""); setSuccess("");
    try {
      await put(`/classes/${expandedClassId}/units/teachers`, { unitIds: unitSelection, teacherId: bulkTeacherId });
      const updated = await read<ClassUnits>(`/classes/${expandedClassId}/units`);
      setClassUnits(updated); setOfferedUnits(updated);
      await reload();
      setSuccess(`${unitSelection.length} ${unitSelection.length === 1 ? "UC atualizada" : "UCs atualizadas"}.`);
      setBulkOpen(false); setUnitSelection(null); setBulkTeacherId("");
    } catch (cause) { setBulkError(resultMessage(cause)); }
    finally { setAction(""); }
  }
  useEffect(() => {
    setModules([]); setUnits([]); setUnitResources({}); setUnitOfferings([]);
    if (!cls.courseId) return;
    let active = true;
    setAcademicLoading(true); setAcademicError("");
    read<CourseModule[]>(`/courses/${cls.courseId}/modules`)
      .then((items) => { if (active) setModules(items); })
      .catch((cause) => { if (active) setAcademicError(resultMessage(cause)); })
      .finally(() => { if (active) setAcademicLoading(false); });
    return () => { active = false; };
  }, [cls.courseId]);
  useEffect(() => {
    setUnits([]); setUnitResources({}); setUnitOfferings([]);
    if (!cls.courseId || !cls.courseModuleId) return;
    let active = true;
    setAcademicLoading(true); setAcademicError("");
    const base = `/courses/${cls.courseId}/modules/${cls.courseModuleId}/curricular-units`;
    read<CurricularUnit[]>(base).then(async (items) => {
      const details = await Promise.all(items.map(async (unit) =>
        [unit.id, await read<UnitResource[]>(`${base}/${unit.id}/resources`)] as const));
      if (active) {
        setUnits(items); setUnitResources(Object.fromEntries(details));
        setUnitOfferings(items.map((unit) => ({ curricularUnitId: unit.id,
          deliveryMode: "Presencial", eadScheduleMode: null })));
      }
    }).catch((cause) => { if (active) setAcademicError(resultMessage(cause)); })
      .finally(() => { if (active) setAcademicLoading(false); });
    return () => { active = false; };
  }, [cls.courseId, cls.courseModuleId]);
  const handle = async (
    path: string,
    body: unknown,
    form: string,
    onSuccess: () => void,
  ) => {
    setAction(form);
    setError("");
    setSuccess("");
    try {
      await post(path, body);
      await reload();
      onSuccess();
      setSuccess("Cadastro realizado.");
    } catch (e) {
      setError(resultMessage(e));
    } finally {
      setAction("");
    }
  };
  async function saveClassEdit(event: React.FormEvent) {
    event.preventDefault();
    if (!editingClass || action) return;
    const original = data.classes.find((item) => item.id === editingClass.id);
    const curriculumChanged = editingClass.courseId !== String(original?.courseId ?? "") ||
      editingClass.courseModuleId !== String(original?.courseModuleId ?? "");
    const target = editingClass.shiftId ? Number(editingClass.shiftId) : null;
    const shiftChanged = target !== null && target !== original?.shiftId;
    if (curriculumChanged && !shiftChanged && !await confirm({ title: "Confirmar mudança de curso ou módulo?",
      message: `${classUnits?.links ? `Esta turma possui ${classUnits.links.bookings} reserva(s), ${classUnits.links.assignments} atribuição(ões), ${classUnits.links.occupations} ocupação(ões) e ${classUnits.links.plans} planejamento(s). ` : "A turma pode possuir reservas e atribuições. "}Todos esses registros e as UCs anteriores serão preservados. A lista atual passará a usar as UCs e capacidades do novo módulo. Novas UCs entram como presenciais e precisam de instrutor responsável. Deseja continuar?`,
      confirmLabel: "Confirmar alteração" })) return;
    setAction("edit-class"); setError(""); setSuccess("");
    try {
      if (target !== null && target !== original?.shiftId) {
        const preview = await read<ShiftPreview>(`/classes/${editingClass.id}/shift-change?shiftId=${target}`);
        setShiftError(""); setShiftPreview(preview);
      } else {
        await put(`/classes/${editingClass.id}`, { name: editingClass.name, code: editingClass.code, shiftId: target,
          ...(editingClass.students !== original?.students ? { students: editingClass.students } : {}),
          ...(curriculumChanged ? { courseId: Number(editingClass.courseId), courseModuleId: Number(editingClass.courseModuleId), curriculumChangeConfirmed: true } : {}) });
        await reload();
        if (curriculumChanged) {
          setAssignmentUnitId(""); setAssignmentTeacherId("");
          const updated = await read<ClassUnits>(`/classes/${editingClass.id}/units`);
          setClassUnits(updated); setOfferedUnits(updated);
          setClassModuleName(editModules.find((item) => item.id === Number(editingClass.courseModuleId))?.name ?? "Não vinculado");
        }
        setEditingClass(null); setSuccess("Turma atualizada.");
      }
    } catch (reason) { setError(resultMessage(reason)); }
    finally { setAction(""); }
  }
  async function confirmShiftChange() {
    if (!shiftPreview || action) return;
    setAction("change-shift"); setShiftError("");
    try {
      const combinedChange = editingClass?.id === shiftPreview.classId && editingCurriculumChanged;
      const currentClass = data.classes.find(item => item.id === shiftPreview.classId);
      const studentsChange = editingClass?.id === shiftPreview.classId && editingClass.students !== currentClass?.students
        ? { students: editingClass.students } : {};
      if (combinedChange && editingClass) {
        await put(`/classes/${shiftPreview.classId}`, {
          name: editingClass.name, code: editingClass.code, shiftId: shiftPreview.shiftId, ...studentsChange,
          courseId: Number(editingClass.courseId), courseModuleId: Number(editingClass.courseModuleId), curriculumChangeConfirmed: true,
          shiftChangeConfirmed: true, shiftPreviewToken: shiftPreview.previewToken,
        });
        setAssignmentUnitId(""); setAssignmentTeacherId("");
        const updated = await read<ClassUnits>(`/classes/${editingClass.id}/units`);
        setClassUnits(updated); setOfferedUnits(updated);
        setClassModuleName(editModules.find((item) => item.id === Number(editingClass.courseModuleId))?.name ?? "Não vinculado");
      } else {
        await put(`/classes/${shiftPreview.classId}/shift-change`, {
          shiftId: shiftPreview.shiftId, confirmed: true, previewToken: shiftPreview.previewToken, ...studentsChange,
        });
      }
      await reload(); setShiftPreview(null); setEditingClass(null);
      setSuccess(combinedChange ? "Turma atualizada. Os registros vinculados foram preservados." : "Turno oficial atualizado. Os registros vinculados foram preservados.");
    } catch (reason) { setShiftError(resultMessage(reason)); }
    finally { setAction(""); }
  }
  const discardChanges = (dirty: boolean) => !dirty ? Promise.resolve(true) : confirm({
    title: "Descartar alterações?", message: "As alterações não salvas serão perdidas.", confirmLabel: "Descartar", danger: true,
  });
  const openCreate = (kind: "class" | "semester") => {
    setError("");
    if (kind === "class") {
      const next = { ...cls, semesterId: semesterFilter || cls.semesterId,
        code: nextCatalogCode("T-", data.classes.map((item) => item.code ?? ""), 2), students: 30 };
      setCls(next); createBaseline.current = JSON.stringify({ cls: next, unitOfferings });
    } else {
      const next = semesterDates(year, term);
      setSemester(next); createBaseline.current = JSON.stringify({ semester: next, year, term });
    }
    setCreateModal(kind);
  };
  const closeCreate = async () => {
    if (action || !createModal) return;
    const current = createModal === "class" ? { cls, unitOfferings } : { semester, year, term };
    if (!await discardChanges(JSON.stringify(current) !== createBaseline.current)) return;
    const initial = JSON.parse(createBaseline.current);
    if (createModal === "class") { setCls(initial.cls); setUnitOfferings(initial.unitOfferings); }
    else { setSemester(initial.semester); setYear(initial.year); setTerm(initial.term); }
    setCreateModal(null); setError("");
  };
  const editingDirty = () => {
    const original = data.classes.find((item) => item.id === editingClass?.id);
    return !!editingClass && !!original && (editingClass.name !== original.name || editingClass.code !== (original.code || "") || editingClass.students !== original.students || editingClass.shiftId !== (original.shiftId == null ? "" : String(original.shiftId)) ||
      editingClass.courseId !== String(original.courseId ?? "") || editingClass.courseModuleId !== String(original.courseModuleId ?? ""));
  };
  const cancelEditing = async () => { if (!action && await discardChanges(editingDirty())) { setEditingClass(null); setError(""); } };
  const closeAssignment = async () => {
    if (action || !await discardChanges(!!assignmentTeacherId)) return;
    setAssignmentUnitId(""); setAssignmentTeacherId(""); setOfferingError("");
  };
  const closeClass = async () => {
    if (action || !await discardChanges(editingDirty() || !!assignmentTeacherId)) return false;
    setExpandedClassId(null); setAssignmentClassId(""); setEditingClass(null); setUnitSelection(null); setBulkOpen(false); return true;
  };
  const semesterForm = (<div>
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                void handle("/semesters", semester, "semester", () =>
                  { setSemester((s) => ({ ...s, name: "" })); setCreateModal(null); },
                );
              }}
            >
              <div className="grid grid-cols-2 gap-3">
                <Field label="Ano"><input className="field" type="number" required min={1900} max={9998} value={year || ""}
                  onChange={(event) => { const value = Number(event.target.value); setYear(value);
                    if (value >= 1900 && value <= 9998) setSemester(semesterDates(value, term)); }} /></Field>
                <Field label="Semestre"><select className="field" value={term} onChange={(event) => {
                  const value = Number(event.target.value); setTerm(value);
                  if (year >= 1900 && year <= 9998) setSemester(semesterDates(year, value));
                }}><option value={1}>1º semestre</option><option value={2}>2º semestre</option></select></Field>
              </div>
              <p className="text-sm text-ink">{semester.name} · {dateBR(semester.startDate)} a {dateBR(semester.endDate)}</p>
              <details className="rounded-lg border border-line p-3" onInvalidCapture={(event) => { event.currentTarget.open = true; }}>
              <summary className="cursor-pointer font-medium text-ink">Ajustar dados sugeridos</summary>
              <div className="space-y-3 mt-3">
              <Field label="Nome">
                <input
                  required
                  className="field"
                  value={semester.name}
                  onChange={(e) =>
                    setSemester({ ...semester, name: e.target.value })
                  }
                  placeholder="2027/1"
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Início">
                  <input
                    required
                    type="date"
                    className="field"
                    value={semester.startDate}
                    onChange={(e) =>
                      setSemester({ ...semester, startDate: e.target.value })
                    }
                  />
                </Field>
                <Field label="Fim">
                  <input
                    required
                    type="date"
                    className="field"
                    min={semester.startDate}
                    value={semester.endDate}
                    onChange={(e) =>
                      setSemester({ ...semester, endDate: e.target.value })
                    }
                  />
                </Field>
              </div>
              </div></details>
              <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => void closeCreate()}>Cancelar</button>
              <SubmitButton busy={action === "semester"}>
                <Plus size={16} />
                Adicionar semestre
              </SubmitButton>
              </div>
            </form>
          </div>);
  const classForm = (<div>
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                void handle(
                  "/classes",
                  { ...cls, semesterId: Number(cls.semesterId), shiftId: Number(cls.shiftId),
                    courseId: Number(cls.courseId), courseModuleId: Number(cls.courseModuleId),
                    unitOfferings },
                  "class",
                  () => { setCls({ ...cls, name: "" }); setCreateModal(null); },
                );
              }}
            >
              <Field label="Semestre">
                <select
                  className="field"
                  required
                  value={cls.semesterId}
                  onChange={(e) =>
                    setCls({ ...cls, semesterId: e.target.value })
                  }
                >
                  <option value="">Selecione um semestre</option>
                  {data.semesters.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <SearchableSelect label="Curso do Plano de Curso" required value={cls.courseId} onChange={value => setCls({ ...cls, courseId: value, courseModuleId: "" })}
                  options={[{ value: "", label: "Selecione o curso" }, ...courses.filter(course => course.active).map(course => ({ value: String(course.id), label: `${course.code} · ${course.name}` }))]} />
                <SearchableSelect label="Módulo do curso" required disabled={!cls.courseId || academicLoading} value={cls.courseModuleId}
                  onChange={value => setCls({ ...cls, courseModuleId: value })} options={[{ value: "", label: "Selecione o módulo" }, ...modules.map(module => ({ value: String(module.id), label: module.name }))]} />
              </div>
              {academicError && <Notice message={academicError} />}
              {academicLoading && <p className="muted" role="status">Carregando módulos e UCs do Plano de Curso…</p>}

              <div className="grid grid-cols-2 gap-3">
                <Field label="Código da turma">
                  <input className="field" maxLength={30} value={cls.code}
                    onChange={(e) => setCls({ ...cls, code: e.target.value })} placeholder="T-01" />
                </Field>
                <Field label="Turma">
                  <input
                    required
                    className="field"
                    value={cls.name}
                    onChange={(e) => setCls({ ...cls, name: e.target.value })}
                    placeholder="Info 3"
                  />
                </Field>
                <Field label="Alunos">
                  <input
                    className="field"
                    type="number"
                    min="1"
                    max="500"
                    required
                    value={cls.students || ""}
                    onChange={(e) =>
                      setCls({ ...cls, students: Number(e.target.value) })
                    }
                  />
                </Field>
              </div>
              <Field label="Turno da turma">
                <select className="field" required value={cls.shiftId} onChange={(e) => setCls({ ...cls, shiftId: e.target.value })}>
                  <option value="">Selecione o turno institucional</option>
                  {data.shifts.map((shift) => <option key={shift.id} value={shift.id}>{shift.name} · {shift.startsAt.slice(0, 5)}–{shift.endsAt.slice(0, 5)}</option>)}
                </select>
              </Field>
              {cls.courseModuleId && !academicLoading && !academicError && <section aria-label="UCs do módulo" className="space-y-3">
                <h4 className="font-semibold text-ink">UCs do módulo</h4>
                {units.length === 0 && <p className="muted">Este módulo ainda não possui UCs cadastradas.</p>}
                {units.map((unit) => {
                  const offer = unitOfferings.find((item) => item.curricularUnitId === unit.id);
                  return <details key={unit.id} className="rounded-panel border border-line p-3 space-y-2">
                    <summary className="cursor-pointer rounded font-medium text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500">
                      <span className="inline-flex max-w-full flex-wrap items-center gap-2 align-middle">
                        <span className="break-words">{unit.code} · {unit.name}</span>
                        <span className="inline-flex shrink-0 items-center rounded-full border border-line bg-surface px-2 py-0.5 text-xs font-medium text-ink">
                          {offer?.deliveryMode === "Ead" ? "EAD" : "Presencial"}
                        </span>
                      </span>
                    </summary>
                    <p className="font-medium text-ink">{unit.code} · {unit.name} · CH {unit.plannedHours == null ? "não informada" : `${unit.plannedHours} h`}</p>
                    <p className="muted text-sm">Recursos: {(unitResources[unit.id] ?? []).length
                      ? unitResources[unit.id].map((resource) => `${resource.name} (${resource.quantity})`).join(", ") : "nenhum requisito cadastrado"}</p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Field label={`Modalidade de ${unit.name}`}><select className="field" value={offer?.deliveryMode ?? "Presencial"}
                        onChange={(event) => setUnitOfferings((current) => current.map((item) => item.curricularUnitId === unit.id
                          ? { ...item, deliveryMode: event.target.value as UnitOffer["deliveryMode"],
                            eadScheduleMode: event.target.value === "Ead" ? "SemHorarioFixo" : null } : item))}>
                        <option value="Presencial">Presencial</option><option value="Ead">EAD</option>
                      </select></Field>
                    </div>
                  </details>;
                })}
              </section>}
              <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => void closeCreate()}>Cancelar</button>
              <SubmitButton busy={action === "class"} disabled={academicLoading || Boolean(academicError) ||
                !cls.courseId || !cls.courseModuleId || unitOfferings.length !== units.length}>
                <Plus size={16} />
                Adicionar turma
              </SubmitButton>
              </div>
            </form>
          </div>);
  const assignmentForm = (<form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void assignOfferedUnit(); }}>
          <SearchableSelect label="Instrutor responsável" value={assignmentTeacherId} disabled={eligibleLoading || !!action}
            onChange={setAssignmentTeacherId} options={[{ value: "", label: "Selecione o instrutor" }, ...eligibleTeachers.map(item => ({ value: item.teacherId, label: item.displayName }))]} />
          {offeredUnits?.legacyWithoutModule && <Notice type="info" message="Turma anterior sem módulo vinculado. Atribuições e reservas existentes permanecem válidas." />}
          {eligibleLoading && <p role="status" className="muted">Carregando instrutores…</p>}
          {assignmentUnitId && !eligibleLoading && eligibleTeachers.length === 0 && !offeringError && <p className="muted">Nenhum instrutor cadastrado. Cadastre um instrutor para continuar.</p>}
          {assignmentUnitId && offeredUnits?.units.find((item) => item.curricularUnitId === Number(assignmentUnitId))?.teacherId &&
            <p className="muted">Responsável atual: {data.teachers.find((teacher) => teacher.id === offeredUnits.units.find((item) =>
              item.curricularUnitId === Number(assignmentUnitId))?.teacherId)?.displayName ?? "Instrutor cadastrado"}</p>}
          {offeringError && <Notice message={offeringError} />}
          <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-4">
            <button type="button" className="btn-secondary" disabled={!!action} onClick={() => void closeAssignment()}>Cancelar</button>
            <SubmitButton busy={action === "offered-unit"} disabled={!assignmentTeacherId || eligibleLoading}>Salvar</SubmitButton>
          </div>
        </form>);
  const selectedClass = data.classes.find((item) => item.id === expandedClassId);
  const assignmentUnit = classUnits?.units.find((unit) => String(unit.curricularUnitId) === assignmentUnitId);
  const filterCount = Number(!!semesterFilter) + Number(!!shiftFilter) + Number(!!courseFilter);
  const accessibleClasses = data.classes.filter(item => admin || myClassIds.includes(item.id) ||
    data.assignments.some(a => a.classGroupId === item.id && a.teacherId === user.id && a.endedAtUtc == null));
  const visibleSemesters = data.semesters.filter(item => admin || accessibleClasses.some(group => group.semesterId === item.id));
  const visibleClasses = accessibleClasses.filter((item) => (!semesterFilter || item.semesterId === Number(semesterFilter)) &&
    (!shiftFilter || item.shiftId === Number(shiftFilter)) && (!courseFilter || item.courseId === Number(courseFilter)) &&
    `${item.code ?? ""} ${item.name}`.toLocaleLowerCase("pt-BR").includes(query.trim().toLocaleLowerCase("pt-BR")));
  const openClass = (id: number) => { setExpandedClassId(id); setAssignmentClassId(String(id)); setAssignmentUnitId(""); setEditingClass(null); setOfferingError(""); setError(""); setUnitSelection(null); setBulkOpen(false); };
  const tabs = [{ key: "classes", label: "Turmas" }, { key: "semesters", label: "Semestres" }] as const;
  return <div className="space-y-5">
    <Title title={admin ? "Turmas e semestres" : "Minhas turmas"} action={admin ? <InstitutionalShifts /> : undefined} />
    {success && !selectedClass && <Notice type="success" message={success} onClose={() => setSuccess("")} />}
    {error && !createModal && !selectedClass && <Notice message={error} onClose={() => setError("")} />}
    <div role="tablist" aria-label="Turmas e semestres" className="flex gap-2 border-b border-line pb-3">
      {tabs.map((item, index) => <button type="button" role="tab" id={`academic-tab-${item.key}`} aria-controls={`academic-panel-${item.key}`} aria-selected={tab === item.key} tabIndex={tab === item.key ? 0 : -1} key={item.key}
        className={tab === item.key ? "btn-primary" : "btn-secondary"} onClick={() => setTab(item.key)} onKeyDown={(event) => {
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
          event.preventDefault(); const next = event.key === "Home" ? 0 : event.key === "End" ? 1 : 1 - index;
          setTab(tabs[next].key); document.getElementById(`academic-tab-${tabs[next].key}`)?.focus();
        }}>{item.label}</button>)}
    </div>
    <section role="tabpanel" id="academic-panel-classes" aria-labelledby="academic-tab-classes" hidden={tab !== "classes"}>
      <Card className="p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="section-title text-xl sm:text-2xl">Turmas cadastradas</h2>
          {admin && <button type="button" className="btn-primary" onClick={() => openCreate("class")}>Nova turma</button>}
        </div>
        <section aria-label="Filtros de turmas" className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <label className="relative min-w-0 flex-1"><span className="field-label">Buscar turma</span>
            <Search size={17} aria-hidden="true" className="absolute left-3 bottom-3 text-muted-ink" />
            <input className="field !pl-10" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Nome ou código" />
          </label>
          <div ref={filtersRef} className="relative sm:shrink-0" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFiltersOpen(false); }}>
            <button ref={filtersButtonRef} type="button" className="btn-secondary w-full sm:w-auto" aria-expanded={filtersOpen} aria-controls="class-filters-panel" onClick={() => setFiltersOpen(!filtersOpen)}>
              <SlidersHorizontal size={17} aria-hidden="true" />Filtros
              {filterCount > 0 && <span className="rounded-full bg-canvas px-2 py-0.5 text-xs text-ink">{filterCount}<span className="sr-only"> selecionados</span></span>}
              <ChevronDown size={16} aria-hidden="true" className={`transition-transform ${filtersOpen ? "rotate-180" : ""}`} />
            </button>
            {filtersOpen && <div id="class-filters-panel" role="region" aria-label="Opções de filtro" className="absolute right-0 top-full z-20 mt-2 w-full space-y-4 rounded-panel border border-line bg-surface p-4 shadow-soft sm:w-80">
              <Field label="Filtrar semestre"><select className="field" value={semesterFilter} onChange={(event) => setSemesterFilter(event.target.value)}><option value="">Todos os semestres</option>{data.semesters.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
              <Field label="Filtrar turno"><select className="field" value={shiftFilter} onChange={(event) => setShiftFilter(event.target.value)}><option value="">Todos os turnos</option>{data.shifts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
              <SearchableSelect label="Filtrar curso" value={courseFilter} onChange={setCourseFilter} options={[{ value: "", label: "Todos os cursos" }, ...courses.map(item => ({ value: String(item.id), label: item.name }))]} />
              <div className="flex items-center justify-between gap-3 border-t border-line pt-3">
                <button type="button" className="btn-quiet" disabled={!filterCount} onClick={() => { setSemesterFilter(""); setShiftFilter(""); setCourseFilter(""); }}>Limpar filtros</button>
                <button type="button" className="btn-primary" onClick={() => { setFiltersOpen(false); filtersButtonRef.current?.focus(); }}>Concluir</button>
              </div>
            </div>}
          </div>
        </section>
        {!visibleClasses.length ? <Empty title="Nenhuma turma encontrada" text="Cadastre uma turma ou ajuste os filtros." /> : <div role="region" aria-label="Lista de turmas cadastradas" tabIndex={0} className="max-h-[min(60dvh,28rem)] overflow-auto overscroll-contain rounded-panel border border-line focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500">
          <table className="w-full min-w-[42rem] text-left text-sm">
            <thead><tr>{["Turma", "Curso", "Semestre", "Turno", "Alunos"].map((label) => <th key={label} scope="col" className={`table-head sticky top-0 z-10 p-3 ${label === "Alunos" ? "text-right" : ""}`}>{label}</th>)}</tr></thead>
            <tbody>{visibleClasses.map((item) => <tr key={item.id} className="cursor-pointer border-t border-line text-ink transition-colors hover:bg-canvas focus-within:bg-canvas" onClick={(event) => { if (!(event.target as HTMLElement).closest("button")) openClass(item.id); }}>
              <td className="p-3"><button type="button" aria-label={`Abrir informações de ${item.name}`} className="rounded text-left font-semibold underline decoration-line underline-offset-4 hover:decoration-current focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500" onClick={() => openClass(item.id)}>{item.name}</button><span className="block text-xs text-muted-ink">{item.code || "Código não informado"}</span></td>
              <td className="p-3 text-muted-ink">{courses.find((row) => row.id === item.courseId)?.name ?? "Curso não vinculado"}</td>
              <td className="p-3 text-muted-ink">{data.semesters.find((row) => row.id === item.semesterId)?.name ?? "Semestre não informado"}</td>
              <td className="p-3 text-muted-ink">{data.shifts.find((row) => row.id === item.shiftId)?.name ?? "Turno pendente"}</td>
              <td className="p-3 text-right tabular-nums">{item.students}</td>
            </tr>)}</tbody>
          </table>
        </div>}
      </Card>
      {selectedClass && <Modal title={selectedClass.name} width="max-w-3xl" onClose={() => void closeClass()}><div className="space-y-6">
        {error && !editingClass && <Notice message={error} />}{success && <Notice type="success" message={success} />}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><p className="text-sm text-muted-ink">Código: {selectedClass.code || "Não informado"}</p>
          <div className="flex flex-wrap gap-2">{admin && <button type="button" className="btn-secondary" disabled={!!action} onClick={() => setEditingClass({ id: selectedClass.id, code: selectedClass.code || "", name: selectedClass.name, students: selectedClass.students, shiftId: selectedClass.shiftId == null ? "" : String(selectedClass.shiftId), courseId: String(selectedClass.courseId ?? ""), courseModuleId: String(selectedClass.courseModuleId ?? "") })}>Editar turma</button>}
          </div>
        </div>
        <dl className="grid grid-cols-3 gap-4 rounded-panel border border-line bg-canvas p-4 text-sm">
          <div className="min-w-0 col-span-3"><dt className="text-muted-ink">Curso</dt><dd className="break-words font-medium text-ink">{courses.find((item) => item.id === selectedClass.courseId)?.name ?? "Não vinculado"}</dd></div>
          <div className="min-w-0 col-span-3"><dt className="text-muted-ink">Módulo</dt><dd className="break-words font-medium text-ink">{classModuleName || "Não vinculado"}</dd></div>
          <div className="min-w-0"><dt className="text-muted-ink">Semestre</dt><dd className="break-words font-medium text-ink">{data.semesters.find((item) => item.id === selectedClass.semesterId)?.name ?? "Não informado"}</dd></div>
          <div className="min-w-0"><dt className="text-muted-ink">Turno</dt><dd className="break-words font-medium text-ink">{data.shifts.find((item) => item.id === selectedClass.shiftId)?.name ?? "Não informado"}</dd></div>
          <div className="min-w-0"><dt className="text-muted-ink">Alunos</dt><dd className="break-words font-medium tabular-nums text-ink">{selectedClass.students}</dd></div>
        </dl>
        <section aria-label="Unidades curriculares e instrutores" className="space-y-3">
        <div className="space-y-1">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
            <h3 className="min-w-0 font-semibold text-ink">Unidades curriculares e instrutores</h3>
            <p className="min-w-0 break-words text-sm text-muted-ink sm:text-right">Semestre: {data.semesters.find((item) => item.id === selectedClass.semesterId)?.name ?? "Não informado"}</p>
          </div>
          {admin && classUnits && !classUnits.legacyWithoutModule && classUnits.units.length > 0 && <p className="text-sm text-muted-ink">
            {classUnits.units.filter((unit) => !unit.teacherId).length > 0
              ? `${classUnits.units.filter((unit) => !unit.teacherId).length} de ${classUnits.units.length} UCs sem instrutor definido.`
              : "Todas as UCs possuem instrutor definido."}
          </p>}
        </div>
        {classUnitsError && <Notice message={classUnitsError} />}
        {admin && !!classUnits?.availableUnits?.length && <details className="rounded-panel border border-line bg-canvas px-3">
          <summary className="min-h-11 cursor-pointer rounded py-3 text-sm font-semibold text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500">
            UCs disponíveis no módulo ({classUnits.availableUnits.length})
          </summary>
          <ul className="divide-y divide-line border-t border-line">
            {classUnits.availableUnits.map(unit => <li key={unit.curricularUnitId} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm text-ink">
              <span className="min-w-0 break-words">{unit.name}</span>
              <button type="button" className="btn-secondary min-h-11" disabled={!!action} aria-label={`Adicionar ${unit.name} à turma`}
                onClick={() => void addUnitToClass(selectedClass.id, unit)}>Adicionar à turma</button>
            </li>)}
          </ul>
        </details>}
                          {!classUnits && !classUnitsError && <p className="muted">Carregando UCs da turma…</p>}
                          {classUnits?.legacyWithoutModule && <p className="muted">Turma anterior sem módulo vinculado. Atribuições e reservas existentes permanecem válidas.</p>}
                          {classUnits && !classUnits.legacyWithoutModule && <>
                            <p className="text-sm text-muted-ink">presencial {classUnits.presentialHours} h · EAD {classUnits.eadHours} h
                              {classUnits.unitsWithoutHours > 0 && ` · ${classUnits.unitsWithoutHours} UC(s) sem ch informada`}</p>
                            {classUnits.units.length === 0 && <p className="text-sm text-muted-ink">Nenhuma UC ofertada para esta turma.</p>}
                            {classUnits.units.length > 0 && <div className="divide-y divide-line border-y border-line">{classUnits.units.map((unit) => <article key={unit.curricularUnitId} className="py-4 space-y-2">
                              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-center">
                              <div className="min-w-0 space-y-1"><div className="flex items-center gap-2"><h4 className="min-w-0 break-words font-semibold text-ink">{admin ? unitSelection !== null ? <label className="flex items-start gap-2 cursor-pointer"><input type="checkbox" className="mt-1 h-5 w-5 shrink-0 accent-skybrand-600" checked={unitSelection.includes(unit.curricularUnitId)} onChange={() => toggleUnit(unit.curricularUnitId)} aria-label={`Selecionar ${unit.name}`} disabled={!!action} /><span>{unit.name}</span></label> : <button type="button" className="text-left rounded underline decoration-line underline-offset-4 hover:decoration-current focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500" onClick={() => toggleUnit(unit.curricularUnitId)} disabled={!!action}>{unit.name}</button> : unit.name}</h4>
                              {unit.qualificationWarning && <InfoTooltip variant="warning" label={`Alerta de habilitação de ${unit.name}`}>Habilitação desta UC não cadastrada no perfil do instrutor.</InfoTooltip>}</div>
                              <p className="break-words text-sm text-muted-ink">{unit.code} · {unit.deliveryMode === "Ead" ? "EAD" : "Presencial"}
                              · {unit.plannedHours == null ? "CH" : `${unit.plannedHours} h`}
                            </p></div>
                              <div className="min-w-0"><p className="text-sm text-muted-ink">Instrutor responsável</p><p className="break-words font-medium text-ink">{unit.teacherId
                                ? data.teachers.find((teacher) => teacher.id === unit.teacherId)?.displayName ?? "Responsável registrado"
                                : admin ? "Sem instrutor definido" : "Não informado"}</p></div>
                            {admin && unitSelection === null && <div className="flex flex-wrap items-center gap-2 justify-self-start sm:justify-self-end">
                              <button type="button" className="btn-secondary" aria-haspopup="dialog" disabled={!!action} onClick={() => { setOfferingError(""); setAssignmentUnitId(String(unit.curricularUnitId)); }}>{unit.teacherId ? "Alterar instrutor" : "Definir instrutor"}</button>
                              <RemoveIconButton inline opensDialog label={`Retirar ${unit.name} da turma`} disabled={!!action}
                                onClick={() => void removeUnitFromClass(selectedClass.id, unit)} />
                            </div>}
                            </div>
                            {admin && <label className="flex min-w-0 items-center justify-between gap-3">
                              <span className="min-w-0 break-words text-sm font-semibold text-muted-ink">Modalidade de {unit.name}</span>
                              <select className="field w-auto min-w-0 max-w-[55%] shrink-0 border-0" value={unit.deliveryMode} disabled={!!action || unitSelection !== null}
                              onChange={async event => {
                                const deliveryMode = event.target.value as UnitOffer["deliveryMode"];
                                if (deliveryMode === unit.deliveryMode) return;
                                if (deliveryMode === "Ead" && !await confirm({ title: "Definir UC em EAD?", message: "Novas reservas e publicações não ocuparão ambientes físicos para esta UC. As ocupações existentes serão preservadas.", confirmLabel: "Definir EAD" })) return;
                                setAction("modality"); setClassUnitsError("");
                                try { await put(`/classes/${selectedClass.id}/units/${unit.curricularUnitId}/delivery-mode`, { curricularUnitId: unit.curricularUnitId, deliveryMode, eadScheduleMode: deliveryMode === "Ead" ? "SemHorarioFixo" : null });
                                  setClassUnits(await read<ClassUnits>(`/classes/${selectedClass.id}/units`)); await reload();
                                } catch (cause) { setClassUnitsError(resultMessage(cause)); } finally { setAction(""); }
                              }}><option value="Presencial">Presencial</option><option value="Ead">EAD</option></select></label>}
                            {unit.resources.length > 0 && <details className="text-sm">
                              <summary className="min-h-11 cursor-pointer rounded py-3 font-medium text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500">Ver recursos ({unit.resources.length})</summary>
                              <ul className="space-y-2 pt-2 text-muted-ink">{unit.resources.map((resource) => <li key={resource.resourceCatalogItemId} className="break-words">{resource.name} · Quantidade: {resource.quantity}</li>)}</ul>
                            </details>}
                            </article>)}</div>}
                          {admin && unitSelection !== null && <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                            <span className="text-sm text-muted-ink">{unitSelection.length} selecionada(s)</span>
                            <div className="flex flex-wrap gap-2"><button type="button" className="btn-secondary" disabled={!!action} onClick={() => setUnitSelection(null)}>Cancelar</button>
                              <button type="button" className="btn-primary" disabled={!!action || !unitSelection.length} onClick={() => { setBulkTeacherId(""); setBulkError(""); setBulkOpen(true); }}>Escolher instrutor</button></div>
                          </div>}
                          </>}
        </section>
        <section aria-label="Histórico da turma" className="space-y-3">
          {historyBusy && <p role="status" className="text-sm text-muted-ink">Carregando histórico…</p>}
          {historyError && <div className="space-y-2"><Notice message={historyError} />
            <button type="button" className="btn-secondary" onClick={() => setHistoryRetry(historyRetry + 1)}>Tentar novamente</button></div>}
          {!historyBusy && !historyError && <details key={selectedClass.id} className="border-b border-line pb-3 text-sm">
            <summary className="min-h-11 cursor-pointer rounded py-3 font-medium text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500">Histórico de semestres ({classHistory.length})</summary>
            <ul className="divide-y divide-line">{classHistory.map((record) => <li key={record.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0"><p className="break-words font-medium text-ink">{record.semesterName}{record.id === selectedClass.id ? " · Em consulta" : ""}</p>
                <p className="break-words text-muted-ink">{record.moduleName ?? "Módulo não vinculado"} · {record.shiftName ?? "Turno não informado"}</p></div>
              {record.id !== selectedClass.id && <button type="button" className="btn-secondary shrink-0" onClick={async () => {
                if (await closeClass()) openClass(record.id);
              }}>Consultar {record.semesterName}</button>}
            </li>)}</ul>
          </details>}
        {(classUnits?.previousUnits?.length ?? 0) > 0 && <details className="border-b border-line pb-3 text-sm">
          <summary className="min-h-11 cursor-pointer rounded py-3 font-medium text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500">Unidades anteriores ({classUnits!.previousUnits!.length})</summary>
          <p className="mt-3 text-muted-ink">Estas UCs e suas capacidades continuam cadastradas. Reservas, atribuições e planejamentos anteriores mantêm seus vínculos originais.</p>
          <ul className="mt-3 space-y-2 text-ink">{classUnits!.previousUnits!.map((unit) => <li key={unit.curricularUnitId} className="break-words">{unit.code} · {unit.name}</li>)}</ul>
        </details>}
        </section>
        {(admin || onPlanning || onAgenda) && <div className="flex flex-col gap-2 border-t border-line pt-4 sm:flex-row sm:justify-end">
          {admin && <button type="button" className="btn-secondary" disabled={!!action || historyBusy || !!historyError} onClick={async () => {
            if (!await discardChanges(!!assignmentTeacherId)) return;
            setAssignmentUnitId(""); setAssignmentTeacherId(""); setContinuingClass(selectedClass);
          }}>Continuar em outro semestre</button>}
          {onPlanning && <button type="button" className="btn-secondary" disabled={!!action} onClick={async () => { if (await closeClass()) onPlanning(); }}>Ir para Planejamento</button>}
          {onAgenda && <button type="button" className="btn-secondary" disabled={!!action} onClick={async () => { if (await closeClass()) onAgenda(selectedClass.id, selectedClass.semesterId); }}>Ver agenda</button>}
        </div>}
      </div></Modal>}
      {admin && selectedClass && bulkOpen && unitSelection && <Modal title="Escolher instrutor" width="max-w-2xl" height="h-[36rem]" onClose={() => { if (!action) setBulkOpen(false); }}
        footer={<><button type="button" className="btn-secondary" disabled={!!action} onClick={() => setBulkOpen(false)}>Cancelar</button>
          <SubmitButton form="bulk-instructor-form" busy={action === "bulk-instructor"} disabled={!bulkTeacherId}>Confirmar atribuição</SubmitButton></>}>
        <form id="bulk-instructor-form" className="space-y-4" onSubmit={event => { event.preventDefault(); void assignSelectedUnits(); }}>
          <p className="text-sm text-muted-ink">{selectedClass.name} · {unitSelection.length} UC(s) selecionada(s)</p>
          <InstructorSearch label="Instrutor responsável" teachers={data.teachers} value={bulkTeacherId} onChange={setBulkTeacherId} showAllOnFocus inlineResults disabled={!!action} />
          {bulkTeacherId && classUnits?.units.some(unit => unitSelection.includes(unit.curricularUnitId) && unit.teacherId && unit.teacherId !== bulkTeacherId) &&
            <Notice type="info" message="As UCs que já possuem responsável passarão a usar o instrutor escolhido nas próximas aulas. O histórico será preservado." />}
          {bulkError && <Notice message={bulkError} />}
        </form>
      </Modal>}
      {admin && selectedClass && assignmentUnit && <Modal title={assignmentUnit.teacherId ? "Alterar instrutor" : "Definir instrutor"} width="max-w-lg" onClose={() => void closeAssignment()}>
        <div className="space-y-4">
          <div className="min-w-0 rounded-panel border border-line bg-canvas p-3 text-sm">
            <p className="break-words text-muted-ink">{selectedClass.name}</p>
            <p className="break-words font-medium text-ink">{assignmentUnit.code} · {assignmentUnit.name}</p>
          </div>
          {assignmentForm}
        </div>
      </Modal>}
    </section>
    <section role="tabpanel" id="academic-panel-semesters" aria-labelledby="academic-tab-semesters" hidden={tab !== "semesters"}>
      <Card className="p-4 sm:p-5 space-y-4"><div className="flex items-center justify-between gap-3"><h2 className="section-title">Semestres cadastrados</h2>{admin && <button type="button" className="btn-primary" onClick={() => openCreate("semester")}>Novo semestre</button>}</div>
        {!data.semesters.length ? <Empty text="Comece cadastrando um semestre." /> : <ul className="space-y-3">{visibleSemesters.map((item) => <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line p-4"><div><strong className="text-ink">{item.name}</strong><p className="muted">{dateBR(item.startDate)} a {dateBR(item.endDate)} · {data.classes.filter((row) => row.semesterId === item.id).length} turmas</p></div>
          <button type="button" className="btn-secondary" onClick={() => setCalendarSemesterId(item.id)}><CalendarDays size={17} aria-hidden="true" />Calendário letivo</button>
        </li>)}</ul>}
      </Card>
    </section>
    {calendarSemesterId !== null && <Modal title={`Calendário letivo · ${data.semesters.find(item => item.id === calendarSemesterId)?.name ?? ""}`} width="max-w-2xl" onClose={async () => {
      if (!calendarCloseGuard.current || await calendarCloseGuard.current()) setCalendarSemesterId(null);
    }}><AcademicCalendarEditor semesterId={calendarSemesterId} closeGuardRef={calendarCloseGuard} readOnly={!admin} /></Modal>}
    {admin && continuingClass && <ClassContinuationForm source={continuingClass} semesters={data.semesters} shifts={data.shifts}
      history={classHistory} courseName={courses.find((item) => item.id === continuingClass.courseId)?.name ?? "Curso não vinculado"}
      onClose={() => setContinuingClass(null)} onCreated={async (id) => {
        await reload(); setContinuingClass(null); setSemesterFilter(""); setShiftFilter(""); setCourseFilter(""); setQuery("");
        openClass(id); setSuccess("Continuação criada. O histórico anterior foi preservado.");
      }} />}
        {admin && editingClass && <Modal title="Editar turma" onClose={() => void cancelEditing()} width="max-w-2xl">
          {error && <Notice message={error} />}
          <form className="space-y-4" onSubmit={(event) => void saveClassEdit(event)}>
                    <fieldset disabled={!!action} className="space-y-3">

                    <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Nome da turma" className="sm:col-span-2"><input className="field" aria-label="Nome da turma" required maxLength={100}
                      value={editingClass.name} onChange={(event) => setEditingClass({ ...editingClass, name: event.target.value })} /></Field>
                    <Field label="Código da turma"><input className="field" aria-label="Código da turma" maxLength={30}
                      value={editingClass.code} onChange={(event) => setEditingClass({ ...editingClass, code: event.target.value })} /></Field>
                    <Field label="Alunos"><input className="field" type="number" inputMode="numeric" required min={1} max={500} step={1}
                      value={editingClass.students || ""} onChange={(event) => setEditingClass({ ...editingClass, students: Number(event.target.value) })} /></Field>
                    <Field label="Turno da turma"><select className="field" aria-label="Turno da turma" required value={editingClass.shiftId} onChange={(event) => setEditingClass({ ...editingClass, shiftId: event.target.value })}>
                      <option value="">Selecione o turno</option>
                      {data.shifts.map((shift) => <option key={shift.id} value={shift.id}>{shift.name}</option>)}
                    </select></Field>
                    <div className="sm:col-span-2"><SearchableSelect label="Curso" value={editingClass.courseId}
                      onChange={value => setEditingClass({ ...editingClass, courseId: value, courseModuleId: "" })}
                      options={[{ value: "", label: "Selecione um curso", disabled: !!editingOriginal?.courseId }, ...courses.map(course => ({ value: String(course.id), label: course.name }))]} /></div>
                    <div className="sm:col-span-2"><SearchableSelect label="Módulo" value={editingClass.courseModuleId}
                      disabled={!editingClass.courseId || editModulesBusy || !!editModulesError} required={editingCurriculumChanged && !!editingClass.courseId}
                      onChange={value => setEditingClass({ ...editingClass, courseModuleId: value })}
                      options={[{ value: "", label: editModulesBusy ? "Carregando módulos…" : "Selecione um módulo" }, ...editModules.map(module => ({ value: String(module.id), label: module.name }))]} /></div></div>
                    {editModulesError && <Notice message={editModulesError} />}
                    {editingClass.courseId && !editModulesBusy && !editModulesError && editModules.length === 0 && <p role="status" className="text-sm text-muted-ink">Este curso não possui módulos cadastrados.</p>}
                    {editingCurriculumChanged &&
                      <div role="status" className="rounded-panel border border-line bg-canvas p-4 text-sm text-ink">
                        <p className="font-semibold">Atenção à mudança de curso ou módulo</p>
                        <p>As UCs e capacidades exibidas passarão a ser as do novo módulo. As UCs anteriores, seus instrutores e todo o histórico serão preservados. Novas UCs entram como presenciais e precisam de instrutor responsável.</p>
                        <p className="mt-2 font-medium">{classUnits?.links
                          ? `Vínculos existentes: ${classUnits.links.bookings} reserva(s), ${classUnits.links.assignments} atribuição(ões), ${classUnits.links.occupations} ocupação(ões) e ${classUnits.links.plans} planejamento(s).`
                          : "Reservas, atribuições e planejamentos existentes continuarão com seus dados atuais."}</p>
                        <p>A alteração não remaneja nem cancela aulas ou reservas.</p>
                      </div>}
                    <div className="flex flex-wrap justify-end gap-2">
                    <button className="btn-secondary" type="button" onClick={() => void cancelEditing()}>Cancelar</button>
                    <SubmitButton busy={action === "edit-class"} disabled={editModulesBusy || !!editModulesError}>Salvar</SubmitButton>
                    </div>
                    </fieldset>
                  </form>
        </Modal>}

    {admin && shiftPreview && <Modal title={editingCurriculumChanged ? "Confirmar alterações da turma" : "Confirmar mudança de turno"} width="max-w-xl" descriptionId="class-shift-warning" onClose={() => { if (!action) setShiftPreview(null); }}>
      <div className="space-y-4">
        {shiftError && <Notice message={shiftError} />}
        <div className="flex items-start gap-3"><AlertTriangle size={24} className="shrink-0 text-[var(--color-remove-ink)]" aria-hidden="true" /><p id="class-shift-warning" className="text-sm text-ink">A mudança será de <strong>{shiftPreview.currentShiftName ?? "Não definido"}</strong> para <strong>{shiftPreview.shiftName}</strong>.</p></div>
        {shiftPreview.links.length ? <div className="rounded-panel border border-line p-4 space-y-2"><h3 className="font-semibold text-ink">Vínculos que impediam a alteração direta</h3><ul className="space-y-2 text-sm">{shiftPreview.links.map((link) => <li key={link.label} className="flex justify-between gap-3 text-ink"><span>{link.label}</span><strong>{link.count}</strong></li>)}</ul><p className="text-xs text-muted-ink">A contagem inclui registros históricos, encerrados ou cancelados.</p></div> : <p className="text-sm text-muted-ink">Nenhum vínculo impeditivo encontrado.</p>}
        <div className="rounded-lg border border-line bg-canvas p-3 text-sm text-ink space-y-2">
          {editingCurriculumChanged && editingClass ? <>
            <p><strong>Turno, curso/módulo e os demais campos editados serão salvos juntos.</strong></p>
            <p>Curso: {courses.find((item) => item.id === Number(editingClass.courseId))?.name ?? "Não informado"}. Módulo: {editModules.find((item) => item.id === Number(editingClass.courseModuleId))?.name ?? "Não informado"}.</p>
            <p>As UCs atuais passarão a ser as do módulo escolhido. As UCs anteriores e seus instrutores serão preservados. Novas UCs entram como presenciais e precisam de instrutor responsável.</p>
          </> : <p><strong>{editingClass && editingClass.students !== editingOriginal?.students
            ? `O turno oficial e a quantidade de alunos (${editingClass.students}) serão atualizados.`
            : "Somente o turno oficial da turma será alterado."}</strong> Nome e código não serão alterados nesta confirmação.</p>}
          <p>As atribuições, reservas, ocupações e planejamentos continuarão com seus dados e horários atuais. A troca não remaneja aulas nem reserva ambientes no novo turno.</p>
        </div>
        <div className="flex flex-wrap justify-end gap-2"><button type="button" className="btn-secondary" disabled={!!action} onClick={() => setShiftPreview(null)}>Cancelar</button><button type="button" className="btn-primary" disabled={!!action} onClick={() => void confirmShiftChange()}>{action === "change-shift" ? "Alterando…" : editingCurriculumChanged ? "Confirmar alterações" : "Confirmar turno"}</button></div>
      </div>
    </Modal>}
    {admin && createModal && <Modal title={createModal === "class" ? "Nova turma" : "Novo semestre"} width="max-w-2xl" onClose={() => void closeCreate()}>
      {error && <div className="mb-3"><Notice message={error} /></div>}
      <fieldset disabled={!!action}>{createModal === "class" ? classForm : semesterForm}</fieldset>
    </Modal>}
  </div>;
}
