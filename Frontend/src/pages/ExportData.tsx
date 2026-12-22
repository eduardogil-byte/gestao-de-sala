import { useEffect, useId, useRef, useState } from "react";
import { Busy, Card, Field, FilterBar, MetricCard, Notice, SectionHeading, Title } from "../components/UI";
import { ComparisonView } from "../components/ManagerDashboard";
import { downloadFile, read } from "../lib/api";
import { useData } from "../lib/data";
import { comparisonPath, indicatorErrorMessage, indicatorPath, isSemesterIndicators, orderedRooms,
  type SemesterComparison, type SemesterIndicators } from "../lib/occupancyIndicators";
import { resultMessage } from "../lib/utils";

type Report = "Ambientes" | "Softwares" | "Docentes" | "Catalogo" | "Turmas" | "Ocupacoes" | "Planejamento" | "Indicadores" | "Comparacao";
const choices: [Report, string, string][] = [
  ["Ambientes", "Ambientes e inventário", "Vagas, capacidade em horas no semestre e inventário."],
  ["Softwares", "Softwares e licenças", "Instalações, versões, licenças e vencimentos por ambiente."],
  ["Docentes", "Docentes e habilitações", "Formação, vínculos pedagógicos e carga horária por semestre."],
  ["Catalogo", "Catálogo pedagógico", "Cursos, módulos, UCs, capacidades, cargas horárias e requisitos."],
  ["Turmas", "Turmas e semestres", "Turmas, alunos, turnos, UCs e instrutores responsáveis."],
  ["Ocupacoes", "Ocupações efetivas", "Ocupações confirmadas no intervalo ou semestre escolhido."],
  ["Planejamento", "Capacidades do semestre", "Propostas com instrutor, turma, carga horária e período."],
  ["Indicadores", "Indicadores de ocupação", "Horas, dias e turnos livres por ambiente."],
  ["Comparacao", "Comparação entre semestres", "Indicadores dos dois semestres e variação da taxa de ocupação."],
];

const maxRangeDays = 370;
const semesterReports: Report[] = ["Ambientes", "Indicadores", "Planejamento", "Comparacao", "Turmas"];
const roomReports: Report[] = ["Ambientes", "Softwares", "Ocupacoes", "Planejamento", "Indicadores", "Comparacao"];
const dateFieldClass = "field [color-scheme:dark] [[data-theme=light]_&]:[color-scheme:light]";
const hours = (value: number | null) => value === null ? "Não comprovada" : `${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 }).format(value)} h`;
const percentage = (value: number | null, capacity: number | null) => value === null || capacity === null ? "Indeterminado" : `${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 }).format(value)}%`;

