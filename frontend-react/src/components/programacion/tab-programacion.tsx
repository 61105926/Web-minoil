import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Calendar, CalendarCheck01, ChevronDown, Edit01, Plus, SearchLg, Trash01 } from "@untitledui/icons";
import { Buscador } from "@/components/app/buscador";
import { CampoFecha } from "@/components/app/campo-fecha";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { EsqueletoTarjetas } from "@/components/app/esqueleto";
import { MenuAcciones } from "@/components/app/menu-acciones";
import { Paginacion } from "@/components/app/paginacion";
import { toast } from "@/components/app/toast";
import { EmptyState } from "@/components/application/empty-state/empty-state";
import { SlideoutMenu } from "@/components/application/slideout-menus/slideout-menu";
import { Badge, BadgeWithIcon } from "@/components/base/badges/badges";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Select } from "@/components/base/select/select";
import { Toggle } from "@/components/base/toggle/toggle";
import { FeaturedIcon } from "@/components/foundations/featured-icon/featured-icon";
import svc, { type PlayersTask, type ProductoSAP, type Ruta, type TradeItem } from "@/services/categoria-relevamiento.service";
import { cx } from "@/utils/cx";
import { AlcanceSelector } from "./alcance-selector";
import {
    ESTADOS,
    type EstadoTarea,
    NIVELES,
    type Nivel,
    PAGE_SIZE,
    alcanceFromString,
    alcanceSummary,
    alcanceToString,
    diasRestantes,
    estadoInfo,
    estadoKey,
    fechaCorta,
    hoyIso,
    nivelInfo,
    paginar,
    resolverNombreCompetidor,
    totalPaginas,
} from "./shared";
import { RangoCompetidor } from "./tab-asignacion";

interface TabProgramacionProps {
    tareas: PlayersTask[];
    setTareas: (fn: (prev: PlayersTask[]) => PlayersTask[]) => void;
    productos: ProductoSAP[];
    tradeItems: TradeItem[];
    ciudades: { code: string; name: string }[];
    rutas: Ruta[];
    cargando: boolean;
    recargar: () => Promise<void>;
}

const nuevoForm = () => ({ itemCode: "", fecha: hoyIso(), fechaini: hoyIso(), fechafin: hoyIso() });

