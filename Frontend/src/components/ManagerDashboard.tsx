import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { read } from "../lib/api";
import { useData } from "../lib/data";
import { comparisonPath, indicatorErrorMessage, indicatorPath, isSemesterIndicators, orderedRooms, settleCurrent, shiftColor, shiftDistribution, variationPoints,
  type RoomIndicator, type SemesterComparison, type SemesterIndicators } from "../lib/occupancyIndicators";
import { localDate, roomKind } from "../lib/utils";
import { Busy, Card, Field, FilterBar, MetricCard, Modal, Notice } from "./UI";
import { OccupancyBar } from "./OccupancyBar";
import { InfoTooltip } from "./InfoTooltip";

const hours = (value: number | null) => value === null ? "Não comprovada" :
  `${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 }).format(value)} h`;
const percent = (value: number | null) => value === null ? "Indeterminado" :
  `${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 }).format(value)}%`;
const provenPercent = (capacity: number | null, value: number | null) => percent(capacity === null || capacity <= 0 || value === null || !Number.isFinite(value) ? null : value);
const status = { Bottleneck: "Alta ocupação", Opportunity: "Baixa ocupação", Intermediate: "Ocupação moderada", Unknown: "Faltam dados para calcular" };
function roomAlerts(room: RoomIndicator) {
  return [...new Set([
    ...(room.capacityHours === null ? ["Capacidade não comprovada"] : []),
    ...(room.conflictPairs > 0 && !room.warnings.some(warning => warning.includes("sobrepostas")) ? [`Conflitos de ocupação: ${room.conflictPairs}`] : []),
    ...(room.unclassifiedOccupations > 0 && !room.warnings.some(warning => warning.includes("sem turno")) ? [`Ocupações sem turno identificado: ${room.unclassifiedOccupations}`] : []),
    ...room.warnings,
  ])];
}

function Summary({ report, semesterName }: { report: SemesterIndicators; semesterName?: string }) {
  const cards: { label: string; value: string; detail?: string; tone: "blue" | "violet" | "amber" | "emerald" | "rose" | "slate" }[] = [
    { label: "Ocupação do semestre", value: report.capacityHours === null || report.capacityHours <= 0 || report.occupancyPercent === null || !Number.isFinite(report.occupancyPercent) ? "Faltam dados" : percent(report.occupancyPercent), detail: "Parte das horas oferecidas que está ocupada", tone: "blue" },
    { label: "Horas ocupadas", value: hours(report.physicalOccupiedHours), detail: "Horas físicas registradas", tone: "blue" },
    { label: "Horas sem reserva", value: report.capacityHours === null || report.availableHours === null ? "Faltam dados" : hours(report.availableHours), detail: "Consulte a agenda para confirmar datas e horários", tone: "blue" },
  ];
  return <section aria-label="Resumo do semestre" className="space-y-3">
    <h2 className="sr-only">{`Ocupação do semestre${semesterName ? ` · ${semesterName}` : ""}`}</h2>
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
      {cards.map((card) => <MetricCard key={card.label} {...card} tone="blue" />)}
    </div>
    {report.rooms.length === 0 && <Notice message="Nenhum ambiente cadastrado para este filtro." />}
    {report.rooms.length > 0 && report.physicalOccupiedHours === 0 && <p className="text-sm text-muted-ink">Sem ocupações registradas neste semestre. Zero horas registradas não comprova disponibilidade quando falta configuração.</p>}

  </section>;
}

