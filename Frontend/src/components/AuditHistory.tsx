import { useEffect, useState } from "react";
import { read } from "../lib/api";
import { useData } from "../lib/data";
import { dateBR, dateTimeBR, resultMessage } from "../lib/utils";
import { Busy, Notice } from "./UI";

type AuditRow = {
  entityType?: string;
  id: number; action: string; actorName: string; createdAtUtc: string;
  beforeJson: string | null; afterJson: string | null; reason: string | null; details?: string | null;
};
type OccupationRow = {
  id: number; action: string; actorName: string; changedAtUtc: string; details: string;
  canUndo?: boolean; canRedo?: boolean;
  fromRoomId?: number | null; fromStartsAt?: string | null; fromEndsAt?: string | null;
  toRoomId?: number | null; toStartsAt?: string | null; toEndsAt?: string | null;
};

const labels: Record<string, string> = {
  TeacherId: "Instrutor", OwnerId: "Titular", BorrowerId: "Destinatário",
  ClassGroupId: "Turma", CurricularUnitId: "UC", CurricularCapabilityId: "Capacidade",
  ApprovedRoomId: "Ambiente aprovado", RoomId: "Ambiente", RoomOccupationId: "Ocupação",
  StartsAt: "Início", EndsAt: "Fim", Status: "Estado", Recurrence: "Recorrência",
  RepeatUntil: "Até", Weekday: "Dia da semana", PreferredShiftId: "Turno",
  MeetingsPerWeek: "Encontros por semana", ReservedCount: "Datas confirmadas",
  Name: "Nome", Location: "Local", Purpose: "Finalidade", Kind: "Tipo",
  Seats: "Lugares", Desks: "Mesas", Quantity: "Quantidade", OperationalQuantity: "Em operação",
  RamGb: "RAM (GB)", Tier: "Categoria", Active: "Ativo", HasProjector: "Projetor",
  ComputerGroups: "Grupos de computadores", Software: "Softwares", SoftwareId: "Software",
  InstalledQuantity: "Instalações", ReplacedOccupationIds: "Ocupações substituídas",
  HasTeacherComputer: "Computador docente", HasInternet: "Internet",
  OwnerDisposition: "Situação da turma titular", ReplacementOccupationId: "Ocupação substituta",
  ApprovedAtUtc: "Aprovado em", EndedAtUtc: "Encerrado em", Reason: "Motivo",
};

type ReverseChange = (changeId: number, action: "undo" | "redo") => void;

export function OccupationHistory({ id, onReverse }: { id: number; onReverse?: ReverseChange }) {
  return <details className="mt-4 border-t border-line pt-2">
    <summary className="cursor-pointer py-3 font-semibold text-ink">Histórico de alterações</summary>
    <AuditHistory type="Occupation" id={id} onReverse={onReverse} />
  </details>;
}