export const TabProgramacion = ({ tareas, setTareas, productos, tradeItems, ciudades, rutas, cargando, recargar }: TabProgramacionProps) => {
    // ---------- Crear ----------
    const [formAbierto, setFormAbierto] = useState(true);
    const [form, setForm] = useState(nuevoForm);
    const [nivel, setNivel] = useState<Nivel>("nacional");
    const [alcance, setAlcance] = useState<string[]>([]);
    const [competidores, setCompetidores] = useState<{ codigo: string; nombre: string }[] | null>(null);
    const [error, setError] = useState("");
    const [guardando, setGuardando] = useState(false);

    // ---------- Lista ----------
    const [filtroTexto, setFiltroTexto] = useState("");
    const [filtroNivel, setFiltroNivel] = useState<string>("");
    const [filtroEstado, setFiltroEstado] = useState<string>("");
    const [page, setPage] = useState(1);

    // ---------- Editar / eliminar ----------
    // `editando` se conserva al cerrar para que el panel no quede vacío durante la animación de salida.
    const [editando, setEditando] = useState<PlayersTask | null>(null);
    const [edicionAbierta, setEdicionAbierta] = useState(false);
    const [editForm, setEditForm] = useState({ fechaini: "", fechafin: "", cartera: 0 });
    const [editNivel, setEditNivel] = useState<Nivel>("nacional");
    const [editAlcance, setEditAlcance] = useState<string[]>([]);
    const [editError, setEditError] = useState("");
    const [guardandoEdicion, setGuardandoEdicion] = useState(false);
    const [aEliminar, setAEliminar] = useState<PlayersTask | null>(null);
    const [eliminando, setEliminando] = useState(false);

    const opcionesProductos = useMemo(() => productos.map((p) => ({ id: p.itemCode, label: p.itemName, supportingText: p.itemCode })), [productos]);

    const elegirProducto = async (itemCode: string | null) => {
        setForm((f) => ({ ...f, itemCode: itemCode ?? "" }));
        setCompetidores(null);
        if (!itemCode) return;
        try {
            const asig = await svc.getPlayerSap(itemCode);
            setCompetidores(
                [asig?.players1, asig?.players2, asig?.players3].filter(Boolean).map((c) => ({ codigo: c!, nombre: resolverNombreCompetidor(c, tradeItems) })),
            );
        } catch {
            setCompetidores([]);
        }
    };

    const crear = async () => {
        setError("");
        if (!form.itemCode) return setError("Elige un producto.");
        if (!form.fechaini || !form.fechafin) return setError("Las fechas de inicio y fin son obligatorias.");
        if (form.fechafin < form.fechaini) return setError("La fecha de fin no puede ser anterior al inicio.");
        if (nivel !== "nacional" && alcance.length === 0) return setError(`Elige al menos un elemento de ${nivelInfo(nivel).label.toLowerCase()}.`);
        setGuardando(true);
        try {
            await svc.createTarea({
                itemCode: form.itemCode,
                fecha: form.fecha,
                fechaini: form.fechaini,
                fechafin: form.fechafin,
                cartera: 0,
                nivel,
                alcance: alcanceToString(alcance),
            });
            toast.success("Programación creada", productos.find((p) => p.itemCode === form.itemCode)?.itemName);
            setForm(nuevoForm());
            setNivel("nacional");
            setAlcance([]);
            setCompetidores(null);
            setFormAbierto(false);
            await recargar();
        } catch (e: any) {
            setError(e?.response?.data?.message ?? "Error al guardar.");
        } finally {
            setGuardando(false);
        }
    };

    const nombreProducto = (t: PlayersTask) => t.itemName ?? "";

    const filtradas = useMemo(() => {
        const q = filtroTexto.toLowerCase();
        return tareas.filter((t) => {
            if (q && !t.itemCode.toLowerCase().includes(q) && !nombreProducto(t).toLowerCase().includes(q)) return false;
            if (filtroNivel && (t.nivel ?? "nacional") !== filtroNivel) return false;
            if (filtroEstado && estadoKey(t) !== filtroEstado) return false;
            return true;
        });
    }, [tareas, filtroTexto, filtroNivel, filtroEstado]);
    useEffect(() => setPage(1), [filtroTexto, filtroNivel, filtroEstado]);

    const conteo = (e: EstadoTarea) => tareas.filter((t) => estadoKey(t) === e).length;
    const metricas = [
        { label: "Total", valor: tareas.length, color: "gray" as const },
        { label: "Vigentes", valor: conteo("vigente"), color: "success" as const },
        { label: "Pendientes", valor: conteo("pendiente"), color: "warning" as const },
        { label: "Vencidas", valor: conteo("vencido"), color: "error" as const },
    ];

    const toggleActivo = async (t: PlayersTask, activo: boolean) => {
        const actualizar = (valor: number) =>
            setTareas((prev) => prev.map((x) => (x.itemCode === t.itemCode && x.fecha === t.fecha ? { ...x, activo: valor } : x)));
        actualizar(activo ? 1 : 0);
        try {
            await svc.updateTarea(t.itemCode, t.fecha, { activo: activo ? 1 : 0 });
        } catch {
            actualizar(activo ? 0 : 1);
            toast.error("No se pudo cambiar el estado");
        }
    };

    const abrirEdicion = (t: PlayersTask) => {
        setEditando(t);
        setEditError("");
        setEditForm({ fechaini: t.fechaini, fechafin: t.fechafin, cartera: t.cartera });
        setEditNivel(((t.nivel as Nivel) ?? "nacional") || "nacional");
        setEditAlcance(alcanceFromString(t.alcance));
        setEdicionAbierta(true);
    };

    const cerrarEdicion = () => !guardandoEdicion && setEdicionAbierta(false);

    const guardarEdicion = async () => {
        if (!editando) return;
        if (editForm.fechafin < editForm.fechaini) return setEditError("La fecha de fin no puede ser anterior al inicio.");
        if (editNivel !== "nacional" && editAlcance.length === 0)
            return setEditError(`Elige al menos un elemento de ${nivelInfo(editNivel).label.toLowerCase()}.`);
        setGuardandoEdicion(true);
        try {
            const payload = { ...editForm, nivel: editNivel, alcance: alcanceToString(editAlcance) };
            await svc.updateTarea(editando.itemCode, editando.fecha, payload);
            setTareas((prev) => prev.map((x) => (x.itemCode === editando.itemCode && x.fecha === editando.fecha ? { ...x, ...payload } : x)));
            setEdicionAbierta(false);
            toast.success("Programación actualizada");
        } catch (e: any) {
            setEditError(e?.response?.data?.message ?? "Error al guardar.");
        } finally {
            setGuardandoEdicion(false);
        }
    };

    const eliminar = async () => {
        if (!aEliminar) return;
        setEliminando(true);
        try {
            await svc.deleteTarea(aEliminar.itemCode, aEliminar.fecha);
            setAEliminar(null);
            toast.success("Programación eliminada");
            await recargar();
        } catch {
            toast.error("No se pudo eliminar la programación");
        } finally {
            setEliminando(false);
        }
    };

    const hayFiltros = filtroTexto || filtroNivel || filtroEstado;

    return (
        <div className="flex flex-col gap-5">
            {/* Métricas */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {metricas.map((m) => (
                    <div key={m.label} className="rounded-xl bg-primary p-4 shadow-xs ring-1 ring-secondary">
                        <div className="flex items-center gap-2">
                            <span
                                className={cx(
                                    "size-2 rounded-full",
                                    {
                                        gray: "bg-fg-quaternary",
                                        success: "bg-fg-success-secondary",
                                        warning: "bg-fg-warning-secondary",
                                        error: "bg-fg-error-secondary",
                                    }[m.color],
                                )}
                            />
                            <p className="text-sm font-medium text-tertiary">{m.label}</p>
                        </div>
                        <p className="mt-2 text-display-xs font-semibold text-primary">{m.valor}</p>
                    </div>
                ))}
            </div>

            {/* Nueva programación */}
            <div className="overflow-hidden rounded-xl bg-primary shadow-xs ring-1 ring-secondary">
                <button
                    type="button"
                    onClick={() => setFormAbierto((v) => !v)}
                    aria-expanded={formAbierto}
                    className="flex w-full items-center gap-4 p-5 text-left outline-focus-ring hover:bg-primary_hover focus-visible:outline-2 focus-visible:-outline-offset-2"
                >
                    <FeaturedIcon color="brand" theme="light" size="md" icon={CalendarCheck01} />
                    <div className="min-w-0 flex-1">
                        <p className="text-md font-semibold text-primary">Nueva programación</p>
                        <p className="text-sm text-tertiary">Los competidores se cargan desde la asignación del producto.</p>
                    </div>
                    <ChevronDown className={cx("size-5 shrink-0 text-fg-quaternary transition-transform", formAbierto && "rotate-180")} aria-hidden="true" />
                </button>

                {formAbierto && (
                    <div className="flex flex-col gap-5 border-t border-secondary p-5">
                        <Buscador
                            label="Producto"
                            placeholder="Buscar producto SAP"
                            opciones={opcionesProductos}
                            value={form.itemCode || null}
                            onChange={elegirProducto}
                            isInvalid={!!error && !form.itemCode}
                        />

                        {form.itemCode && competidores !== null && (
                            <div className="-mt-2 flex flex-col gap-2">
                                <p className="text-sm font-medium text-secondary">Competidores asignados</p>
                                {competidores.length > 0 ? (
                                    <div className="flex flex-wrap gap-2">
                                        {competidores.map((c, i) => (
                                            <span
                                                key={c.codigo}
                                                className="flex items-center gap-2 rounded-lg py-1 pr-2.5 pl-1 text-sm ring-1 ring-secondary ring-inset"
                                            >
                                                <RangoCompetidor n={i + 1} />
                                                <span className="font-mono text-xs text-quaternary">{c.codigo}</span>
                                                <span className="text-secondary">{c.nombre}</span>
                                            </span>
                                        ))}
                                    </div>
                                ) : (
                                    <p className="flex items-center gap-2 rounded-lg bg-warning-primary px-3 py-2 text-sm text-warning-primary">
                                        <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
                                        Este producto no tiene competidores asignados. Configúralo en la pestaña Asignación.
                                    </p>
                                )}
                            </div>
                        )}

                        <div className="grid gap-4 sm:grid-cols-3">
                            <CampoFecha label="Fecha de registro" value={form.fecha} onChange={(v) => setForm((f) => ({ ...f, fecha: v }))} />
                            <CampoFecha label="Inicio" isRequired value={form.fechaini} onChange={(v) => setForm((f) => ({ ...f, fechaini: v }))} />
                            <CampoFecha
                                label="Fin"
                                isRequired
                                isInvalid={!!form.fechafin && form.fechafin < form.fechaini}
                                desde={form.fechaini}
                                value={form.fechafin}
                                onChange={(v) => setForm((f) => ({ ...f, fechafin: v }))}
                            />
                        </div>

                        <AlcanceSelector
                            nivel={nivel}
                            items={alcance}
                            onNivelChange={setNivel}
                            onItemsChange={setAlcance}
                            ciudades={ciudades}
                            rutas={rutas}
                            isInvalid={!!error && nivel !== "nacional" && alcance.length === 0}
                        />

                        <div className="flex flex-col-reverse items-stretch gap-3 border-t border-secondary pt-4 sm:flex-row sm:items-center sm:justify-between">
                            <p className="text-sm text-error-primary">{error}</p>
                            <Button iconLeading={Plus} isLoading={guardando} showTextWhileLoading onPress={crear}>
                                Crear programación
                            </Button>
                        </div>
                    </div>
                )}
            </div>

            {/* Filtros */}
            <div className="flex flex-wrap items-end gap-3">
                <Input
                    className="min-w-56 flex-1"
                    icon={SearchLg}
                    aria-label="Buscar programación"
                    placeholder="Buscar producto"
                    value={filtroTexto}
                    onChange={setFiltroTexto}
                />
                <div className="w-52">
                    <Select
                        aria-label="Nivel"
                        placeholder="Todos los niveles"
                        selectedKey={filtroNivel || "todos"}
                        onSelectionChange={(k) => setFiltroNivel(k === "todos" ? "" : String(k))}
                        items={[{ id: "todos", label: "Todos los niveles" }, ...NIVELES.map((n) => ({ id: n.id, label: n.label }))]}
                    >
                        {(item) => <Select.Item id={item.id}>{item.label}</Select.Item>}
                    </Select>
                </div>
                <div className="w-52">
                    <Select
                        aria-label="Estado"
                        placeholder="Todos los estados"
                        selectedKey={filtroEstado || "todos"}
                        onSelectionChange={(k) => setFiltroEstado(k === "todos" ? "" : String(k))}
                        items={[{ id: "todos", label: "Todos los estados" }, ...ESTADOS.map((e) => ({ id: e.id, label: e.label }))]}
                    >
                        {(item) => <Select.Item id={item.id}>{item.label}</Select.Item>}
                    </Select>
                </div>
                {hayFiltros && (
                    <Button
                        color="link-gray"
                        onPress={() => {
                            setFiltroTexto("");
                            setFiltroNivel("");
                            setFiltroEstado("");
                        }}
                    >
                        Limpiar filtros
                    </Button>
                )}
                <span className="ml-auto self-center text-sm text-tertiary">
                    {filtradas.length} {filtradas.length === 1 ? "programación" : "programaciones"}
                    {cargando && " · actualizando..."}
                </span>
            </div>

            {/* Lista */}
            {cargando && tareas.length === 0 ? (
                <EsqueletoTarjetas />
            ) : filtradas.length === 0 ? (
                <div className="rounded-xl bg-primary py-12 shadow-xs ring-1 ring-secondary">
                    <EmptyState size="sm">
                        <EmptyState.Header pattern="none">
                            <EmptyState.FeaturedIcon icon={Calendar} color="gray" />
                        </EmptyState.Header>
                        <EmptyState.Content>
                            <EmptyState.Title>Sin programaciones</EmptyState.Title>
                            <EmptyState.Description>
                                {hayFiltros ? "Ajusta los filtros para ver resultados." : "Crea la primera programación arriba."}
                            </EmptyState.Description>
                        </EmptyState.Content>
                    </EmptyState>
                </div>
            ) : (
                <>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                        {paginar(filtradas, page).map((t) => {
                            const estado = estadoInfo(t);
                            const dias = diasRestantes(t);
                            const nivelT = nivelInfo(t.nivel);
                            const resumen = alcanceSummary(t);
                            const players = [t.players1, t.players2, t.players3].filter(Boolean) as string[];
                            return (
                                <div key={`${t.itemCode}-${t.fecha}`} className="flex flex-col rounded-xl bg-primary shadow-xs ring-1 ring-secondary">
                                    <div className="flex items-start gap-3 p-4">
                                        <div className="min-w-0 flex-1">
                                            <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                                                <Badge size="sm" type="modern" color="gray">
                                                    <span className="font-mono">{t.itemCode}</span>
                                                </Badge>
                                                <Badge size="sm" type="pill-color" color={estado.color}>
                                                    {estado.label}
                                                </Badge>
                                                {dias !== null && (
                                                    <Badge size="sm" type="pill-color" color={dias <= 3 ? "error" : "gray"}>
                                                        {dias === 0 ? "Vence hoy" : `${dias} d`}
                                                    </Badge>
                                                )}
                                            </div>
                                            <p className="line-clamp-2 text-sm font-semibold text-primary" title={nombreProducto(t)}>
                                                {nombreProducto(t) || "—"}
                                            </p>
                                        </div>
                                        <div className="flex shrink-0 items-center gap-1">
                                            <Toggle size="sm" aria-label="Activa" isSelected={!!t.activo} onChange={(v) => toggleActivo(t, v)} />
                                            <MenuAcciones
                                                label={`Acciones de ${t.itemCode}`}
                                                acciones={[
                                                    { id: "editar", label: "Editar", icon: Edit01, onAction: () => abrirEdicion(t) },
                                                    { id: "eliminar", label: "Eliminar", icon: Trash01, onAction: () => setAEliminar(t) },
                                                ]}
                                            />
                                        </div>
                                    </div>

                                    <div className="flex flex-col gap-2 px-4 pb-3">
                                        <p className="flex items-center gap-1.5 text-sm text-tertiary">
                                            <Calendar className="size-4 shrink-0 text-fg-quaternary" aria-hidden="true" />
                                            {fechaCorta(t.fechaini)} → {fechaCorta(t.fechafin)}
                                        </p>
                                        <div>
                                            <BadgeWithIcon size="sm" type="pill-color" color={nivelT.color} iconLeading={nivelT.icon}>
                                                {nivelT.label}
                                                {resumen && ` · ${resumen}`}
                                            </BadgeWithIcon>
                                        </div>
                                    </div>

                                    <ul className="flex flex-1 flex-col gap-1.5 border-t border-secondary px-4 py-3">
                                        {players.length ? (
                                            players.map((c, i) => (
                                                <li key={c} className="flex min-w-0 items-center gap-2">
                                                    <RangoCompetidor n={i + 1} />
                                                    <span className="truncate text-sm text-secondary">{resolverNombreCompetidor(c, tradeItems)}</span>
                                                </li>
                                            ))
                                        ) : (
                                            <li className="text-sm text-quaternary">Sin competidores</li>
                                        )}
                                    </ul>
                                </div>
                            );
                        })}
                    </div>
                    <Paginacion page={page} total={totalPaginas(filtradas.length)} items={filtradas.length} pageSize={PAGE_SIZE} onChange={setPage} />
                </>
            )}

            {/* Panel lateral: editar */}
            <SlideoutMenu
                isOpen={edicionAbierta}
                onOpenChange={(open) => !open && cerrarEdicion()}
                isDismissable={!guardandoEdicion}
                dialogLabel="Editar programación"
                modalClassName="max-w-xl"
            >
                {editando && (
                    <>
                        <SlideoutMenu.Header onClose={cerrarEdicion} className="flex items-start gap-4 pb-5">
                            <FeaturedIcon color="brand" theme="light" size="md" icon={Edit01} />
                            <div className="min-w-0 pr-8">
                                <h2 className="text-lg font-semibold text-primary">Editar programación</h2>
                                <p className="truncate text-sm text-tertiary">
                                    <span className="font-mono">{editando.itemCode}</span> · {editando.itemName}
                                </p>
                            </div>
                        </SlideoutMenu.Header>
                        <SlideoutMenu.Content className="gap-5">
                            <div className="grid gap-4 sm:grid-cols-2">
                                <CampoFecha label="Inicio" value={editForm.fechaini} onChange={(v) => setEditForm((f) => ({ ...f, fechaini: v }))} />
                                <CampoFecha
                                    label="Fin"
                                    isInvalid={editForm.fechafin < editForm.fechaini}
                                    desde={editForm.fechaini}
                                    value={editForm.fechafin}
                                    onChange={(v) => setEditForm((f) => ({ ...f, fechafin: v }))}
                                />
                            </div>
                            <AlcanceSelector
                                nivel={editNivel}
                                items={editAlcance}
                                onNivelChange={setEditNivel}
                                onItemsChange={setEditAlcance}
                                ciudades={ciudades}
                                rutas={rutas}
                                isInvalid={!!editError && editNivel !== "nacional" && editAlcance.length === 0}
                            />
                            {editError && <p className="text-sm text-error-primary">{editError}</p>}
                        </SlideoutMenu.Content>
                        <SlideoutMenu.Footer className="flex justify-end gap-3">
                            <Button color="secondary" isDisabled={guardandoEdicion} onPress={cerrarEdicion}>
                                Cancelar
                            </Button>
                            <Button isLoading={guardandoEdicion} showTextWhileLoading onPress={guardarEdicion}>
                                Guardar cambios
                            </Button>
                        </SlideoutMenu.Footer>
                    </>
                )}
            </SlideoutMenu>

            <ConfirmDialog
                isOpen={!!aEliminar}
                onOpenChange={(open) => !open && setAEliminar(null)}
                title="¿Eliminar la programación?"
                description={
                    aEliminar
                        ? `${aEliminar.itemName || aEliminar.itemCode}, registrada el ${fechaCorta(aEliminar.fecha)}. Esta acción no se puede deshacer.`
                        : undefined
                }
                confirmLabel="Eliminar"
                icon={Trash01}
                isLoading={eliminando}
                onConfirm={eliminar}
            />
        </div>
    );
};
