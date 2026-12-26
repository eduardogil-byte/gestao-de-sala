import { useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { RemoveIconButton } from "./RemoveIconButton";
import { SoftwareEditor } from "./SoftwareEditor";
import type { ComputerGroup, Software } from "../types";
import { post } from "../lib/api";
import { useData } from "../lib/data";
import { dateBR, resultMessage } from "../lib/utils";
import { Field, Modal, Notice, SearchableSelect } from "./UI";

function Preset({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (value: string) => void }) {
  const [other, setOther] = useState(false);
  const custom = other || (!!value && !options.includes(value));
  return <Field label={label}><select className="field" value={custom ? "other" : value} onChange={(event) => {
    setOther(event.target.value === "other"); onChange(event.target.value === "other" ? "" : event.target.value);
  }}><option value="">Não informado</option>{options.map((item) => <option key={item}>{item}</option>)}<option value="other">Outro</option></select>
    {custom && <input className="field mt-2" aria-label={`${label} personalizado`} maxLength={120} value={value} onChange={(event) => onChange(event.target.value)} />}
  </Field>;
}

export function ComputerGroupFields({ group, software, onChange, onRemoveSoftware }: {
  group: ComputerGroup; software: Software[]; onChange: (patch: Partial<ComputerGroup>) => void; onRemoveSoftware: (id: number) => void;
}) {
  const { reload } = useData();
  const [operationalMode, setOperationalMode] = useState<string | null>(() => group.operationalQuantity === group.quantity ? "all" : null);
  const [ramOther, setRamOther] = useState(false);
  const [newSoftware, setNewSoftware] = useState<Software[]>([]);
  const [softwareName, setSoftwareName] = useState("");
  const [creating, setCreating] = useState(false);
  const [editingSoftware, setEditingSoftware] = useState<Software | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [installModes, setInstallModes] = useState<Record<number, string>>(() => Object.fromEntries(group.software.map(item => [item.softwareId, item.installedQuantity === group.quantity ? "all" : "quantity"])));
  const catalog = [...software, ...newSoftware.filter((item) => !software.some((row) => row.id === item.id))];
  const mode = operationalMode ?? (group.operationalQuantity == null ? "unknown" : "quantity");
  const editedInstallation = group.software.find(item => item.softwareId === editingSoftware?.id);
  const addSoftware = (item: Software) => {
    if (group.software.some(row => row.softwareId === item.id)) return;
    setInstallModes(modes => ({ ...modes, [item.id]: "all" }));
    onChange({ software: [...group.software, {
      softwareId: item.id, name: item.name, installedQuantity: group.quantity, licenseQuantity: null, licenseExpiresOn: null, version: null,
    }] });
  };
  async function createSoftware() {
    setError("");
    const name = softwareName.trim();
    if (name.length < 2) { setError("Informe o nome do software (mínimo 2 caracteres)."); return; }
    const existing = catalog.find((item) => item.name.trim().toLocaleUpperCase("pt-BR") === name.toLocaleUpperCase("pt-BR"));
    if (existing) { addSoftware(existing); setCreating(false); setSoftwareName(""); return; }
    setBusy(true);
    try {
      const item = await post<Software>("/software", { name });
      setNewSoftware((items) => [...items, item]); addSoftware(item); setCreating(false); setSoftwareName("");
      void reload();
    } catch (cause) { setError(resultMessage(cause)); }
    finally { setBusy(false); }
  }
  return <div className="space-y-4">
    <div className="grid sm:grid-cols-2 gap-3">
      <Field label="Nome do grupo" className="sm:col-span-2"><input className="field" required maxLength={120} value={group.description} onChange={(event) => onChange({ description: event.target.value })} /></Field>
      <Field label="Computadores cadastrados"><input className="field" required type="number" min={1} max={1000} value={group.quantity || ""} onChange={(event) => {
        const quantity = Number(event.target.value);
        onChange({ quantity, ...(mode === "all" ? { operationalQuantity: quantity } : {}), software: group.software.map((item) => installModes[item.softwareId] === "all" ? { ...item, installedQuantity: quantity } : item) });
      }} /></Field>
      <Field label="Computadores operacionais"><select className="field" value={mode} onChange={(event) => {
        const value = event.target.value; setOperationalMode(value);
        onChange({ operationalQuantity: value === "all" ? group.quantity : value === "unknown" ? null : group.operationalQuantity ?? 0 });
      }}><option value="unknown">Não verificado</option><option value="all">Todos funcionando</option><option value="quantity">Informar quantidade</option></select>
        {mode === "quantity" && <input className="field mt-2" aria-label="Quantidade operacional" type="number" min={0} max={group.quantity} value={group.operationalQuantity ?? ""} onChange={(event) => onChange({ operationalQuantity: event.target.value === "" ? null : Number(event.target.value) })} />}
      </Field>
      <Field label="RAM"><select className="field" value={ramOther || ![0, 8, 16, 32].includes(group.ramGb) ? "other" : group.ramGb} onChange={(event) => { setRamOther(event.target.value === "other"); onChange({ ramGb: event.target.value === "other" ? 0 : Number(event.target.value) }); }}>
        <option value={0}>Não informado</option>{[8, 16, 32].map((value) => <option key={value} value={value}>{value} GB</option>)}<option value="other">Outro</option></select>
        {(ramOther || ![0, 8, 16, 32].includes(group.ramGb)) && <input className="field mt-2" aria-label="RAM personalizada em GB" type="number" min={0} max={1024} value={group.ramGb || ""} onChange={(event) => onChange({ ramGb: Number(event.target.value) })} />}
      </Field>
      <Field label="Desempenho"><select className="field" value={group.tier} onChange={(event) => onChange({ tier: event.target.value })}>{["Basico", "Intermediario", "Alto"].map((value) => <option key={value} value={value}>{value === "Basico" ? "Básico" : value === "Intermediario" ? "Intermediário" : "Alto"}</option>)}</select></Field>
      <Preset label="Armazenamento" value={group.storage ?? ""} options={["256 GB", "500 GB", "1 TB"]} onChange={(storage) => onChange({ storage: storage || null })} />
      <Preset label="Sistema operacional" value={group.operatingSystem ?? ""} options={["Windows 10", "Windows 11", "Linux"]} onChange={(operatingSystem) => onChange({ operatingSystem: operatingSystem || null })} />
      <Field label="Placa de vídeo"><select className="field" value={group.dedicatedGpu ? "dedicated" : group.graphicsCard === "Integrada" ? "integrated" : "unknown"} onChange={(event) => onChange({ dedicatedGpu: event.target.value === "dedicated", graphicsCard: event.target.value === "integrated" ? "Integrada" : group.graphicsCard === "Integrada" ? null : group.graphicsCard })}>
        <option value="unknown">Não informado</option><option value="integrated">Integrada</option><option value="dedicated">Dedicada</option></select></Field>
      <Field label="Modelo da placa (opcional)"><input className="field" disabled={group.graphicsCard === "Integrada"} maxLength={160} value={group.graphicsCard === "Integrada" ? "" : group.graphicsCard ?? ""} onChange={(event) => onChange({ graphicsCard: event.target.value || null })} /></Field>
    </div>
    <div className="min-w-0 space-y-3 border-t border-line pt-3"><p className="font-semibold text-ink">Softwares instalados</p>
      <div className="grid min-w-0 items-end gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
        <SearchableSelect label="Adicionar software instalado" value="" onChange={value => { const item = catalog.find((row) => row.id === Number(value)); if (item) addSoftware(item); }} options={[{ value: "", label: "Selecione" }, ...catalog.filter(item => !group.software.some(row => row.softwareId === item.id)).map(item => ({ value: String(item.id), label: item.name }))]} />
        <button type="button" className="btn-secondary min-h-11" disabled={busy} onClick={() => { setError(""); setCreating(true); }}><Plus size={16} aria-hidden="true" />Novo software</button>
      </div>
      {creating && <Modal title="Novo software" width="max-w-md" onClose={() => { if (!busy) setCreating(false); }}>
        <div className="space-y-4">{error && <Notice message={error} />}
          <Field label="Nome do software"><input className="field" disabled={busy} maxLength={100} value={softwareName} onChange={(event) => setSoftwareName(event.target.value)} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); if (!busy) void createSoftware(); } }} /></Field>
          <div className="flex justify-end gap-2"><button type="button" className="btn-secondary" disabled={busy} onClick={() => setCreating(false)}>Cancelar</button><button type="button" className="btn-primary" disabled={busy} onClick={() => void createSoftware()}>{busy ? "Salvando…" : "Adicionar software"}</button></div>
        </div>
      </Modal>}
      {group.software.length > 0 && <div className={`min-w-0 overflow-hidden rounded-panel border border-line ${group.software.length > 5 ? "max-h-[min(30rem,55dvh)] overflow-y-auto overscroll-contain [scrollbar-gutter:stable]" : ""}`}>
        <table className="block w-full text-left text-sm text-ink lg:table lg:table-fixed">
          <caption className="sr-only">Softwares instalados no grupo</caption>
          <thead className="sticky top-0 z-10 hidden border-b border-line bg-canvas lg:table-header-group"><tr>
            <th scope="col" className="w-[23%] px-3 py-3">Software</th>
            <th scope="col" className="w-[28%] px-2 py-3">Instalações</th>
            <th scope="col" className="w-[16%] px-2 py-3">Versão</th>
            <th scope="col" className="px-2 py-3">Licenças</th>
            <th scope="col" className="w-28 px-2 py-3 text-center">Ações</th>
          </tr></thead>
          <tbody className="block lg:table-row-group">{group.software.map((item) => {
            const name = catalog.find(software => software.id === item.softwareId)?.name ?? item.name;
            const change = (patch: Partial<typeof item>) => onChange({ software: group.software.map((row) => row.softwareId === item.softwareId ? { ...row, ...patch } : row) });
            const all = installModes[item.softwareId] === "all";
            const licenseSummary = <span className="min-w-0 break-words">
              <span className="block">{item.licenseQuantity == null ? "Não informadas" : `${item.licenseQuantity} ${item.licenseQuantity === 1 ? "licença" : "licenças"}`}</span>
              {item.licenseExpiresOn && <span className="block text-xs text-muted-ink">Até {dateBR(item.licenseExpiresOn)}</span>}
            </span>;
            return <tr key={item.softwareId} className="grid min-w-0 gap-3 border-t border-line bg-surface p-3 first:border-t-0 sm:grid-cols-2 lg:table-row lg:p-0">
              <th scope="row" className="min-w-0 break-words text-left font-medium [overflow-wrap:anywhere] sm:col-span-2 lg:table-cell lg:px-3 lg:py-2 lg:align-middle">{name}</th>
              <td className="min-w-0 lg:table-cell lg:px-2 lg:py-2 lg:align-middle">
                <span className="field-label lg:hidden" aria-hidden="true">Instalações</span>
                <div className="flex min-w-0 items-center gap-2">
                  <select aria-label={`Instalação de ${name}`} className="field min-h-11 min-w-0 flex-1" value={all ? "all" : "quantity"} onChange={(event) => { setInstallModes(modes => ({ ...modes, [item.softwareId]: event.target.value })); if (event.target.value === "all") change({ installedQuantity: group.quantity }); }}>
                    <option value="all">Todos ({group.quantity})</option><option value="quantity">Quantidade</option>
                  </select>
                  {!all && <input aria-label={`Quantidade de ${name}`} className="field min-h-11 !w-[4.25rem] shrink-0" required type="number" min={1} max={group.quantity} step={1} value={item.installedQuantity || ""} onChange={(event) => change({ installedQuantity: Number(event.target.value) })} />}
                </div>
              </td>
              <td className="min-w-0 lg:table-cell lg:px-2 lg:py-2 lg:align-middle">
                <span className="field-label lg:hidden" aria-hidden="true">Versão</span>
                <input aria-label={`Versão de ${name}`} className="field min-h-11 min-w-0" maxLength={80} value={item.version ?? ""} placeholder="Não informada" onChange={(event) => change({ version: event.target.value || null })} />
              </td>
              <td className="min-w-0 lg:table-cell lg:px-2 lg:py-2 lg:align-middle">
                <span className="field-label lg:hidden" aria-hidden="true">Licenças</span>
                <button type="button" className="flex min-h-11 w-full items-center rounded-control border border-line bg-canvas px-2 py-1.5 text-left text-sm hover:bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-skybrand-500" aria-label={`Licença de ${name}`} aria-haspopup="dialog" onClick={() => setEditingSoftware({ id: item.softwareId, name })}>{licenseSummary}</button>
              </td>
              <td className="min-w-0 lg:table-cell lg:px-2 lg:py-2 lg:align-middle">
                <div className="flex items-center justify-end gap-1 lg:justify-center">
                  <button type="button" className="btn-quiet flex h-11 w-11 shrink-0 items-center justify-center !px-0" title="Editar software" aria-label={`Editar software ${name}`} aria-haspopup="dialog" onClick={() => setEditingSoftware({ id: item.softwareId, name })}><Pencil size={17} aria-hidden="true" /></button>
                  <RemoveIconButton inline label={`Remover software ${name}`} onClick={() => onRemoveSoftware(item.softwareId)} />
                </div>
              </td>
            </tr>;
          })}</tbody>
        </table>
      </div>}
      {editingSoftware && editedInstallation && <SoftwareEditor software={editingSoftware} licenses={editedInstallation} onClose={() => setEditingSoftware(null)} onChanged={async (deleted, name, licenseDetails) => {
        onChange({ software: deleted ? group.software.filter(item => item.softwareId !== editingSoftware.id) : group.software.map(item => item.softwareId === editingSoftware.id ? { ...item, name, ...licenseDetails } : item) });
        setNewSoftware(items => deleted ? items.filter(item => item.id !== editingSoftware.id) : items.map(item => item.id === editingSoftware.id ? { ...item, name } : item));
        if (deleted || name !== editingSoftware.name) await reload();
      }} />}
    </div>
  </div>;
}
