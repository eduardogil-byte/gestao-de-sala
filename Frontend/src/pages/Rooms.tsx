import { useEffect, useRef, useState } from "react";
import {
  Copy,
  HardDrive,
  AppWindow,
  Plus,
  Search,
  Settings2,
  ChevronDown,
  SlidersHorizontal,
} from "lucide-react";
import type { ResourceCatalogItem, Room, RoomInventory, RoomResource, Software, User } from "../types";
import { SoftwareEditor } from "../components/SoftwareEditor";
import { useData } from "../lib/data";
import { post, put, read } from "../lib/api";
import { RoomInventoryFields } from "../components/RoomInventoryFields";
import { matchingRoomResources, matchesRoomInventory, operationalRoomComputers } from "../components/RoomPickerControls";
import { InfoTooltip } from "../components/InfoTooltip";
import { OperatingShiftEditor } from "../components/OperatingShiftEditor";
import { ResourceCatalogManager } from "../components/ResourceCatalogManager";
import { defaultOperatingShifts, type OfferedShift } from "../lib/operatingShifts";
import { indicatorPath, isBottleneck, isSemesterIndicators, type SemesterIndicators } from "../lib/occupancyIndicators";
import { resultMessage, roomDetailsTitle, roomKind } from "../lib/utils";
import {
  Busy,
  Card,
  Checkbox,
  Empty,
  Field,
  MetricCard,
  Modal,
  Notice,
  SectionHeading,
  SubmitButton,
  Title,
  useConfirmation,
} from "../components/UI";

