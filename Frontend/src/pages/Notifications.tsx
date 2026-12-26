import { useEffect, useState, type ReactNode } from "react";
import { Bell, Check } from "lucide-react";
import { post, read } from "../lib/api";
import { useData } from "../lib/data";
import { resultMessage } from "../lib/utils";
import { Busy, Card, Empty, Notice, Title } from "../components/UI";
import { AuditHistory } from "../components/AuditHistory";
import type { Notification } from "../types";

export function NotificationItem({ row, onMark, openRelated, showHistory, toggleHistory, busy = false }: {
  row: Notification; onMark: (id: number) => void; openRelated: (type: string, id: number, semesterId?: number | null, teacherId?: string) => void;
  showHistory: boolean; toggleHistory: () => void; busy?: boolean;
}) {
  const canHistory = row.relatedId && (["Occupation", "Booking", "Loan"] as string[]).includes(row.relatedType ?? "");
  const canOpen = row.relatedId && (["Booking", "Loan"] as string[]).includes(row.relatedType ?? "");
  const canOpenPlanning = row.relatedId != null && (row.relatedType === "PlanProposal" || row.relatedType === "PlanReview") && row.relatedSemesterId != null;
  return <div className={"p-4 flex gap-3 items-start " + (row.readAtUtc ? "bg-surface" : "bg-canvas border-l-2 border-skybrand-600")}>
    <Bell size={18} className="text-skybrand-600 shrink-0 mt-0.5" aria-hidden="true" />
    <div className="flex-1 min-w-0 break-words">
      {canOpenPlanning ? <button type="button" className="block w-full rounded-control text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500" onClick={() => {
        if (!row.readAtUtc && !busy) onMark(row.id);
        openRelated(row.relatedType!, row.relatedId!, row.relatedSemesterId, row.relatedType === "PlanReview" ? row.actorId : undefined);
      }}>
        <span className="block text-xs font-semibold text-ink mb-1">{row.subject || "Aviso do ConectaSENAI"} · {row.readAtUtc ? "Lida" : "Não lida"}</span>
        <span className="block text-sm text-ink">{row.message}</span>
        <span className="mt-1.5 block text-xs font-medium underline text-ink">Abrir planejamento</span>
      </button> : <>
        <p className="text-xs font-semibold text-ink mb-1">{row.subject || "Aviso do ConectaSENAI"} · {row.readAtUtc ? "Lida" : "Não lida"}</p>
        <p className="text-sm text-ink">{row.message}</p>
      </>}
      <p className="text-xs text-muted-ink mt-1">Por {row.actorName} · {new Date(row.createdAtUtc).toLocaleString("pt-BR")}</p>
      {(canHistory || canOpen) && <div className="flex flex-wrap gap-3 mt-2">
        {canHistory && <button type="button" className="text-xs min-h-11 font-medium text-ink underline" aria-expanded={showHistory} onClick={toggleHistory}>{showHistory ? "Ocultar histórico" : "Ver histórico"}</button>}
        {canOpen && <button type="button" className="text-xs min-h-11 font-medium text-ink underline" onClick={() => openRelated(row.relatedType!, row.relatedId!)}>Abrir {row.relatedType === "Loan" ? "empréstimo" : "reserva"}</button>}
      </div>}
      {showHistory && canHistory && <div className="mt-3"><AuditHistory type={row.relatedType as "Occupation" | "Booking" | "Loan"} id={row.relatedId!} /></div>}
    </div>
    {!row.readAtUtc && <button type="button" disabled={busy} className="btn-secondary min-h-11 shrink-0 !px-2 !py-1.5" onClick={() => onMark(row.id)}><Check size={15} aria-hidden="true" />Lida</button>}
  </div>;
}

export function Notifications({ openRelated, renderHeader }: {
  openRelated: (type: string, id: number, semesterId?: number | null, teacherId?: string) => void;
  renderHeader?: (markAllButton: ReactNode) => ReactNode;
}) {
  const compact = Boolean(renderHeader);
  const { refreshRevision } = useData();
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [historyId, setHistoryId] = useState<number | null>(null);
  const [rows, setRows] = useState<Notification[]>([]),
    [error, setError] = useState("");
  async function load() {
    setLoading(true);
    try {
      setRows(await read<Notification[]>("/notifications"));
      setError("");
    } catch (e) {
      setError(resultMessage(e));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
  }, [refreshRevision]);
  async function mark(id: number) {
    if (busy) return;
    setBusy(true);
    try {
      await post(`/notifications/${id}/read`);
      await load();
      window.dispatchEvent(new Event("salagest:notifications-changed"));
    } catch (e) {
      setError(resultMessage(e));
    } finally {
      setBusy(false);
    }
  }
  async function markAll() {
    if (busy) return;
    setBusy(true);
    try {
      await post("/notifications/read-all");
      await load();
      window.dispatchEvent(new Event("salagest:notifications-changed"));
    } catch (e) {
      setError(resultMessage(e));
    } finally {
      setBusy(false);
    }
  }
  const markAllLabel = "Marcar todas como lidas";
  const markAllButton = <button type="button"
    className={compact ? "btn-secondary min-h-11 min-w-11 !p-2" : "btn-secondary"}
    aria-label={compact ? markAllLabel : undefined}
    title={compact ? markAllLabel : undefined}
    aria-busy={busy}
    disabled={busy || loading || !rows.some(row => !row.readAtUtc)}
    onClick={() => void markAll()}>
    <Check size={compact ? 18 : 15} aria-hidden="true" />
    {!compact && (busy ? "Marcando..." : markAllLabel)}
  </button>;
  return (
    <>
      {renderHeader ? renderHeader(markAllButton) : <Title
        title="Notificações" action={markAllButton}
        subtitle="Avisos sobre empréstimos, transferências e alterações que envolvem sua conta."
      />}
      {error && <div className="p-3 space-y-2"><Notice message={error} /><button type="button" className="btn-secondary" disabled={busy || loading} onClick={() => void load()}>Tentar novamente</button></div>}
      {loading && <Busy />}
      <Card className={compact ? "overflow-hidden !rounded-none !border-0 !shadow-none" : "overflow-hidden"}>
        {!loading && !error && rows.length === 0 ? (
          <Empty
            title="Sem notificações"
            text="Novos avisos aparecerão aqui."
          />
        ) : !loading && !error && rows.length > 0 ? (
          <div className="divide-y divide-line">
            {rows.map((row) => <NotificationItem key={row.id} row={row} onMark={(id) => void mark(id)}
              openRelated={openRelated} showHistory={historyId === row.id} busy={busy || loading}
              toggleHistory={() => setHistoryId(historyId === row.id ? null : row.id)} />)}
          </div>
        ) : null}
      </Card>
    </>
  );
}
