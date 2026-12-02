import { useMemo, useState } from "react";
import { getLocalTimeZone, today } from "@internationalized/date";
import { AlertTriangle, Announcement01, Check, Edit01, Eye, Plus, Printer, SearchLg, Trash01, XClose } from "@untitledui/icons";
import { CampoFecha } from "@/components/app/campo-fecha";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { PageContainer, PageHeader } from "@/components/app/page-header";
import { toast } from "@/components/app/toast";
import { EmptyState } from "@/components/application/empty-state/empty-state";
import { Dialog, Modal, ModalOverlay } from "@/components/application/modals/modal";
import { Table, TableCard } from "@/components/application/table/table";
import { Badge } from "@/components/base/badges/badges";
import { Button } from "@/components/base/buttons/button";
import { ButtonUtility } from "@/components/base/buttons/button-utility";
import { CloseButton } from "@/components/base/buttons/close-button";
import { Input } from "@/components/base/input/input";
import { FeaturedIcon } from "@/components/foundations/featured-icon/featured-icon";

interface LineaPOP {
    item: string;
    descripcion: string;
    cuenta: string;
    nombreCuenta: string;
    cantidad: string;
    reponedor: string;
}

interface RegistroPOP {
    nro: number;
    fecha: string;
    ciudad: string;
    canal: string;
    nit: string;
    supervisor: string;
    razsocial: string;
    lineas: LineaPOP[];
}

const fechaCorta = (iso: string) => {
    const [y, m, d] = (iso || "").split("-");
    return d ? `${d}/${m}/${y}` : iso;
};

const lineaVacia = (): LineaPOP => ({ item: "", descripcion: "", cuenta: "", nombreCuenta: "", cantidad: "", reponedor: "" });

const celda =
    "h-8 w-full min-w-0 rounded-md bg-primary px-2 text-sm text-primary shadow-xs ring-1 ring-primary ring-inset outline-hidden placeholder:text-placeholder focus:ring-2 focus:ring-brand";

