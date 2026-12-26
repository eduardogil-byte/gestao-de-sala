import { useEffect, useRef, useState, type FormEvent } from "react";
import { Archive, ArrowLeft, ChevronRight, Plus, RotateCcw, Trash2 } from "lucide-react";
import { post, put, read, remove } from "../lib/api";
import { useData } from "../lib/data";
import {
  canEditCatalog, catalogErrorMessage, catalogPath, catalogLocationUrl, readCatalogLocation, formatHours, parseHours,
  workloadText, nextCatalogCode,
} from "../lib/pedagogicalCatalog";
import { Badge, Busy, Card, Empty, Field, Modal, Notice, SubmitButton, Title, useConfirmation, useUnsavedChanges } from "../components/UI";
import { CapabilityRequirements } from "../components/CapabilityRequirements";
import { UnitResourceRequirements } from "../components/UnitResourceRequirements";
import type {
  Course, CourseModule, CurricularCapability, CurricularUnit, User, WorkloadSummary,
} from "../types";

type Level = "course" | "module" | "unit" | "capability";
type FormValues = {
  code: string;
  name: string;
  active: boolean;
  description: string;
  contents: string;
  requiredHours: string;
  plannedHours: string;
};
const blankForm: FormValues = {
  code: "", name: "", active: true, description: "", contents: "", requiredHours: "", plannedHours: "",
};
const levelNames: Record<Level, string> = {
  course: "curso", module: "módulo", unit: "unidade curricular", capability: "capacidade",
};