export function ExportData({ initial, onInstructorAgenda }: { initial?: { semesterId: number; secondSemesterId: number | null; roomId: number | null } | null; onInstructorAgenda?: () => void }) {
  const { data, loading: catalogLoading, error: catalogError, refreshRevision } = useData();
  const latestSemester = [...data.semesters].sort((a, b) => b.startDate.localeCompare(a.startDate) || b.endDate.localeCompare(a.endDate) || b.id - a.id)[0];
  const defaultSemester = latestSemester ? String(latestSemester.id) : "";
  const [report, setReport] = useState<Report>(initial?.secondSemesterId ? "Comparacao" : "Indicadores");
  const [semesterChoice, setSemester] = useState<string | null>(initial ? String(initial.semesterId) : null);
  const semester = semesterChoice ?? defaultSemester;
  const [secondSemester, setSecondSemester] = useState(initial?.secondSemesterId ? String(initial.secondSemesterId) : "");
  const [room, setRoom] = useState(initial?.roomId ? String(initial.roomId) : "");
  const [shift, setShift] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [analysisSemesterChoice, setAnalysisSemester] = useState<string | null>(initial ? String(initial.semesterId) : null);
  const analysisSemester = analysisSemesterChoice ?? defaultSemester;
  const [analysisRoom, setAnalysisRoom] = useState(initial?.roomId ? String(initial.roomId) : "");
  const [analysisSecond, setAnalysisSecond] = useState(initial?.secondSemesterId ? String(initial.secondSemesterId) : "");
  const [analysis, setAnalysis] = useState<SemesterIndicators | null>(null);
  const [comparison, setComparison] = useState<SemesterComparison | null>(null);
  const [loadedAnalysisKey, setLoadedAnalysisKey] = useState("");
  const [loadedComparisonKey, setLoadedComparisonKey] = useState("");
  const [analysisLoading, setAnalysisLoading] = useState(false);
  const [comparisonLoading, setComparisonLoading] = useState(false);
  const [analysisError, setAnalysisError] = useState("");
  const [comparisonError, setComparisonError] = useState("");
  const reportSelect = useRef<HTMLSelectElement>(null);
  const dateHelpId = useId();
  const description = choices.find((x) => x[0] === report)?.[2];
  const needsSemester = semesterReports.includes(report);
  const needsRange = report === "Ocupacoes" && !semester;
  const rangeDays = needsRange && from && to ? (Date.parse(to) - Date.parse(from)) / 86_400_000 : null;
  const dateError = rangeDays === null ? "" : rangeDays < 0 ? "A data final deve ser igual ou posterior à data inicial."
    : rangeDays > maxRangeDays ? `Escolha um intervalo de até ${maxRangeDays} dias.` : "";
  const canExport = !busy && (!needsSemester || !!semester) &&
    (report !== "Comparacao" || (!!secondSemester && secondSemester !== semester)) &&
    (!needsRange || (!!from && !!to && !dateError));
  const analysisKey = `${analysisSemester}|${analysisRoom}|${refreshRevision}`;
  const comparisonKey = `${analysisSemester}|${analysisSecond}|${analysisRoom}|${refreshRevision}`;
  const hasAnalysis = !!analysis && loadedAnalysisKey === analysisKey && !analysisLoading && !analysisError;
  const hasComparison = !!comparison && loadedComparisonKey === comparisonKey && !comparisonLoading && !comparisonError;
  useEffect(() => {
    if (!analysisSemester) { setAnalysis(null); setLoadedAnalysisKey(""); setAnalysisError(""); setAnalysisLoading(false); return; }
    let active = true;
    setAnalysis(null); setLoadedAnalysisKey(""); setAnalysisError(""); setAnalysisLoading(true);
    read<unknown>(indicatorPath(Number(analysisSemester), analysisRoom ? Number(analysisRoom) : undefined))
      .then((value) => {
        if (!isSemesterIndicators(value) || value.semesterId !== Number(analysisSemester)) throw new Error("A API retornou indicadores incompletos ou de outro semestre.");
        if (active) { setAnalysis(value); setLoadedAnalysisKey(analysisKey); }
      }).catch((cause) => { if (active) setAnalysisError(indicatorErrorMessage(cause)); })
      .finally(() => { if (active) setAnalysisLoading(false); });
    return () => { active = false; };
  }, [analysisKey, analysisSemester, analysisRoom]);
  useEffect(() => {
    if (!analysisSemester || !analysisSecond || analysisSemester === analysisSecond) {
      setComparison(null); setLoadedComparisonKey(""); setComparisonError(""); setComparisonLoading(false); return;
    }
    let active = true;
    setComparison(null); setLoadedComparisonKey(""); setComparisonError(""); setComparisonLoading(true);
    read<unknown>(comparisonPath(Number(analysisSemester), Number(analysisSecond), analysisRoom ? Number(analysisRoom) : undefined))
      .then((value) => {
        const result = value as SemesterComparison;
        if (!result || !isSemesterIndicators(result.first) || !isSemesterIndicators(result.second) ||
          result.first.semesterId !== Number(analysisSemester) || result.second.semesterId !== Number(analysisSecond))
          throw new Error("A API retornou uma comparação incompleta ou de outro semestre.");
        if (active) { setComparison(result); setLoadedComparisonKey(comparisonKey); }
      }).catch((cause) => { if (active) setComparisonError(indicatorErrorMessage(cause)); })
      .finally(() => { if (active) setComparisonLoading(false); });
    return () => { active = false; };
  }, [comparisonKey, analysisSemester, analysisSecond, analysisRoom]);

  useEffect(() => {
    setSuccess("");
    setError("");
  }, [report, semester, secondSemester, room, shift, from, to, status]);

  function useAnalysisFilters() {
    setReport(analysisSecond ? "Comparacao" : "Indicadores");
    setSemester(analysisSemester);
    setSecondSemester(analysisSecond);
    setRoom(analysisRoom);
    setError("");
    setSuccess("");
    reportSelect.current?.focus();
  }

  function removeComparison() {
    setSecondSemester("");
    setReport("Indicadores");
  }

  async function exportReport() {
    if (!canExport) return;
    const query = new URLSearchParams();
    if ((needsSemester || report === "Ocupacoes" || report === "Docentes") && semester) query.set("semesterId", semester);
    if (report === "Comparacao" && secondSemester) query.set("secondSemesterId", secondSemester);
    if (roomReports.includes(report) && room) query.set("roomId", room);
    if (report === "Ocupacoes" && shift) query.set("shiftId", shift);
    if (needsRange && from) query.set("from", from);
    if (needsRange && to) query.set("to", to);
    if (report === "Planejamento" && status) query.set("status", status);
    setBusy(true); setError(""); setSuccess("");
    try { await downloadFile(`/exports/${report}?${query.toString()}`); setSuccess("Arquivo Excel enviado ao navegador."); }
    catch (cause) { setError(resultMessage(cause)); }
    finally { setBusy(false); }
  }
  return <div className="space-y-6">
    <Title title="Relatórios e exportações" />
    <Card className="p-4 sm:p-5 space-y-4">
      <SectionHeading title="Exportar planilha Excel" />
      <Field label="Relatório">
        <select ref={reportSelect} className="field" value={report} disabled={busy} onChange={(e) => {
          const nextReport = e.target.value as Report;
          setReport(nextReport);
          if (nextReport !== "Comparacao") setSecondSemester("");
          if (semesterReports.includes(nextReport) && !semester) {
            setSemester(null);
            if (defaultSemester === secondSemester) setSecondSemester("");
          }
        }}>
          <optgroup label="Cadastros">{choices.slice(0, 5).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</optgroup>
          <optgroup label="Planejamento e ocupações">{choices.slice(5, 7).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</optgroup>
          <optgroup label="Indicadores">{choices.slice(7).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</optgroup>
        </select>
      </Field>
      <p className="muted">{description}</p>
      {report === "Docentes" && onInstructorAgenda && <button type="button" className="btn-secondary" onClick={onInstructorAgenda}>Ver carga horária na agenda</button>}
      <FilterBar embedded>
        {(needsSemester || report === "Ocupacoes" || report === "Docentes") && <Field label={report === "Comparacao" ? "Primeiro semestre" : report === "Ocupacoes" || report === "Docentes" ? "Semestre (opcional)" : "Semestre"}>
          <select className="field" value={semester} disabled={busy} onChange={(e) => {
            setSemester(e.target.value);
            if (e.target.value === secondSemester) setSecondSemester("");
          }}>
            <option value="">{report === "Ocupacoes" ? "Usar intervalo de datas" : report === "Docentes" ? "Somente cadastro" : "Selecione"}</option>
            {data.semesters.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>}
        {report === "Comparacao" && <Field label="Segundo semestre">
          <select className="field" value={secondSemester} disabled={busy || !semester} onChange={(e) => {
            if (e.target.value === "") removeComparison();
            else setSecondSemester(e.target.value);
          }}>
            <option value="">{secondSemester ? "Sem comparação" : "Selecione"}</option>
            {data.semesters.filter((s) => String(s.id) !== semester).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>}
        {needsRange && <>
          <Field label="Data inicial"><input type="date" className={dateFieldClass} value={from} disabled={busy}
            aria-describedby={dateHelpId} onChange={(e) => setFrom(e.target.value)} /></Field>
          <div className="min-w-0">
            <Field label="Data final"><input type="date" className={dateFieldClass} value={to} disabled={busy}
              aria-describedby={dateHelpId} aria-invalid={!!dateError} onChange={(e) => setTo(e.target.value)} /></Field>
            <p id={dateHelpId} role={dateError ? "alert" : undefined}
              className={dateError ? "mt-1.5 text-sm text-[var(--color-remove-ink)]" : "muted mt-1.5"}>
              {dateError || `Intervalo de até ${maxRangeDays} dias.`}
            </p>
          </div>
        </>}
        {roomReports.includes(report) && <Field label="Ambiente (opcional)">
          <select className="field" value={room} disabled={busy} onChange={(e) => setRoom(e.target.value)}>
            <option value="">Todos os ambientes</option>{data.rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </Field>}
        {report === "Ocupacoes" && <Field label="Turno (opcional)"><select className="field" value={shift} disabled={busy} onChange={(e) => setShift(e.target.value)}>
          <option value="">Todos</option>{data.shifts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></Field>}
        {report === "Planejamento" && <Field label="Estado da proposta (opcional)">
          <select className="field" value={status} disabled={busy} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Todos</option><option value="Rascunho">Rascunhos</option><option value="Enviada">Enviadas</option>
            <option value="Aprovada">Aprovadas</option><option value="Rejeitada">Rejeitadas</option><option value="Publicada">Publicadas</option>
          </select>
        </Field>}
      </FilterBar>
      {catalogLoading && <Busy />}{catalogError && <Notice message={catalogError} />}
      {needsSemester && !catalogLoading && !catalogError && data.semesters.length === 0 && <p className="muted">Nenhum semestre cadastrado.</p>}
      {error && <Notice message={error} />}
      {success && <Notice type="success" message={success} />}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button type="button" className="btn-primary" disabled={!canExport} onClick={() => void exportReport()}>
          {busy ? "Gerando arquivo..." : "Exportar Excel"}
        </button>
        <p className="muted">Até 10.000 linhas por relatório.</p>
      </div>
    </Card>
    <Card className="p-4 sm:p-5 space-y-4">
      <SectionHeading title="Análise de ocupação" action={
        (analysisSecond ? hasComparison : hasAnalysis) &&
        <button type="button" className="btn-secondary" disabled={busy} onClick={useAnalysisFilters}>Usar filtros na exportação</button>
      } />
      <FilterBar embedded>
        <Field label="Semestre da análise"><select className="field" value={analysisSemester} onChange={(event) => {
          setAnalysisSemester(event.target.value); if (event.target.value === analysisSecond) setAnalysisSecond("");
        }}><option value="">Selecione</option>{data.semesters.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
        <Field label="Ambiente da análise"><select className="field" value={analysisRoom} onChange={(event) => setAnalysisRoom(event.target.value)}>
          <option value="">Todos os ambientes</option>{data.rooms.map((item) => <option key={item.id} value={item.id}>{item.code ? `${item.code} · ` : ""}{item.name}</option>)}
        </select></Field>
        <Field label="Comparar com"><select className="field" value={analysisSecond} disabled={!analysisSemester} onChange={(event) => {
          const next = event.target.value;
          if (!busy && !next && analysisSecond && report === "Comparacao" && semester === analysisSemester && secondSemester === analysisSecond) removeComparison();
          setAnalysisSecond(next);
        }}>
          <option value="">Sem comparação</option>{data.semesters.filter((item) => String(item.id) !== analysisSemester).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></Field>
      </FilterBar>
      {analysisLoading && <Busy />}{analysisError && <Notice message={analysisError} />}
      {analysis && hasAnalysis && <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4 [&_.tabular-nums]:text-lg sm:[&_.tabular-nums]:text-2xl [&_.tabular-nums]:[overflow-wrap:anywhere]">
          <MetricCard label="Ocupação" value={percentage(analysis.occupancyPercent, analysis.capacityHours)} tone={analysis.capacityHours === null ? "slate" : "blue"} />
          <MetricCard label="Horas ocupadas" value={hours(analysis.physicalOccupiedHours)} tone="violet" />
          <MetricCard label="Capacidade" value={hours(analysis.capacityHours)} tone="blue" />
          <MetricCard label="Horas disponíveis" value={hours(analysis.availableHours)} tone="emerald" />
        </div>
        {analysis.roomsWithUnknownCapacity > 0 && <Notice type="info" message={analysis.roomsWithUnknownCapacity === 1
          ? "1 ambiente sem capacidade comprovada." : `${analysis.roomsWithUnknownCapacity} ambientes sem capacidade comprovada.`} />}
        {analysis.warnings.map((warning) => <Notice key={warning} type="info" message={warning} />)}
        <div className="space-y-3">
          <h3 className="section-title">Ocupação por ambiente</h3>
          {analysis.rooms.length ? <div className="grid gap-3">{orderedRooms(analysis.rooms).map((item) => {
            const code = data.rooms.find((room) => room.id === item.roomId)?.code;
            return <div key={item.roomId} className="rounded-panel border border-line p-4 space-y-2">
              <div className="flex flex-wrap justify-between gap-2"><strong className="text-ink [overflow-wrap:anywhere]">{code ? `${code} · ` : ""}{item.roomName}</strong><span className="pill bg-navy-800 text-ink">{percentage(item.occupancyPercent, item.capacityHours)}</span></div>
              <p className="muted">Ocupadas: {hours(item.physicalOccupiedHours)} · Capacidade: {hours(item.capacityHours)} · Disponíveis: {hours(item.availableHours)}</p>
              {item.capacityHours !== null && item.occupancyPercent !== null && <div role="img" aria-label={`${item.roomName}: ocupação ${percentage(item.occupancyPercent, item.capacityHours)}`} className="h-2 rounded-full bg-navy-800 overflow-hidden"><div className="h-full bg-sky-500" style={{ width: `${Math.max(0, Math.min(100, item.occupancyPercent))}%` }} /></div>}
              {item.warnings.map((warning) => <p key={warning} className="rounded-control bg-amber-50 px-3 py-2 text-sm text-amber-800">{warning}</p>)}
            </div>;
          })}</div> : <p className="muted">Nenhum ambiente retornado para este filtro.</p>}
        </div>
      </div>}
      {analysisSecond && comparisonLoading && <Busy />}{analysisSecond && comparisonError && <Notice message={comparisonError} />}
      {analysisSecond && comparison && hasComparison && <ComparisonView {...comparison}
        firstName={data.semesters.find((item) => String(item.id) === analysisSemester)?.name ?? analysisSemester}
        secondName={data.semesters.find((item) => String(item.id) === analysisSecond)?.name ?? analysisSecond} />}
    </Card>
  </div>;
}