export default function Materiales() {
    // Todavía sin backend: los registros viven solo en esta pestaña del navegador.
    const [registros, setRegistros] = useState<RegistroPOP[]>([]);
    const [siguienteNro, setSiguienteNro] = useState(1);
    const [busqueda, setBusqueda] = useState("");
    const [form, setForm] = useState<RegistroPOP | null>(null);
    const [esEdicion, setEsEdicion] = useState(false);
    const [intento, setIntento] = useState(false);
    const [verReg, setVerReg] = useState<RegistroPOP | null>(null);
    const [aEliminar, setAEliminar] = useState<RegistroPOP | null>(null);

    const filtrados = useMemo(() => {
        const q = busqueda.toLowerCase();
        if (!q) return registros;
        return registros.filter((r) => [String(r.nro), r.ciudad, r.canal, r.supervisor, r.razsocial].some((v) => v.toLowerCase().includes(q)));
    }, [registros, busqueda]);

    const abrirNuevo = () => {
        setEsEdicion(false);
        setIntento(false);
        setForm({
            nro: siguienteNro,
            fecha: today(getLocalTimeZone()).toString(),
            ciudad: "",
            canal: "",
            nit: "",
            supervisor: "",
            razsocial: "",
            lineas: [lineaVacia()],
        });
    };

    const abrirEdicion = (r: RegistroPOP) => {
        setEsEdicion(true);
        setIntento(false);
        setForm(JSON.parse(JSON.stringify(r)));
    };

    const campo = (k: keyof Omit<RegistroPOP, "nro" | "lineas">) => ({
        value: form?.[k] ?? "",
        onChange: (v: string) => setForm((f) => (f ? { ...f, [k]: v } : f)),
    });

    const setLinea = (i: number, k: keyof LineaPOP, v: string) =>
        setForm((f) =>
            f ? { ...f, lineas: f.lineas.map((l, j) => (j === i ? { ...l, [k]: k === "cantidad" ? v.replace(/\D/g, "").slice(0, 6) : v } : l)) } : f,
        );

    const guardar = () => {
        setIntento(true);
        if (!form || !form.fecha || !form.ciudad.trim()) return;
        const limpio = { ...form, lineas: form.lineas.filter((l) => Object.values(l).some((v) => v.trim() !== "")) };
        if (esEdicion) setRegistros((rs) => rs.map((r) => (r.nro === limpio.nro ? limpio : r)));
        else {
            setRegistros((rs) => [{ ...limpio, nro: siguienteNro }, ...rs]);
            setSiguienteNro((n) => n + 1);
        }
        toast.success(esEdicion ? `POP #${form.nro} actualizado` : `POP #${siguienteNro} creado`);
        setForm(null);
    };

    return (
        <PageContainer>
            <PageHeader
                title="Material POP / Suministros"
                description="Gestión de modelos POP."
                actions={
                    <Button iconLeading={Plus} onPress={abrirNuevo}>
                        Nuevo POP
                    </Button>
                }
            />

            <div className="mt-6 flex items-start gap-3 rounded-xl bg-warning-primary p-4 ring-1 ring-utility-yellow-200 ring-inset">
                <AlertTriangle className="mt-0.5 size-5 shrink-0 text-fg-warning-primary" aria-hidden="true" />
                <div className="text-sm">
                    <p className="font-semibold text-warning-primary">Este módulo todavía no guarda en el sistema</p>
                    <p className="mt-0.5 text-tertiary">Los modelos POP que cargues se pierden al recargar o cerrar la página. Imprímelos antes de salir.</p>
                </div>
            </div>

            <TableCard.Root className="mt-6">
                <TableCard.Header
                    title="Modelos POP"
                    badge={`${registros.length} ${registros.length === 1 ? "registro" : "registros"}`}
                    contentTrailing={
                        <Input
                            className="w-full md:w-64"
                            icon={SearchLg}
                            aria-label="Buscar"
                            placeholder="Buscar por ciudad, canal o supervisor"
                            value={busqueda}
                            onChange={setBusqueda}
                        />
                    }
                />
                {filtrados.length === 0 ? (
                    <EmptyState size="sm" className="py-12">
                        <EmptyState.Header pattern="none">
                            <EmptyState.FeaturedIcon icon={busqueda ? SearchLg : Announcement01} color="gray" />
                        </EmptyState.Header>
                        <EmptyState.Content>
                            <EmptyState.Title>{busqueda ? "Sin resultados" : "No hay modelos POP"}</EmptyState.Title>
                            <EmptyState.Description>{busqueda ? "Prueba con otro término." : "Crea el primero con el botón Nuevo POP."}</EmptyState.Description>
                        </EmptyState.Content>
                        {!busqueda && (
                            <EmptyState.Footer>
                                <Button iconLeading={Plus} onPress={abrirNuevo}>
                                    Nuevo POP
                                </Button>
                            </EmptyState.Footer>
                        )}
                    </EmptyState>
                ) : (
                    <Table aria-label="Modelos POP" size="sm">
                        <Table.Header>
                            <Table.Head id="nro" label="Nro" isRowHeader />
                            <Table.Head id="fecha" label="Fecha" />
                            <Table.Head id="ciudad" label="Ciudad" />
                            <Table.Head id="canal" label="Canal" />
                            <Table.Head id="supervisor" label="Supervisor" />
                            <Table.Head id="items" label="Ítems" />
                            <Table.Head id="acciones" label="" />
                        </Table.Header>
                        <Table.Body>
                            {filtrados.map((r) => (
                                <Table.Row key={r.nro} id={String(r.nro)}>
                                    <Table.Cell className="font-mono font-semibold text-brand-secondary">{r.nro}</Table.Cell>
                                    <Table.Cell className="whitespace-nowrap">{fechaCorta(r.fecha)}</Table.Cell>
                                    <Table.Cell className="text-primary">{r.ciudad}</Table.Cell>
                                    <Table.Cell>{r.canal || "—"}</Table.Cell>
                                    <Table.Cell>{r.supervisor || "—"}</Table.Cell>
                                    <Table.Cell>
                                        <Badge size="sm" type="pill-color" color="brand">
                                            {r.lineas.length} {r.lineas.length === 1 ? "ítem" : "ítems"}
                                        </Badge>
                                    </Table.Cell>
                                    <Table.Cell>
                                        <div className="flex justify-end gap-0.5">
                                            <ButtonUtility size="xs" color="tertiary" icon={Eye} tooltip="Ver e imprimir" onPress={() => setVerReg(r)} />
                                            <ButtonUtility size="xs" color="tertiary" icon={Edit01} tooltip="Editar" onPress={() => abrirEdicion(r)} />
                                            <ButtonUtility size="xs" color="tertiary" icon={Trash01} tooltip="Eliminar" onPress={() => setAEliminar(r)} />
                                        </div>
                                    </Table.Cell>
                                </Table.Row>
                            ))}
                        </Table.Body>
                    </Table>
                )}
            </TableCard.Root>

            {/* Crear / editar */}
            <ModalOverlay isOpen={!!form} onOpenChange={(open) => !open && setForm(null)} isDismissable>
                <Modal className="max-w-4xl">
                    <Dialog aria-label={esEdicion ? "Editar POP" : "Nuevo modelo POP"}>
                        {form && (
                            <div className="w-full">
                                <div className="relative flex items-start gap-4 border-b border-secondary p-5">
                                    <FeaturedIcon color="brand" theme="light" size="md" icon={Announcement01} />
                                    <div className="pr-8">
                                        <h2 className="text-lg font-semibold text-primary">{esEdicion ? `Editar POP #${form.nro}` : "Nuevo modelo POP"}</h2>
                                        <p className="text-sm text-tertiary">Datos del cliente y materiales entregados.</p>
                                    </div>
                                    <CloseButton onPress={() => setForm(null)} size="lg" className="absolute top-3 right-3" />
                                </div>

                                <div className="flex flex-col gap-5 p-5">
                                    <div className="grid gap-4 sm:grid-cols-3">
                                        <CampoFecha
                                            label="Fecha de contabilización"
                                            isRequired
                                            value={form.fecha}
                                            onChange={(v) => setForm({ ...form, fecha: v })}
                                        />
                                        <Input
                                            label="Ciudad / centro de costo"
                                            isRequired
                                            placeholder="Ej: La Paz"
                                            isInvalid={intento && !form.ciudad.trim()}
                                            {...campo("ciudad")}
                                        />
                                        <Input label="Canal" placeholder="Ej: Moderno" {...campo("canal")} />
                                        <Input label="NIT" placeholder="NIT del cliente" inputMode="numeric" {...campo("nit")} />
                                        <Input label="Supervisor" placeholder="Nombre del supervisor" {...campo("supervisor")} />
                                        <Input label="Razón social" placeholder="Razón social" {...campo("razsocial")} />
                                    </div>

                                    <div className="flex flex-col gap-2">
                                        <div className="flex items-center justify-between">
                                            <p className="text-sm font-medium text-secondary">Ítems</p>
                                            <Button
                                                color="link-color"
                                                size="sm"
                                                iconLeading={Plus}
                                                onPress={() => setForm({ ...form, lineas: [...form.lineas, lineaVacia()] })}
                                            >
                                                Agregar ítem
                                            </Button>
                                        </div>
                                        <div className="overflow-x-auto rounded-lg ring-1 ring-secondary">
                                            <table className="w-full min-w-[720px] text-sm">
                                                <thead className="bg-secondary text-xs font-semibold text-quaternary">
                                                    <tr>
                                                        <th className="px-2 py-2 text-left">Ítem</th>
                                                        <th className="px-2 py-2 text-left">Descripción</th>
                                                        <th className="px-2 py-2 text-left">Cuenta</th>
                                                        <th className="px-2 py-2 text-left">Nombre cuenta</th>
                                                        <th className="w-20 px-2 py-2 text-left">Cantidad</th>
                                                        <th className="px-2 py-2 text-left">Reponedor</th>
                                                        <th className="w-10" />
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-secondary">
                                                    {form.lineas.map((l, i) => (
                                                        <tr key={i}>
                                                            <td className="w-24 p-1.5">
                                                                <input
                                                                    aria-label={`Ítem ${i + 1}`}
                                                                    className={`${celda} font-mono`}
                                                                    placeholder="Código"
                                                                    value={l.item}
                                                                    onChange={(e) => setLinea(i, "item", e.target.value)}
                                                                />
                                                            </td>
                                                            <td className="p-1.5">
                                                                <input
                                                                    aria-label={`Descripción ${i + 1}`}
                                                                    className={celda}
                                                                    placeholder="Descripción"
                                                                    value={l.descripcion}
                                                                    onChange={(e) => setLinea(i, "descripcion", e.target.value)}
                                                                />
                                                            </td>
                                                            <td className="w-28 p-1.5">
                                                                <input
                                                                    aria-label={`Cuenta ${i + 1}`}
                                                                    className={`${celda} font-mono`}
                                                                    placeholder="Cuenta"
                                                                    value={l.cuenta}
                                                                    onChange={(e) => setLinea(i, "cuenta", e.target.value)}
                                                                />
                                                            </td>
                                                            <td className="p-1.5">
                                                                <input
                                                                    aria-label={`Nombre de cuenta ${i + 1}`}
                                                                    className={celda}
                                                                    placeholder="Nombre cuenta"
                                                                    value={l.nombreCuenta}
                                                                    onChange={(e) => setLinea(i, "nombreCuenta", e.target.value)}
                                                                />
                                                            </td>
                                                            <td className="p-1.5">
                                                                <input
                                                                    aria-label={`Cantidad ${i + 1}`}
                                                                    className={`${celda} text-center`}
                                                                    inputMode="numeric"
                                                                    placeholder="0"
                                                                    value={l.cantidad}
                                                                    onChange={(e) => setLinea(i, "cantidad", e.target.value)}
                                                                />
                                                            </td>
                                                            <td className="p-1.5">
                                                                <input
                                                                    aria-label={`Reponedor ${i + 1}`}
                                                                    className={celda}
                                                                    placeholder="Reponedor"
                                                                    value={l.reponedor}
                                                                    onChange={(e) => setLinea(i, "reponedor", e.target.value)}
                                                                />
                                                            </td>
                                                            <td className="p-1.5 text-center">
                                                                <ButtonUtility
                                                                    size="xs"
                                                                    color="tertiary"
                                                                    icon={XClose}
                                                                    tooltip="Quitar ítem"
                                                                    onPress={() => setForm({ ...form, lineas: form.lineas.filter((_, j) => j !== i) })}
                                                                />
                                                            </td>
                                                        </tr>
                                                    ))}
                                                    {form.lineas.length === 0 && (
                                                        <tr>
                                                            <td colSpan={7} className="px-4 py-6 text-center text-sm text-tertiary">
                                                                Sin ítems. Usa “Agregar ítem”.
                                                            </td>
                                                        </tr>
                                                    )}
                                                </tbody>
                                            </table>
                                        </div>
                                    </div>
                                </div>

                                <div className="flex flex-col-reverse items-stretch gap-3 border-t border-secondary p-4 sm:flex-row sm:items-center sm:justify-between">
                                    <p className="text-sm text-error-primary">
                                        {intento && (!form.fecha || !form.ciudad.trim()) ? "Completa la fecha y la ciudad." : ""}
                                    </p>
                                    <div className="flex gap-3">
                                        <Button color="secondary" onPress={() => setForm(null)}>
                                            Cancelar
                                        </Button>
                                        <Button iconLeading={Check} onPress={guardar}>
                                            {esEdicion ? "Guardar cambios" : "Crear POP"}
                                        </Button>
                                    </div>
                                </div>
                            </div>
                        )}
                    </Dialog>
                </Modal>
            </ModalOverlay>

            {/* Ver / imprimir */}
            <ModalOverlay isOpen={!!verReg} onOpenChange={(open) => !open && setVerReg(null)} isDismissable>
                <Modal className="max-w-4xl">
                    <Dialog aria-label="Vista previa del documento POP">
                        {verReg && (
                            <div className="w-full">
                                <div className="flex items-center justify-between gap-3 border-b border-secondary px-5 py-3 print:hidden">
                                    <p className="text-sm font-semibold text-secondary">Vista previa del documento</p>
                                    <div className="flex items-center gap-2">
                                        <Button size="sm" iconLeading={Printer} onPress={() => window.print()}>
                                            Imprimir
                                        </Button>
                                        <CloseButton onPress={() => setVerReg(null)} size="md" />
                                    </div>
                                </div>
                                <DocumentoPOP r={verReg} />
                            </div>
                        )}
                    </Dialog>
                </Modal>
            </ModalOverlay>

            <ConfirmDialog
                isOpen={!!aEliminar}
                onOpenChange={(open) => !open && setAEliminar(null)}
                title={aEliminar ? `¿Eliminar el POP #${aEliminar.nro}?` : ""}
                description={aEliminar ? `${aEliminar.ciudad} · ${fechaCorta(aEliminar.fecha)}. Esta acción no se puede deshacer.` : undefined}
                confirmLabel="Eliminar"
                icon={Trash01}
                onConfirm={() => {
                    setRegistros((rs) => rs.filter((r) => r.nro !== aEliminar?.nro));
                    toast.success(`POP #${aEliminar?.nro} eliminado`);
                    setAEliminar(null);
                }}
            />
        </PageContainer>
    );
}

