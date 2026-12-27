import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, History as HistoryIcon, ListChecks, Undo2, X } from "lucide-react";
import { post, put, read, remove } from "../lib/api";
import { useData } from "../lib/data";
import { dateBR, localDate, resultMessage } from "../lib/utils";
import { dateLabel, formatNumber, useSemesterAgenda, type PlanningTarget } from "../components/planning/data";
import { ReservationsTab } from "../components/planning/ReservationsTab";
import { usePlanningFilters } from "../components/planning/usePlanningFilters";
import { PlanningMessages } from "../components/planning/PlanningMessages";
import { PublicationBlocks, type PublicationBlock } from "../components/planning/PublicationBlocks";
import { PlanningRoomDetails, type PlanningRoom, type PlanningRoomInventory } from "../components/planning/PlanningRoomPicker";
import { PlanningComposer, ProposalRejectionReason, type PersonalPlanningDraft, type PlanningCloseGuard, type PlanningEdit } from "../components/planning/PlanningComposer";
import { Badge, Field, Modal, SearchableSelect, Title, useConfirmation } from "../components/UI";
import type { Semester, User } from "../types";
import "../components/planning/origin.css";
import "../components/planning/planning.css";

export type Proposal = Pick<PlanningEdit, "students" | "needsStudentComputers" | "studentsPerComputer" | "minTier" | "minRamGb" | "softwareIds" | "requirementOverrides"> & {
  id: number; assignmentId: number; teacherId: string; classGroupId: number;
  curricularUnitId: number | null; curricularCapabilityId: number | null;
  roomId: number | null; roomName: string; shiftId: number; shiftName: string;
  startDate: string; endDate: string; status: string; rejectionReason: string | null;
  capabilityName?: string | null; workloadHours?: number | null; weekdaysMask?: number | null;
  localCapabilityDescription?: string | null; catalogRequestStatus?: string; registeredCapabilityId?: number | null;
  catalogReviewOnly?: boolean;
  isEad?: boolean; flexibleEad?: boolean;
  selectedDates?: string[] | null;
  useResourceOverrides?: boolean; resources?: { resourceCatalogItemId: number; name: string; quantity: number }[];
};
type Plan = { id: number; semesterId: number; published: boolean; revision: number; drafts?: PersonalPlanningDraft[];
  publishedAtUtc: string | null; proposals: Proposal[] };
type Check = { proposalId: number; startsAt: string; endsAt: string;
  existingOccupationId: number | null; blocks: string[]; warnings: string[]; isOnline?: boolean };
type PublicationWorkload = { classGroupId: number; className: string; curricularUnitId: number;
  unitName: string; publishedHours: number; expectedHours: number };
type PublicationTechnicalWarning = { proposalId: number; reasons: string[] };
type Preview = { allowed: boolean; revision: number; proposalCount: number; approved: number;
  toCreate: number; existing: number; blocks: string[]; warnings: string[]; checks: Check[]; signature: string;
  onlineMeetings?: number; technicalReasons?: string[]; workloadWarnings?: PublicationWorkload[];
  technicalWarnings?: PublicationTechnicalWarning[]; blockDetails?: PublicationBlock[] };
type History = { id: number; action: string; actorId: string; createdAtUtc: string;
  actorName: string; reason: string | null; entityType: string; entityId: string; afterJson: string | null };
const statusLabel: Record<string, string> = {
  Rascunho: "Rascunho", Enviada: "Em revisão", Aprovada: "Aprovada · aguardando publicação",
  Rejeitada: "Rejeitada", Publicada: "Publicada",
  Retirada: "Proposta retirada",
};
const proposalGroupKey = (item: Proposal) => `${item.classGroupId}:${item.curricularUnitId}:${item.teacherId}`;
const capabilityTitle = (item?: Proposal) => item?.localCapabilityDescription || item?.capabilityName || "Capacidade não informada";

function technicalMessages(reasons: string[]) {
  const messages: string[] = [];
  const software: string[] = [];
  for (const reason of reasons) {
    const computers = /^PCs operacionais: (.+?) · Compatíveis: (.+?) · Necessários: (\d+)\.?$/.exec(reason);
    const missing = /^(.+): sem instalação no ambiente\.?$/.exec(reason);
    if (computers) {
      const [, operational, compatible, required] = computers;
      messages.push(`Computadores — Operacionais: ${operational}. ${compatible} compatíveis de ${required} necessários.`);
    } else if (missing) software.push(missing[1]);
    else messages.push(reason);
  }
  if (software.length) messages.push(`Softwares — ${software.join(", ")} sem instalação no ambiente.`);
  return messages;
}

function publicationWarnings(preview: Preview, proposals: Proposal[]) {
  if (preview.technicalWarnings) return preview.technicalWarnings;
  // Prévia de versões anteriores da API.
  const grouped = new Map<number, string[]>();
  for (const reason of preview.technicalReasons ?? []) {
    const match = /^Proposta (\d+) — /.exec(reason);
    const id = Number(match?.[1] ?? 0);
    const room = proposals.find(item => item.id === id)?.roomName;
    const prefix = match && room ? `${match[0]}${room}: ` : match?.[0] ?? "";
    const messages = grouped.get(id) ?? [];
    messages.push(reason.startsWith(prefix) ? reason.slice(prefix.length) : reason);
    grouped.set(id, messages);
  }
  return [...grouped].map(([proposalId, reasons]) => ({ proposalId, reasons }));
}
const proposalDisclosureClass = "flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded py-3 text-sm font-semibold text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500";

type ProposalRoom = { room: PlanningRoom; inventory: PlanningRoomInventory; dates: string[] };

function ProposalRoomButton({ item, planId, context }: { item: Proposal; planId: number; context: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [details, setDetails] = useState<ProposalRoom | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    let active = true;
    read<ProposalRoom>(`/semester-plans/${planId}/proposals/${item.id}/room-details`)
      .then(value => { if (active) setDetails(value); })
      .catch(cause => { if (active) setError(resultMessage(cause)); });
    return () => { active = false; };
  }, [open, planId, item.id]);
  function close() {
    setOpen(false);
    setDetails(null);
    setError("");
  }
  return <>
    <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}
      className="flex min-h-11 max-w-full items-start break-words p-0 text-left text-[var(--color-action)] underline-offset-4 hover:underline focus-visible:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
      {item.roomName}
    </button>
    {open && (details
      ? <PlanningRoomDetails {...details} context={context} onClose={close} />
      : <Modal title={item.roomName} onClose={close} initialFocus="dialog">
          {error ? <p role="alert">{error}</p> : <p role="status">Consultando a sala…</p>}
        </Modal>)}
  </>;
}

