import { useCallback, useEffect, useMemo, useState } from "react";
import { type DateValue, getLocalTimeZone, today } from "@internationalized/date";
import { AlertCircle, Building07, Check, Download01, RefreshCw05, Trash01 } from "@untitledui/icons";
import { BarraSegmentada, type Segmento } from "@/components/app/barra-segmentada";
import { CampoFechaCalendario } from "@/components/app/campo-fecha-calendario";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { Esqueleto, EsqueletoLista } from "@/components/app/esqueleto";
import { PageContainer, PageHeader } from "@/components/app/page-header";
import { toast } from "@/components/app/toast";
import { EmptyState } from "@/components/application/empty-state/empty-state";
import { Table, TableCard } from "@/components/application/table/table";
import { Badge } from "@/components/base/badges/badges";
import { Button } from "@/components/base/buttons/button";
import { ButtonUtility } from "@/components/base/buttons/button-utility";
import { InputNumber } from "@/components/base/input/input-number";
import { Label } from "@/components/base/input/label";
import { Select } from "@/components/base/select/select";
import productosService, { type ProductoSimple } from "@/services/productos.service";
import reemplazoCervezaService, { type ReemplazoCervezaRecord } from "@/services/reemplazo-cerveza.service";
import salasService, { type Sala } from "@/services/salas.service";
import { cx } from "@/utils/cx";
import { fechaCorta } from "@/utils/informe-reposicion-pdf";
import { descargarReporteReemplazo } from "@/utils/reemplazo-cerveza-pdf";

type Estado = "pinchado" | "abollado" | "por_vencer" | "vencido";

const ESTADOS: { valor: Estado; label: string; color: "error" | "warning" | "blue" | "purple" }[] = [
    { valor: "pinchado", label: "Pinchado", color: "error" },
    { valor: "abollado", label: "Abollado", color: "warning" },
    { valor: "por_vencer", label: "Por vencer", color: "blue" },
    { valor: "vencido", label: "Vencido", color: "purple" },
];

const estadoInfo = (obs: string | null) => ESTADOS.find((e) => e.valor === obs);

/** "2026-11-13 10:12:00" o ISO → "2026-11-13" en hora local. */
const diaLocal = (valor: string | null): string => {
    const texto = String(valor ?? "");
    if (/[zZ]|[+-]\d{2}:\d{2}$/.test(texto)) {
        const d = new Date(texto);
        if (!Number.isNaN(d.getTime())) return d.toLocaleDateString("en-CA");
    }
    return texto.slice(0, 10);
};

const horaLocal = (valor: string | null): string => {
    const texto = String(valor ?? "");
    const d = new Date(/[zZ]|[+-]\d{2}:\d{2}$/.test(texto) ? texto : texto.replace(" ", "T"));
    return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString("es-BO", { hour: "2-digit", minute: "2-digit" });
};

const etiquetaDia = (dia: string) => {
    const hoy = today(getLocalTimeZone());
    if (dia === hoy.toString()) return "Hoy";
    if (dia === hoy.subtract({ days: 1 }).toString()) return "Ayer";
    return fechaCorta(dia);
};

/** Sugiere el estado según la fecha de vencimiento: vencida o dentro de 30 días. */
const estadoSugerido = (fecha: DateValue | null): Estado | null => {
    if (!fecha) return null;
    const hoy = today(getLocalTimeZone());
    if (fecha.compare(hoy) < 0) return "vencido";
    if (fecha.compare(hoy.add({ days: 30 })) <= 0) return "por_vencer";
    return null;
};

const nombreSala = (s: Sala) => (s.alias ? `${s.nombre || s.codigo} (${s.alias})` : s.nombre || s.codigo);