export function PedagogicalCatalog({ user }: { user: User }) {
  const { refreshRevision } = useData();
  const confirm = useConfirmation();
  const admin = canEditCatalog(user.roles);
  const [courses, setCourses] = useState<Course[]>([]);
  const [modules, setModules] = useState<CourseModule[]>([]);
  const [units, setUnits] = useState<CurricularUnit[]>([]);
  const [capabilities, setCapabilities] = useState<CurricularCapability[]>([]);
  const [location, setLocation] = useState(() => readCatalogLocation(window.location.search));
  const { courseId, moduleId, unitId } = location;
  const [showUnitResources, setShowUnitResources] = useState(false);
  const [localRevision, setRevision] = useState(0);
  const revision = localRevision + refreshRevision;
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [summary, setSummary] = useState<WorkloadSummary | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryError, setSummaryError] = useState("");
  const [plannedHours, setPlannedHours] = useState("");
  const plannedHoursBaseline = useRef<{ unitId: number | null; value: string }>({ unitId: null, value: "" });
  const [formOpen, setFormOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [form, setForm] = useState<FormValues>(blankForm);
  const initialForm = useRef(blankForm);
  const [busy, setBusy] = useState("");
  const submitting = useRef(false);
  const [error, setError] = useState("");
  const [hoursError, setHoursError] = useState("");
  const [workloadError, setWorkloadError] = useState("");
  const hoursInput = useRef<HTMLInputElement>(null);
  const workloadInput = useRef<HTMLInputElement>(null);
  const [success, setSuccess] = useState("");
  const [requirementsCapability, setRequirementsCapability] = useState<CurricularCapability | null>(null);
  const [searches, setSearches] = useState<Record<string, string>>({});
  const [archivesOpen, setArchivesOpen] = useState(false);
  const [archiveSearch, setArchiveSearch] = useState("");
  const [archiveError, setArchiveError] = useState("");
  const [archiveSuccess, setArchiveSuccess] = useState("");
  const archiveSearchInput = useRef<HTMLInputElement>(null);
  const positions = useRef<Record<string, number>>({});
  const restoreScroll = useRef<number | null>(null);
  const headingRef = useRef<HTMLDivElement>(null);
  const loadedContext = useRef<{ courseId: number | null; moduleId: number | null; revision: number } | null>(null);

  const level: Level = unitId !== null ? "capability" : moduleId !== null ? "unit" :
    courseId !== null ? "module" : "course";
  const removalLabel = level === "capability" ? "Excluir" : "Arquivar";
  const removalName = level === "unit" ? "UC" : levelNames[level];
  const contextKey = [courseId, moduleId, unitId].join("/");
  const search = searches[contextKey] ?? "";
  const setSearch = (value: string) => setSearches((previous) => ({ ...previous, [contextKey]: value }));
  const course = courses.find((item) => item.id === courseId);
  const module = modules.find((item) => item.id === moduleId);
  const unit = units.find((item) => item.id === unitId);
  const archivedContext = !!(course?.isDeleted || module?.isDeleted || unit?.isDeleted);
  const canManage = admin && !archivedContext;
  const catalogReadPath = (path: string) => admin ? `${path}?includeArchived=true` : path;
  const unitPath = courseId !== null && moduleId !== null && unitId !== null
    ? catalogPath(courseId, moduleId, unitId) : "";


  useEffect(() => {
    let current = true;
    setLoading(true);
    setLoadError("");
    const load = async () => {
      try {
        const previous = loadedContext.current;
        const refresh = !previous || previous.revision !== revision;
        const [nextCourses, nextModules, nextUnits, nextCapabilities] = await Promise.all([
          refresh ? read<Course[]>(catalogReadPath(catalogPath())) : Promise.resolve(courses),
          courseId !== null ? (refresh || previous?.courseId !== courseId ? read<CourseModule[]>(catalogReadPath(catalogPath(courseId))) : Promise.resolve(modules)) : Promise.resolve([]),
          courseId !== null && moduleId !== null ? (refresh || previous?.courseId !== courseId || previous.moduleId !== moduleId ? read<CurricularUnit[]>(catalogReadPath(catalogPath(courseId, moduleId))) : Promise.resolve(units)) : Promise.resolve([]),
          unitPath ? read<CurricularCapability[]>(`${unitPath}/capabilities`) : Promise.resolve([]),
        ]);
        if (current) { setCourses(nextCourses); setModules(nextModules); setUnits(nextUnits); setCapabilities(nextCapabilities); loadedContext.current = { courseId, moduleId, revision }; }
      } catch (cause) {
        if (current) setLoadError(catalogErrorMessage(cause));
      } finally {
        if (current) setLoading(false);
      }
    };
    void load();
    return () => { current = false; };
  }, [level, courseId, moduleId, unitPath, revision]);

  useEffect(() => {
    const url = catalogLocationUrl(location, window.location.href);
    if (!new URLSearchParams(window.location.search).has("catalog")) window.history.replaceState(window.history.state, "", url);
    const restore = () => {
      if (!new URLSearchParams(window.location.search).has("catalog")) return;
      positions.current[contextKey] = window.scrollY;
      const next = readCatalogLocation(window.location.search);
      if ([next.courseId, next.moduleId, next.unitId].join("/") === contextKey) return;
      restoreScroll.current = positions.current[[next.courseId, next.moduleId, next.unitId].join("/")] ?? 0;
      setLoading(true); setLocation(next); closeForm(); setArchivesOpen(false); setRequirementsCapability(null); setShowUnitResources(false);
    };
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [contextKey]);

  useEffect(() => {
    if (loading || restoreScroll.current === null) return;
    const top = restoreScroll.current;
    restoreScroll.current = null;
    const frame = window.requestAnimationFrame(() => {
      headingRef.current?.focus({ preventScroll: true });
      window.scrollTo({ top, behavior: "instant" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [loading]);

  useEffect(() => {
    const value = unit?.plannedHours == null ? "" : String(unit.plannedHours);
    const previous = plannedHoursBaseline.current;
    setPlannedHours(current => previous.unitId !== unitId || current === previous.value ? value : current);
    plannedHoursBaseline.current = { unitId, value };
  }, [unitId, unit?.plannedHours]);

  useEffect(() => {
    if (!unitPath) { setSummary(null); setSummaryLoading(false); return; }
    let current = true;
    setSummaryLoading(true);
    setSummaryError("");
    read<WorkloadSummary>(`${unitPath}/workload-summary`)
      .then((result) => { if (current) setSummary(result); })
      .catch((cause) => {
        if (current) { setSummary(null); setSummaryError(catalogErrorMessage(cause)); }
      })
      .finally(() => { if (current) setSummaryLoading(false); });
    return () => { current = false; };
  }, [unitPath, revision]);

  const closeForm = () => { setFormOpen(false); setEditId(null); setError(""); };
  const requestCloseForm = useUnsavedChanges(formOpen && JSON.stringify(form) !== JSON.stringify(initialForm.current), busy !== "", closeForm);
  const navigate = (next: typeof location) => {
    positions.current[contextKey] = window.scrollY;
    const key = [next.courseId, next.moduleId, next.unitId].join("/");
    if (key === contextKey) return;
    restoreScroll.current = positions.current[key] ?? 0;
    window.history.pushState(null, "", catalogLocationUrl(next, window.location.href));
    setLoading(true); setLocation(next); closeForm(); setArchivesOpen(false); setSummary(null); setSuccess("");
  };
  const goCourses = () => navigate({ courseId: null, moduleId: null, unitId: null });
  const goModules = (id: number) => navigate({ courseId: id, moduleId: null, unitId: null });
  const goUnits = (id: number) => navigate({ courseId, moduleId: id, unitId: null });
  const goCapabilities = (id: number) => navigate({ courseId, moduleId, unitId: id });
  const beginForm = (id: number | null = null, values: Partial<FormValues> = {}) => {
    const suggestedCode = id === null && (level === "course" || level === "unit")
      ? nextCatalogCode(level === "course" ? "C" : "UC", (level === "course" ? courses : units).map((item) => item.code)) : "";
    initialForm.current = { ...blankForm, code: suggestedCode, ...values };
    setForm(initialForm.current);
    setEditId(id); setFormOpen(true); setError(""); setSuccess("");
    setHoursError("");
  };

  const saveEntry = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canManage || submitting.current) return;
    if (level === "capability" || (level === "unit" && editId === null)) {
      try { parseHours(level === "unit" ? form.plannedHours : form.requiredHours, level === "unit"); setHoursError(""); }
      catch (cause) { setHoursError(catalogErrorMessage(cause)); hoursInput.current?.focus(); return; }
    }
    submitting.current = true;
    setBusy("form"); setError(""); setSuccess("");
    try {
      let path: string;
      let payload: unknown;
      if (level === "course") {
        if (!form.code.trim() || !form.name.trim()) throw new Error("Informe código e nome do curso.");
        path = catalogPath();
        payload = { code: form.code.trim(), name: form.name.trim(), active: form.active };
      } else if (level === "module" && courseId !== null) {
        if (!form.name.trim()) throw new Error("Informe o nome do módulo.");
        path = catalogPath(courseId);
        payload = { name: form.name.trim() };
      } else if (level === "unit" && courseId !== null && moduleId !== null) {
        if (!form.code.trim() || !form.name.trim()) throw new Error("Informe código e nome da UC.");
        path = catalogPath(courseId, moduleId);
        payload = { code: form.code.trim(), name: form.name.trim(), ...(editId === null ? { plannedHours: parseHours(form.plannedHours, true) } : {}) };
      } else if (unitPath) {
        if (!form.description.trim())
          throw new Error("Informe a descrição da capacidade.");
        path = `${unitPath}/capabilities`;
        payload = {
          description: form.description.trim(), contents: form.contents.trim(),
          requiredHours: parseHours(form.requiredHours),
        };
      } else return;
      if (editId === null) await post(path, payload);
      else await put(`${path}/${editId}`, payload);
      closeForm();
      setSuccess(editId === null ? "Cadastro realizado." : "Alterações salvas.");
      setRevision((value) => value + 1);
    } catch (cause) {
      setError(catalogErrorMessage(cause));
    } finally {
      submitting.current = false;
      setBusy("");
    }
  };

  const deleteEntry = async () => {
    if (!canManage || editId === null || submitting.current) return;
    submitting.current = true;
    setBusy("delete"); setError("");
    try {
      const name = level === "capability" ? capabilities.find(item => item.id === editId)?.description :
        (level === "course" ? courses : level === "module" ? modules : units).find(item => item.id === editId)?.name;
      const message = level === "capability"
        ? `Excluir “${name ?? "esta capacidade"}” do catálogo? Esta ação não pode ser desfeita. Capacidades com vínculos não podem ser excluídas.`
        : `Arquivar “${name}” do catálogo? Este item deixará de estar disponível para novos cadastros. Os registros existentes e os itens relacionados serão preservados.`;
      if (!await confirm({ title: `${removalLabel} ${removalName}`, message, confirmLabel: `${removalLabel} ${removalName}`, danger: true })) return;
      const path = level === "capability" ? `${unitPath}/capabilities` : level === "course" ? catalogPath() :
        level === "module" ? catalogPath(courseId!) : catalogPath(courseId!, moduleId!);
      await remove(`${path}/${editId}`);
      closeForm(); setSuccess(level === "course" ? "Curso arquivado." : level === "module" ? "Módulo arquivado." :
        level === "unit" ? "Unidade curricular arquivada." : "Capacidade excluída."); setRevision(value => value + 1);
    } catch (cause) { setError(catalogErrorMessage(cause)); }
    finally { submitting.current = false; setBusy(""); }
  };

  const saveWorkload = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canManage || !unitPath || unitId === null || submitting.current) return;
    try { parseHours(plannedHours, true); setWorkloadError(""); }
    catch (cause) { setWorkloadError(catalogErrorMessage(cause)); workloadInput.current?.focus(); return; }
    submitting.current = true;
    setBusy("workload"); setError(""); setSuccess("");
    try {
      const value = parseHours(plannedHours, true);
      await put(`${unitPath}/workload`, { plannedHours: value });
      setPlannedHours(value == null ? "" : String(value));
      setUnits((items) => items.map((item) =>
        item.id === unitId ? { ...item, plannedHours: value } : item));
      setSuccess("Carga horária atualizada.");
      setRevision((current) => current + 1);
    } catch (cause) {
      setError(catalogErrorMessage(cause));
    } finally {
      submitting.current = false;
      setBusy("");
    }
  };

  const restoreEntry = async (id: number) => {
    if (!canManage || level === "capability" || submitting.current) return;
    submitting.current = true;
    setBusy(`restore-${id}`); setArchiveError(""); setArchiveSuccess("");
    try {
      const path = level === "course" ? catalogPath() : level === "module" ? catalogPath(courseId!) : catalogPath(courseId!, moduleId!);
      await post(`${path}/${id}/restore`, {});
      if (level === "course") setCourses(items => items.map(item => item.id === id ? { ...item, isDeleted: false } : item));
      else if (level === "module") setModules(items => items.map(item => item.id === id ? { ...item, isDeleted: false } : item));
      else setUnits(items => items.map(item => item.id === id ? { ...item, isDeleted: false } : item));
      setArchiveSuccess(level === "course" ? "Curso restaurado." : level === "module" ? "Módulo restaurado." : "UC restaurada.");
      archiveSearchInput.current?.focus();
    } catch (cause) { setArchiveError(catalogErrorMessage(cause)); }
    finally { submitting.current = false; setBusy(""); }
  };

  const deleteArchivedEntry = async (item: { id: number; name: string }) => {
    if (!admin || level === "capability" || submitting.current) return;
    submitting.current = true;
    setArchiveError(""); setArchiveSuccess("");
    try {
      if (!await confirm({ title: `Excluir ${removalName}?`,
        message: `Excluir “${item.name}” definitivamente? Itens com vínculos permanecem arquivados.`,
        confirmLabel: "Excluir", danger: true })) return;
      setBusy(`delete-archived-${item.id}`);
      const path = level === "course" ? catalogPath() : level === "module" ? catalogPath(courseId!) : catalogPath(courseId!, moduleId!);
      await remove(`${path}/${item.id}/archived`);

      if (level === "course") setCourses(items => items.filter(entry => entry.id !== item.id));
      else if (level === "module") setModules(items => items.filter(entry => entry.id !== item.id));
      else setUnits(items => items.filter(entry => entry.id !== item.id));
      setArchiveSuccess("Item excluído.");
      archiveSearchInput.current?.focus();
    } catch (cause) { setArchiveError(catalogErrorMessage(cause)); }
    finally { submitting.current = false; setBusy(""); }
  };

  const listedCourses = courses.filter(item => !item.isDeleted);
  const listedModules = modules.filter(item => archivedContext || !item.isDeleted);
  const listedUnits = units.filter(item => archivedContext || !item.isDeleted);
  const archivedItems = level === "course" ? courses.filter(item => item.isDeleted).map(item => ({ id: item.id, name: item.name, detail: item.code })) :
    level === "module" ? modules.filter(item => item.isDeleted).map(item => ({ id: item.id, name: item.name, detail: `Módulo ${item.order}` })) :
    units.filter(item => item.isDeleted).map(item => ({ id: item.id, name: item.name, detail: item.code }));
  const archiveQuery = archiveSearch.trim().toLocaleLowerCase("pt-BR");
  const matchingArchives = archivedItems.filter(item => `${item.name} ${item.detail}`.toLocaleLowerCase("pt-BR").includes(archiveQuery));
  const archivesTitle = level === "course" ? "Cursos arquivados" : level === "module" ? "Módulos arquivados" : "UCs arquivadas";
  const count = level === "course" ? listedCourses.length : level === "module" ? listedModules.length :
    level === "unit" ? listedUnits.length : capabilities.length;
  const query = search.trim().toLocaleLowerCase("pt-BR");
  const visibleCourses = listedCourses.filter((item) => `${item.code} ${item.name}`.toLocaleLowerCase("pt-BR").includes(query));
  const visibleModules = listedModules.filter((item) => item.name.toLocaleLowerCase("pt-BR").includes(query));
  const visibleUnits = listedUnits.filter((item) => `${item.code} ${item.name}`.toLocaleLowerCase("pt-BR").includes(query));
  const visibleCapabilities = capabilities.filter((item) => `${item.description} ${item.contents}`.toLocaleLowerCase("pt-BR").includes(query));
  const visibleCount = level === "course" ? visibleCourses.length : level === "module" ? visibleModules.length :
    level === "unit" ? visibleUnits.length : visibleCapabilities.length;
  const title = level === "course" ? "Cursos" : level === "module" ? "Módulos" : level === "unit" ? "Unidades curriculares" : "Capacidades";
  const context = [course?.name, module?.name, unit?.name].filter(Boolean).join(" / ");
  const emptyText = level === "course" ? "Nenhum curso cadastrado." : level === "module" ? "Este curso ainda não tem módulos." :
    level === "unit" ? "Este módulo ainda não tem unidades curriculares." : "Esta UC ainda não tem capacidades.";
  const entryForm = (
        <form onSubmit={(event) => void saveEntry(event)} className="space-y-4">
          {context && <p className="muted break-words">{context}</p>}
          <fieldset disabled={busy !== ""} className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            {(level === "course" || level === "unit") && <Field label="Código">
              <input className="field" required maxLength={30} value={form.code}
                onChange={(event) => setForm({ ...form, code: event.target.value })} />
            </Field>}
            {level !== "capability" && <Field label="Nome">
              <input className="field" required maxLength={level === "module" ? 120 : 160}
                value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
            </Field>}
            {level === "unit" && editId === null && <Field label="Carga horária prevista (h, opcional)" className="md:col-span-2">
              <input ref={hoursInput} className="field" inputMode="decimal" placeholder="Ex.: 80" value={form.plannedHours}
                aria-invalid={!!hoursError} aria-describedby={hoursError ? "catalog-unit-hours-help catalog-unit-hours-error" : "catalog-unit-hours-help"}
                onChange={event => { setForm({ ...form, plannedHours: event.target.value }); setHoursError(""); }} />
              <span id="catalog-unit-hours-help" className="mt-2 block text-sm text-muted-ink">Deixe em branco se a carga horária ainda não estiver definida.</span>
              {hoursError && <span id="catalog-unit-hours-error" role="alert" className="mt-2 block text-sm text-[var(--color-remove-ink)]">{hoursError}</span>}
            </Field>}
            {level === "course" && <Field label="Situação">
              <select className="field" value={form.active ? "active" : "inactive"}
                onChange={(event) => setForm({ ...form, active: event.target.value === "active" })}>
                <option value="active">Ativo</option><option value="inactive">Inativo</option>
              </select>
            </Field>}
            {level === "capability" && <>
              <Field label="Descrição">
                <input className="field" required maxLength={300} value={form.description}
                  onChange={(event) => setForm({ ...form, description: event.target.value })} />
              </Field>
              <Field label="Carga horária necessária">
                <input ref={hoursInput} className="field" required inputMode="decimal" placeholder="Ex.: 12" aria-invalid={!!hoursError} aria-describedby={hoursError ? "catalog-capability-hours-error" : undefined}
                  value={form.requiredHours}
                  onChange={(event) => { setForm({ ...form, requiredHours: event.target.value }); setHoursError(""); }} />
                {hoursError && <span id="catalog-capability-hours-error" role="alert" className="block mt-2 text-sm text-[var(--color-remove-ink)]">{hoursError}</span>}
              </Field>
              <Field label="Conteúdos relacionados (opcional)" className="md:col-span-2">
                <textarea className="field min-h-28" maxLength={4000} value={form.contents}
                  onChange={(event) => setForm({ ...form, contents: event.target.value })} />
              </Field>
            </>}
          </div>
          <div className="flex flex-wrap gap-2 justify-end">
            {editId !== null && <button type="button" disabled={busy !== ""}
              className="btn-secondary mr-auto min-h-11 border-[var(--color-remove-line)] text-[var(--color-remove-ink)] hover:bg-[var(--color-remove-soft)] hover:border-[var(--color-remove-line)] focus-visible:outline-[var(--color-remove-ink)]"
              onClick={() => void deleteEntry()}>{level === "capability" ? <Trash2 size={18} aria-hidden="true" /> : <Archive size={18} aria-hidden="true" />}{removalLabel} {removalName}</button>}
            <button type="button" className="btn-secondary" onClick={() => void requestCloseForm()} disabled={busy !== ""}>Cancelar</button>
            <SubmitButton busy={busy !== ""}>Salvar {levelNames[level]}</SubmitButton>
          </div>
          </fieldset>
        </form>
  );
  return (
    <>
      <div ref={headingRef} tabIndex={-1}>
      <Title title={title} subtitle={level === "course" ? "Catálogo Pedagógico" : undefined}
        action={canManage ? <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <button className="btn-primary" onClick={() => beginForm()} disabled={busy !== "" || loading || !!loadError}>
          <Plus aria-hidden="true" size={16} /> {level === "unit" || level === "capability" ? "Nova" : "Novo"} {levelNames[level]}
        </button>
        {level !== "capability" && <button type="button" className="btn-secondary min-h-11"
          aria-haspopup="dialog" disabled={loading || busy !== "" || !!loadError}
          onClick={() => { setArchiveSearch(""); setArchiveError(""); setArchiveSuccess(""); setArchivesOpen(true); }}>
          <Archive size={18} aria-hidden="true" />{level === "unit" ? "Ver arquivadas" : "Ver arquivados"}
        </button>}
        </div> : undefined} />
      </div>

      {courseId !== null && <nav aria-label="Caminho no catálogo" className="card flex flex-wrap items-center gap-2 p-3 text-sm mb-5">
        <button type="button" className="catalog-link" onClick={goCourses} disabled={busy !== ""}>Cursos</button>
        <ChevronRight aria-hidden="true" size={15} className="text-muted-ink" />
        {courseId !== null && <>
          <button type="button" className="catalog-link" aria-current={level === "module" ? "page" : undefined} onClick={() => goModules(courseId)}
            disabled={busy !== ""}>{course?.name || "Curso"}</button></>}
        {moduleId !== null && <><ChevronRight size={15} className="text-slate-400" />
          <button type="button" className="catalog-link" aria-current={level === "unit" ? "page" : undefined} onClick={() => goUnits(moduleId)}
            disabled={busy !== ""}>{module?.name || "Módulo"}</button></>}
        {unitId !== null && <><ChevronRight size={15} className="text-slate-400" />
          <span aria-current="page" className="font-semibold text-ink">{unit?.name || "Unidade curricular"}</span></>}
      </nav>}

      {level !== "course" && <button className="btn-quiet mb-4" disabled={busy !== ""}
        onClick={() => level === "module" ? goCourses() :
          level === "unit" ? goModules(courseId!) : goUnits(moduleId!)}>
        <ArrowLeft aria-hidden="true" size={16} /> {level === "module" ? "Voltar aos cursos" : level === "unit" ? "Voltar aos módulos" : "Voltar às UCs"}
      </button>}
      {error && !formOpen && <div className="mb-4"><Notice message={error} onClose={() => setError("")} /></div>}
      {success && <div className="mb-4"><Notice type="success" message={success}
        onClose={() => setSuccess("")} /></div>}
      {loadError && <div className="mb-4"><Notice message={loadError} /></div>}
      {archivedContext && !loading && <div className="mb-4"><Notice type="info"
        message="Você está consultando uma estrutura arquivada. Os dados e itens relacionados estão preservados, somente para consulta." /></div>}

      {formOpen && admin && <Modal title={`${editId === null ? "Cadastrar" : "Editar"} ${levelNames[level]}`} onClose={() => void requestCloseForm()}>
        {error && <div className="mb-4"><Notice message={error} onClose={() => setError("")} /></div>}
        {entryForm}
      </Modal>}

      {archivesOpen && admin && level !== "capability" && <Modal title={archivesTitle}
        onClose={() => { if (!submitting.current) setArchivesOpen(false); }}
        footer={<button type="button" className="btn-secondary" disabled={busy !== ""} onClick={() => setArchivesOpen(false)}>Fechar</button>}>
        {context && <p className="muted break-words mb-4">{context}</p>}
        {archiveError && <div className="mb-4"><Notice message={archiveError} /></div>}
        {archiveSuccess && <div className="mb-4"><Notice type="success" message={archiveSuccess} /></div>}
        <Field label="Buscar nos arquivados">
          <input ref={archiveSearchInput} type="search" className="field" value={archiveSearch} placeholder={level === "module" ? "Nome do módulo" : "Nome ou código"}
            onChange={event => setArchiveSearch(event.target.value)} />
        </Field>
        {archivedItems.length === 0 ? <Empty title={level === "unit" ? "Nenhuma UC arquivada." : level === "module" ? "Nenhum módulo arquivado." : "Nenhum curso arquivado."}
          text="Os itens arquivados aparecerão aqui para consulta." /> : <>
          <p className="muted mt-3 mb-4">Selecione um item para consultar sua estrutura ou restaure para voltar à lista atual.</p>
          {matchingArchives.length === 0 ? <Empty title="Nenhum resultado para a busca" text="Tente outro termo." /> :
            <ul className="divide-y divide-line">
              {matchingArchives.map(item => <li key={item.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center">
                <button type="button" disabled={busy !== ""} className="btn-quiet min-w-0 flex-1 min-h-11 py-3 text-left justify-between gap-3"
                  onClick={() => level === "course" ? goModules(item.id) : level === "module" ? goUnits(item.id) : goCapabilities(item.id)}>
                  <span className="min-w-0 flex-1"><span className="block font-semibold text-ink break-words">{item.name}</span>
                    <span className="block text-sm text-muted-ink break-words">{item.detail}</span></span>
                  <ChevronRight size={18} aria-hidden="true" className="shrink-0" />
                </button>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn-secondary" disabled={busy !== ""}
                    aria-label={`Restaurar ${item.name}`} onClick={() => void restoreEntry(item.id)}>
                    <RotateCcw size={18} aria-hidden="true" />{busy === `restore-${item.id}` ? "Restaurando…" : "Restaurar"}
                  </button>
                  <button type="button" className="btn-danger" disabled={busy !== ""} aria-haspopup="dialog"
                    aria-label={`Excluir ${item.name}`} onClick={() => void deleteArchivedEntry(item)}>
                    <Trash2 size={18} aria-hidden="true" />{busy === `delete-archived-${item.id}` ? "Excluindo…" : "Excluir"}
                  </button>
                </div>
              </li>)}
            </ul>}
        </>}
      </Modal>}

      {level === "capability" && <Card className="p-5 mb-5">
        <div className="flex flex-wrap items-start justify-between gap-4 mb-3">
          <h2 className="section-title">Carga horária da UC</h2>
          <button type="button" className="btn-secondary" onClick={() => setShowUnitResources(true)}>Recursos da UC</button>
        </div>
        {summaryError && <Notice message={summaryError} />}
        {summaryLoading && <Busy />}
        {!summaryLoading && summary && <div aria-label="Resumo da carga horária"
          className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <p className="text-ink"><strong>{formatHours(summary.capabilityHours)} h</strong> em capacidades{summary.plannedHours !== null && <> de <strong>{formatHours(summary.plannedHours)} h</strong> previstas</>}</p>
          <Badge status={summary.status === "Balanced" ? "Aprovada" : "Pendente"} label={workloadText(summary)} />
        </div>}
        {canManage && <form onSubmit={(event) => void saveWorkload(event)} className="flex flex-wrap items-end gap-3 border-t border-line pt-4 mt-4">
          <Field label="Carga horária prevista (h)" className="w-full sm:w-64">
            <input ref={workloadInput} className="field" inputMode="decimal" placeholder="Ex.: 40" aria-invalid={!!workloadError} aria-describedby={workloadError ? "catalog-workload-error catalog-hours-help" : "catalog-hours-help"}
              disabled={busy !== ""} value={plannedHours} onChange={(event) => { setPlannedHours(event.target.value); setWorkloadError(""); }} />
            {workloadError && <span id="catalog-workload-error" role="alert" className="block mt-2 text-sm text-[var(--color-remove-ink)]">{workloadError}</span>}
          </Field>
          <SubmitButton busy={busy !== ""}>Salvar CH</SubmitButton>
          <p id="catalog-hours-help" className="muted w-full">Deixe em branco se ainda não definida.</p>
        </form>}
      </Card>}
      <Card className="overflow-hidden">
        <div className="px-5 py-4 border-b border-line flex flex-wrap items-center gap-3">
          <h2 className="section-title">{level === "course" ? "Cursos" : level === "module" ? "Módulos" :
            level === "unit" ? "Unidades curriculares" : "Capacidades"}</h2>
          {!loading && !loadError && count > 0 && <div className="w-full sm:ml-auto sm:w-80"><Field label={`Buscar ${levelNames[level]}`}>
            <input type="search" className="field" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={level === "course" || level === "unit" ? "Nome ou código" : level === "module" ? "Nome do módulo" : "Descrição ou conteúdo"} />
          </Field></div>}
        </div>
        {loading ? <Busy /> : loadError ? <div className="p-5">
          <button className="btn-secondary" onClick={() => setRevision((value) => value + 1)}>Tentar novamente</button>
        </div> : count === 0 ? <Empty title={emptyText} text={archivedContext ? "Não há itens relacionados para consultar." : admin ? "Use o botão de cadastro para começar." : "Os cadastros são realizados pela administração."} /> : visibleCount === 0 ?
          <div><Empty title="Nenhum resultado para a busca" text="Tente outro termo." /><div className="px-5 pb-5 text-center"><button type="button" className="btn-secondary" onClick={() => setSearch("")}>Limpar busca</button></div></div> : <div>
          {level === "course" && visibleCourses.map((item) => <div key={item.id}
            className="p-4 md:px-5 border-b border-line last:border-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0 flex-1"><button type="button" className="catalog-link text-left break-words" onClick={() => goModules(item.id)}>{item.name}</button>
              <div className="flex items-center gap-2 mt-1 text-xs text-muted-ink">
                <span>{item.code}</span>{item.isDeleted ? <span className="pill bg-canvas border border-line text-muted-ink">Arquivado</span> : <Badge status={item.active ? "Ativa" : "Inativa"} />}
              </div></div>
            <div className="flex flex-wrap gap-2">
              {canManage && !item.isDeleted && <button className="btn-secondary" onClick={() => beginForm(item.id,
                { code: item.code, name: item.name, active: item.active })}>Editar</button>}
              <button className="btn-quiet" onClick={() => goModules(item.id)}>Ver módulos <ChevronRight aria-hidden="true" size={16} /></button>
            </div>
          </div>)}
          {level === "module" && visibleModules.map((item) => <div key={item.id}
            className="p-4 md:px-5 border-b border-line last:border-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0 flex-1"><button type="button" className="catalog-link text-left break-words" onClick={() => goUnits(item.id)}>{item.name}</button>
              <p className="text-xs text-muted-ink mt-1">Módulo {item.order}</p>
              {item.isDeleted && <span className="pill bg-canvas border border-line text-muted-ink mt-1">Arquivado</span>}</div>
            <div className="flex flex-wrap gap-2">
              {canManage && !item.isDeleted && <button className="btn-secondary" onClick={() => beginForm(item.id,
                { name: item.name })}>Editar</button>}
              <button className="btn-quiet" onClick={() => goUnits(item.id)}>Ver UCs <ChevronRight aria-hidden="true" size={16} /></button>
            </div>
          </div>)}
          {level === "unit" && visibleUnits.map((item) => <div key={item.id}
            className="p-4 md:px-5 border-b border-line last:border-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0 flex-1"><button type="button" className="catalog-link text-left break-words" onClick={() => goCapabilities(item.id)}>{item.name}</button>
              <p className="text-xs text-muted-ink mt-1">{item.code} · CH prevista: {item.plannedHours === null
                ? "indefinida" : `${formatHours(item.plannedHours)} h`}</p>
              {item.isDeleted && <span className="pill bg-canvas border border-line text-muted-ink mt-1">Arquivada</span>}</div>
            <div className="flex flex-wrap gap-2">
              {canManage && !item.isDeleted && <button className="btn-secondary" onClick={() => beginForm(item.id,
                { code: item.code, name: item.name })}>Editar</button>}
              <button className="btn-quiet" onClick={() => goCapabilities(item.id)}>Ver capacidades <ChevronRight aria-hidden="true" size={16} /></button>
            </div>
          </div>)}
          {level === "capability" && visibleCapabilities.map((item) => <div key={item.id}
            className="p-4 md:px-5 border-b border-line last:border-0 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="min-w-0 flex-1 break-words"><p className="font-semibold text-ink">{item.description}</p>
              {item.contents && (item.contents.length > 240 ? <details className="mt-2 text-sm text-muted-ink"><summary className="cursor-pointer py-2">Conteúdos relacionados</summary><p className="whitespace-pre-wrap">{item.contents}</p></details> : <p className="text-sm text-muted-ink whitespace-pre-wrap mt-1">{item.contents}</p>)}
              <p className="text-sm font-medium text-ink mt-2">{formatHours(item.requiredHours)} h <span className="text-xs font-normal text-muted-ink">· Capacidade {item.order}</span></p></div>
            <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary" onClick={() => setRequirementsCapability(item)}>Requisitos da capacidade</button>
            {canManage && <button className="btn-secondary" onClick={() => beginForm(item.id, {
              description: item.description, contents: item.contents,
              requiredHours: String(item.requiredHours),
            })}>Editar</button>}
            </div>
          </div>)}
        </div>}
      </Card>
      {requirementsCapability && unitPath && <CapabilityRequirements key={`${unitPath}|${requirementsCapability.id}`} path={`${unitPath}/capabilities/${requirementsCapability.id}`} admin={canManage}
        context={requirementsCapability.description} onClose={() => setRequirementsCapability(null)} />}
      {showUnitResources && unitPath && <UnitResourceRequirements key={unitPath} path={unitPath} admin={canManage}
        context={unit?.name} onClose={() => setShowUnitResources(false)} />}
    </>
  );
}