function ProposalDetailsSummary({ item, context, reviewPlanId }: { item: Proposal; reviewPlanId?: number; context?: { unitName: string; className: string; rejectionReason: string | null } }) {
  const { data } = useData();
  const shift = data.shifts.find(shift => shift.id === item.shiftId);
  const teacher = data.teachers.find(teacher => teacher.id === item.teacherId);
  const dates = item.selectedDates ?? [];
  const software = (item.softwareIds ?? []).map(id => data.software.find(program => program.id === id)?.name ?? `Software #${id}`);
  const hasComputers = item.needsStudentComputers || software.length > 0;
  const resources = [
    ...(item.resources ?? []).map(resource => `${resource.quantity} × ${resource.name}`),
    hasComputers && `${item.studentsPerComputer ?? 1} aluno(s) por computador`,
    hasComputers && `Potência mínima ${item.minTier === "Alto" ? "alta" : item.minTier === "Intermediario" ? "intermediária" : "básica"}`,
    !!item.minRamGb && `${item.minRamGb} GB de RAM mínima`,
  ].filter(Boolean);
  const period = dateBR(item.startDate) + (item.startDate !== item.endDate ? ` a ${dateBR(item.endDate)}` : "");
  const roomName = item.isEad ? "EAD sem sala" : item.roomName || "Sala não informada";
  const canInspect = reviewPlanId != null && item.roomId != null && !item.isEad && (item.status === "Enviada" || item.status === "Aprovada");
  const facts: [string, ReactNode][] = [];
  if (context) facts.push(["Turma", context.className], ["Instrutor", teacher?.displayName ?? "Não informado"]);
  if (item.students != null) facts.push(["Alunos", String(item.students)]);
  facts.push(
    ["Sala", canInspect ? <ProposalRoomButton item={item} planId={reviewPlanId} context={<>
      <p className="break-words font-semibold text-ink">
        {context?.className ?? data.classes.find(group => group.id === item.classGroupId)?.name}{item.students != null && ` · ${item.students} alunos`}
      </p>
      <p className="break-words text-muted-ink">{context?.unitName ?? data.assignments.find(a => a.id === item.assignmentId)?.disciplineName} · {capabilityTitle(item)}</p>
      <p className="text-muted-ink">{period}{shift && ` · ${shift.startsAt.slice(0, 5)}–${shift.endsAt.slice(0, 5)}`}</p>
    </>} /> : roomName],
    ["Turno", item.flexibleEad ? "Sem horário fixo" : shift ? `${item.shiftName} · ${shift.startsAt.slice(0, 5)}–${shift.endsAt.slice(0, 5)}` : item.shiftName],
  );
  if (!item.flexibleEad) facts.push(["Período", period]);
  if (!item.flexibleEad && !dates.length && item.weekdaysMask != null)
    facts.push(["Dias", ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].filter((_, day) => item.weekdaysMask! & (1 << day)).join(", ")]);
  const workloadSummary = [
    item.workloadHours != null && `${formatNumber(item.workloadHours)} h`,
    !item.flexibleEad && dates.length > 0 && `${dates.length} ${dates.length === 1 ? "encontro" : "encontros"}`,
  ].filter(Boolean).join(" · ");
  return <>
    {(context || workloadSummary) && <div className="space-y-2">
      {context && <>
        <Badge status={item.status} label={statusLabel[item.status] ?? item.status} />
        <ProposalRejectionReason reason={context.rejectionReason} />
        <p className="break-words font-semibold text-ink">{context.unitName}</p>
      </>}
      {workloadSummary && <p className="text-sm font-medium tabular-nums text-ink">{workloadSummary}</p>}
    </div>}
    <dl className="grid gap-4 rounded-panel border border-line bg-canvas p-4 text-sm sm:grid-cols-2">
      {facts.map(([label, value]) => <div key={label} className="min-w-0">
        <dt className="text-muted-ink">{label}</dt><dd className="break-words font-medium text-ink">{value}</dd>
      </div>)}
    </dl>
    {!item.flexibleEad && dates.length > 0 && <details className="group border-t border-line">
      <summary className={proposalDisclosureClass}>Ver todas as datas ({dates.length}) <ChevronDown size={16} aria-hidden="true" className="shrink-0 group-open:rotate-180" /></summary>
      <ul className="flex flex-wrap gap-2 text-sm">
        {dates.map(date => <li className="planning-date-chip" key={date}>{dateLabel(date)}</li>)}
      </ul>
    </details>}
    {(resources.length > 0 || software.length > 0) && <details className="group border-t border-line">
      <summary className={proposalDisclosureClass}>Recursos e softwares <ChevronDown size={16} aria-hidden="true" className="shrink-0 group-open:rotate-180" /></summary>
      <ul className="space-y-2 break-words text-sm text-ink">
        {resources.map((resource, index) => <li key={index}>{resource}</li>)}
        {software.length > 0 && <li><span className="font-medium">Softwares</span> · {software.join(", ")}</li>}
      </ul>
    </details>}
  </>;
}

type ProposalFocus = { id: number; semesterId?: number | null };
type PageProps = { user: User; reloadAgenda: () => Promise<void>; onOpen?: (target: PlanningTarget, bookingId?: number) => void;
  focusProposal?: ProposalFocus; onFocusHandled?: () => void; closeGuard?: PlanningCloseGuard;
  focusReview?: { semesterId: number; teacherId: string }; onReviewHandled?: () => void };