export default function ReemplazoCerveza() {
    const [salas, setSalas] = useState<Sala[]>([]);
    const [cervezas, setCervezas] = useState<ProductoSimple[]>([]);
    const [cargandoCatalogos, setCargandoCatalogos] = useState(true);

    const [salaId, setSalaId] = useState<string | null>(null);
    const [productoId, setProductoId] = useState<string | null>(null);
    const [cantidad, setCantidad] = useState<number>(NaN);
    const [vencimiento, setVencimiento] = useState<DateValue | null>(null);
    /** El calendario abre en el mes del último vencimiento guardado: el siguiente suele estar cerca. */
    const [ultimoVencimiento, setUltimoVencimiento] = useState<DateValue | null>(null);
    const [estado, setEstado] = useState<Estado | null>(null);
    const [intentoGuardar, setIntentoGuardar] = useState(false);
    const [guardando, setGuardando] = useState(false);

    const [registros, setRegistros] = useState<ReemplazoCervezaRecord[]>([]);
    const [cargandoRegistros, setCargandoRegistros] = useState(false);
    const [aEliminar, setAEliminar] = useState<ReemplazoCervezaRecord | null>(null);
    const [eliminando, setEliminando] = useState(false);
    const [generandoPdf, setGenerandoPdf] = useState(false);

    const sala = salas.find((s) => s.codigo === salaId) ?? null;

    useEffect(() => {
        Promise.allSettled([salasService.getSalas(), productosService.getCervezas()])
            .then(([rs, rc]) => {
                if (rs.status === "fulfilled") {
                    const unicas = new Map<string, Sala>();
                    for (const s of rs.value ?? []) if (s.codigo && !unicas.has(s.codigo)) unicas.set(s.codigo, s);
                    setSalas([...unicas.values()]);
                } else toast.error("No se pudieron cargar las salas", "Recarga la página para intentarlo de nuevo.");
                if (rc.status === "fulfilled") setCervezas(rc.value);
                else toast.error("No se pudieron cargar las cervezas", "Recarga la página para intentarlo de nuevo.");
            })
            .finally(() => setCargandoCatalogos(false));
    }, []);

    const cargarRegistros = useCallback(async (cardCode: string) => {
        setCargandoRegistros(true);
        try {
            setRegistros(await reemplazoCervezaService.getRegistrosPorSala(cardCode));
        } catch {
            toast.error("No se pudieron cargar los registros de la sala");
        } finally {
            setCargandoRegistros(false);
        }
    }, []);

    useEffect(() => {
        setRegistros([]);
        if (salaId) cargarRegistros(salaId);
    }, [salaId, cargarRegistros]);

    const elegirVencimiento = (fecha: DateValue | null) => {
        setVencimiento(fecha);
        const sugerido = estadoSugerido(fecha);
        // Solo sugerir si no hay estado elegido o el actual era una sugerencia de fecha.
        if (sugerido && (!estado || estado === "por_vencer" || estado === "vencido")) setEstado(sugerido);
    };

    const faltantes = [
        !salaId && "sala",
        !productoId && "producto",
        !(cantidad > 0) && "cantidad",
        !vencimiento && "fecha de vencimiento",
        !estado && "estado",
    ].filter(Boolean) as string[];

    const guardar = async () => {
        setIntentoGuardar(true);
        if (faltantes.length || !salaId || !productoId || !estado || !vencimiento) return;
        setGuardando(true);
        try {
            await reemplazoCervezaService.crearReemplazo({
                cardCode: salaId,
                itemCode: productoId,
                stock: cantidad,
                expirationDate: vencimiento.toString(),
                observations: estado,
            });
            toast.success("Reemplazo guardado", `${cantidad} u. de ${cervezas.find((c) => c.codigoProducto === productoId)?.nombreProducto ?? productoId}`);
            // Se conservan la sala y el producto para registrar otro estado del mismo producto.
            setCantidad(NaN);
            setUltimoVencimiento(vencimiento);
            setVencimiento(null);
            setEstado(null);
            setIntentoGuardar(false);
            await cargarRegistros(salaId);
        } catch (error: any) {
            toast.error("No se pudo guardar el reemplazo", error.response?.data?.message || error.message);
        } finally {
            setGuardando(false);
        }
    };

    const eliminar = async () => {
        if (!aEliminar || !salaId) return;
        setEliminando(true);
        try {
            await reemplazoCervezaService.eliminarRegistro(aEliminar.id);
            toast.success("Registro eliminado");
            setAEliminar(null);
            await cargarRegistros(salaId);
        } catch {
            toast.error("No se pudo eliminar el registro");
        } finally {
            setEliminando(false);
        }
    };

    const grupos = useMemo(() => {
        const porDia = new Map<string, ReemplazoCervezaRecord[]>();
        for (const r of registros) {
            const dia = diaLocal(r.created_at);
            porDia.set(dia, [...(porDia.get(dia) ?? []), r]);
        }
        return [...porDia.entries()].sort(([a], [b]) => b.localeCompare(a));
    }, [registros]);

    const totalUnidades = registros.reduce((acc, r) => acc + Number(r.stock || 0), 0);

    // Unidades por estado, en el orden validado para los colores del gráfico.
    const unidadesPorEstado = useMemo((): Segmento[] => {
        const suma = (filtro: (r: ReemplazoCervezaRecord) => boolean) => registros.filter(filtro).reduce((acc, r) => acc + Number(r.stock || 0), 0);
        const orden: Estado[] = ["pinchado", "por_vencer", "abollado", "vencido"];
        return [
            ...orden.map((valor) => ({
                id: valor,
                label: ESTADOS.find((e) => e.valor === valor)!.label,
                valor: suma((r) => r.observations === valor),
                color: valor.replace("_", "-"),
            })),
            { id: "otro", label: "Sin estado", valor: suma((r) => !estadoInfo(r.observations)), color: "otro" },
        ];
    }, [registros]);

    const descargarPdf = async () => {
        if (!sala) return;
        setGenerandoPdf(true);
        try {
            await descargarReporteReemplazo({
                sala: nombreSala(sala),
                registros: registros.map((r) => ({
                    producto: r.ItemName || "Producto sin nombre",
                    codigo: r.ItemCode,
                    cantidad: Number(r.stock || 0),
                    vencimiento: r.expiration_date,
                    estado: estadoInfo(r.observations)?.label ?? (r.observations || "-"),
                    registrado: `${fechaCorta(diaLocal(r.created_at))} ${horaLocal(r.created_at)}`.trim(),
                })),
            });
        } catch {
            toast.error("No se pudo generar el PDF");
        } finally {
            setGenerandoPdf(false);
        }
    };

    return (
        <PageContainer>
            <PageHeader
                title="Reemplazo de cerveza"
                description="Registra cervezas pinchadas, abolladas o por vencer en cada sala."
                actions={
                    registros.length > 0 && (
                        <Button color="secondary" iconLeading={Download01} isLoading={generandoPdf} showTextWhileLoading onPress={descargarPdf}>
                            Descargar PDF
                        </Button>
                    )
                }
            />

            <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,400px)_minmax(0,1fr)]">
                {/* Formulario */}
                <div className="flex flex-col gap-5 rounded-xl bg-primary p-5 shadow-xs ring-1 ring-secondary lg:sticky lg:top-6">
                    <Select.ComboBox
                        label="Sala"
                        placeholder={cargandoCatalogos ? "Cargando salas..." : "Buscar sala"}
                        shortcut={false}
                        isDisabled={cargandoCatalogos}
                        items={salas.map((s) => ({ id: s.codigo, label: s.nombre || s.codigo, supportingText: s.alias || s.codigo }))}
                        selectedKey={salaId}
                        onSelectionChange={(key) => {
                            setSalaId(key ? String(key) : null);
                            setProductoId(null);
                        }}
                        isInvalid={intentoGuardar && !salaId}
                    >
                        {(item) => (
                            <Select.Item id={item.id} supportingText={item.supportingText}>
                                {item.label}
                            </Select.Item>
                        )}
                    </Select.ComboBox>

                    <Select.ComboBox
                        label="Producto"
                        placeholder={!salaId ? "Elige una sala primero" : "Buscar cerveza"}
                        shortcut={false}
                        isDisabled={!salaId}
                        items={cervezas.map((c) => ({ id: c.codigoProducto, label: c.nombreProducto, supportingText: c.codigoProducto }))}
                        selectedKey={productoId}
                        onSelectionChange={(key) => setProductoId(key ? String(key) : null)}
                        isInvalid={intentoGuardar && !productoId}
                    >
                        {(item) => (
                            <Select.Item id={item.id} supportingText={item.supportingText}>
                                {item.label}
                            </Select.Item>
                        )}
                    </Select.ComboBox>

                    <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                        <InputNumber
                            label="Cantidad"
                            orientation="horizontal"
                            minValue={0}
                            maxValue={99999}
                            step={1}
                            value={cantidad}
                            onChange={setCantidad}
                            placeholder="0"
                            isInvalid={intentoGuardar && !(cantidad > 0)}
                        />
                        <CampoFechaCalendario
                            label="Fecha de vencimiento"
                            value={vencimiento}
                            onChange={elegirVencimiento}
                            placeholderValue={ultimoVencimiento ?? undefined}
                            isInvalid={intentoGuardar && !vencimiento}
                        />
                    </div>

                    <div className="flex flex-col gap-1.5">
                        <Label isInvalid={intentoGuardar && !estado}>Estado</Label>
                        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Estado">
                            {ESTADOS.map((e) => {
                                const activo = estado === e.valor;
                                return (
                                    <button
                                        key={e.valor}
                                        type="button"
                                        role="radio"
                                        aria-checked={activo}
                                        onClick={() => setEstado(e.valor)}
                                        className={cx(
                                            "flex h-11 items-center justify-between gap-2 rounded-lg px-3 text-sm font-semibold shadow-xs ring-1 outline-focus-ring transition duration-100 ease-linear ring-inset focus-visible:outline-2 focus-visible:outline-offset-2",
                                            activo
                                                ? "bg-brand-primary_alt text-brand-secondary ring-2 ring-brand"
                                                : "bg-primary text-secondary ring-primary hover:bg-primary_hover",
                                        )}
                                    >
                                        {e.label}
                                        {activo && <Check className="size-4" aria-hidden="true" />}
                                    </button>
                                );
                            })}
                        </div>
                        {vencimiento && estadoSugerido(vencimiento) && <p className="text-sm text-tertiary">Sugerido según la fecha de vencimiento.</p>}
                    </div>

                    <div className="flex flex-col gap-2">
                        <Button size="lg" iconLeading={Check} isLoading={guardando} showTextWhileLoading onPress={guardar}>
                            Guardar registro
                        </Button>
                        {intentoGuardar && faltantes.length > 0 && (
                            <p className="flex items-center gap-1.5 text-sm text-error-primary">
                                <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
                                Falta: {faltantes.join(", ")}.
                            </p>
                        )}
                    </div>
                </div>

                {/* Registros de la sala */}
                {!salaId ? (
                    <div className="rounded-xl bg-primary py-12 shadow-xs ring-1 ring-secondary">
                        <EmptyState size="sm">
                            <EmptyState.Header pattern="none">
                                <EmptyState.FeaturedIcon icon={Building07} color="gray" />
                            </EmptyState.Header>
                            <EmptyState.Content>
                                <EmptyState.Title>Elige una sala</EmptyState.Title>
                                <EmptyState.Description>Aquí verás los reemplazos registrados en esa sala.</EmptyState.Description>
                            </EmptyState.Content>
                        </EmptyState>
                    </div>
                ) : cargandoRegistros && registros.length === 0 ? (
                    <div className="overflow-hidden rounded-xl bg-primary shadow-xs ring-1 ring-secondary">
                        <div className="flex flex-col gap-2 border-b border-secondary px-4 py-5 md:px-6">
                            <Esqueleto className="h-5 w-40" />
                            <Esqueleto className="h-4 w-28" />
                        </div>
                        <EsqueletoLista filas={4} />
                    </div>
                ) : registros.length === 0 ? (
                    <div className="rounded-xl bg-primary py-12 shadow-xs ring-1 ring-secondary">
                        <EmptyState size="sm">
                            <EmptyState.Header pattern="none">
                                <EmptyState.FeaturedIcon icon={RefreshCw05} color="gray" />
                            </EmptyState.Header>
                            <EmptyState.Content>
                                <EmptyState.Title>Sin registros en esta sala</EmptyState.Title>
                                <EmptyState.Description>Los reemplazos que guardes aparecerán aquí.</EmptyState.Description>
                            </EmptyState.Content>
                        </EmptyState>
                    </div>
                ) : (
                    <TableCard.Root>
                        <TableCard.Header
                            title={sala ? nombreSala(sala) : "Registros"}
                            badge={`${registros.length} ${registros.length === 1 ? "registro" : "registros"}`}
                            description={`${totalUnidades} unidades en total`}
                        />
                        <div className="border-b border-secondary px-4 py-4 md:px-6">
                            <BarraSegmentada titulo="Unidades por estado" segmentos={unidadesPorEstado} unidad="u." />
                        </div>
                        {grupos.map(([dia, items]) => (
                            <div key={dia}>
                                <p className="border-b border-secondary bg-secondary px-6 py-2 text-xs font-semibold text-tertiary">
                                    {etiquetaDia(dia)} · {items.length} {items.length === 1 ? "registro" : "registros"}
                                </p>
                                <Table aria-label={`Registros ${etiquetaDia(dia)}`} size="sm">
                                    <Table.Header bordered={false} className="sr-only">
                                        <Table.Head id="producto" label="Producto" isRowHeader />
                                        <Table.Head id="cantidad" label="Cantidad" />
                                        <Table.Head id="vence" label="Vence" />
                                        <Table.Head id="estado" label="Estado" />
                                        <Table.Head id="acciones" label="Acciones" />
                                    </Table.Header>
                                    <Table.Body>
                                        {items.map((r) => {
                                            const info = estadoInfo(r.observations);
                                            return (
                                                <Table.Row key={r.id} id={String(r.id)}>
                                                    <Table.Cell className="w-[46%]">
                                                        <p className="font-medium text-primary">{r.ItemName || "Producto sin nombre"}</p>
                                                        <p className="text-tertiary">
                                                            {r.ItemCode} · {horaLocal(r.created_at)}
                                                        </p>
                                                    </Table.Cell>
                                                    <Table.Cell className="w-[12%] text-right">
                                                        <span className="text-md font-semibold text-primary">{r.stock}</span>
                                                        <span className="ml-1 text-tertiary">u.</span>
                                                    </Table.Cell>
                                                    <Table.Cell className="w-[18%] whitespace-nowrap">
                                                        {r.expiration_date ? fechaCorta(String(r.expiration_date)) : "-"}
                                                    </Table.Cell>
                                                    <Table.Cell className="w-[16%]">
                                                        <Badge size="sm" type="pill-color" color={info?.color ?? "gray"}>
                                                            {info?.label ?? (r.observations || "Sin estado")}
                                                        </Badge>
                                                    </Table.Cell>
                                                    <Table.Cell className="w-[8%] text-right">
                                                        <ButtonUtility
                                                            size="xs"
                                                            color="tertiary"
                                                            icon={Trash01}
                                                            tooltip="Eliminar"
                                                            onPress={() => setAEliminar(r)}
                                                        />
                                                    </Table.Cell>
                                                </Table.Row>
                                            );
                                        })}
                                    </Table.Body>
                                </Table>
                            </div>
                        ))}
                    </TableCard.Root>
                )}
            </div>

            <ConfirmDialog
                isOpen={!!aEliminar}
                onOpenChange={(open) => !open && setAEliminar(null)}
                title="¿Eliminar este registro?"
                description={aEliminar ? `${aEliminar.stock} u. de ${aEliminar.ItemName || aEliminar.ItemCode}. Esta acción no se puede deshacer.` : undefined}
                confirmLabel="Eliminar"
                icon={Trash01}
                isLoading={eliminando}
                onConfirm={eliminar}
            />
        </PageContainer>
    );
}
