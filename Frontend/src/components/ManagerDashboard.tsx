import { useEffect, useState } from "react";
import { read } from "../lib/api";
import { useData } from "../lib/data";
import { comparisonPath, indicatorErrorMessage, indicatorPath, isSemesterIndicators, orderedRooms, settleCurrent, shiftDistribution, variationPoints,
  type RoomIndicator, type SemesterComparison, type SemesterIndicators } from "../lib/occupancyIndicators";
import { dateBR, localDate, roomKind } from "../lib/utils";
import { Busy, Card, Field, FilterBar, MetricCard, Modal, Notice, SectionHeading } from "./UI";
import { OperatingShiftEditor } from "./OperatingShiftEditor";
import { OccupancyBar } from "./OccupancyBar";

const hours = (value: number | null) => value === null ? "Não comprovada" :
  `${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 }).format(value)} h`;
const percent = (value: number | null) => value === null ? "Indeterminado" :
  `${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 }).format(value)}%`;
const provenPercent = (capacity: number | null, value: number | null) => percent(capacity === null || capacity <= 0 || value === null || !Number.isFinite(value) ? null : value);
const status = { Bottleneck: "Alta ocupação", Opportunity: "Baixa ocupação", Intermediate: "Ocupação moderada", Unknown: "Faltam dados para calcular" };
const needsAttention = (room: RoomIndicator) => room.capacityHours === null || room.unclassifiedOccupations > 0 || room.conflictPairs > 0 || room.warnings.length > 0;