function RoomLine({ room, code, onTimeline, semesterId, userId }: { room: RoomIndicator; code?: string | null; onTimeline: (roomId: number) => void; semesterId: number; userId: string }) {
  const known = room.capacityHours !== null && room.capacityHours > 0 && room.occupancyPercent !== null && Number.isFinite(room.occupancyPercent);
  const alerts = roomAlerts(room);
  const signature = alerts.length ? JSON.stringify([...alerts].sort()) : "";
  const storageKey = `salagest-room-alert:${userId}:${semesterId}:${room.roomId}`;
  const [dismissed, setDismissed] = useState(() => typeof window === "undefined" ? "" : sessionStorage.getItem(storageKey) ?? "");
  const detailsRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (dismissed && dismissed !== signature) {
      sessionStorage.removeItem(storageKey);
      setDismissed("");
    }
  }, [dismissed, signature, storageKey]);
  function dismissAlert() {
    sessionStorage.setItem(storageKey, signature);
    setDismissed(signature);
    detailsRef.current?.focus();
  }
  return <article className="border-b border-line py-4 space-y-3 last:border-b-0">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-1">
          <h3 className="min-w-0 font-semibold text-ink [overflow-wrap:anywhere]">{code ? `${code} · ` : ""}{room.roomName}</h3>
          {signature && dismissed !== signature && <span className="inline-flex items-center gap-1">
            <InfoTooltip label={`Pendências de ${room.roomName}`} variant="warning">
              <span className="space-y-1">{alerts.map(alert => <span key={alert} className="block">{alert}</span>)}</span>
            </InfoTooltip>
            <button type="button" aria-label={`Ocultar alerta de ${room.roomName}`} className="btn-quiet inline-flex min-h-10 min-w-10 items-center justify-center !p-1" onClick={dismissAlert}><X size={16} aria-hidden="true" /></button>
          </span>}
        </div>
        <p className="text-sm text-muted-ink">{roomKind(room.kind)}</p>
      </div>
      <span className="pill bg-canvas text-ink">{known ? `${percent(room.occupancyPercent)} · ${status[room.classification]}` : "Faltam dados para calcular"}</span>
    </div>
    <OccupancyBar room={room} />
    <div className={`flex flex-wrap items-center gap-3 ${known ? "justify-between" : "justify-end"}`}>
      {known && <p className="text-sm text-muted-ink">{hours(room.availableHours)} sem reserva no semestre</p>}
      <button type="button" className="btn-secondary" onClick={() => onTimeline(room.roomId)}>Ver agenda</button>
    </div>
    <details className="text-sm"><summary ref={detailsRef} className="cursor-pointer min-h-11 py-3 font-semibold text-muted-ink">Ver detalhes do ambiente</summary>
      <div className="space-y-3 pt-2"><RoomDetails room={room} showShifts={false} /></div>
    </details>
  </article>;
}

export function RoomDetails({ room, onTimeline, showShifts = true }: { room: RoomIndicator; onTimeline?: (roomId: number) => void; showShifts?: boolean }) {
  const within = room.occupiedWithinCapacityHours ?? (room.capacityHours !== null && room.availableHours !== null ? room.capacityHours - room.availableHours : null);
  return <>
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-ink">
      <span>Horas ocupadas na capacidade: {hours(room.capacityHours === null ? null : within)} / {hours(room.capacityHours)}</span>
      <span>Registros físicos: {hours(room.physicalOccupiedHours)}</span><span>Disponíveis: {hours(room.availableHours)}</span>
      {room.daysWithOccupations !== undefined && <span>Dias com ocupações: {room.daysWithOccupations}</span>}
      <span>Dias possíveis: {room.eligibleDays ?? "Não comprovados"}</span>
      <span>Dias livres: {room.unoccupiedDays ?? "Não comprovados"}</span>
      {room.occupiedEligibleDays != null && <span>Dias ocupados elegíveis: {room.occupiedEligibleDays}</span>}
      {room.unoccupiedSlots !== undefined && room.unoccupiedSlots !== null && <span>Turnos livres: {room.unoccupiedSlots}</span>}
      {room.outsideCapacityHours !== null && room.outsideCapacityHours > 0 && <span>Fora da capacidade letiva: {hours(room.outsideCapacityHours)}</span>}
      {roomAlerts(room).map(alert => <span key={alert}>{alert}</span>)}
      {onTimeline && <button type="button" className="text-skybrand-700 font-semibold underline focus-visible:outline focus-visible:outline-2" onClick={() => onTimeline(room.roomId)}>Ver cronograma</button>}
    </div>
    {showShifts && room.shifts.length > 0 && <div className="mt-2 grid gap-2 sm:grid-cols-3" aria-label={`Ocupação por turno de ${room.roomName}`}>
      {room.shifts.map((shift) => <div key={shift.shiftId} className="text-xs">
        <p>{shift.shiftName} · Taxa individual: {provenPercent(shift.capacityHours, shift.occupancyPercent)}</p>
        <span className="text-muted-ink">{hours(shift.occupiedHours)} ocupadas · {hours(shift.availableHours)} disponíveis</span>
      </div>)}
    </div>}
  </>;
}