/** Documento imprimible (fondo blanco siempre, también en modo oscuro). */
const DocumentoPOP = ({ r }: { r: RegistroPOP }) => {
    const b = "border border-gray-400";
    return (
        <div id="pop-documento" className="bg-white p-6 font-sans text-xs text-gray-900">
            <div className={b}>
                <div className="flex border-b border-gray-400">
                    <div className="w-1/2 border-r border-gray-400 px-3 py-1.5 text-sm font-bold">MODELO POP</div>
                    <div className="flex-1 border-r border-gray-400 px-3 py-1.5 font-semibold text-red-600">Material POP / Suministros</div>
                    <div className="flex items-center gap-2 px-3 py-1.5">
                        <span className="text-gray-500">Nro</span>
                        <span className="font-bold">{r.nro}</span>
                    </div>
                </div>
                {[
                    [
                        ["Fecha", fechaCorta(r.fecha)],
                        ["Canal", r.canal],
                        ["NIT", r.nit],
                    ],
                    [
                        ["Ciudad", r.ciudad],
                        ["Supervisor", r.supervisor],
                        ["Razón", r.razsocial],
                    ],
                ].map((fila, i) => (
                    <div key={i} className={`flex ${i === 0 ? "border-b border-gray-400" : ""}`}>
                        {fila.map(([k, v], j) => (
                            <div key={k} className={`flex flex-1 ${j < 2 ? "border-r border-gray-400" : ""}`}>
                                <div className="w-24 border-r border-gray-400 px-3 py-1.5 text-gray-500">{k}</div>
                                <div className="flex-1 px-3 py-1.5 font-medium">{v}</div>
                            </div>
                        ))}
                    </div>
                ))}
            </div>
            <table className="w-full border-collapse border border-t-0 border-gray-400">
                <thead>
                    <tr className="bg-gray-100">
                        {["Ítem", "Descripción", "Cuenta", "Nombre cuenta", "Cantidad", "Reponedor", "Firma"].map((h) => (
                            <th key={h} className="border border-gray-400 px-2 py-1.5 text-left font-bold">
                                {h}
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {r.lineas.map((l, i) => (
                        <tr key={i}>
                            <td className="border border-gray-300 px-2 py-1.5 font-mono">{l.item}</td>
                            <td className="border border-gray-300 px-2 py-1.5">{l.descripcion}</td>
                            <td className="border border-gray-300 px-2 py-1.5 font-mono">{l.cuenta}</td>
                            <td className="border border-gray-300 px-2 py-1.5">{l.nombreCuenta}</td>
                            <td className="border border-gray-300 px-2 py-1.5 text-center font-semibold">{l.cantidad}</td>
                            <td className="border border-gray-300 px-2 py-1.5">{l.reponedor}</td>
                            <td className="border border-gray-300 px-2 py-1.5" />
                        </tr>
                    ))}
                    {Array.from({ length: Math.max(0, 12 - r.lineas.length) }, (_, n) => (
                        <tr key={`vacia-${n}`} className="h-6">
                            {Array.from({ length: 7 }, (_, c) => (
                                <td key={c} className="border border-gray-300" />
                            ))}
                        </tr>
                    ))}
                </tbody>
            </table>
            <div className="flex border border-t-0 border-gray-400">
                {["FIRMA DEL REPONEDOR", "FIRMA DEL SUPERVISOR DE TRADE"].map((t, i) => (
                    <div key={t} className={`flex-1 px-4 py-6 text-center ${i === 0 ? "border-r border-gray-400" : ""}`}>
                        <div className="mb-2 h-10 border-b border-gray-400" />
                        <p className="text-xs font-bold tracking-wide">{t}</p>
                    </div>
                ))}
            </div>
        </div>
    );
};