export function AuditHistory({ type, id, onReverse, scrollable = true }: { type: "Occupation" | "Booking" | "Loan" | "Assignment" | "Room"; id: number; onReverse?: ReverseChange; scrollable?: boolean }) {
  const { data, refreshRevision } = useData();
  const [rows, setRows] = useState<(AuditRow | OccupationRow)[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    setLoading(true);
    setError("");
    const path = type === "Occupation" ? "/occupations/" + id + "/history" : "/audit/" + type + "/" + id;
    read<(AuditRow | OccupationRow)[]>(path).then((result) => { if (current) setRows(result); })
      .catch((reason: unknown) => { if (current) { setRows([]); setError(resultMessage(reason)); } })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [type, id, refreshRevision]);

  function value(key: string, item: unknown): string {
    if (item === null || item === undefined) return "Não informado";
    if (typeof item === "boolean") return item ? "Sim" : "Não";
    if (Array.isArray(item)) return item.length ? item.map((part) => value(key, part)).join("; ") : "Nenhum";
    if (key === "TeacherId" || key === "OwnerId" || key === "BorrowerId")
      return data.teachers.find((teacher) => teacher.id === item)?.displayName ?? "Instrutor identificado no registro";
    if (key === "ClassGroupId") return data.classes.find((group) => group.id === item)?.name ?? "Turma nº " + item;
    if (key === "RoomId" || key === "ApprovedRoomId") return data.rooms.find((room) => room.id === item)?.name ?? "Ambiente nº " + item;
    if (key === "PreferredShiftId") return data.shifts.find((shift) => shift.id === item)?.name ?? "Turno nº " + item;
    if (typeof item === "object") return Object.entries(item).map(([field, part]) =>
      (labels[field] ?? field) + ": " + value(field, part)).join(", ");
    if ((key === "StartsAt" || key === "EndsAt") && typeof item === "string") return dateTimeBR(item);
    return String(item);
  }
  function snapshot(text: string | null, empty: string) {
    if (!text) return <span className="text-muted-ink">{empty}</span>;
    try {
      const fields = JSON.parse(text) as Record<string, unknown>;
      return <dl className="space-y-1">{Object.entries(fields).map(([key, item]) =>
        <div key={key}><dt className="inline font-medium">{labels[key] ?? key}: </dt><dd className="inline">{value(key, item)}</dd></div>)}</dl>;
    } catch { return <span className="text-muted-ink">Detalhes indisponíveis</span>; }
  }
  const transferDetails = (text: string) => text.replace(/Sala (\d+) -> sala (\d+)/, (_match, from, to) =>
    `${data.rooms.find(room => room.id === Number(from))?.name ?? `Sala #${from}`} → ${data.rooms.find(room => room.id === Number(to))?.name ?? `Sala #${to}`}`);
  function movementDetails(row: OccupationRow) {
    if (!row.fromRoomId || !row.fromStartsAt || !row.fromEndsAt || !row.toRoomId || !row.toStartsAt || !row.toEndsAt)
      return <p className="mt-2">{transferDetails(row.details)}</p>;

    const [movement, accepted] = row.details.split("; Avisos aceitos: ", 2);
    const reason = movement.split("; motivo: ", 2)[1];
    const warnings = accepted?.split(/; (?!necessári|maior RAM|quantidade|faltam|alunos)/i).filter(warning => {
      const ram = /^RAM exigida: (\d+) GB; maior RAM operacional disponível: (\d+) GB\.?$/i.exec(warning);
      return !ram || Number(ram[2]) < Number(ram[1]);
    }) ?? [];
    const recordedNames = /^(.+?) \(\d+\), .+? -> (.+?) \(\d+\), /.exec(movement);
    const slots = [
      { label: "Origem", roomId: row.fromRoomId, startsAt: row.fromStartsAt, endsAt: row.fromEndsAt, recordedName: recordedNames?.[1] },
      { label: "Destino", roomId: row.toRoomId, startsAt: row.toStartsAt, endsAt: row.toEndsAt, recordedName: recordedNames?.[2] },
    ];
    return <div className="mt-2 space-y-2">
      <dl className="grid gap-2 sm:grid-cols-2">{slots.map(slot => <div className="min-w-0 break-words" key={slot.label}>
        <dt className="text-xs text-muted-ink">{slot.label}</dt>
        <dd className="font-medium">{slot.recordedName ?? data.rooms.find(room => room.id === slot.roomId)?.name ?? "Ambiente indisponível"}</dd>
        <dd className="text-xs text-muted-ink">{dateBR(slot.startsAt)} · {slot.startsAt.slice(11, 16)}–{slot.endsAt.slice(11, 16)}</dd>
      </div>)}</dl>
      {reason && <p className="break-words"><strong>Motivo</strong> · {reason}</p>}
      {warnings.length > 0 && <details><summary className="min-h-11 cursor-pointer py-2 font-medium">Avisos aceitos ({warnings.length})</summary>
        <ul className="list-disc space-y-1 pl-5 text-muted-ink">{warnings.map((warning, index) => <li className="break-words" key={index}>{warning}</li>)}</ul>
      </details>}
    </div>;
  }

  if (loading) return <Busy />;
  if (error) return <Notice message={error} />;
  if (!rows.length) return <p className="text-sm text-muted-ink">Nenhuma alteração registrada para este item.</p>;
  return <ol className={`space-y-3 ${scrollable ? "max-h-80 overflow-y-auto" : ""}`}>{rows.map((row) => <li key={`${"beforeJson" in row ? row.entityType ?? type : "Occupation"}-${row.id}`} className="rounded-lg border border-line bg-surface p-3 text-sm text-ink">
    <strong>{row.action}</strong><span className="block text-xs text-muted-ink">{row.actorName} · {new Date("changedAtUtc" in row ? row.changedAtUtc : row.createdAtUtc).toLocaleString("pt-BR")}</span>
    {"beforeJson" in row ? <>
      {(row.beforeJson || row.afterJson || !row.details) && <div className="grid sm:grid-cols-2 gap-3 mt-2"><div><h4 className="font-semibold mb-1">Antes</h4>{snapshot(row.beforeJson, "Sem valores anteriores")}</div><div><h4 className="font-semibold mb-1">Depois</h4>{snapshot(row.afterJson, "Sem valores posteriores")}</div></div>}
      {row.details && <p className="mt-2">{transferDetails(row.details)}</p>}
      {row.reason && <p className="mt-2">Motivo: {row.reason}</p>}
    </> : <>{movementDetails(row)}
      {onReverse && row.canUndo && <button type="button" className="btn-secondary mt-2" onClick={() => onReverse(row.id, "undo")}>Desfazer movimentação</button>}
      {onReverse && row.canRedo && <button type="button" className="btn-secondary mt-2" onClick={() => onReverse(row.id, "redo")}>Refazer movimentação</button>}
    </>}
  </li>)}</ol>;
}