export function OccupancyView({ report, onTimeline, roomCodes = {}, semesterName, userId = "" }: { report: SemesterIndicators; onTimeline: (roomId: number) => void; onOpportunity?: (roomId: number) => void; roomCodes?: Record<number, string | null | undefined>; semesterName?: string; userId?: string }) {
  const rooms = orderedRooms(report.rooms);
  const shifts = shiftDistribution(report);
  const maxMonthHours = Math.max(1, ...report.months.map((month) => month.physicalOccupiedHours));
  return <div className="space-y-5">
    <Summary report={report} semesterName={semesterName} />
    <Card className="p-4 sm:p-5"><h2 className="section-title">Ambientes</h2>
      <p className="text-sm text-muted-ink mt-1">Ocupação no semestre selecionado. Consulte a agenda para escolher um horário.</p>
      <div role={rooms.length >= 5 ? "region" : undefined} aria-label={rooms.length >= 5 ? "Lista de ambientes" : undefined}
        tabIndex={rooms.length >= 5 ? 0 : undefined} className={`mt-2 ${rooms.length >= 5 ? "max-h-[min(70dvh,36rem)] overflow-y-auto pr-2 rounded-control focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500" : ""}`}>
        {rooms.length ? rooms.map((room) => <RoomLine key={`${report.semesterId}:${room.roomId}`} room={room} code={roomCodes[room.roomId]} onTimeline={onTimeline} semesterId={report.semesterId} userId={userId} />) : <p className="text-sm text-muted-ink py-4">Nenhum ambiente para exibir.</p>}</div>
    </Card>
    <details className="card p-4 sm:p-5">
      <summary className="cursor-pointer min-h-11 py-3 font-semibold text-ink">Mais detalhes do semestre</summary>
      <div className="mt-3 grid gap-4 lg:grid-cols-2">
          <Card className="p-4 sm:p-5">
            <div className="flex items-center gap-2"><h3 className="section-title">Ocupação por turno</h3>
              <InfoTooltip label="Detalhes do cálculo da ocupação">
                <span className="block">Proporção de horas ocupadas na capacidade oferecida.</span>
                <span className="mt-2 block">Capacidade do semestre: {hours(report.capacityHours)}.</span>
                <span className="block">Alta ocupação: acima de {percent(report.thresholds.bottleneckPercent)}. Baixa: abaixo de {percent(report.thresholds.opportunityPercent)}.</span>
                {report.outsideCapacityHours != null && report.outsideCapacityHours > 0 && <span className="mt-2 block">Fora da oferta: {hours(report.outsideCapacityHours)}.</span>}
                {report.warnings.map(warning => <span key={warning} className="mt-2 block">{warning}</span>)}
              </InfoTooltip></div>
            {shifts.length ? shifts.map(shift => {
              const within = shift.capacity - shift.available;
              const known = shift.unknown === 0 && shift.capacity > 0 && within >= 0 && within <= shift.capacity;
              const rate = known ? 100 * within / shift.capacity : null;
              return <div key={shift.id} className="py-3 border-b border-line last:border-0 text-sm space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-ink">{shift.name}</span>
                  {rate !== null ? <strong className="tabular-nums text-ink">{percent(rate)}</strong> : <span className="flex items-center gap-1 text-xs text-muted-ink">{shift.unknown > 0 ? "Capacidade incompleta" : "Sem horas oferecidas"}
                    {shift.unknown > 0 && <InfoTooltip label={`Capacidade de ${shift.name}`} variant="warning">{shift.unknown} ambiente(s) sem capacidade comprovada.</InfoTooltip>}
                  </span>}
                </div>
                {rate !== null ? <>
                  <div role="img" aria-label={`${shift.name}: ${percent(rate)} de ocupação, ${hours(within)} ocupadas e ${hours(shift.available)} sem reserva`} className="flex h-3 overflow-hidden rounded-full border border-line" style={{ backgroundColor: "var(--color-shift-free)" }}>
                    <div style={{ width: `${rate}%`, backgroundColor: shiftColor(shift.name) }} />
                  </div>
                  <div className="flex flex-wrap justify-between gap-2 text-xs text-muted-ink"><span>{hours(within)} ocupadas</span><span>{hours(shift.available)} sem reserva</span></div>
                </> : <p className="text-xs text-muted-ink">{hours(shift.occupied)} registradas{shift.unknown > 0 && shift.known > 0 ? ` · ${hours(shift.available)} livres (parcial)` : ""}</p>}
              </div>;
            }) : <p className="text-sm text-muted-ink mt-4">Sem dados por turno.</p>}
          </Card>
          <Card className="p-4 sm:p-5"><div className="flex items-center gap-2"><h3 className="section-title">Horas ocupadas por mês</h3>
            <InfoTooltip label="Sobre as horas ocupadas por mês">Horas de ocupação registradas, inclusive futuras.</InfoTooltip></div>
            {report.months.length ? report.months.map((month) => <div key={`${month.year}-${month.month}`} className="flex justify-between gap-3 py-3 border-b border-line last:border-0 text-sm">
              <div className="w-full"><div className="flex justify-between gap-3"><span className="capitalize">{new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(new Date(month.year, month.month - 1, 1))}</span>
                <b>{hours(month.physicalOccupiedHours)}</b></div>
                <div role="img" aria-label={`${month.month}/${month.year}: ${hours(month.physicalOccupiedHours)} ocupadas`} className="mt-2 h-3 overflow-hidden rounded-full bg-canvas border border-line"><div className="h-full bg-[var(--color-action)]" style={{ width: `${month.physicalOccupiedHours / maxMonthHours * 100}%` }} /></div></div>
            </div>) : <p className="text-sm text-muted-ink mt-4">Sem dados mensais.</p>}
          </Card>
      </div>
    </details>
  </div>;
}