export function SemesterPlanning({ user, reloadAgenda, onOpen, focusProposal, onFocusHandled, closeGuard, focusReview, onReviewHandled }: PageProps) {
  const { data } = useData();
  const localGuard = useRef<(() => Promise<boolean>) | null>(null);
  const guard = closeGuard ?? localGuard;
  const [semesterChoice, setSemesterId] = useState(focusReview ? String(focusReview.semesterId) : focusProposal?.semesterId != null ? String(focusProposal.semesterId) : "");
  useEffect(() => {
    if (focusProposal?.semesterId != null) setSemesterId(String(focusProposal.semesterId));
  }, [focusProposal]);
  useEffect(() => { if (focusReview) setSemesterId(String(focusReview.semesterId)); }, [focusReview]);
  const admin = user.roles.includes("Admin");
  const assignedSemesters = new Set(data.assignments.filter(item => item.teacherId === user.id &&
    item.endedAtUtc == null && item.curricularUnitId != null).map(item => item.semesterId));
  const semesters = admin ? data.semesters : data.semesters.filter(item => assignedSemesters.has(item.id));
  const today = localDate(new Date());
  const current = semesters.find(item => item.startDate <= today && today <= item.endDate);
  const nextForAdmin = admin ? semesters.filter(item => item.startDate > today).at(-1) : undefined;
  const semester = semesters.find(item => String(item.id) === semesterChoice) ?? current ?? nextForAdmin ?? semesters[0];
  const semesterId = String(semester?.id ?? "");
  const semesterSelector = <label><span>Semestre</span><select aria-label="Selecionar semestre do planejamento" value={semesterId} onChange={async (event) => { const next = event.target.value; if (!guard.current || await guard.current()) setSemesterId(next); }}>
    <option value="" disabled>Selecione</option>{semesters.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
  </select></label>;
  return <>
    <Title title="Planejamento Semestral" />
    <div className="sgp"><div className="courses-page planning-page">
      {!semester && <><div className="planning-context">{semesterSelector}</div><p className="planning-empty">{admin ? "Cadastre um semestre para iniciar o planejamento." : "Nenhuma turma atribuída para planejar."}</p></>}
      {semester && <SemesterPlan key={semesterId} semester={semester} user={user} reloadAgenda={reloadAgenda} onOpen={onOpen} semesterSelector={semesterSelector} closeGuard={guard}
        focusProposal={focusProposal?.semesterId === semester.id ? focusProposal : undefined} onFocusHandled={onFocusHandled}
        focusReview={focusReview?.semesterId === semester.id ? focusReview : undefined} onReviewHandled={onReviewHandled} />}
    </div></div>
  </>;
}

// Each selection owns its form, filters and pending requests, including A → B → A.
function SemesterPlan({ semester, user, reloadAgenda, onOpen, semesterSelector, focusProposal, onFocusHandled, closeGuard, focusReview, onReviewHandled }: PageProps & {
  semester: Semester; semesterSelector: ReactNode;
}) {
  const semesterId = String(semester.id);
  const { data, reload, refreshRevision } = useData();
  const admin = user.roles.includes("Admin");
  const ask = useConfirmation();
  const request = useRef(0);
  const mounted = useRef(false);
  const operationPending = useRef(false);
  const lastRefresh = useRef(refreshRevision);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [assignmentId, setAssignmentId] = useState("");
  const [roomId, setRoomId] = useState("");
  const [shiftId, setShiftId] = useState("");
  const [capabilityId, setCapabilityId] = useState("");
  const [capabilities, setCapabilities] = useState<{ id: number; description: string }[]>([]);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [structuredEdit, setStructuredEdit] = useState<PlanningEdit | null>(null);
  const [personalDraft, setPersonalDraft] = useState<PersonalPlanningDraft | null>(null);
  const [recentDraftId, setRecentDraftId] = useState<number | null>(null);
  const [composerVisible, setComposerVisible] = useState(false);
  const planningList = useRef<HTMLDetailsElement>(null);
  const [composerVersion, setComposerVersion] = useState(0);
  const [detailId, setDetailId] = useState<number | null>(null);
  const [loadedFocus, setLoadedFocus] = useState<ProposalFocus | null>(null);
  const handledFocus = useRef<ProposalFocus | null>(null);
  const focusCatalog = useRef(false);
  const catalogButton = useRef<HTMLButtonElement>(null);
  const detailGroup = useRef<HTMLDetailsElement>(null);
  const [detailError, setDetailError] = useState("");
  const [returning, setReturning] = useState<{ proposalId: number; name: string; reason: string } | null>(null);
  const [returnError, setReturnError] = useState("");
  const [withdrawal, setWithdrawal] = useState<{ proposalId: number; reason: string } | null>(null);
  const [withdrawalError, setWithdrawalError] = useState("");
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [reviewGroup, setReviewGroup] = useState<string | null>(null);
  const [reviewError, setReviewError] = useState("");
  const reviewCancel = useRef<HTMLButtonElement>(null);
  const openComposer = useRef(false);
  useEffect(() => {
    if (plan && openComposer.current) {
      setComposerVisible(true);
      if (planningList.current) planningList.current.open = false;
      openComposer.current = false;
    }
  });
  useEffect(() => {
    if (structuredEdit) {
      setComposerVisible(true);
      if (planningList.current) planningList.current.open = false;
    }
  }, [structuredEdit]);
  const [teacherFilter, setTeacherFilter] = useState("");
  const [classFilter, setClassFilter] = useState("");
  const [roomFilter, setRoomFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  useEffect(() => {
    if (!focusReview) return;
    setComposerVisible(false); setStructuredEdit(null); setPersonalDraft(null);
    if (planningList.current) planningList.current.open = true;
    setTeacherFilter(focusReview.teacherId); setStatusFilter("Enviada"); setClassFilter(""); setRoomFilter("");
    onReviewHandled?.();
  }, [focusReview]);
  useEffect(() => {
    setSelectedIds([]); setReviewGroup(null); setReviewError("");
  }, [teacherFilter, classFilter, roomFilter, statusFilter]);
  const [reason, setReason] = useState<Record<number, string>>({});
  const [preview, setPreview] = useState<Preview | null>(null);
  const [publicationIds, setPublicationIds] = useState<number[] | null>(null);
  const [warningDetail, setWarningDetail] = useState<Proposal | null>(null);
  const [history, setHistory] = useState<History[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [approvalNotice, setApprovalNotice] = useState("");
  const publicationButton = useRef<HTMLButtonElement>(null);
  const focusPublication = useRef(false);
  const ready = loaded && !loading && (!plan || plan.semesterId === Number(semesterId));
  const assignments = data.assignments.filter((a) => a.semesterId === Number(semesterId) &&
    a.endedAtUtc === null && a.curricularUnitId !== null && (admin || a.teacherId === user.id));
  const visible = (plan?.proposals ?? []).filter((p) =>
    p.status !== "Retirada" &&
    (!teacherFilter || p.teacherId === teacherFilter) &&
    (!classFilter || String(p.classGroupId) === classFilter) &&
    (!roomFilter || String(p.roomId) === roomFilter) &&
    (!statusFilter || p.status === statusFilter)).sort((a, b) => admin ? Number(b.status === "Enviada") - Number(a.status === "Enviada") : 0);
  const groups = [...visible.reduce((map, item) => {
    const key = proposalGroupKey(item);
    const group = map.get(key) ?? [];
    group.push(item); map.set(key, group); return map;
  }, new Map<string, Proposal[]>()).values()];

  async function load(target: string, keepReviewVisible = false) {
    const id = ++request.current;
    const current = () => mounted.current && id === request.current;
    if (!keepReviewVisible) {
      setLoading(true); setLoaded(false); setPlan(null); setHistory([]);
    }
    setError(""); setPreview(null); setPublicationIds(null);
    try {
      const plans = await read<{ id: number }[]>(`/semester-plans?semesterId=${target}`);
      if (!current()) return false;
      if (!plans.length) { setPlan(null); setHistory([]); setLoaded(true); return true; }
      const next = await read<Plan>(`/semester-plans/${plans[0].id}`);
      if (!current()) return false;
      if (next.semesterId !== Number(target)) throw new Error("O planejamento recebido não corresponde ao semestre selecionado.");
      const events = await read<History[]>(`/semester-plans/${next.id}/history`);
      if (!current()) return false;
      setPlan(next);
      setSelectedIds(ids => ids.filter(id => next.proposals.some(item => item.id === id && item.status === "Enviada")));
      setHistory(events); setLoaded(true);
      return true;
    } catch (cause) { if (current()) setError(resultMessage(cause)); return false; }
    finally { if (current()) setLoading(false); }
  }
  useEffect(() => {
    mounted.current = true;
    if (!focusProposal) void load(semesterId);
    return () => { mounted.current = false; request.current++; };
  }, [semesterId]);
  useEffect(() => {
    if (!focusProposal) return;
    setComposerVisible(false); setStructuredEdit(null); setPersonalDraft(null);
    let active = true;
    setLoadedFocus(null);
    void load(semesterId).then(() => { if (active) setLoadedFocus(focusProposal); });
    return () => { active = false; };
  }, [focusProposal, semesterId]);
  useEffect(() => {
    if (lastRefresh.current === refreshRevision || busy || focusProposal) return;
    lastRefresh.current = refreshRevision;
    void load(semesterId, true);
  }, [refreshRevision, busy, focusProposal, semesterId]);
  useEffect(() => {
    if (!focusProposal || loadedFocus !== focusProposal || handledFocus.current === focusProposal || !ready) return;
    handledFocus.current = focusProposal;
    const target = plan?.proposals.find(item => item.id === focusProposal.id && item.status !== "Retirada");
    if (target) {
      setTeacherFilter(""); setClassFilter(""); setRoomFilter(""); setStatusFilter("");
      setDetailError(""); setDetailId(target.id);
      focusCatalog.current = admin && target.catalogRequestStatus === "Requested";
    } else setError("O planejamento relacionado não está mais disponível.");
    onFocusHandled?.();
  }, [focusProposal, loadedFocus, ready, plan, admin, onFocusHandled]);
  useEffect(() => {
    if (detailId === null || !ready || !focusCatalog.current) return;
    if (planningList.current) planningList.current.open = true;
    if (detailGroup.current) detailGroup.current.open = true;
    const frame = requestAnimationFrame(() => {
      catalogButton.current?.focus();
      catalogButton.current?.scrollIntoView({ block: "nearest" });
      focusCatalog.current = false;
    });
    return () => cancelAnimationFrame(frame);
  }, [detailId, ready]);
  useEffect(() => {
    setCapabilities([]);
    if (!ready || !plan || !assignmentId) return;
    let active = true;
    read<{ id: number; description: string }[]>(`/semester-plans/${plan.id}/capabilities?assignmentId=${assignmentId}`)
      .then((rows) => { if (active) setCapabilities(rows); })
      .catch((cause) => { if (active) setError(resultMessage(cause)); });
    return () => { active = false; };
  }, [plan?.id, assignmentId, ready, refreshRevision]);
  async function run(operation: () => Promise<unknown>, message: string, onError: (message: string) => void = setError) {
    if (!mounted.current || !ready || operationPending.current) return;
    operationPending.current = true;
    setBusy(true); setError(""); setSuccess(""); setApprovalNotice("");
    try {
      await operation();
      if (mounted.current && await load(semesterId) && mounted.current) setSuccess(message);
    }
    catch (cause) { if (mounted.current) onError(resultMessage(cause)); }
    finally { operationPending.current = false; if (mounted.current) setBusy(false); }
  }
  function clearForm() {
    setEditingId(null); setAssignmentId(""); setCapabilityId(""); setRoomId("");
    setShiftId(""); setStartDate(""); setEndDate("");
  }
  function edit(p: Proposal) {
    setEditingId(p.id); setAssignmentId(String(p.assignmentId));
    setCapabilityId(String(p.curricularCapabilityId ?? "")); setRoomId(String(p.roomId));
    setShiftId(String(p.shiftId)); setStartDate(p.startDate); setEndDate(p.endDate);
  }
  function proposalRejectionReason(item: Proposal) {
    if (item.rejectionReason || item.status !== "Rascunho") return item.rejectionReason;
    return [...history].reverse().find(entry => entry.entityType === "PlanProposal" &&
      entry.entityId === String(item.id) && entry.action === "Rejeitada")?.reason ?? null;
  }
  async function editProposal(item: Proposal) {
    if (closeGuard?.current && !await closeGuard.current()) return;
    setPersonalDraft(null);
    setDetailId(null);
    if (item.workloadHours != null) setStructuredEdit({ ...item, rejectionReason: proposalRejectionReason(item) });
    else edit(item);
  }
  async function resumeDraft(draft: PersonalPlanningDraft) {
    if (busy || (closeGuard?.current && !await closeGuard.current())) return;
    setPersonalDraft(draft);
    const previous = plan?.proposals.find(item => item.id === draft.form.replaceProposalId);
    setStructuredEdit(previous ? { ...previous, rejectionReason: proposalRejectionReason(previous) } : null);
    setComposerVersion(value => value + 1); setComposerVisible(true);
    if (planningList.current) planningList.current.open = false;
  }
  function publishedDistribution(entry: History) {
    if (entry.action !== "Publicada" || !entry.afterJson) return null;
    try {
      const snapshot = JSON.parse(entry.afterJson) as { Distribution?: {
        Id: number; TeacherId: string; ClassGroupId: number; RoomId: number;
        StartDate: string; EndDate: string; ShiftId: number;
      }[] };
      return snapshot.Distribution ?? null;
    } catch { return null; }
  }
  async function save() {
    if (!ready || !plan || !assignmentId || !roomId || !shiftId || !startDate || !endDate) return;
    const input = { assignmentId: Number(assignmentId), curricularCapabilityId: capabilityId ? Number(capabilityId) : null,
      roomId: Number(roomId), shiftId: Number(shiftId), startDate, endDate };
    await run(async () => {
      if (editingId) await put(`/semester-plans/${plan.id}/proposals/${editingId}`, input);
      else await post(`/semester-plans/${plan.id}/proposals`, input);
      if (mounted.current) clearForm();
    }, "Rascunho salvo. Nenhuma sala foi ocupada.");
  }
  async function previewPublication(ids?: number[]) {
    if (!admin || !mounted.current || !ready || !plan || operationPending.current) return;
    setApprovalNotice("");
    setPublicationIds(ids ?? plan.proposals.filter(item => item.status === "Aprovada").map(item => item.id));
    setError(""); setPreview(null);
    if (ids?.length === 0) return;

    operationPending.current = true;
    setBusy(true);
    try {
      const path = `/semester-plans/${plan.id}/publish-preview`;
      const result = ids ? await post<Preview>(path, { proposalIds: ids }) : await read<Preview>(path);
      if (mounted.current) setPreview(result);
    }
    catch (cause) { if (mounted.current) setError(resultMessage(cause)); }
    finally { operationPending.current = false; if (mounted.current) setBusy(false); }
  }

  const agenda = useSemesterAgenda(semester, user);
  const proposals = plan?.proposals ?? [];
  const approvedProposals = proposals.filter((item) => item.status === "Aprovada");
  const approved = approvedProposals.length;
  useEffect(() => {
    if (!focusPublication.current || !ready || busy || approved === 0) return;
    const frame = requestAnimationFrame(() => {
      publicationButton.current?.focus();
      focusPublication.current = false;
    });
    return () => cancelAnimationFrame(frame);
  }, [ready, busy, approved, approvalNotice]);
  const pending = proposals.filter((item) => !item.catalogReviewOnly && item.status !== "Retirada" && item.status !== "Publicada" && item.status !== "Aprovada").length;
  const pendingSummary = pending === 1 ? "1 proposta continua pendente" : `${pending} propostas continuam pendentes`;
  const selected = visible.filter(item => admin && item.status === "Enviada" && selectedIds.includes(item.id));
  const reviewItems = selected.filter(item => proposalGroupKey(item) === reviewGroup);
  function toggleSelection(id: number) {
    if (!admin || busy) return;
    setSelectedIds(ids => ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id]);
  }
  function cancelReview() {
    if (busy) return;
    setReviewGroup(null); setReviewError("");
    if (error) void load(semesterId);
  }
  async function approveProposals(items: Proposal[], fromDetails = false) {
    if (!admin || !ready || !plan || !items.length || operationPending.current) return;
    const setApprovalError = fromDetails ? setDetailError : setReviewError;
    operationPending.current = true;
    setBusy(true); setError(""); setApprovalError(""); setSuccess(""); setApprovalNotice("");
    focusPublication.current = false;
    let completed = 0;
    let failure = "";
    try {
      for (const item of items) {
        if (!mounted.current) return;
        await post(`/semester-plans/${plan.id}/proposals/${item.id}/decision?decision=approve`, {});
        if (!mounted.current) return;
        completed++;
        setSelectedIds(ids => ids.filter(id => id !== item.id));
      }
    } catch (cause) { failure = resultMessage(cause); }
    finally {
      if (mounted.current) {
        if (failure) {
          setApprovalError(`${completed ? `${completed} de ${items.length} capacidades aprovadas. ` : ""}Não foi possível concluir: ${failure}`);
          if (!fromDetails && !await load(semesterId, true) && mounted.current) {
            setReviewError(`${completed} de ${items.length} capacidades aprovadas. ${failure} Não foi possível atualizar a lista. Tente novamente.`);
          }
        } else {
          if (fromDetails) setDetailId(null);
          else setReviewGroup(null);
          setApprovalNotice(fromDetails ? "Proposta aprovada. Aguarda publicação." : completed === 1
            ? "1 capacidade aprovada. Aguarda publicação."
            : `${completed} capacidades aprovadas. Aguardam publicação.`);
          focusPublication.current = true;
          await load(semesterId);
        }
        if (mounted.current) setBusy(false);
      }
      operationPending.current = false;
    }
  }
  const unavailable = <p className="planning-empty">{loading ? "Aguarde o carregamento do planejamento." : ready ? "Crie o planejamento para organizar as aulas deste semestre." : "Planejamento não carregado."}</p>;
  const choose = (label: string, value: string, onChange: (value: string) => void, empty: string, options: [string | number, string][], disabled = busy) =>
    <label><span>{label}</span><select value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}><option value="">{empty}</option>{options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}</select></label>;
  const filter = (name: string, value: string, onChange: (value: string) => void, empty: string, options: [string | number, string][]) =>
    <SearchableSelect label={name} ariaLabel={`Filtrar ${name.toLowerCase()}`} value={value} onChange={onChange} options={[{ value: "", label: empty }, ...options.map(([key, text]) => ({ value: String(key), label: text }))]} />;
  const teacherName = (id: string) => data.teachers.find((item) => item.id === id)?.displayName ?? id;
  const className = (id: number) => data.classes.find((item) => item.id === id)?.name ?? `Turma ${id}`;
  const tone = (status: string) => status === "Aprovada" || status === "Publicada" ? "is-confirmed" : status === "Rejeitada" ? "is-warning" : "is-pending";
  async function beginPlanning() {
    if (!ready || busy || operationPending.current) return;
    if (composerVisible) {
      if (closeGuard?.current && !await closeGuard.current()) return;
      openComposer.current = false;
      setComposerVisible(false); setStructuredEdit(null); setPersonalDraft(null);
      if (planningList.current) planningList.current.open = true;
      void load(semesterId, true);
      return;
    }
    if (plan) {
      setStructuredEdit(null); setPersonalDraft(null); setComposerVersion(value => value + 1);
      openComposer.current = true;
      return;
    }
    operationPending.current = true; setBusy(true); setError("");
    try {
      await post(`/semester-plans/${semesterId}`);
      if (mounted.current && await load(semesterId)) {
        openComposer.current = true;
        setComposerVersion(value => value + 1);
      }
    } catch (cause) { if (mounted.current) setError(resultMessage(cause)); }
    finally { operationPending.current = false; if (mounted.current) setBusy(false); }
  }
  const createPlanButton = ready && <button type="button" className="course-primary" disabled={busy} aria-expanded={composerVisible} aria-controls="planning-composer"
    onClick={() => void beginPlanning()}>Criar planejamento</button>;

  const filterCount = [teacherFilter, classFilter, roomFilter, statusFilter].filter(Boolean).length;
  const { button: filtersButton, popover: filtersPopover } = usePlanningFilters({
    id: "planning-filters-panel", label: "Filtros dos planejamentos", count: filterCount, enabled: ready && !!plan,
    onClear: () => { setTeacherFilter(""); setClassFilter(""); setRoomFilter(""); setStatusFilter(""); },
    onApply: () => { if (planningList.current) planningList.current.open = true; },
    children: <>
    {admin && filter("Instrutor", teacherFilter, setTeacherFilter, "Todos", data.teachers.map((item) => [item.id, item.displayName]))}
    {filter("Turma", classFilter, setClassFilter, "Todas", data.classes.filter((item) => item.semesterId === semester.id).map((item) => [item.id, item.name]))}
    {filter("Ambiente", roomFilter, setRoomFilter, "Todos", data.rooms.map((item) => [item.id, item.name]))}
    {filter("Situação", statusFilter, setStatusFilter, "Todas", Object.entries(statusLabel).filter(([status]) => status !== "Retirada"))}
    </>,
  });
  const visibleDrafts = (plan?.drafts ?? []).filter(draft => (!statusFilter || statusFilter === "Rascunho") && (!classFilter || String(draft.classGroupId) === classFilter));
  const proposalArea = <div className="planning-main-flow">
    {filtersPopover}
    {!(ready && plan) ? <section className="courses-panel planning-section">{unavailable}</section> : <>
      {composerVisible && <div id="planning-composer" className="planning-composer-shell">
        <PlanningComposer key={personalDraft ? `draft-${personalDraft.id}-${composerVersion}` : structuredEdit?.id ?? `new-${composerVersion}`} planId={plan.id} semester={semester} editing={structuredEdit} draft={personalDraft} closeGuard={closeGuard} savedCapabilities={plan.proposals} onDraftSaved={id => { setRecentDraftId(id); setStatusFilter(""); setClassFilter(""); setTeacherFilter(""); setRoomFilter(""); }} onCancel={() => { setStructuredEdit(null); setPersonalDraft(null); setComposerVisible(false); if (planningList.current) planningList.current.open = true; void load(semesterId, true); }} onSaved={async submitted => { setComposerVisible(false); setPersonalDraft(null); setStructuredEdit(null); if (planningList.current) planningList.current.open = true; setStatusFilter(""); setClassFilter(""); setTeacherFilter(""); setRoomFilter(""); await load(semesterId); await reload(); setSuccess(submitted ? "Enviado para revisão." : "Rascunho salvo."); }} />
      </div>}
      {editingId && assignments.length > 0 && <section className="courses-panel planning-section">
        <div className="curriculum-section-head"><div><h3>{editingId ? `Editar proposta #${editingId}` : "Nova proposta"}</h3><p>Selecione a atribuição, o ambiente e o período. Salvar mantém a proposta em rascunho.</p></div></div>
        {plan.proposals.filter(item => item.id === editingId).map(item => <ProposalRejectionReason key={item.id} reason={proposalRejectionReason(item)} />)}
        <div className="grade-filters sgp-form">
          {choose("Turma e UC", assignmentId, (value) => { setAssignmentId(value); setCapabilityId(""); const item = assignments.find(row => String(row.id) === value); setShiftId(item?.preferredShiftId ? String(item.preferredShiftId) : ""); }, "Selecione", assignments.map((item) => [item.id, `${className(item.classGroupId)} · ${item.disciplineName} · ${teacherName(item.teacherId)}`]))}
          {choose("Capacidade (opcional)", capabilityId, setCapabilityId, "Sem capacidade específica", capabilities.map((item) => [item.id, item.description]), busy || !assignmentId)}
          {choose("Ambiente", roomId, setRoomId, "Selecione", data.rooms.filter((item) => item.active).map((item) => [item.id, item.name]))}
          {choose("Turno", shiftId, setShiftId, "Selecione", data.shifts.map((item) => [item.id, item.name]))}
          <label><span>Início</span><input type="date" min={semester.startDate} max={semester.endDate} value={startDate} disabled={busy} onChange={(event) => setStartDate(event.target.value)} /></label>
          <label><span>Fim</span><input type="date" min={startDate || semester.startDate} max={semester.endDate} value={endDate} disabled={busy} onChange={(event) => setEndDate(event.target.value)} /></label>
        </div>
        {assignmentId && assignments.find(item => String(item.id) === assignmentId)?.weekday == null &&
          <p className="text-sm text-muted-ink">As aulas repetem o dia da semana da data inicial. Dias não letivos serão descontados.</p>}
        <div className="sgp-actions"><button type="button" className="course-primary" disabled={busy || !assignmentId || !roomId || !shiftId || !startDate || !endDate} onClick={() => void save()}>{editingId ? "Salvar alteração" : "Criar proposta"}</button>
          {editingId && <button type="button" className="course-secondary" disabled={busy} onClick={clearForm}>Cancelar edição</button>}</div>
      </section>}
      <details className="courses-panel planning-section planning-list" ref={planningList} open>
        <summary className="planning-list-heading"><span>{admin ? "Planejamentos para revisão" : "Meus planejamentos"}</span>{filtersButton}<ChevronDown size={20} aria-hidden="true" /></summary>
        <div className={`planning-section-body sgp-proposals${admin ? " planning-review-scroll" : ""}`}
          role={admin ? "region" : undefined} aria-label={admin ? "Lista de planejamentos para revisão" : undefined} tabIndex={admin ? 0 : undefined}>
          {visibleDrafts.map(draft => <article key={`draft-${draft.id}`} className={`reservation-panel sgp-proposal ${recentDraftId === draft.id ? "planning-recent-draft" : ""}`}>
            <header className="reservation-panel-head"><div><h4>{draft.className} · {draft.unitName}</h4><small>Rascunho pessoal · {dateBR(draft.updatedAtUtc)}{recentDraftId === draft.id && " · Salvo agora"}</small></div>
              <div className="planning-proposal-actions"><button type="button" className="course-secondary" disabled={busy} onClick={() => void resumeDraft(draft)}>Continuar rascunho</button>
              <button type="button" className="btn-quiet text-[var(--color-remove-ink)]" disabled={busy} aria-label={`Excluir rascunho de ${draft.unitName}`} onClick={async () => {
                if (await ask({ title: "Excluir rascunho?", message: "As informações deste rascunho serão excluídas.", confirmLabel: "Excluir rascunho", danger: true }))
                  void run(() => remove(`/semester-plans/${plan.id}/drafts/${draft.id}?version=${draft.version}`), "Rascunho excluído.");
              }}><X size={16} aria-hidden="true" /></button></div></header>
          </article>)}
          {visible.length === 0 && visibleDrafts.length === 0 && <p className="planning-empty">{proposals.length || plan.drafts?.length ? "Nenhum planejamento neste filtro." : "Use Criar planejamento para começar."}</p>}
          {groups.map(group => { const key = proposalGroupKey(group[0]); const count = selected.filter(item => proposalGroupKey(item) === key).length; return <details className="planning-group" open key={key} ref={group.some(item => item.id === detailId) ? detailGroup : undefined}>
            <summary className="planning-group-heading planning-group-review-heading"><div><strong>{className(group[0].classGroupId)} · {group[0].shiftName}</strong><span>{data.assignments.find(a => a.id === group[0].assignmentId)?.disciplineName ?? `UC ${group[0].curricularUnitId}`} · {group.filter(item => item.status !== "Retirada" && item.status !== "Rejeitada").reduce((sum, item) => sum + (item.workloadHours ?? 0), 0)} h planejadas{admin && ` · ${teacherName(group[0].teacherId)}`}</span></div>
              {count > 0 && <button type="button" className="course-primary planning-review-selected" disabled={busy} onClick={event => { event.preventDefault(); event.stopPropagation(); setReviewError(""); setReviewGroup(key); }}>Revisar ({count})</button>}
            </summary>
          {group.map((item) => {
            const assignment = data.assignments.find((row) => row.id === item.assignmentId);
            const checked = selectedIds.includes(item.id);
            const canWithdraw = !item.catalogReviewOnly && (admin || item.teacherId === user.id) && (item.status === "Rascunho" || item.status === "Rejeitada");
            const canCancelSubmission = !admin && item.teacherId === user.id && item.status === "Enviada";
            const canRevise = !admin && item.teacherId === user.id && item.status === "Rejeitada";
            return <article key={item.id} className={`reservation-panel sgp-proposal${admin && checked ? " is-selected" : ""}`}>
            <header className="reservation-panel-head">{admin && item.status === "Enviada" ? <label className="planning-proposal-select">
              <input type="checkbox" checked={checked} disabled={busy} aria-label={`Selecionar capacidade: ${item.capabilityName ?? `Proposta ${item.id}`}`} onChange={() => toggleSelection(item.id)} />
              <span className="planning-selection-copy"><strong>{item.capabilityName ?? `Capacidade da proposta ${item.id}`}</strong><small>{item.roomName} · {item.shiftName} · {dateBR(item.startDate)} a {dateBR(item.endDate)}</small></span>
            </label> : <div><h4>{item.capabilityName ?? `Capacidade da proposta ${item.id}`}</h4><small>{item.roomName} · {item.shiftName} · {dateBR(item.startDate)} a {dateBR(item.endDate)}</small></div>}<div className="planning-proposal-actions"><span className={`pill planning-reference-status ${tone(item.status)}`}>{statusLabel[item.status] ?? item.status}</span>
              {admin && item.status === "Aprovada" && <button type="button" className="course-secondary" aria-haspopup="dialog" disabled={busy} onClick={() => {
                setReturnError(""); setReturning({ proposalId: item.id,
                  name: item.localCapabilityDescription || item.capabilityName || `Proposta ${item.id}`, reason: "" });
              }}>Devolver para correção</button>}
              <button type="button" className="course-secondary" disabled={busy} onClick={() => { focusCatalog.current = false; setDetailError(""); setDetailId(item.id); }}>Ver detalhes</button>
            </div></header>
            {detailId === item.id && <Modal title={item.capabilityName ?? "Detalhes do planejamento"} onClose={() => { if (!busy) { focusCatalog.current = false; setDetailId(null); } }} width="max-w-2xl"
              footer={canWithdraw || canCancelSubmission ? <div className="flex w-full flex-wrap justify-end gap-2">
                {detailError && <div role="alert" className="course-error w-full"><PlanningMessages messages={detailError} /></div>}
                {canWithdraw && <button type="button" className="btn-secondary mr-auto text-[var(--color-remove-ink)]" aria-haspopup="dialog" disabled={busy} onClick={() => {
                  setWithdrawalError(""); setWithdrawal({ proposalId: item.id, reason: "" });
                }}>Retirar proposta</button>}
                {item.status === "Rascunho" && <>
                  <button type="button" className="btn-secondary" disabled={busy} onClick={() => editProposal(item)}>Editar</button>
                  <button type="button" className="btn-primary" disabled={busy} onClick={() => {
                    setDetailError("");
                    void run(() => post(`/semester-plans/${plan.id}/proposals/${item.id}/submit`), "Proposta enviada para análise.", setDetailError);
                  }}>Enviar para revisão</button>
                </>}
                {canRevise && <button type="button" className="btn-primary" disabled={busy} onClick={() => {
                  setDetailError("");
                  void run(async () => {
                    await post(`/semester-plans/${plan.id}/proposals/${item.id}/revise`);
                    if (mounted.current) editProposal(item);
                  }, "Proposta reaberta como rascunho.", setDetailError);
                }}>Corrigir proposta</button>}
                {canCancelSubmission && <button type="button" className="btn-secondary !border-[var(--color-remove-line)] !text-[var(--color-remove-ink)] enabled:hover:!bg-[var(--color-remove-soft)] disabled:opacity-60" aria-haspopup="dialog" disabled={busy} onClick={async () => {
                  if (!await ask({ title: "Cancelar envio?", message: "A proposta volta para rascunho.", confirmLabel: "Cancelar envio" })) return;
                  setDetailError("");
                  void run(() => post(`/semester-plans/${plan.id}/proposals/${item.id}/cancel-submission`), "Envio cancelado. A proposta voltou para rascunho.", setDetailError);
                }}><Undo2 size={16} aria-hidden="true" className="shrink-0" />Cancelar envio</button>}
              </div> : undefined}><div className="planning-proposal-details space-y-4">
              <ProposalDetailsSummary item={item} reviewPlanId={admin ? plan.id : undefined} context={{ className: className(item.classGroupId),
                unitName: assignment?.disciplineName ?? (item.curricularUnitId ? `UC #${item.curricularUnitId}` : "UC não informada"),
                rejectionReason: proposalRejectionReason(item) }} />
              {item.localCapabilityDescription && item.curricularCapabilityId == null && item.status !== "Retirada" && <aside className="planning-catalog-request" aria-label="Cadastro da capacidade na UC">
                <p>{item.catalogRequestStatus === "Approved" ? "Capacidade cadastrada na UC." : item.catalogRequestStatus === "Requested" ? (admin ? "Solicitação de cadastro pendente." : "Cadastro na UC solicitado. Aguardando análise.") : item.catalogRequestStatus === "Rejected" ? "Cadastro na UC não aprovado. A capacidade continua neste planejamento." : "Capacidade somente deste planejamento."}</p>
                {item.catalogRequestStatus !== "Requested" && item.catalogRequestStatus !== "Approved" && <button type="button" className="course-secondary" disabled={busy} onClick={async () => {
                  if (admin) {
                    if (await ask({ title: "Adicionar ao catálogo da UC", message: `Incluir “${item.localCapabilityDescription}”, com ${item.workloadHours} h, no catálogo da UC?`, confirmLabel: "Adicionar ao catálogo" }))
                      void run(() => post(`/semester-plans/${plan.id}/proposals/${item.id}/catalog-decision?decision=register`), "Capacidade cadastrada na UC.");
                  } else if (await ask({ title: "Solicitar cadastro na UC", message: `Solicitar a inclusão de “${item.localCapabilityDescription}”, com ${item.workloadHours} h, no catálogo da UC?`, confirmLabel: "Solicitar cadastro" })) {
                    void run(() => post(`/semester-plans/${plan.id}/proposals/${item.id}/catalog-request`), "Solicitação de cadastro registrada.");
                  }
                }}>{admin ? "Adicionar ao catálogo da UC" : "Solicitar cadastro na UC"}</button>}
                {admin && item.catalogRequestStatus === "Requested" && <div className="sgp-actions">
                  <button ref={catalogButton} type="button" className="course-secondary" disabled={busy} onClick={async () => {
                    if (await ask({ title: "Adicionar capacidade à UC", message: `Incluir “${item.localCapabilityDescription}”, com ${item.workloadHours} h, no catálogo da UC para os próximos planejamentos? Esta ação não publica aulas.`, confirmLabel: "Adicionar à UC" }))
                      void run(() => post(`/semester-plans/${plan.id}/proposals/${item.id}/catalog-decision?decision=approve`), "Capacidade e CH cadastradas na UC.");
                  }}>Adicionar à UC</button>
                  <button type="button" className="course-secondary" disabled={busy} onClick={async () => {
                    if (await ask({ title: "Não adicionar ao catálogo", message: "A capacidade continuará neste planejamento. Somente a inclusão no catálogo da UC será recusada.", confirmLabel: "Não adicionar" }))
                      void run(() => post(`/semester-plans/${plan.id}/proposals/${item.id}/catalog-decision?decision=reject`), "Cadastro na UC não aprovado. O planejamento foi preservado.");
                  }}>Não adicionar</button>
                </div>}
              </aside>}
              {admin && (item.status === "Enviada" || item.status === "Aprovada") && <div className="sgp-actions">
                {detailError && <div role="alert" className="course-error w-full"><PlanningMessages messages={detailError} /></div>}
                {item.status === "Enviada" && <button type="button" className="course-primary" disabled={busy} onClick={() => void approveProposals([item], true)}>{busy ? "Aprovando…" : "Aprovar"}</button>}
                <details className="planning-rejection"><summary>Devolver para correção</summary>
                  <label>Motivo da devolução<input aria-label={`Motivo para devolver proposta ${item.id}`} maxLength={500} value={reason[item.id] ?? ""} disabled={busy} onChange={(event) => setReason((old) => ({ ...old, [item.id]: event.target.value }))} /></label>
                  <button type="button" className="course-secondary" disabled={busy || !reason[item.id]?.trim()} onClick={() => void run(() => post(`/semester-plans/${plan.id}/proposals/${item.id}/decision?decision=reject`, { reason: reason[item.id] }), "Proposta devolvida para correção.")}>Confirmar devolução</button>
                </details>
              </div>}
              <button type="button" className="btn-secondary disabled:opacity-60" aria-haspopup="dialog" disabled={busy} onClick={() => setHistoryOpen(true)}>
                <HistoryIcon size={16} aria-hidden="true" className="shrink-0 text-muted-ink" />Ver histórico
              </button>
            </div></Modal>}
          </article>; })}</details>; })}
        </div>
      </details>
    </>}
  </div>;

  const selectionReview = admin && ready && plan && reviewGroup !== null && <Modal title={`Revisar capacidades (${reviewItems.length})`} onClose={cancelReview} width="max-w-3xl"
    footer={<div className="planning-bulk-review-actions"><button ref={reviewCancel} type="button" className="course-secondary" disabled={busy} onClick={cancelReview}>Cancelar</button>
      <button type="button" className="course-primary" disabled={busy || !reviewItems.length} onClick={() => void approveProposals(reviewItems)}>{busy ? "Aprovando…" : `Aprovar todos (${reviewItems.length})`}</button></div>}>
    <div className="planning-bulk-review">
      {reviewError && <div role="alert" className="course-error"><PlanningMessages messages={reviewError} /></div>}
      {reviewItems.length > 0 && <p className="planning-review-context">{className(reviewItems[0].classGroupId)} · {data.assignments.find(item => item.id === reviewItems[0].assignmentId)?.disciplineName ?? "UC"} · {teacherName(reviewItems[0].teacherId)}</p>}
      {!reviewItems.length && <p>Nenhuma capacidade selecionada.</p>}
      {reviewItems.map(item => <article className="planning-review-item" key={item.id}>
        <header><h3>{item.capabilityName ?? `Capacidade da proposta ${item.id}`}</h3><button type="button" className="course-secondary planning-review-deselect" disabled={busy} title="Deselecionar capacidade" aria-label={`Deselecionar capacidade: ${item.capabilityName ?? `Proposta ${item.id}`}`} onClick={() => { toggleSelection(item.id); reviewCancel.current?.focus(); }}><X size={18} aria-hidden="true" /></button></header>
        <ProposalDetailsSummary item={item} reviewPlanId={plan.id} />
      </article>)}
    </div>
  </Modal>;

  const publicationArea = admin && ready && plan && <div className="planning-publication-actions">
    <div>
      {approvalNotice && <div className="environment-notice mb-2" role="status"><Check size={16} aria-hidden="true" /> {approvalNotice}<button type="button" aria-label="Dispensar aviso" onClick={() => setApprovalNotice("")}><X size={15} aria-hidden="true" /></button></div>}
      <p>{approved > 1 ? `${approved} propostas aprovadas aguardam publicação.` : approved === 1 ? "1 proposta aprovada aguarda publicação." : "Nenhuma proposta aprovada aguardando publicação."}</p>
      {pending > 0 && <details open className="group mt-2 border-t border-line">
        <summary className={proposalDisclosureClass}>{pendingSummary}<ChevronDown size={16} aria-hidden="true" className="shrink-0 group-open:rotate-180" /></summary>
        <p>Rascunhos, propostas em revisão e rejeitadas ficam para depois.</p>
      </details>}
    </div>
    <button ref={publicationButton} type="button" className="course-primary" disabled={busy || approved === 0} onClick={() => void previewPublication()}>{busy ? "Aguarde…" : "Conferir publicação"}</button>
  </div>;

  const unitName = (item: Proposal) => data.assignments.find(assignment => assignment.id === item.assignmentId)?.disciplineName || "UC não informada";
  const publicationTitle = (item: Proposal) => <button type="button" aria-haspopup="dialog"
    className="min-w-0 break-words text-left"
    onClick={() => setWarningDetail(item)}>{capabilityTitle(item)}</button>;
  const warnings = preview ? publicationWarnings(preview, approvedProposals).map(warning => ({
    ...warning, item: approvedProposals.find(item => item.id === warning.proposalId),
    messages: technicalMessages(warning.reasons),
  })) : [];
  const publicationPreview = admin && ready && plan && publicationIds !== null && <Modal title="Conferir publicação" onClose={() => { if (!busy) setPublicationIds(null); }} width="max-w-3xl">
      <div className="planning-publication-preview sgp-preview">
        {error && <div className="course-error" role="alert"><PlanningMessages messages={error} /></div>}
        <section aria-label="Capacidades que serão publicadas" className="rounded-panel border border-line bg-surface p-4 space-y-3 text-ink">
          <h3 className="font-semibold">Incluir nesta publicação</h3>
          <ul className="divide-y divide-line">
            {approvedProposals.map(item => {
              const included = publicationIds.includes(item.id);
              return <li key={item.id} className="py-1 first:pt-0 last:pb-0">
                <div className="flex min-h-11 items-start gap-3 rounded-control p-2 hover:bg-canvas focus-within:outline focus-within:outline-2 focus-within:outline-skybrand-500">
                  <input type="checkbox" id={`publish-${item.id}`} aria-label={`Incluir ${capabilityTitle(item)}`}
                    className="mt-1 h-4 w-4 shrink-0 cursor-pointer accent-skybrand-600" checked={included} disabled={busy}
                    onChange={() => void previewPublication(included ? publicationIds.filter(id => id !== item.id) : [...publicationIds, item.id])} />
                  <span className="min-w-0 flex-1 space-y-1">
                    <span className="flex flex-wrap items-start justify-between gap-2"><strong className="min-w-0 break-words">{publicationTitle(item)}</strong><span className="text-sm tabular-nums">{item.workloadHours == null ? "Horas não informadas" : `${formatNumber(item.workloadHours)} h`}</span></span>
                    <label htmlFor={`publish-${item.id}`} className="block cursor-pointer space-y-1">
                    <span className="block text-sm text-muted-ink">{unitName(item)} · {className(item.classGroupId)} · {teacherName(item.teacherId)}</span>
                    <span className="block text-sm text-muted-ink">{dateBR(item.startDate)} a {dateBR(item.endDate)} · {item.isEad ? "EAD sem sala" : item.roomName || "Sala não informada"}</span>
                    {!included && <span className="block text-sm text-muted-ink">Fica para a próxima publicação.</span>}
                    </label>
                  </span>
                </div>
              </li>;
            })}
          </ul>
        </section>
        {busy && !preview && <p role="status">Conferindo seleção…</p>}
        {publicationIds.length === 0 && <p role="status">Selecione ao menos uma proposta.</p>}
        {!busy && !preview && publicationIds.length > 0 && <button type="button" className="course-secondary justify-self-start" onClick={() => void previewPublication(publicationIds)}>Tentar novamente</button>}
        {preview && <>
        <p>{preview.approved} {preview.approved === 1 ? "proposta selecionada" : "propostas selecionadas"} · {preview.toCreate} novas ocupações · {preview.onlineMeetings ?? 0} encontros EAD sem sala.</p>
        {preview.existing > 0 && <p>{preview.existing} ocupação(ões) existente(s) serão preservadas.</p>}
        <p><span className={`planning-reference-status ${preview.allowed ? "is-confirmed" : "is-warning"}`}>{preview.allowed ? "Pronto para publicar" : "Publicação bloqueada"}</span></p>
        {preview.blocks.length > 0 && <section aria-label="Bloqueios" className="space-y-2">
          <h3 className="text-sm font-semibold text-ink">Bloqueios</h3>
          {preview.blockDetails?.length ? <PublicationBlocks blocks={preview.blockDetails} proposals={approvedProposals}
            renderTitle={publicationTitle} unitName={unitName} /> : <div className="course-error" role="alert"><PlanningMessages messages={preview.blocks.map(block =>
            block.replace(/^Proposta (\d+)/, (_, id) => capabilityTitle(proposals.find(item => item.id === Number(id))))
          )} /></div>}
        </section>}
        {(pending > 0 || (preview.workloadWarnings?.length ?? preview.warnings.length) > 0 || !!preview.technicalReasons?.length) &&
          <details open className="group rounded-panel border border-line bg-surface px-4">
            <summary className={proposalDisclosureClass}>
              <span>Avisos da publicação<span className="block text-xs font-normal text-muted-ink">Não impedem a publicação</span></span>
              <ChevronDown size={16} aria-hidden="true" className="shrink-0 group-open:rotate-180" />
            </summary>
            <div role="region" aria-label="Lista de avisos da publicação" tabIndex={0}
              className="max-h-[min(16rem,35dvh)] space-y-2 overflow-y-auto overscroll-contain rounded pb-4 pr-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500">
              {pending > 0 && <p className="text-sm text-muted-ink">{pendingSummary}.</p>}
              {preview.workloadWarnings?.map(item => {
                const difference = item.expectedHours - item.publishedHours;
                return <div key={`${item.classGroupId}:${item.curricularUnitId}`} className="rounded-control border border-line bg-canvas px-3 py-2 text-sm">
                  <p className="font-semibold text-ink">{item.className} · {item.unitName}</p>
                  <p className="text-muted-ink"><strong className="text-ink">{formatNumber(item.publishedHours)} de {formatNumber(item.expectedHours)} h</strong> após publicar · {difference > 0 ? `Faltam ${formatNumber(difference)} h` : `${formatNumber(-difference)} h a mais`}</p>
                </div>;
              }) ?? preview.warnings.map((item, index) => <p className="planning-reference-tip" key={`warning-${index}`}>{item}</p>)}
              {warnings.map(({ proposalId, item, messages }) => <article key={proposalId} className="space-y-2 break-words rounded-control border border-line bg-canvas p-3 text-sm text-ink">
                <h4 className="font-semibold">{item ? publicationTitle(item) : "Avisos técnicos"}</h4>
                {item && <>
                  <p className="text-muted-ink">{className(item.classGroupId)} · {unitName(item)} · {teacherName(item.teacherId)}</p>
                  <p className="font-medium">{item.roomName}</p>
                </>}
                <ul className="list-disc space-y-1 pl-5">
                  {messages.map(message => <li key={message}>{message}</li>)}
                </ul>
              </article>)}
            </div>
          </details>}
        {preview.checks.length > 0 && <details className="planning-publication-details"><summary>Ver encontros ({preview.checks.length})</summary><div className="sgp-scroll">{preview.checks.map((item, index) => {
          const proposal = proposals.find(proposal => proposal.id === item.proposalId);
          return <p key={index}>{capabilityTitle(proposal)} · {new Date(item.startsAt).toLocaleDateString("pt-BR")} · {item.isOnline ? "EAD sem sala" : proposal?.roomName || "Sala não informada"}{!item.isOnline && item.existingOccupationId ? " · ocupação existente" : ""}{item.blocks.length ? ` · ${item.blocks.join("; ")}` : ""}</p>;
        })}</div></details>}
        </>}
        <div className="sgp-actions"><button type="button" className="course-secondary" disabled={busy} onClick={() => setPublicationIds(null)}>Cancelar</button><button type="button" className="course-primary" disabled={busy || !preview?.allowed || preview.revision !== plan.revision} onClick={async () => {
          if (!preview?.allowed || preview.revision !== plan.revision) return;
          if (preview.technicalReasons?.length && !await ask({ title: "Publicar com avisos técnicos?", message: `Os ambientes não atendem a todos os requisitos:\n${warnings.map(({ item, messages }) => `${capabilityTitle(item)} · ${item?.roomName ?? ""}\n${messages.map(message => `• ${message}`).join("\n")}`).join("\n\n")}\nDeseja publicar mesmo assim?`, confirmLabel: "Aceitar avisos e publicar" })) return;
          if (!mounted.current) return;
          await run(async () => {
          await post(`/semester-plans/${plan.id}/publish`, { confirm: true, expectedRevision: preview.revision, expectedSignature: preview.signature, acceptedTechnicalReasons: preview.technicalReasons, proposalIds: publicationIds });
          if (mounted.current) setPublicationIds(null);
          await reloadAgenda();
          }, "Planejamento publicado. O cronograma e a agenda foram atualizados.");
        }}>Confirmar publicação</button></div>
      </div>
  </Modal>;

  const previousProposals = proposals.filter(item => item.status === "Retirada").sort((a, b) => b.id - a.id);
  const replacedIds = new Set(history.filter(entry => entry.entityType === "PlanProposal" && entry.action === "Substituída").map(entry => entry.entityId));
  const planHistory = ready && plan && historyOpen && <Modal title="Histórico do planejamento" onClose={() => setHistoryOpen(false)} initialFocus="dialog" width="max-w-3xl" descriptionId="planning-history-description"
    footer={<button type="button" className="btn-secondary" onClick={() => setHistoryOpen(false)}>Fechar</button>}>
    <div className="space-y-6 text-sm leading-6 text-ink">
      <p id="planning-history-description" className="text-muted-ink">Consulte as versões anteriores e os eventos de {semester.name}. As propostas atuais continuam na lista de planejamentos.</p>
      <section aria-labelledby="planning-previous-heading" className="space-y-3">
        <h3 id="planning-previous-heading" className="font-semibold text-base">Versões anteriores</h3>
        {previousProposals.length === 0 ? <p className="text-muted-ink">Nenhuma versão anterior neste semestre.</p> : <ul className="space-y-3">{previousProposals.map(item => <li key={item.id} className="rounded-panel border border-line bg-canvas p-4 space-y-2 break-words [overflow-wrap:anywhere]">
          <div className="flex flex-wrap items-start justify-between gap-2"><h4 className="font-semibold">{item.capabilityName ?? `Proposta ${item.id}`}</h4><span className="rounded-lg border border-line bg-surface px-2 py-1 text-muted-ink">{replacedIds.has(String(item.id)) ? "Versão substituída" : "Proposta retirada"}</span></div>
          <p>{className(item.classGroupId)} · {data.assignments.find(a => a.id === item.assignmentId)?.disciplineName ?? `UC ${item.curricularUnitId}`}</p>
          {admin && <p>{teacherName(item.teacherId)}</p>}
          <p className="text-muted-ink">{item.roomName} · {item.shiftName} · {dateBR(item.startDate)} a {dateBR(item.endDate)}{item.workloadHours != null && ` · ${item.workloadHours} h`}</p>
          {item.rejectionReason && <p>Motivo da rejeição: {item.rejectionReason}</p>}
          <details><summary className="min-h-11 cursor-pointer py-2 font-medium rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-action)]">Ver dados da versão</summary>
            <div className="space-y-2 pt-2">
              {!!item.selectedDates?.length && <p>Datas: {item.selectedDates.map(dateBR).join(", ")}</p>}
              {item.weekdaysMask != null && <p>Dias: {["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].filter((_, day) => item.weekdaysMask! & (1 << day)).join(", ")}</p>}
              <p>{item.isEad ? (item.flexibleEad ? "EAD sem horário fixo." : "EAD com horário definido.") : "Presencial."}</p>
              {!!item.resources?.length && <ul>{item.resources.map(resource => <li key={resource.resourceCatalogItemId}>{resource.name} — {resource.quantity}</li>)}</ul>}
            </div>
          </details>
        </li>)}</ul>}
      </section>
      <section aria-labelledby="planning-events-heading" className="space-y-3">
      <h3 id="planning-events-heading" className="font-semibold text-base">Eventos registrados</h3>
      {history.length === 0 ? <p className="text-muted-ink">Sem eventos registrados.</p> : <ol className="space-y-3">{[...history].reverse().map((entry) => <li key={entry.id} className="border-l-2 border-line pl-4 break-words [overflow-wrap:anywhere]">
        {new Date(entry.createdAtUtc).toLocaleString("pt-BR")} · {entry.actorName} · {entry.action} · {entry.entityType} #{entry.entityId}{entry.reason ? ` · ${entry.reason}` : ""}
        {publishedDistribution(entry)?.map((item) => <p key={item.Id}>
          Proposta {item.Id}: {teacherName(item.TeacherId)} · {className(item.ClassGroupId)} · {data.rooms.find((row) => row.id === item.RoomId)?.name ?? `Ambiente ${item.RoomId}`} · {dateBR(item.StartDate)} a {dateBR(item.EndDate)} · {data.shifts.find((row) => row.id === item.ShiftId)?.name ?? `Turno ${item.ShiftId}`}
        </p>)}
      </li>)}</ol>}
      </section>
    </div>
    </Modal>;

  return <>
    <div className="planning-context">{semesterSelector}{createPlanButton}</div>
    {success && <div className="environment-notice" role="status"><Check size={16} /> {success}<button type="button" aria-label="Dispensar aviso" onClick={() => setSuccess("")}><X size={15} /></button></div>}
    {error && publicationIds === null && <div className="sgp-alert" role="alert"><div className="min-w-0"><PlanningMessages messages={error} /></div><button type="button" aria-label="Dispensar erro" onClick={() => setError("")}><X size={15} /></button></div>}
    {loading && <p role="status" className="sr-only">Carregando planejamento...</p>}
    {!loading && !loaded && <button type="button" className="course-secondary sgp-retry" onClick={() => void load(semesterId)}>Tentar novamente</button>}
    <div className="planning-tab-panel" id="planning-panel-reservations" role="region" aria-label={admin ? "Planejamentos para revisão" : "Meus planejamentos"}>
      <ReservationsTab composerVisible={composerVisible} semester={semester} user={user} occupations={agenda.items} loading={agenda.loading} onOpenBookings={onOpen && (id => onOpen("bookings", id))}>
      {proposalArea}{publicationArea}
      </ReservationsTab>{planHistory}
    </div>
    {publicationPreview}
    {publicationPreview && warningDetail && <Modal title={capabilityTitle(warningDetail)} width="max-w-2xl" onClose={() => setWarningDetail(null)}>
      <div className="space-y-4"><ProposalDetailsSummary item={warningDetail} context={{
        className: className(warningDetail.classGroupId), unitName: unitName(warningDetail), rejectionReason: null,
      }} /></div>
    </Modal>}
    {selectionReview}
    {admin && ready && plan && returning && <Modal title="Devolver para correção" width="max-w-lg" onClose={() => { if (!busy) setReturning(null); }}>
      <form className="space-y-4" onSubmit={event => {
        event.preventDefault();
        const reason = returning.reason.trim();
        if (!reason) return;
        setReturnError("");
        void run(async () => {
          await post(`/semester-plans/${plan.id}/proposals/${returning.proposalId}/decision?decision=reject`, { reason });
          if (mounted.current) setReturning(null);
        }, "Proposta devolvida para correção.", setReturnError);
      }}>
        <p className="break-words font-medium text-ink">{returning.name}</p>
        <Field label="Motivo da devolução">
          <textarea className="field" rows={3} maxLength={500} required disabled={busy} value={returning.reason}
            onChange={event => setReturning({ ...returning, reason: event.target.value })} />
        </Field>
        {returnError && <p role="alert" className="course-error">{returnError}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="btn-secondary" disabled={busy} onClick={() => setReturning(null)}>Cancelar</button>
          <button type="submit" className="btn-danger" disabled={busy || !returning.reason.trim()}>Devolver proposta</button>
        </div>
      </form>
    </Modal>}
    {ready && plan && withdrawal && <Modal title="Retirar proposta" width="max-w-lg"
      descriptionId="planning-withdrawal-description" onClose={() => { if (!busy) setWithdrawal(null); }}
      footer={<div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => setWithdrawal(null)}>Cancelar</button>
        <button type="button" className="btn-danger" disabled={busy} onClick={() => {
          setWithdrawalError("");
          void run(async () => {
            await post(`/semester-plans/${plan.id}/proposals/${withdrawal.proposalId}/withdraw`, { reason: withdrawal.reason.trim() });
            if (mounted.current) setWithdrawal(null);
          }, "Proposta retirada.", setWithdrawalError);
        }}>{busy ? "Retirando…" : "Confirmar retirada"}</button>
      </div>}>
      <div className="space-y-4">
        <p id="planning-withdrawal-description" className="text-sm text-muted-ink">A proposta sai da lista ativa e permanece no histórico.</p>
        <Field label="Motivo da retirada (opcional)">
          <textarea className="field" rows={3} maxLength={500} disabled={busy} value={withdrawal.reason}
            onChange={event => setWithdrawal({ ...withdrawal, reason: event.target.value })} />
        </Field>
        {withdrawalError && <p role="alert" className="course-error">{withdrawalError}</p>}
      </div>
    </Modal>}
  </>;
}
