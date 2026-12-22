import { useEffect, useId, useRef } from "react";
import { Bell, X } from "lucide-react";
import { Notifications } from "../pages/Notifications";

export function NotificationPopover({ open, onOpenChange, unread, openRelated }: {
  open: boolean; onOpenChange: (open: boolean) => void; unread: number | null;
  openRelated: (type: string, id: number, semesterId?: number | null, teacherId?: string) => void;
}) {
  const id = useId();
  const area = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const change = useRef(onOpenChange);
  change.current = onOpenChange;
  const close = (restoreFocus = false) => {
    change.current(false);
    if (restoreFocus) trigger.current?.focus();
  };
  useEffect(() => {
    if (!open) return;
    closeButton.current?.focus();
    const outside = (event: PointerEvent) => {
      if (!area.current?.contains(event.target as Node)) change.current(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      change.current(false);
      trigger.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  return <div ref={area} className="relative" onBlur={event => {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node)) change.current(false);
  }}>
    <button ref={trigger} type="button" title="Notificações" aria-label={unread ? `Ver notificações: ${unread} não lidas` : "Ver notificações"}
      aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined}
      onClick={() => onOpenChange(!open)}
      className="rounded-xl min-w-11 min-h-11 flex items-center justify-center text-slate-200 hover:bg-white/10 relative focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-300">
      <Bell size={19} aria-hidden="true" />
      {unread !== null && unread > 0 && <span aria-hidden="true" className="absolute -right-1 -top-1 rounded-full bg-rose-600 text-white text-[10px] font-bold min-w-5 h-5 px-1 flex items-center justify-center">{unread > 99 ? "99+" : unread}</span>}
    </button>
    {open && <div id={id} role="dialog" aria-labelledby={`${id}-title`}
      className="fixed left-3 right-3 top-20 z-[60] max-h-[min(70dvh,32rem,calc(100dvh-6rem))] overflow-y-auto overscroll-contain rounded-panel border border-line bg-surface text-ink shadow-xl sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[26rem]">
      <Notifications openRelated={(type, relatedId, semesterId, teacherId) => { close(); openRelated(type, relatedId, semesterId, teacherId); }}
        renderHeader={markAllButton => <div className="flex items-center justify-between gap-3 border-b border-line p-4">
          <h2 id={`${id}-title`} className="text-base font-semibold text-ink">Notificações</h2>
          <div className="flex shrink-0 items-center gap-2">
            {markAllButton}
            <button ref={closeButton} type="button" aria-label="Fechar notificações" className="btn-secondary min-h-11 min-w-11 !p-2" onClick={() => close(true)}><X size={18} aria-hidden="true" /></button>
          </div>
        </div>} />
    </div>}
  </div>;
}