export function ComparisonView({ first, second, firstName, secondName }: SemesterComparison & { firstName: string; secondName: string }) {
  const change = variationPoints(first, second);
  return <Card className="p-5"><h3 className="section-title">Comparação entre semestres</h3>
    <p className="text-xs text-muted-ink mt-1">Cada semestre usa sua própria capacidade e configuração de turnos.</p>
    <div className="grid sm:grid-cols-2 gap-4 mt-4">{[[firstName, first], [secondName, second]].map(([name, value]) => {
      const report = value as SemesterIndicators;
      return <div key={name as string} className="rounded-panel border border-line bg-canvas p-4 text-sm space-y-2"><b className="text-base">{name as string}</b>
        <p>Ocupação: {provenPercent(report.capacityHours, report.occupancyPercent)}</p><p>Horas ocupadas: {hours(report.physicalOccupiedHours)}</p>
        <p>Horas disponíveis: {hours(report.availableHours)}</p><p>Capacidade: {hours(report.capacityHours)}</p>
        <p>Ambientes analisados: {report.rooms.length}</p><p>Sem capacidade comprovada: {report.roomsWithUnknownCapacity}</p>
        {report.capacityHours !== null && report.occupancyPercent !== null && <div role="img" aria-label={`${name as string}: ocupação ${percent(report.occupancyPercent)}`} className="h-2.5 rounded-full bg-navy-800 overflow-hidden">
          <div className="h-full bg-sky-500" style={{ width: `${Math.max(0, Math.min(100, report.occupancyPercent))}%` }} />
        </div>}
      </div>;
    })}</div>
    <p className="text-sm text-muted-ink mt-4">Variação da taxa: {change === null ? "Indeterminada; falta base comparável completa." : `${change > 0 ? "+" : ""}${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 }).format(change)} ponto(s) percentuais`}</p>
  </Card>;
}