type RoomInput = Omit<Room, "id" | "desks"> & { resources: RoomResource[] };
const stated = (value: string | null | undefined) => value?.trim() || "Não informado";
const yesNoUnknown = (value: boolean | null | undefined) => value == null ? "Não informado" : value ? "Sim" : "Não";
const emptyRoom: RoomInput = {
  code: "",
  name: "",
  location: "",
  purpose: "",
  kind: "Comum",
  seats: 30,
  hasProjector: false,
  hasTeacherComputer: false,
  hasInternet: false,
  active: true,
  computerGroups: [],
  resources: [],
};
export function Rooms({ user, onImport }: { user: User; onImport?: (kind: "Ambientes" | "Recursos") => void }) {
  const confirm = useConfirmation();
  const openingRequest = useRef(0);
  const persistedSoftware = useRef<Record<number, number[]>>({});
  const [opening, setOpening] = useState(false);
  const [removedGroupIds, setRemovedGroupIds] = useState<number[]>([]);
  const [removedSoftwareIds, setRemovedSoftwareIds] = useState<Record<number, number[]>>({});
  const admin = user.roles.includes("Admin");
  const { data, reload, loading: catalogLoading, error: catalogError, refreshRevision } = useData();
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState("");
  const [status, setStatus] = useState("");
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
  const [semesterId, setSemesterId] = useState("");
  const [operatingShiftsOpen, setOperatingShiftsOpen] = useState(false);
  const [editSemesterId, setEditSemesterId] = useState("");
  const [editShifts, setEditShifts] = useState<OfferedShift[] | null>(null);
  const [editShiftsError, setEditShiftsError] = useState("");
  const [indicatorRefresh, setIndicatorRefresh] = useState(0);
  const [indicators, setIndicators] = useState<SemesterIndicators | null>(null);
  const [indicatorState, setIndicatorState] = useState<"idle" | "loading" | "error">("idle");
  const [offeredShifts, setOfferedShifts] = useState<Record<number, OfferedShift[] | null>>({});
  const [detail, setDetail] = useState<{ room: Room; inventory: RoomInventory } | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [duplicateSource, setDuplicateSource] = useState("");
  const [form, setForm] = useState<RoomInput | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [softwareName, setSoftwareName] = useState("");
  const [editingSoftware, setEditingSoftware] = useState<Software | null>(null);
  const [softwareBusy, setSoftwareBusy] = useState(false);
  const [softwareSuccess, setSoftwareSuccess] = useState("");
  const [softwareSearch, setSoftwareSearch] = useState("");
  const [resourceCatalog, setResourceCatalog] = useState<ResourceCatalogItem[]>([]);
  const [resourceCatalogError, setResourceCatalogError] = useState("");
  async function refreshResourceCatalog() {
    const items = await read<ResourceCatalogItem[]>("/resource-catalog");
    setResourceCatalog(items);
    setResourceCatalogError("");
  }
  useEffect(() => {
    let active = true;
    read<ResourceCatalogItem[]>("/resource-catalog").then((items) => { if (active) { setResourceCatalog(items); setResourceCatalogError(""); } })
      .catch((cause) => { if (active) setResourceCatalogError(resultMessage(cause)); });
    return () => { active = false; };
  }, [refreshRevision]);
  const set = <K extends keyof RoomInput>(k: K, v: RoomInput[K]) =>
    setForm((prev) => (prev ? { ...prev, [k]: v } : prev));
  const groups = form?.computerGroups || [];
  useEffect(() => {
    setEditShifts(null); setEditShiftsError("");
    if (!form || !editing || !editSemesterId) return;
    let active = true;
    read<OfferedShift[]>(`/semesters/${editSemesterId}/rooms/${editing}/operating-shifts`)
      .then(rows => {
        if (!Array.isArray(rows) || rows.some(row => !data.shifts.some(shift => shift.id === row.shiftId) ||
          !Number.isInteger(row.weekdaysMask) || row.weekdaysMask < 1 || row.weekdaysMask > 127))
          throw new Error("Não foi possível carregar os turnos deste ambiente.");
        if (active) setEditShifts(rows.length ? rows : defaultOperatingShifts(data.shifts));
      })
      .catch(cause => { if (active) setEditShiftsError(resultMessage(cause)); });
    return () => { active = false; };
  }, [!!form, editing, editSemesterId, data.shifts]);
  useEffect(() => {
    if (!admin || !semesterId) { setIndicators(null); setIndicatorState("idle"); return; }
    let active = true;
    setIndicators(null); setIndicatorState("loading");
    read<unknown>(indicatorPath(Number(semesterId))).then((value) => {
      if (!isSemesterIndicators(value) || value.semesterId !== Number(semesterId)) throw new Error("Indicadores de outro semestre ou incompletos.");
      if (active) { setIndicators(value); setIndicatorState("idle"); }
    }).catch(() => { if (active) setIndicatorState("error"); });
    return () => { active = false; };
  }, [admin, semesterId, indicatorRefresh, refreshRevision]);
  useEffect(() => {
    if (!admin || !semesterId) { setOfferedShifts({}); return; }
    let active = true;
    setOfferedShifts({});
    const rooms = data.rooms;
    void (async () => {
      for (let start = 0; start < rooms.length; start += 8) {
        const batch = await Promise.all(rooms.slice(start, start + 8).map(async (room) => {
          try {
            const rows = await read<OfferedShift[]>(`/semesters/${semesterId}/rooms/${room.id}/operating-shifts`);
            if (!Array.isArray(rows) || rows.some((row) => !Number.isInteger(row.shiftId) || !Number.isInteger(row.weekdaysMask) || row.weekdaysMask < 1 || row.weekdaysMask > 127))
              return [room.id, null] as const;
            return [room.id, rows] as const;
          } catch { return [room.id, null] as const; }
        }));
        if (!active) return;
        setOfferedShifts((current) => ({ ...current, ...Object.fromEntries(batch) }));
      }
    })();
    return () => { active = false; };
  }, [admin, semesterId, data.rooms, indicatorRefresh, refreshRevision]);
  async function showDetail(room: Room) {
    const request = ++openingRequest.current;
    setDetail(null); setDetailLoading(true); setError("");
    try {
      const inventory = await read<RoomInventory>(`/rooms/${room.id}/inventory`);
      if (request === openingRequest.current) setDetail({ room, inventory });
    } catch (cause) { if (request === openingRequest.current) setError(resultMessage(cause)); }
    finally { if (request === openingRequest.current) setDetailLoading(false); }
  }
  async function open(room?: Room, duplicate = false) {
    const request = ++openingRequest.current;
    setError(""); setForm(null); setOpening(true);
    setRemovedGroupIds([]); setRemovedSoftwareIds({});
    try {
      const inventory = room ? await read<RoomInventory>(`/rooms/${room.id}/inventory`) : { computerGroups: [], resources: [] };
      if (request !== openingRequest.current) return;
      persistedSoftware.current = duplicate ? {} : Object.fromEntries(inventory.computerGroups.filter((g) => g.id != null)
        .map((g) => [g.id!, g.software.map((s) => s.softwareId)]));
      setEditing(duplicate ? null : room?.id ?? null);
      setDuplicateSource(duplicate ? room?.name ?? "" : "");
      setEditSemesterId(semesterId || [...data.semesters].sort((a, b) => b.startDate.localeCompare(a.startDate))[0]?.id.toString() || "");
      if (room && duplicate) {
        const { id, desks, computerGroups, resources, ...general } = room;
        setForm({ ...general, code: "", name: "", computerGroups: inventory.computerGroups.map(({ id, software, ...group }) => ({
          ...group, software: software.map(item => ({ ...item, licenseQuantity: null, licenseExpiresOn: null })),
        })), resources: inventory.resources.map(({ id, ...resource }) => ({ ...resource, licenseExpiresOn: null, warrantyExpiresOn: null })) });
      } else setForm(room ? { ...room, ...inventory } : { ...emptyRoom, computerGroups: [], resources: [] });
    } catch (cause) { if (request === openingRequest.current) setError(resultMessage(cause)); }
    finally { if (request === openingRequest.current) setOpening(false); }
  }
  async function removeGroup(index: number) {
    const group = groups[index];
    if (!await confirm({ title: "Remover grupo de computadores", message: `O grupo ${group.description || index + 1} e suas instalações serão removidos ao salvar. O histórico de auditoria será preservado.`, confirmLabel: "Remover grupo", danger: true })) return;
    if (group.id) setRemovedGroupIds((ids) => [...ids, group.id!]);
    set("computerGroups", groups.filter((_, i) => i !== index));
  }
  async function removeSoftware(index: number, softwareId: number) {
    const group = groups[index];
    if (!await confirm({ title: "Remover software do grupo", message: "A instalação e os dados de licença deste software serão removidos do grupo ao salvar. O catálogo de softwares e o histórico serão preservados.", confirmLabel: "Remover software", danger: true })) return;
    if (group.id && persistedSoftware.current[group.id]?.includes(softwareId))
      setRemovedSoftwareIds((ids) => ({ ...ids, [group.id!]: [...new Set([...(ids[group.id!] ?? []), softwareId])] }));
    set("computerGroups", groups.map((g, i) => i === index ? { ...g, software: g.software.filter((s) => s.softwareId !== softwareId) } : g));
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!form || (editing && editSemesterId && data.shifts.length > 0 && (!editShifts?.length || editShiftsError))) return;
    setBusy(true);
    setError("");
    try {
      const { computerGroups, resources, ...room } = form;
      delete (room as Partial<Room>).desks;
      const body = {
        ...room,
        ...(editing && editSemesterId && editShifts?.length ? {
          operatingShifts: { semesterId: Number(editSemesterId), shifts: editShifts },
        } : {}),
        computerGroups: [],
        inventory: {
          computerGroups: computerGroups.map(({ id, software, ...details }) => ({
            id: id ?? null,
            details: { ...details, operationalQuantity: details.operationalQuantity ?? null },
            software: software.map((s) => ({ ...s, licenseQuantity: s.licenseQuantity ?? null, licenseExpiresOn: s.licenseExpiresOn || null })),
            removedSoftwareIds: (id ? removedSoftwareIds[id] ?? [] : []).filter((id) => !software.some((s) => s.softwareId === id)),
          })),
          resources: resources.map(({ id, ...details }) => ({ id: id ?? null, details })),
          removedGroupIds,
        },
      };
      if (editing) await put(`/rooms/${editing}`, body);
      else await post("/rooms", body);
      await reload();
      setIndicatorRefresh(value => value + 1);
      setForm(null);
    } catch (e) {
      setError(resultMessage(e));
    } finally {
      setBusy(false);
    }
  }
  async function addSoftware(e: React.FormEvent) {
    e.preventDefault();
    setSoftwareBusy(true);
    setError("");
    setSoftwareSuccess("");
    try {
      await post("/software", { name: softwareName });
      setSoftwareName("");
      await reload();
      setSoftwareSuccess("Software adicionado ao catálogo.");
    } catch (e) {
      setError(resultMessage(e));
    } finally {
      setSoftwareBusy(false);
    }
  }
  const list = data.rooms.filter(
    (r) =>
      (!kind || r.kind === kind) &&
      (!status || (status === "active") === r.active) &&
      matchesRoomInventory(r, search),
  );
  const matchedResources = (room: Room) => matchingRoomResources(room, search).slice(0, 3).join(" · ");
  const roomComputers = (room: Room) => room.computerGroups?.length ? <span className="block text-xs text-muted-ink">{operationalRoomComputers(room) == null ? "PCs: quantidade operacional não informada" : `${operationalRoomComputers(room)} PCs operacionais`}</span> : null;
  const shiftLabel = (room: Room) => {
    if (!admin) return "Consulta restrita ao Admin";
    if (!semesterId) return "Selecione um semestre";
    const configured = offeredShifts[room.id];
    if (configured === undefined) return "Consultando configuração";
    if (configured === null) return "Não informado";
    if (!configured.length) return "Nenhum turno configurado";
    const names = configured.map((row) => data.shifts.find((shift) => shift.id === row.shiftId)?.name);
    return names.every(Boolean) ? names.join(", ") : "Não informado";
  };
  const occupiedShiftLabel = (room: Room) => {
    if (!admin) return "Consulta restrita ao Admin";
    if (!semesterId) return "Selecione um semestre";
    if (indicatorState === "loading") return "Consultando ocupações";
    if (indicatorState === "error" || !indicators) return "Não informado";
    const report = indicators.rooms.find((item) => item.roomId === room.id);
    if (!report) return "Não informado";
    const occupied = report.shifts.filter((shift) => shift.occupiedHours > 0);
    return occupied.length ? occupied.map((shift) => shift.shiftName).join(", ") : "Nenhuma ocupação por turno identificada";
  };
  const roomAction = (room: Room) => <div className="flex flex-wrap gap-2">
    {admin && <button type="button" className="btn-secondary" disabled={opening || detailLoading} onClick={() => void open(room)}><Settings2 size={15} /> Editar</button>}
  </div>;
  const roomInformation = (room: Room) => <button type="button" disabled={detailLoading || opening}
    aria-label={`Abrir informações de ${room.name}`} onClick={() => void showDetail(room)}
    className="rounded text-left font-semibold text-ink underline decoration-line underline-offset-4 hover:decoration-current focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-skybrand-500 disabled:cursor-wait">
    {room.name}
  </button>;
  const openRoomInformation = (event: React.MouseEvent, room: Room) => {
    if (!detailLoading && !opening && !(event.target as HTMLElement).closest("button, a, input, select")) void showDetail(room);
  };
  const bottleneckLabel = (room: Room) => {
    const indicator = admin && indicatorState === "idle" ? indicators?.rooms.find((item) => item.roomId === room.id) : undefined;
    return indicator && isBottleneck(indicator) ? <span className="pill bg-rose-50 text-rose-800 mt-1">{indicator.occupancyPercent}% · Gargalo</span> : null;
  };
  return (
    <>
      <Title
        title="Ambientes"
        action={admin ? <>
            <button type="button" className="btn-secondary" aria-haspopup="dialog" onClick={() => setOperatingShiftsOpen(true)}>
              Turnos oferecidos
            </button>
            <button className="btn-primary" disabled={opening} onClick={() => void open()}>
              <Plus size={17} /> Novo ambiente
            </button>
          </> : undefined}
      />
      {admin && operatingShiftsOpen && <Modal title="Turnos oferecidos" onClose={() => setOperatingShiftsOpen(false)}>
        <OperatingShiftEditor semesterId={semesterId ? Number(semesterId) : undefined} onSaved={() => setIndicatorRefresh(value => value + 1)} />
      </Modal>}
      <div className="grid gap-3 sm:grid-cols-3 mb-5">
        <MetricCard label="Ambientes cadastrados" value={data.rooms.length} detail="Inclui ativos e inativos" />
        <MetricCard label="Ativos" value={data.rooms.filter((room) => room.active).length} detail="Habilitados para reservas" />
        <MetricCard label="Inativos" value={data.rooms.filter((room) => !room.active).length} detail="Desativados para novas reservas" />
      </div>
      <div className="mb-5">
        <section aria-label="Filtros de ambientes" className="flex flex-col gap-3 rounded-panel border border-line bg-surface p-4 sm:flex-row sm:items-end">
          <label className="relative min-w-0 flex-1">
            <span className="field-label">Buscar ambiente</span>
            <Search
              size={17}
              className="absolute left-3 bottom-3 text-slate-400"
            />
            <input
              aria-label="Buscar ambiente"
              className="field !pl-10"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Nome, código, recurso ou software"
            />
          </label>
          <div ref={filtersRef} className="relative sm:shrink-0" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFiltersOpen(false); }}>
            <button ref={filtersButtonRef} type="button" className="btn-secondary w-full sm:w-auto" aria-expanded={filtersOpen} aria-controls="room-filters-panel" onClick={() => setFiltersOpen(!filtersOpen)}>
              <SlidersHorizontal size={17} aria-hidden="true" />Filtros
              {(kind || status || (admin && semesterId)) && <span className="rounded-full bg-canvas px-2 py-0.5 text-xs text-ink">{Number(!!kind) + Number(!!status) + Number(admin && !!semesterId)}<span className="sr-only"> selecionados</span></span>}
              <ChevronDown size={16} aria-hidden="true" className={`transition-transform ${filtersOpen ? "rotate-180" : ""}`} />
            </button>
            {filtersOpen && <div id="room-filters-panel" role="region" aria-label="Opções de filtro" className="absolute right-0 top-full z-20 mt-2 w-full min-w-0 space-y-4 rounded-panel border border-line bg-surface p-4 shadow-soft sm:w-80">
          <Field label="Tipo de ambiente">
            <select className="field" value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="">Todos os tipos</option>
              <option value="Comum">Sala comum</option>
              <option value="Laboratorio">Laboratório</option>
              <option value="Hibrida">Híbrida</option>
              <option value="Oficina">Oficina</option>
            </select>
          </Field>
          <Field label="Situação"><select className="field" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Todas</option><option value="active">Ativas</option><option value="inactive">Inativas</option>
          </select></Field>
          {admin && <Field label="Semestre dos turnos"><select className="field" value={semesterId} onChange={(e) => setSemesterId(e.target.value)}>
            <option value="">Selecione</option>{data.semesters.map((semester) => <option key={semester.id} value={semester.id}>{semester.name}</option>)}
          </select></Field>}
              <div className="flex items-center justify-between gap-3 border-t border-line pt-3">
                <button type="button" className="btn-quiet" disabled={!kind && !status && !semesterId} onClick={() => { setKind(""); setStatus(""); setSemesterId(""); }}>Limpar filtros</button>
                <button type="button" className="btn-primary" onClick={() => { setFiltersOpen(false); filtersButtonRef.current?.focus(); }}>Concluir</button>
              </div>
            </div>}
          </div>
        </section>
      </div>
      {catalogLoading && <Busy />}
      {catalogError && <Notice message={catalogError} />}
      {resourceCatalogError && <Notice message={`Catálogo de recursos indisponível: ${resourceCatalogError}`} />}
      {(opening || detailLoading) && <p role="status">Carregando inventário técnico...</p>}
      {indicatorState === "error" && <Notice type="info" message="Não foi possível consultar os turnos oferecidos neste semestre. Nenhuma disponibilidade foi presumida." />}
      {!catalogLoading && list.length === 0 ? (
        <Card>
          <Empty
            title={data.rooms.length ? "Nenhum ambiente encontrado" : "Nenhum ambiente cadastrado"}
            text={data.rooms.length ? "Ajuste a busca ou os filtros para visualizar outros ambientes." : "Os ambientes cadastrados aparecerão aqui."}
          />
        </Card>
      ) : !catalogLoading && (
        <Card className="p-4 sm:p-5 space-y-4">
          <SectionHeading title="Ambientes" />
          <div role="region" aria-label="Lista de ambientes cadastrados" tabIndex={0}
            className="max-h-[min(60dvh,28rem)] overflow-y-auto overscroll-contain rounded-panel [scrollbar-gutter:stable] focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500">
          <div className="hidden lg:block table-wrap"><table className="w-full text-sm"><thead><tr className="text-left text-muted-ink border-b border-line">
            <th scope="col" className="sticky top-0 z-10 bg-surface p-3">Ambiente</th><th scope="col" className="sticky top-0 z-10 bg-surface p-3">Tipo e localização</th><th scope="col" className="sticky top-0 z-10 bg-surface p-3">Alunos</th><th scope="col" className="sticky top-0 z-10 bg-surface p-3">Situação</th><th scope="col" className="sticky top-0 z-10 bg-surface p-3">Ações</th>
          </tr></thead><tbody>{list.map((room) => <tr key={room.id} onClick={(event) => openRoomInformation(event, room)} className="cursor-pointer border-b border-line last:border-0 align-top transition-colors hover:bg-canvas focus-within:bg-canvas">
            <td className="p-3"><strong className="text-ink">{room.code || `#${room.id}`}</strong><span className="block">{roomInformation(room)}</span>{bottleneckLabel(room)}</td>
            <td className="p-3">{roomKind(room.kind)}<span className="block text-muted-ink">{room.location || "Localização não informada"}</span>
              {matchedResources(room) && <span className="block text-xs mt-1 break-words text-ink">{matchedResources(room)}</span>}</td>
            <td className="p-3 tabular-nums">{room.seats}{roomComputers(room)}</td>
            <td className="p-3"><span className={`pill ${room.active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>{room.active ? "Ativa" : "Inativa"}</span></td>
            <td className="p-3">{roomAction(room)}</td>
          </tr>)}</tbody></table></div>
          <div className="grid gap-3 sm:grid-cols-2 lg:hidden">{list.map((room) => <article key={room.id} onClick={(event) => openRoomInformation(event, room)} className="cursor-pointer rounded-panel border border-line p-4 space-y-3 transition-colors hover:bg-canvas focus-within:bg-canvas">
            <div className="flex items-start justify-between gap-2"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-ink">{room.code || `#${room.id}`}</p><h3 className="font-bold text-ink">{roomInformation(room)}</h3></div><span className={`pill ${room.active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>{room.active ? "Ativa" : "Inativa"}</span></div>
            <p className="muted">{roomKind(room.kind)} · {room.location || "Localização não informada"}</p>
            {bottleneckLabel(room)}
            <p className="text-sm text-ink">{room.seats} alunos{roomComputers(room)}</p>
            {matchedResources(room) && <p className="text-xs break-words text-ink">{matchedResources(room)}</p>}
            {roomAction(room)}
          </article>)}</div>
          </div>
        </Card>
      )}
      {admin && (
        <ResourceCatalogManager catalog={resourceCatalog} onChanged={refreshResourceCatalog} />
      )}
      {admin && (
        <Card className="p-5 mt-6">
          <SectionHeading title="Catálogo de softwares" subtitle="Softwares disponíveis para associar aos grupos de computadores." />
          {softwareSuccess && <div className="mt-3"><Notice type="success" message={softwareSuccess} onClose={() => setSoftwareSuccess("")} /></div>}
          <p className="muted mt-3 mb-3" role="status">{data.software.length} software(s) cadastrado(s)</p>
          {data.software.length > 8 && <Field label="Buscar software"><input className="field" type="search" value={softwareSearch} onChange={(event) => setSoftwareSearch(event.target.value)} placeholder="Nome do software…" /></Field>}
          {data.software.length ? <ul aria-label="Softwares do catálogo" tabIndex={0} className="grid max-h-[min(50dvh,20rem)] auto-rows-max overflow-y-auto overscroll-contain gap-2 sm:grid-cols-2 mt-3 pr-2 [scrollbar-gutter:stable] focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500">
            {data.software.filter((item) => item.name.toLocaleLowerCase("pt-BR").includes(softwareSearch.toLocaleLowerCase("pt-BR"))).map((item) =>
              <li key={item.id} className="flex min-w-0 items-center gap-3 rounded-panel border border-line bg-surface px-3 py-3">
                <AppWindow size={18} className="shrink-0 text-skybrand-500" aria-hidden="true" />
                <button type="button" aria-label={`Editar software ${item.name}`} className="min-h-11 min-w-0 flex-1 break-words rounded text-left font-semibold text-ink hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500" onClick={() => setEditingSoftware(item)}>{item.name}</button>
                <span className="pill border border-line text-muted-ink">Cadastrado</span>
              </li>)}
          </ul> : <Empty title="Nenhum software cadastrado" text="Adicione um software para associá-lo aos computadores dos ambientes." />}
          {data.software.length > 0 && softwareSearch && !data.software.some((item) => item.name.toLocaleLowerCase("pt-BR").includes(softwareSearch.toLocaleLowerCase("pt-BR"))) && <p className="muted mt-3">Nenhum software encontrado para esta busca.</p>}
          <form className="flex flex-wrap gap-2 mt-4" onSubmit={addSoftware}>
            <input
              className="field max-w-sm"
              aria-label="Nome do software"
              required
              placeholder="Ex.: SolidWorks"
              value={softwareName}
              onChange={(e) => setSoftwareName(e.target.value)}
            />
            <button className="btn-secondary" disabled={softwareBusy}>
              <Plus size={16} />
              Adicionar
            </button>
          </form>
        </Card>
      )}
      {editingSoftware && <SoftwareEditor software={editingSoftware} onClose={() => setEditingSoftware(null)} onChanged={async () => { await reload(); setSoftwareSuccess("Catálogo de softwares atualizado."); }} />}
      {error && !form && (
        <div className="mt-4">
          <Notice message={error} onClose={() => setError("")} />
        </div>
      )}
      {detail && <Modal width="max-w-3xl" title={roomDetailsTitle(detail.room)} initialFocus="dialog" onClose={() => setDetail(null)} footer={<>
        <button type="button" className="btn-secondary" onClick={() => setDetail(null)}>Fechar</button>
        {admin && <button type="button" className="btn-secondary" onClick={() => { const room = detail.room; setDetail(null); void open(room, true); }}><Copy size={16} aria-hidden="true" />Duplicar ambiente</button>}
        {admin && <button type="button" className="btn-primary" onClick={() => { const room = detail.room; setDetail(null); void open(room); }}>Editar ambiente</button>}
      </>}>
        <div className="space-y-5">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            {[["Localização", detail.room.location || "Não informada"], ["Capacidade", `${detail.room.seats} alunos`], ["Tipo", roomKind(detail.room.kind)], ["Situação", detail.room.active ? "Ativa" : "Inativa"], ...(detail.room.code ? [["Código", detail.room.code]] : [])].map(([label, value]) => <div key={label} className="min-w-0"><dt className="text-muted-ink">{label}</dt><dd className="mt-1 break-words font-semibold text-ink">{value}</dd></div>)}
          </dl>
          {admin && <section className="border-t border-line pt-4 space-y-2" aria-label="Turnos do ambiente">
            <h3 className="font-semibold text-ink">Turnos</h3>
            {semesterId ? <>
              <dl className="grid gap-3 sm:grid-cols-2 text-sm">
                <div><dt className="text-muted-ink">Turnos oferecidos</dt><dd className="mt-1 text-ink">{shiftLabel(detail.room)}</dd></div>
                <div><dt className="text-muted-ink">Turnos com reservas</dt><dd className="mt-1 text-ink">{occupiedShiftLabel(detail.room)}</dd></div>
              </dl>
              <p className="muted">Os turnos oferecidos não garantem que o ambiente esteja livre na data desejada.</p>
            </> : <p className="muted">Para consultar os turnos, feche esta janela e selecione um semestre na página de ambientes.</p>}
          </section>}
          <section className="space-y-3" aria-label="Equipamentos e recursos">
            <SectionHeading title="Equipamentos e recursos" />
            {detail.inventory.resources.length ? <div className="overflow-hidden rounded-panel border border-line">
              <table className="w-full table-fixed text-left text-sm text-ink">
                <caption className="sr-only">Equipamentos e recursos do ambiente</caption>
                <thead className="bg-canvas"><tr className="border-b border-line">
                  <th scope="col" className="p-3 font-semibold">Recurso</th>
                  <th scope="col" className="w-28 p-3 font-semibold sm:w-40">Quantidade</th>
                </tr></thead>
                <tbody className="divide-y divide-line bg-surface">{detail.inventory.resources.map((item, index) => <tr key={item.id ?? index}>
                  <th scope="row" className="break-words p-3 font-medium">
                    {item.name}<span className="mt-1 block text-xs font-normal text-muted-ink">{item.type}</span>
                    {(item.description || item.technicalDetails || item.condition || item.voltage || item.warrantyExpiresOn || item.licenseExpiresOn) && <details className="mt-2 font-normal">
                      <summary className="min-h-11 cursor-pointer py-3 text-sm">Ver detalhes</summary>
                      <div className="space-y-2 text-muted-ink">
                        {item.description && <p>{item.description}</p>}
                        {item.technicalDetails && <p>{item.technicalDetails}</p>}
                        {item.condition && <p>Condição: {item.condition}</p>}
                        {item.voltage && <p>Voltagem: {item.voltage} V</p>}
                        {item.warrantyExpiresOn && <p>Garantia até {item.warrantyExpiresOn}</p>}
                        {item.licenseExpiresOn && <p>Licença até {item.licenseExpiresOn}</p>}
                      </div>
                    </details>}
                  </th>
                  <td className="p-3 align-top tabular-nums"><span className="font-semibold">{item.quantity}</span><span className="mt-1 block text-xs text-muted-ink">{item.operationalQuantity == null ? "Funcionamento não informado" : `${item.operationalQuantity} funcionando`}</span></td>
                </tr>)}</tbody>
              </table>
            </div> : <p className="muted">Nenhum equipamento informado.</p>}
          </section>
          <section className="space-y-3" aria-label="Computadores"><SectionHeading title="Computadores" />
            {detail.inventory.computerGroups.length ? detail.inventory.computerGroups.map((group, index) => <div key={group.id ?? index} className="rounded-control border border-line p-4 text-sm space-y-2">
              <h3 className="font-semibold text-ink"><HardDrive aria-hidden="true" size={16} className="inline mr-2" />{group.description}</h3>
              <p>{group.operationalQuantity == null ? `${group.quantity} computadores · Quantidade funcionando não informada` : `${group.operationalQuantity} de ${group.quantity} computadores funcionando`}</p>
              <details>
              <summary className="min-h-11 cursor-pointer py-3 font-medium text-ink">Ver detalhes técnicos</summary>
              <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
                {[["Processador", stated(group.processor)], ["RAM", group.ramGb ? `${group.ramGb} GB` : "Não informada"],
                  ["Armazenamento", stated(group.storage)], ["Placa de vídeo", stated(group.graphicsCard)],
                  ["GPU dedicada", yesNoUnknown(group.dedicatedGpu)], ["Desempenho", stated(group.tier)],
                  ["Sistema operacional", stated(group.operatingSystem)], ["Virtualização", yesNoUnknown(group.virtualization)],
                  ["Docker / WSL", yesNoUnknown(group.dockerWsl)], ["Suporte a CAD", yesNoUnknown(group.cadCompatible)],
                  ["Suporte a simuladores", yesNoUnknown(group.simulatorCompatible)],
                  ["Internet no grupo", yesNoUnknown(group.internetAvailable)], ["Rede e restrições", stated(group.networkDetails)]].filter(([, value]) => value !== "Não informado" && value !== "Não informada").map(([label, value]) =>
                  <div key={label}><dt className="text-muted-ink">{label}</dt><dd className="text-ink break-words">{value}</dd></div>)}
              </dl>
              <p className="muted mt-2">As especificações não exibidas não foram informadas.</p>
              <div className="border-t border-line pt-3"><h4 className="font-semibold text-ink mb-2">Softwares e licenças</h4>
                {group.software.length ? <ul className="space-y-2">{group.software.map((item) => <li key={item.softwareId}>
                  <strong>{item.name}</strong> · Versão: {stated(item.version)} · {item.installedQuantity} instalações · Licenças: {item.licenseQuantity ?? "Não informadas"} · Validade: {stated(item.licenseExpiresOn)}
                </li>)}</ul> : <p className="muted">Nenhum software informado.</p>}
              </div>
              </details>
            </div>) : <p className="muted">Nenhum grupo cadastrado.</p>}
          </section>
        </div>
      </Modal>}
      {form && (
        <Modal
          width="max-w-4xl"
          title={editing ? "Editar ambiente" : duplicateSource ? "Duplicar ambiente" : "Cadastrar ambiente"}
          onClose={() => { if (!busy) setForm(null); }}
        >
          <form className="space-y-5" onSubmit={submit}>
            <fieldset disabled={busy} className="space-y-5">
            {error && <Notice message={error} />}
            {duplicateSource && <Notice type="info" message={`Cópia de ${duplicateSource}. Informe o novo nome e código, confira as quantidades e preencha as licenças e validades da nova sala.`} />}
            {duplicateSource && form.resources.some(resource => resourceCatalog.some(item => item.id === resource.resourceCatalogItemId && !item.active)) &&
              <Notice message="A cópia contém recursos inativos no catálogo. Remova esses recursos antes de cadastrar." />}
            <SectionHeading title="Dados gerais" subtitle="Código, capacidade e recursos físicos do ambiente." />
            <div className="grid sm:grid-cols-2 gap-3">
              <Field label="Código do ambiente">
                <input className="field" required={!!duplicateSource} maxLength={30} value={form.code || ""}
                  onChange={(e) => set("code", e.target.value)} placeholder="Ex.: LAB-01" />
              </Field>
              <Field label="Nome da sala">
                <input
                  required
                  className="field"
                  maxLength={120}
                  value={form.name}
                  onChange={(e) => set("name", e.target.value)}
                  placeholder="Laboratório 02"
                />
              </Field>
              <Field label="Localização">
                <input
                  className="field"
                  value={form.location}
                  onChange={(e) => set("location", e.target.value)}
                  placeholder="Bloco B / 2º andar"
                />
              </Field>
              <Field label="Finalidade / uso recomendado">
                <input
                  className="field"
                  value={form.purpose || ""}
                  onChange={(e) => set("purpose", e.target.value)}
                  placeholder="Ex.: Robótica, SolidWorks, programação"
                />
              </Field>
              <Field label="Tipo">
                <select
                  className="field"
                  value={form.kind}
                  onChange={(e) => set("kind", e.target.value)}
                >
                  <option value="Comum">Sala comum</option>
                  <option value="Laboratorio">Laboratório</option>
                  <option value="Hibrida">Híbrida</option>
                  <option value="Oficina">Oficina</option>
                </select>
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Capacidade de alunos">
                  <input
                    type="number"
                    min="1"
                    max="1000"
                    required
                    className="field"
                    value={form.seats || ""}
                    onChange={(e) => set("seats", Number(e.target.value))}
                  />
                </Field>

              </div>
            </div>
            {editing && <section aria-label="Turnos de funcionamento" className="space-y-3 rounded-panel border border-line p-4">
              <div className="flex items-center justify-between gap-3">
                <SectionHeading title="Turnos de funcionamento" />
                <InfoTooltip label="Informações sobre os turnos de funcionamento">A seleção vale para este semestre. Configurações de outros semestres e reservas existentes são preservadas.</InfoTooltip>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Semestre dos turnos do ambiente">
                  <select className="field" value={editSemesterId} onChange={event => { setEditShifts(null); setEditSemesterId(event.target.value); }} required={data.semesters.length > 0}>
                    <option value="">Selecione o semestre</option>
                    {data.semesters.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </select>
                </Field>
                <fieldset className="min-w-0 disabled:opacity-60" disabled={!editSemesterId || !editShifts || !!editShiftsError}>
                  <legend className="field-label">Turnos oferecidos</legend>
                  <div className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-2 [&>label]:min-h-11">
                    {data.shifts.map(shift => <Checkbox key={shift.id} label={shift.name}
                      checked={editShifts?.some(row => row.shiftId === shift.id) ?? false}
                      onChange={checked => setEditShifts(current => checked
                        ? [...(current ?? []), { shiftId: shift.id, weekdaysMask: 62 }].sort((a, b) => a.shiftId - b.shiftId)
                        : (current ?? []).filter(row => row.shiftId !== shift.id))} />)}
                  </div>
                  {editSemesterId && !editShifts && !editShiftsError && <p role="status" className="muted">Carregando turnos…</p>}
                  {editShifts?.length === 0 && data.shifts.length > 0 && <p role="alert" className="mt-2 text-sm text-[var(--color-remove-ink)]">Selecione pelo menos um turno.</p>}
                </fieldset>
              </div>
              {editShiftsError && <Notice message={editShiftsError} />}
            </section>}
            <div className="flex flex-wrap gap-4">
              <Checkbox label="Ambiente ativo" checked={form.active} onChange={(v) => set("active", v)} />
            </div>
            <RoomInventoryFields groups={groups} studentCapacity={form.seats} resources={form.resources} software={data.software} catalog={resourceCatalog} reviewLicenses={!!duplicateSource} onCatalogCreated={(item) => setResourceCatalog((items) => [...items.filter((row) => row.id !== item.id), item])}
              onGroups={(next) => set("computerGroups", next)} onResources={(next) => set("resources", next)}
              onRemoveGroup={(index) => void removeGroup(index)} onRemoveSoftware={(index, id) => void removeSoftware(index, id)} />
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setForm(null)}
              >
                Cancelar
              </button>
              <SubmitButton busy={busy} disabled={!!editing && data.semesters.length > 0 && data.shifts.length > 0 && (!editSemesterId || !editShifts?.length || !!editShiftsError)}>
                {editing ? "Salvar alterações" : "Cadastrar sala"}
              </SubmitButton>
            </div>
            </fieldset>
          </form>
        </Modal>
      )}
    </>
  );
}