function Summary({ report, semesterName }: { report: SemesterIndicators; semesterName?: string }) {
  const cards: { label: string; value: string; detail?: string; tone: "blue" | "violet" | "amber" | "emerald" | "rose" | "slate" }[] = [
    { label: "Ocupação do semestre", value: report.capacityHours === null || report.capacityHours <= 0 || report.occupancyPercent === null || !Number.isFinite(report.occupancyPercent) ? "Faltam dados" : percent(report.occupancyPercent), detail: "Parte das horas oferecidas que está ocupada", tone: "blue" },
    { label: "Horas sem reserva", value: report.capacityHours === null || report.availableHours === null ? "Faltam dados" : hours(report.availableHours), detail: "Consulte a agenda para confirmar datas e horários", tone: "blue" },
    { label: "Ambientes com pendências", value: String(report.rooms.filter(needsAttention).length), detail: `De ${report.rooms.length} ambientes analisados`, tone: "blue" },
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

function RoomLine({ room, code, onTimeline }: { room: RoomIndicator; code?: string | null; onTimeline: (roomId: number) => void }) {
  const known = room.capacityHours !== null && room.capacityHours > 0 && room.occupancyPercent !== null && Number.isFinite(room.occupancyPercent);
  return <article className="border-b border-line py-4 space-y-3 last:border-b-0">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0"><h3 className="font-semibold text-ink [overflow-wrap:anywhere]">{code ? `${code} · ` : ""}{room.roomName}</h3><p className="text-sm text-muted-ink">{roomKind(room.kind)}</p></div>
      <span className="pill bg-canvas text-ink">{known ? `${percent(room.occupancyPercent)} · ${status[room.classification]}` : "Faltam dados para calcular"}</span>
    </div>
    <OccupancyBar room={room} />
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-muted-ink">{known ? `${hours(room.availableHours)} sem reserva no semestre` : "Revise os turnos e o calendário deste ambiente."}</p>
      <button type="button" className="btn-secondary" onClick={() => onTimeline(room.roomId)}>Ver agenda</button>
    </div>
    <details className="text-sm"><summary className="cursor-pointer min-h-11 py-3 font-semibold text-muted-ink">Ver detalhes do ambiente</summary>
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
      {room.unclassifiedOccupations > 0 && <span>{room.unclassifiedOccupations} ocupação(ões) sem turno classificável</span>}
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

export function OccupancyView({ report, onTimeline, roomCodes = {}, semesterName, onConfigure }: { report: SemesterIndicators; onTimeline: (roomId: number) => void; onOpportunity?: (roomId: number) => void; roomCodes?: Record<number, string | null | undefined>; semesterName?: string; onConfigure?: (roomId: number) => void }) {
  const rooms = orderedRooms(report.rooms);
  const shifts = shiftDistribution(report);
  const maxShiftHours = Math.max(1, ...shifts.map((shift) => shift.occupied));
  const maxMonthHours = Math.max(1, ...report.months.map((month) => month.physicalOccupiedHours));
  const pending = rooms.filter(needsAttention);
  return <div className="space-y-5">
    <Summary report={report} semesterName={semesterName} />
    {(pending.length > 0 || report.warnings.length > 0) && <Card className="p-4 sm:p-5 space-y-3">
      <h2 className="section-title">Precisa de atenção</h2>
      {pending.map((room) => <div key={room.roomId} className="border-t border-line pt-3 text-sm space-y-2">
        <p className="font-semibold text-ink">{room.roomName}</p>
        {room.conflictPairs > 0 && <p className="text-ink">{room.conflictPairs} par(es) de ocupações com conflito. Confira a agenda.</p>}
        {room.capacityHours === null && <p className="text-muted-ink">Faltam dados para calcular a ocupação. Revise os turnos e o calendário.</p>}
        {room.unclassifiedOccupations > 0 && <p className="text-muted-ink">{room.unclassifiedOccupations} ocupação(ões) sem turno identificado.</p>}
        {room.warnings.map((warning) => <p key={warning} className="text-muted-ink">{warning}</p>)}
        <div className="flex flex-wrap gap-2"><button type="button" className="btn-secondary" onClick={() => onTimeline(room.roomId)}>Ver agenda</button>
          {room.capacityHours === null && onConfigure && <button type="button" className="btn-secondary" onClick={() => onConfigure(room.roomId)}>Configurar turnos</button>}</div>
      </div>)}
      {report.warnings.map((warning) => <p key={warning} className="text-sm text-muted-ink">{warning}</p>)}
    </Card>}
    <Card className="p-4 sm:p-5"><h2 className="section-title">Ambientes</h2>
      <p className="text-sm text-muted-ink mt-1">Ocupação no semestre selecionado. Consulte a agenda para escolher um horário.</p>
      <div className="mt-2">{rooms.length ? rooms.map((room) => <RoomLine key={room.roomId} room={room} code={roomCodes[room.roomId]} onTimeline={onTimeline} />) : <p className="text-sm text-muted-ink py-4">Nenhum ambiente para exibir.</p>}</div>
    </Card>
    <details className="card p-4 sm:p-5">
      <summary className="cursor-pointer min-h-11 py-3 font-semibold text-ink">Mais detalhes do semestre</summary>
      <div className="mt-4 space-y-4">
        <Card className="p-5"><SectionHeading title="Distribuição das datas ocupadas" subtitle={report.referenceDate ? `Data local da instituição: ${dateBR(report.referenceDate)}. Hoje é mostrado separadamente.` : "Data de referência não informada pela API."} />
          <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4 mt-4 text-sm">
            {[["Datas passadas", report.pastOccupiedRoomDays], ["Hoje", report.todayOccupiedRoomDays], ["Datas futuras", report.futureOccupiedRoomDays], ["Datas elegíveis sem ocupação", report.unoccupiedRoomDays]].map(([label, value]) =>
              <div key={label} className="rounded-lg border border-line bg-canvas p-3"><dt className="text-muted-ink">{label}</dt><dd className="font-bold text-ink mt-1">{value == null ? "Não informado" : `${value} dias-ambiente`}</dd></div>)}
          </dl><p className="muted mt-3">Reservas em datas passadas não comprovam aulas realizadas. Datas sem ocupação não incluem dias indisponíveis ou turnos não ofertados.</p>
        </Card>
        <Card className="p-5 space-y-2 text-sm text-muted-ink"><h3 className="section-title">Detalhes do cálculo</h3>
          <p>Horas ocupadas registradas: {hours(report.physicalOccupiedHours)}.</p>
          <p>Horas oferecidas: {hours(report.capacityHours)}. Horas sem reserva: {hours(report.availableHours)}.</p>
          <p>Dias-ambiente ocupados: {report.occupiedRoomDays ?? "Não informado"}. Dias-ambiente somam datas distintas por ambiente.</p>
          <p>{report.eligibleRoomDays ?? "Não informado"} dias-ambiente possíveis.</p>
          <p>Alta ocupação: acima de {percent(report.thresholds.bottleneckPercent)}. Baixa ocupação: abaixo de {percent(report.thresholds.opportunityPercent)}.</p>
          {report.outsideCapacityHours !== null && report.outsideCapacityHours > 0 && <p>Horas fora dos turnos e dias oferecidos: {hours(report.outsideCapacityHours)}. Não entram no percentual de ocupação.</p>}
        </Card>
        <div className="grid xl:grid-cols-2 gap-5">
          <Card className="p-5"><h3 className="section-title">Ocupação por turno</h3>
            <p className="text-xs text-muted-ink mt-1">Horas físicas dos turnos cadastrados. Capacidade e horas livres somente onde comprovadas.</p>
            {shifts.length ? shifts.map((shift) => <div key={shift.id} className="py-3 border-b border-line last:border-0 text-sm">
              <b>{shift.name}</b><p className="text-muted-ink mt-1">Ocupadas: {hours(shift.occupied)} · Disponíveis comprovadas: {shift.known ? hours(shift.available) : "Não comprovadas"}</p>
              <progress className="w-full h-2 mt-2 accent-sky-600" value={shift.occupied} max={maxShiftHours} aria-label={`${shift.name}: ${hours(shift.occupied)} ocupadas`} />
              {shift.unknown > 0 && <p className="text-xs text-ink">Capacidade parcial ou desconhecida em {shift.unknown} ambiente(s).</p>}
            </div>) : <p className="text-sm text-muted-ink mt-4">Sem distribuição por turno cadastrada.</p>}
          </Card>
          <Card className="p-5"><h3 className="section-title">Evolução da ocupação</h3>
            <p className="text-xs text-muted-ink mt-1">Horas programadas/ocupadas no período; datas futuras são registros, não aulas já realizadas.</p>
            {report.months.length ? report.months.map((month) => <div key={`${month.year}-${month.month}`} className="flex justify-between gap-3 py-3 border-b border-line last:border-0 text-sm">
              <div className="w-full"><div className="flex justify-between gap-3"><span className="capitalize">{new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(new Date(month.year, month.month - 1, 1))}</span>
                <b>{hours(month.physicalOccupiedHours)}</b></div>
                <progress className="w-full h-2 mt-2 accent-sky-600" value={month.physicalOccupiedHours} max={maxMonthHours} aria-label={`${month.month}/${month.year}: ${hours(month.physicalOccupiedHours)}`} /></div>
            </div>) : <p className="text-sm text-muted-ink mt-4">Sem distribuição mensal disponível.</p>}
          </Card>
        </div>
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

export function ManagerDashboard({ onTimeline, onOpportunity, onExport, onAgenda, admin = false }: { onTimeline: (semesterId: number, roomId: number) => void; onOpportunity: (semesterId: number, roomId: number) => void; onExport: (semesterId: number, secondSemesterId: number | null, roomId: number | null) => void; onAgenda?: () => void; admin?: boolean }) {
  const { data, revision } = useData();
  const [configuring, setConfiguring] = useState(false);
  const [configurationRoomId, setConfigurationRoomId] = useState("");
  const [indicatorRevision, setIndicatorRevision] = useState(0);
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
      setSemesterId(String((data.semesters.find((s) => s.startDate <= today && today <= s.endDate) ?? data.semesters[0]).id));
    }
  }, [data.semesters, semesterId]);
  const key = `${semesterId}|${roomId}|${revision}|${indicatorRevision}`;
  const compareKey = `${semesterId}|${secondId}|${roomId}|${revision}|${indicatorRevision}`;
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
    if (!semesterId || !secondId || semesterId === secondId) return;
    setCompareLoading(true); setCompareError(""); setComparison(null); setComparedKey("");
    const request = read<unknown>(comparisonPath(Number(semesterId), Number(secondId), roomId ? Number(roomId) : undefined))
      .then((value) => { const result = value as SemesterComparison; if (!result || !isSemesterIndicators(result.first) || !isSemesterIndicators(result.second)) throw new Error("A API retornou uma comparação incompleta."); return result; });
    void settleCurrent(request, () => active,
      (value) => { setComparison(value); setComparedKey(compareKey); },
      (reason) => setCompareError(indicatorErrorMessage(reason)), () => setCompareLoading(false));
    return () => { active = false; };
  }, [compareKey, semesterId, secondId, roomId]);
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-bold tracking-tight text-ink">Visão Geral</h1>
      <div className="flex flex-wrap gap-2">
        {onAgenda && <button type="button" className="btn-primary" onClick={onAgenda}>Ver agenda</button>}
        <button type="button" className="btn-secondary" disabled={!semesterId} onClick={() => onExport(Number(semesterId), secondId ? Number(secondId) : null, roomId ? Number(roomId) : null)}>Exportar relatórios</button>
      </div>
    </div>
    <FilterBar actions={<>
      <button type="button" className="btn-quiet" disabled={!semesterId || loading} onClick={() => setIndicatorRevision((value) => value + 1)}>Atualizar</button>

    </>}>
      <Field label="Semestre"><select className="field" value={semesterId} onChange={(e) => { setSemesterId(e.target.value); if (e.target.value === secondId) setSecondId(""); }}>
        <option value="">Selecione</option>{data.semesters.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select></Field>
      <Field label="Ambiente"><select className="field" value={roomId} onChange={(e) => setRoomId(e.target.value)}>
        <option value="">Todos</option>{data.rooms.map((r) => <option key={r.id} value={r.id}>{r.code ? `${r.code} · ` : ""}{r.name}</option>)}
      </select></Field>
    </FilterBar>
    {admin && configuring && semesterId && <Modal title="Turnos oferecidos por ambiente" onClose={() => setConfiguring(false)}>
      <OperatingShiftEditor key={semesterId} semesterId={Number(semesterId)} roomId={configurationRoomId} onSaved={() => setIndicatorRevision((value) => value + 1)} />
    </Modal>}
    {error && <Notice type="error" message={error} />}
    {loading && <Busy />}
    {report && loadedKey === key && !loading && !error && <OccupancyView report={report} onConfigure={admin ? (selectedRoom) => { setConfigurationRoomId(String(selectedRoom)); setConfiguring(true); } : undefined}
      semesterName={data.semesters.find((semester) => String(semester.id) === semesterId)?.name}
      roomCodes={Object.fromEntries(data.rooms.map((room) => [room.id, room.code]))}
      onTimeline={(selectedRoom) => onTimeline(Number(semesterId), selectedRoom)} onOpportunity={(selectedRoom) => onOpportunity(Number(semesterId), selectedRoom)} />}
    <details className="card p-4 sm:p-5"><summary className="cursor-pointer min-h-11 py-3 font-semibold text-ink">Comparar semestres</summary>
    <div className="pt-3"><Field label="Comparar com outro semestre"><select className="field" value={secondId} onChange={(e) => setSecondId(e.target.value)}>
      <option value="">Selecione</option>{data.semesters.filter((s) => String(s.id) !== semesterId).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
    </select></Field></div>
    {secondId && compareLoading && <Busy />}
    {secondId && compareError && <Notice type="error" message={compareError} />}
    {secondId && comparison && comparedKey === compareKey && !compareLoading && !compareError && <ComparisonView {...comparison}
      firstName={data.semesters.find((s) => String(s.id) === semesterId)?.name ?? semesterId}
      secondName={data.semesters.find((s) => String(s.id) === secondId)?.name ?? secondId} />}
    {!secondId && <p className="text-sm text-muted-ink mt-3">{data.semesters.length < 2 ? "Não há outro semestre cadastrado para comparar." : "Selecione outro semestre para comparar."}</p>}
    </details>
    {admin && <details className="card p-4 sm:p-5"><summary className="cursor-pointer min-h-11 py-3 font-semibold text-ink">Configurações</summary><button type="button" className="btn-secondary mt-3" disabled={!semesterId} onClick={() => { setConfigurationRoomId(roomId); setConfiguring(true); }}>Configurar turnos oferecidos</button></details>}
  </div>;
}