export function ManagerDashboard({ onTimeline, onOpportunity, userId = "" }: { onTimeline: (semesterId: number, roomId: number) => void; onOpportunity: (semesterId: number, roomId: number) => void; onExport: (semesterId: number, secondSemesterId: number | null, roomId: number | null) => void; onAgenda?: () => void; admin?: boolean; userId?: string }) {
  const { data, revision } = useData();
  const [comparisonOpen, setComparisonOpen] = useState(false);
  const [semesterId, setSemesterId] = useState("");
  const [roomId, setRoomId] = useState("");
  const [secondId, setSecondId] = useState("");
  const [report, setReport] = useState<SemesterIndicators | null>(null);
  const [comparison, setComparison] = useState<SemesterComparison | null>(null);
  const [loadedKey, setLoadedKey] = useState("");
  const [comparedKey, setComparedKey] = useState("");
  const [error, setError] = useState("");
  const [compareError, setCompareError] = useState("");
  const [loading, setLoading] = useState(false);
  const [compareLoading, setCompareLoading] = useState(false);
  const inventoryPending = data.rooms.filter((room) => (!roomId || room.id === Number(roomId)) &&
    room.computerGroups.some((group) => group.operationalQuantity == null)).map((room) => room.name).join(", ");
  useEffect(() => {
    if (inventoryPending) console.warn(`Quantidade operacional de computadores não informada em: ${inventoryPending}. Confira o inventário em Ambientes; o cadastro de máquinas não comprova adequação técnica.`);
  }, [inventoryPending]);
  useEffect(() => {
    if (!semesterId && data.semesters.length) {
      const today = localDate(new Date());
      const current = data.semesters.find(s => s.startDate <= today && today <= s.endDate);
      // Os próximos semestres vêm do mais distante para o mais próximo.
      const next = data.semesters.filter(s => s.startDate > today).at(-1);
      setSemesterId(String((current ?? next ?? data.semesters[0]).id));
    }
  }, [data.semesters, semesterId]);
  const key = `${semesterId}|${roomId}|${revision}`;
  const compareKey = `${semesterId}|${secondId}|${roomId}|${revision}`;
  useEffect(() => {
    let active = true;
    if (!semesterId) return;
    setLoading(true); setError(""); setReport(null); setLoadedKey("");
    const request = read<unknown>(indicatorPath(Number(semesterId), roomId ? Number(roomId) : undefined))
      .then((value) => { if (!isSemesterIndicators(value)) throw new Error("A API retornou indicadores incompletos."); return value; });
    void settleCurrent(request, () => active,
      (value) => { setReport(value); setLoadedKey(key); },
      (reason) => setError(indicatorErrorMessage(reason)), () => setLoading(false));
    return () => { active = false; };
  }, [key, semesterId, roomId]);
  useEffect(() => {
    let active = true;
    if (!comparisonOpen || !semesterId || !secondId || semesterId === secondId) return;
    setCompareLoading(true); setCompareError(""); setComparison(null); setComparedKey("");
    const request = read<unknown>(comparisonPath(Number(semesterId), Number(secondId), roomId ? Number(roomId) : undefined))
      .then((value) => { const result = value as SemesterComparison; if (!result || !isSemesterIndicators(result.first) || !isSemesterIndicators(result.second)) throw new Error("A API retornou uma comparação incompleta."); return result; });
    void settleCurrent(request, () => active,
      (value) => { setComparison(value); setComparedKey(compareKey); },
      (reason) => setCompareError(indicatorErrorMessage(reason)), () => setCompareLoading(false));
    return () => { active = false; };
  }, [comparisonOpen, compareKey, semesterId, secondId, roomId]);
  return <div className="space-y-4">
    <h1 className="text-2xl font-bold tracking-tight text-ink">Visão Geral</h1>
    <FilterBar actions={<button type="button" className="btn-secondary ml-auto" aria-haspopup="dialog" disabled={!semesterId || data.semesters.length < 2} onClick={() => setComparisonOpen(true)}>Comparar semestres</button>}>
      <Field label="Semestre"><select className="field" value={semesterId} onChange={(e) => { setSemesterId(e.target.value); if (e.target.value === secondId) setSecondId(""); }}>
        <option value="">Selecione</option>{data.semesters.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select></Field>
      <Field label="Ambiente"><select className="field" value={roomId} onChange={(e) => setRoomId(e.target.value)}>
        <option value="">Todos</option>{data.rooms.map((r) => <option key={r.id} value={r.id}>{r.code ? `${r.code} · ` : ""}{r.name}</option>)}
      </select></Field>
    </FilterBar>
    {error && <Notice type="error" message={error} />}
    {loading && <Busy />}
    {report && loadedKey === key && !loading && !error && <OccupancyView report={report} userId={userId}
      semesterName={data.semesters.find((semester) => String(semester.id) === semesterId)?.name}
      roomCodes={Object.fromEntries(data.rooms.map((room) => [room.id, room.code]))}
      onTimeline={(selectedRoom) => onTimeline(Number(semesterId), selectedRoom)} onOpportunity={(selectedRoom) => onOpportunity(Number(semesterId), selectedRoom)} />}
    {comparisonOpen && <Modal title="Comparar semestres" width="max-w-3xl" onClose={() => setComparisonOpen(false)}>
    <div className="space-y-4">
    <p className="text-sm text-muted-ink">Semestre de referência: <strong className="text-ink">{data.semesters.find((s) => String(s.id) === semesterId)?.name}</strong></p>
    <Field label="Comparar com"><select className="field" value={secondId} onChange={(e) => setSecondId(e.target.value)}>
      <option value="">Selecione</option>{data.semesters.filter((s) => String(s.id) !== semesterId).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
    </select></Field>
    {secondId && compareLoading && <Busy />}
    {secondId && compareError && <Notice type="error" message={compareError} />}
    {secondId && comparison && comparedKey === compareKey && !compareLoading && !compareError && <ComparisonView {...comparison}
      firstName={data.semesters.find((s) => String(s.id) === semesterId)?.name ?? semesterId}
      secondName={data.semesters.find((s) => String(s.id) === secondId)?.name ?? secondId} />}
    </div>
    </Modal>}
  </div>;
}
