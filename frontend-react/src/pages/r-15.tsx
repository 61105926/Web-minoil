import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type DateValue, parseDate, today } from "@internationalized/date";
import { AlertCircle, AlertTriangle, Building07, Check, Hourglass03, SearchLg, Trash01 } from "@untitledui/icons";
import { CampoFechaCalendario } from "@/components/app/campo-fecha-calendario";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { Esqueleto, EsqueletoLista } from "@/components/app/esqueleto";
import { PageContainer, PageHeader } from "@/components/app/page-header";
import { toast } from "@/components/app/toast";
import { EmptyState } from "@/components/application/empty-state/empty-state";
import { TableCard } from "@/components/application/table/table";
import { Badge } from "@/components/base/badges/badges";
import { Button } from "@/components/base/buttons/button";
import { ButtonUtility } from "@/components/base/buttons/button-utility";
import { Input } from "@/components/base/input/input";
import { InputNumber } from "@/components/base/input/input-number";
import { Label } from "@/components/base/input/label";
import { Select } from "@/components/base/select/select";
import svc, { type CatalogoR15, type ProductoR15, type RegistroR15, type SalaR15, mensajeError } from "@/services/r-15.service";
import { cx } from "@/utils/cx";

const ZONA = "America/La_Paz";
/** El tipo de censo común: el que guardaba el Laravel si no se elegía otro. */
const CENSO_COMUN = 1;
const CANTIDAD_MAX = 99_999;
/** Opciones que se dibujan a la vez en el buscador de productos: el catálogo tiene miles. */
const MAX_OPCIONES = 50;
/** A esta distancia o menos del vencimiento se marca "Vence pronto", como en Reemplazo de cerveza. */
const DIAS_PRONTO = 30;

const normalizar = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const palabrasDe = (t: string) => normalizar(t).split(/\s+/).filter(Boolean);

const conMayuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** "SANTA CRUZ" → "Santa Cruz". */
const nombrePropio = (t: string) => t.toLowerCase().replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase());

/** "2027-03-31" → "31/03/2027". */
const dma = (iso: string) => (/^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : iso || "-");

/** "2026-12" → "Diciembre de 2026". */
const nombreMes = (mes: string) => {
    const [a, m] = mes.split("-").map(Number);
    if (!a || !m) return mes;
    return conMayuscula(new Intl.DateTimeFormat("es-BO", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(a, m - 1, 1))));
};

const etiquetaDia = (iso: string) => {
    const hoy = today(ZONA);
    if (iso === hoy.toString()) return "Hoy";
    if (iso === hoy.subtract({ days: 1 }).toString()) return "Ayer";
    try {
        const formato = new Intl.DateTimeFormat("es-BO", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
        return conMayuscula(formato.format(parseDate(iso).toDate("UTC")));
    } catch {
        return dma(iso);
    }
};

const fechaDe = (iso: string | undefined) => {
    try {
        return iso ? parseDate(iso) : null;
    } catch {
        return null;
    }
};

/** Vencido o por vencer, para marcarlo en la lista. */
const estadoVencimiento = (iso: string): { label: string; color: "error" | "warning" } | null => {
    const fecha = fechaDe(iso);
    if (!fecha) return null;
    const hoy = today(ZONA);
    if (fecha.compare(hoy) < 0) return { label: "Vencido", color: "error" };
    if (fecha.compare(hoy.add({ days: DIAS_PRONTO })) <= 0) return { label: "Vence pronto", color: "warning" };
    return null;
};

const COLOR_CENSO: Record<number, "gray" | "blue" | "success"> = { 1: "gray", 2: "blue", 3: "success" };

const nombreSala = (s: SalaR15) => (s.alias ? `${s.nombre} (${s.alias})` : s.nombre);

const unidades = (n: number) => `${new Intl.NumberFormat("es-BO").format(n)} u.`;

interface ProductoBuscable extends ProductoR15 {
    texto: string;
}

/**
 * Productos que contienen todas las palabras buscadas (en el nombre, el código o el código de barras),
 * con el código de barras o el código exacto primero. Se devuelven como mucho MAX_OPCIONES.
 */
function buscarProductos(productos: ProductoBuscable[], consulta: string): { opciones: ProductoBuscable[]; total: number } {
    const palabras = palabrasDe(consulta);
    if (!palabras.length) return { opciones: productos.slice(0, MAX_OPCIONES), total: productos.length };
    const exacto = normalizar(consulta.trim());
    const esExacto = (p: ProductoBuscable) => normalizar(p.codigoBarras) === exacto || normalizar(p.codigo) === exacto;
    const encontrados = productos.filter((p) => palabras.every((w) => p.texto.includes(w)));
    encontrados.sort((a, b) => Number(esExacto(b)) - Number(esExacto(a)));
    return { opciones: encontrados.slice(0, MAX_OPCIONES), total: encontrados.length };
}

/** El texto que el buscador muestra al elegir un producto (es el textValue de Select.Item: etiqueta + texto de apoyo). */
const textoElegido = (p: ProductoR15) => `${p.nombre} ${p.codigoBarras || p.codigo}`;

const Recuadro = ({ children, className }: { children: ReactNode; className?: string }) => (
    <div className={cx("rounded-xl bg-primary shadow-xs ring-1 ring-secondary", className)}>{children}</div>
);

const ErrorCarga = ({ titulo, onReintentar }: { titulo: string; onReintentar: () => void }) => (
    <EmptyState size="sm" className="py-10">
        <EmptyState.Header pattern="none">
            <EmptyState.FeaturedIcon icon={AlertCircle} color="error" />
        </EmptyState.Header>
        <EmptyState.Content>
            <EmptyState.Title>{titulo}</EmptyState.Title>
            <EmptyState.Description>Revisa tu conexión e intenta de nuevo.</EmptyState.Description>
        </EmptyState.Content>
        <EmptyState.Footer>
            <Button color="secondary" onPress={onReintentar}>
                Reintentar
            </Button>
        </EmptyState.Footer>
    </EmptyState>
);

export default function R15() {
    const [catalogo, setCatalogo] = useState<CatalogoR15 | null>(null);
    const [errorCatalogo, setErrorCatalogo] = useState(false);

    const [cadena, setCadena] = useState<string | null>(null);
    const [salaId, setSalaId] = useState<string | null>(null);
    const [productoId, setProductoId] = useState<string | null>(null);
    const [busquedaProducto, setBusquedaProducto] = useState("");
    const [censo, setCenso] = useState(CENSO_COMUN);
    const [vencimiento, setVencimiento] = useState<DateValue | null>(null);
    /** El calendario abre en el mes del último vencimiento guardado: el siguiente lote del producto suele estar cerca. */
    const [ultimoVencimiento, setUltimoVencimiento] = useState<DateValue | null>(null);
    const [cantidad, setCantidad] = useState<number>(NaN);
    const [intento, setIntento] = useState(false);
    const [guardando, setGuardando] = useState(false);

    const [registros, setRegistros] = useState<RegistroR15[]>([]);
    const [mes, setMes] = useState("");
    const [cargandoRegistros, setCargandoRegistros] = useState(false);
    const [errorRegistros, setErrorRegistros] = useState(false);
    const [busqueda, setBusqueda] = useState("");
    const [aBorrar, setABorrar] = useState<RegistroR15 | null>(null);
    const [borrando, setBorrando] = useState(false);
    const pedido = useRef(0);

    const cargarCatalogo = useCallback(async () => {
        setErrorCatalogo(false);
        try {
            setCatalogo(await svc.catalogo());
        } catch {
            setErrorCatalogo(true);
        }
    }, []);

    useEffect(() => {
        cargarCatalogo();
    }, [cargarCatalogo]);

    const salas = catalogo?.salas ?? [];
    const censos = catalogo?.censos ?? [];
    const censoPorDefecto = censos.some((c) => c.id === CENSO_COMUN) ? CENSO_COMUN : (censos[0]?.id ?? CENSO_COMUN);

    useEffect(() => setCenso(censoPorDefecto), [censoPorDefecto]);

    const cadenas = useMemo(() => {
        const cuenta = new Map<string, number>();
        for (const s of catalogo?.salas ?? []) cuenta.set(s.cadena, (cuenta.get(s.cadena) ?? 0) + 1);
        return [...cuenta.entries()]
            .sort(([a], [b]) => a.localeCompare(b, "es"))
            .map(([nombre, n]) => ({ id: nombre, label: nombre, supportingText: `${n} ${n === 1 ? "sala" : "salas"}` }));
    }, [catalogo]);

    // Con una sola cadena no hay nada que elegir.
    useEffect(() => {
        if (cadenas.length === 1) setCadena(cadenas[0].id);
    }, [cadenas]);

    const salasDeCadena = useMemo(() => salas.filter((s) => s.cadena === cadena), [salas, cadena]);
    const sala = salas.find((s) => s.codigo === salaId) ?? null;

    const elegirCadena = (nueva: string | null) => {
        setCadena(nueva);
        const suyas = salas.filter((s) => s.cadena === nueva);
        setSalaId(suyas.length === 1 ? suyas[0].codigo : null);
    };

    const productos = useMemo<ProductoBuscable[]>(
        () => (catalogo?.productos ?? []).map((p) => ({ ...p, texto: normalizar(`${p.nombre} ${p.codigoBarras} ${p.codigo}`) })),
        [catalogo],
    );
    const producto = productos.find((p) => p.codigo === productoId) ?? null;

    const busquedaDeProducto = useMemo(() => {
        // Recién elegido, el buscador muestra el nombre del producto: al abrirlo de nuevo se ven todos, no solo ese.
        const consulta = producto && busquedaProducto === textoElegido(producto) ? "" : busquedaProducto;
        const { opciones, total } = buscarProductos(productos, consulta);
        if (producto && !opciones.some((p) => p.codigo === producto.codigo)) opciones.unshift(producto);
        return { opciones, total, consulta };
    }, [productos, producto, busquedaProducto]);

    const cargarRegistros = useCallback(async (codigo: string) => {
        const n = ++pedido.current;
        setCargandoRegistros(true);
        setErrorRegistros(false);
        try {
            const respuesta = await svc.registros(codigo);
            if (n !== pedido.current) return; // ya se eligió otra sala
            setRegistros(respuesta.registros);
            setMes(respuesta.mes);
        } catch {
            if (n === pedido.current) setErrorRegistros(true);
        } finally {
            if (n === pedido.current) setCargandoRegistros(false);
        }
    }, []);

    useEffect(() => {
        setRegistros([]);
        setBusqueda("");
        if (salaId) cargarRegistros(salaId);
        else pedido.current++;
    }, [salaId, cargarRegistros]);

    const rango = catalogo?.vencimiento;
    const fueraDeRango = Boolean(vencimiento && rango && (vencimiento.toString() < rango.desde || vencimiento.toString() > rango.hasta));
    const cantidadValida = Number.isInteger(cantidad) && cantidad >= 1 && cantidad <= CANTIDAD_MAX;

    const faltantes = [!salaId && "sala", !productoId && "producto", !vencimiento && "fecha de vencimiento", !cantidadValida && "cantidad"].filter(
        Boolean,
    ) as string[];

    const yaCargado = useMemo(
        () =>
            productoId && vencimiento
                ? registros.find((r) => r.producto === productoId && r.censo === censo && r.vencimiento === vencimiento.toString())
                : undefined,
        [registros, productoId, censo, vencimiento],
    );

    const guardar = async () => {
        setIntento(true);
        if (faltantes.length || fueraDeRango || !salaId || !productoId || !vencimiento) return;
        setGuardando(true);
        try {
            const fv = vencimiento.toString();
            const { accion, nombre } = await svc.guardar({ sala: salaId, producto: productoId, censo, vencimiento: fv, cantidad });
            toast.success(accion === "actualizado" ? "Cantidad actualizada" : "Guardado", `${unidades(cantidad)} de ${nombre || productoId}, vence ${dma(fv)}`);
            // Se conserva el producto: suele tener más de un vencimiento en la misma sala.
            setUltimoVencimiento(vencimiento);
            setVencimiento(null);
            setCantidad(NaN);
            setCenso(censoPorDefecto);
            setIntento(false);
            setBusqueda(""); // que lo recién guardado se vea en la lista
            await cargarRegistros(salaId);
        } catch (e) {
            toast.error("No se pudo guardar", mensajeError(e, "Revisa tu conexión e intenta de nuevo."));
        } finally {
            setGuardando(false);
        }
    };

    const borrar = async () => {
        if (!aBorrar) return;
        setBorrando(true);
        try {
            await svc.eliminar(aBorrar);
            toast.success("Registro borrado", `${unidades(aBorrar.cantidad)} de ${aBorrar.nombre || aBorrar.producto}`);
        } catch (e) {
            toast.error("No se pudo borrar", mensajeError(e, "Revisa tu conexión e intenta de nuevo."));
        } finally {
            setBorrando(false);
            setABorrar(null);
            if (salaId) cargarRegistros(salaId);
        }
    };

    const filtrados = useMemo(() => {
        const palabras = palabrasDe(busqueda);
        if (!palabras.length) return registros;
        return registros.filter((r) => {
            const texto = normalizar(`${r.nombre} ${r.producto} ${r.codigoBarras}`);
            return palabras.every((w) => texto.includes(w));
        });
    }, [registros, busqueda]);

    const grupos = useMemo(() => {
        const porDia = new Map<string, RegistroR15[]>();
        for (const r of filtrados) porDia.set(r.cargado, [...(porDia.get(r.cargado) ?? []), r]);
        return [...porDia.entries()].sort(([a], [b]) => b.localeCompare(a));
    }, [filtrados]);

    const totalUnidades = registros.reduce((suma, r) => suma + r.cantidad, 0);
    const nombreCenso = (id: number) => censos.find((c) => c.id === id)?.nombre ?? `Censo ${id}`;
    const cargando = !catalogo && !errorCatalogo;
    const regional = catalogo?.regional ? nombrePropio(catalogo.regional) : null;

    const encabezado = <PageHeader title="R-15" description="Vencimientos por sala: registra cuántas unidades hay de cada producto y cuándo vencen." />;

    if (errorCatalogo) {
        return (
            <PageContainer>
                {encabezado}
                <Recuadro className="mt-6">
                    <ErrorCarga titulo="No se pudieron cargar las salas y los productos" onReintentar={cargarCatalogo} />
                </Recuadro>
            </PageContainer>
        );
    }

    if (catalogo && !salas.length) {
        return (
            <PageContainer>
                {encabezado}
                <Recuadro className="mt-6 py-12">
                    <EmptyState size="sm">
                        <EmptyState.Header pattern="none">
                            <EmptyState.FeaturedIcon icon={Building07} color="gray" />
                        </EmptyState.Header>
                        <EmptyState.Content>
                            <EmptyState.Title>No hay salas en tu regional</EmptyState.Title>
                            <EmptyState.Description>
                                SAP no tiene clientes de cadena activos{regional ? ` en ${regional}` : " en la regional de tu usuario"}.
                            </EmptyState.Description>
                        </EmptyState.Content>
                    </EmptyState>
                </Recuadro>
            </PageContainer>
        );
    }

    return (
        <PageContainer>
            {encabezado}

            <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,400px)_minmax(0,1fr)]">
                {/* Formulario */}
                <Recuadro className="p-5 lg:sticky lg:top-6">
                    <form
                        noValidate
                        className="flex flex-col gap-5"
                        onSubmit={(e) => {
                            e.preventDefault();
                            guardar();
                        }}
                    >
                        <Select
                            label="Cadena"
                            placeholder={cargando ? "Cargando cadenas..." : "Elige la cadena"}
                            items={cadenas}
                            selectedKey={cadena}
                            onSelectionChange={(key) => elegirCadena(key ? String(key) : null)}
                            isDisabled={cargando}
                            isInvalid={intento && !salaId && !cadena}
                            hint={regional ? `Salas de ${regional}.` : undefined}
                        >
                            {(item) => (
                                <Select.Item id={item.id} supportingText={item.supportingText}>
                                    {item.label}
                                </Select.Item>
                            )}
                        </Select>

                        <Select.ComboBox
                            label="Sala"
                            placeholder={cargando ? "Cargando salas..." : !cadena ? "Elige una cadena primero" : "Buscar sala"}
                            shortcut={false}
                            isDisabled={cargando || !cadena}
                            items={salasDeCadena.map((s) => ({ id: s.codigo, label: s.nombre, supportingText: s.alias || s.codigo }))}
                            selectedKey={salaId}
                            onSelectionChange={(key) => setSalaId(key ? String(key) : null)}
                            isInvalid={intento && !salaId}
                        >
                            {(item) => (
                                <Select.Item id={item.id} supportingText={item.supportingText}>
                                    {item.label}
                                </Select.Item>
                            )}
                        </Select.ComboBox>

                        <Select.ComboBox
                            label="Producto"
                            placeholder={cargando ? "Cargando productos..." : "Nombre, código o código de barras"}
                            shortcut={false}
                            // Son los mismos productos para todas las salas: no hace falta elegir la sala antes.
                            isDisabled={cargando}
                            items={busquedaDeProducto.opciones.map((p) => ({ id: p.codigo, label: p.nombre, supportingText: p.codigoBarras || p.codigo }))}
                            selectedKey={productoId}
                            onSelectionChange={(key) => setProductoId(key ? String(key) : null)}
                            onInputChange={setBusquedaProducto}
                            // La lista ya llega filtrada (y recortada) desde buscarProductos.
                            defaultFilter={() => true}
                            isInvalid={intento && !productoId}
                            hint={
                                // Solo mientras busca: con el producto ya elegido, el aviso sobra.
                                (!producto || busquedaDeProducto.consulta) && busquedaDeProducto.total > MAX_OPCIONES
                                    ? busquedaDeProducto.consulta
                                        ? `Coinciden ${new Intl.NumberFormat("es-BO").format(busquedaDeProducto.total)} productos: se ven ${MAX_OPCIONES}. Escribe más para acotar.`
                                        : `Hay ${new Intl.NumberFormat("es-BO").format(busquedaDeProducto.total)} productos: se ven los primeros ${MAX_OPCIONES}; escribe para buscar entre todos.`
                                    : undefined
                            }
                        >
                            {(item) => (
                                <Select.Item id={item.id} supportingText={item.supportingText}>
                                    {item.label}
                                </Select.Item>
                            )}
                        </Select.ComboBox>

                        {censos.length > 0 && (
                            <div className="flex flex-col gap-1.5">
                                <Label id="r15-censo">Tipo de censo</Label>
                                <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-labelledby="r15-censo">
                                    {censos.map((c) => {
                                        const activo = censo === c.id;
                                        return (
                                            <button
                                                key={c.id}
                                                type="button"
                                                role="radio"
                                                aria-checked={activo}
                                                disabled={guardando}
                                                onClick={() => setCenso(c.id)}
                                                className={cx(
                                                    "flex h-11 items-center justify-center gap-1.5 rounded-lg px-2 text-sm font-semibold shadow-xs ring-1 outline-focus-ring transition duration-100 ease-linear ring-inset focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
                                                    activo
                                                        ? "bg-brand-primary_alt text-brand-secondary ring-2 ring-brand"
                                                        : "bg-primary text-secondary ring-primary hover:bg-primary_hover",
                                                )}
                                            >
                                                <span className="truncate">{c.nombre}</span>
                                                {activo && <Check className="size-4 shrink-0" aria-hidden="true" />}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        )}

                        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                            <CampoFechaCalendario
                                label="Fecha de vencimiento"
                                value={vencimiento}
                                onChange={setVencimiento}
                                minValue={fechaDe(rango?.desde) ?? undefined}
                                maxValue={fechaDe(rango?.hasta) ?? undefined}
                                placeholderValue={ultimoVencimiento ?? undefined}
                                isDisabled={guardando}
                                isInvalid={(intento && !vencimiento) || fueraDeRango}
                                hint={
                                    fueraDeRango && rango
                                        ? `Debe estar entre el ${dma(rango.desde)} y el ${dma(rango.hasta)}.`
                                        : "Como está impresa en el envase."
                                }
                            />
                            <InputNumber
                                label="Cantidad"
                                orientation="horizontal"
                                minValue={1}
                                maxValue={CANTIDAD_MAX}
                                step={1}
                                value={cantidad}
                                onChange={setCantidad}
                                placeholder="0"
                                isDisabled={guardando}
                                isInvalid={intento && !cantidadValida}
                            />
                        </div>

                        <div className="flex flex-col gap-2">
                            {yaCargado && (
                                <p className="flex items-start gap-1.5 text-sm text-warning-primary">
                                    <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                                    Ya está cargado este mes con {unidades(yaCargado.cantidad)}: al guardar se reemplaza la cantidad.
                                </p>
                            )}
                            <Button type="submit" size="lg" iconLeading={Check} isLoading={guardando} showTextWhileLoading isDisabled={cargando}>
                                {guardando ? "Guardando..." : yaCargado ? "Actualizar cantidad" : "Guardar"}
                            </Button>
                            {intento && (faltantes.length > 0 || fueraDeRango) && (
                                <p role="alert" className="flex items-start gap-1.5 text-sm text-error-primary">
                                    <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                                    {faltantes.length ? `Falta: ${faltantes.join(", ")}.` : "Revisa la fecha de vencimiento."}
                                </p>
                            )}
                        </div>
                    </form>
                </Recuadro>

                {/* Lo cargado este mes en la sala */}
                {!salaId || !sala ? (
                    <Recuadro className="py-12">
                        <EmptyState size="sm">
                            <EmptyState.Header pattern="none">
                                <EmptyState.FeaturedIcon icon={Building07} color="gray" />
                            </EmptyState.Header>
                            <EmptyState.Content>
                                <EmptyState.Title>Elige una sala</EmptyState.Title>
                                <EmptyState.Description>Aquí verás lo cargado este mes en esa sala.</EmptyState.Description>
                            </EmptyState.Content>
                        </EmptyState>
                    </Recuadro>
                ) : errorRegistros ? (
                    <Recuadro>
                        <ErrorCarga titulo="No se pudo cargar lo de esta sala" onReintentar={() => cargarRegistros(salaId)} />
                    </Recuadro>
                ) : cargandoRegistros && registros.length === 0 ? (
                    <Recuadro className="overflow-hidden">
                        <div className="flex flex-col gap-2 border-b border-secondary px-4 py-5 md:px-6">
                            <Esqueleto className="h-5 w-48" />
                            <Esqueleto className="h-4 w-32" />
                        </div>
                        <EsqueletoLista filas={4} />
                    </Recuadro>
                ) : registros.length === 0 ? (
                    <Recuadro className="py-12">
                        <EmptyState size="sm">
                            <EmptyState.Header pattern="none">
                                <EmptyState.FeaturedIcon icon={Hourglass03} color="gray" />
                            </EmptyState.Header>
                            <EmptyState.Content>
                                <EmptyState.Title>Nada cargado este mes</EmptyState.Title>
                                <EmptyState.Description>Lo que guardes en {nombreSala(sala)} aparecerá aquí.</EmptyState.Description>
                            </EmptyState.Content>
                        </EmptyState>
                    </Recuadro>
                ) : (
                    <TableCard.Root>
                        <TableCard.Header
                            title={nombreSala(sala)}
                            badge={`${registros.length} ${registros.length === 1 ? "registro" : "registros"}`}
                            description={`${unidades(totalUnidades)} en total · ${nombreMes(mes)}`}
                            contentTrailing={
                                // Con una búsqueda escrita se queda aunque al borrar queden 5 o menos: si no, no habría cómo quitar el filtro.
                                (registros.length > 5 || busqueda !== "") && (
                                    <Input
                                        className="w-full md:w-56"
                                        icon={SearchLg}
                                        aria-label="Buscar en lo cargado"
                                        placeholder="Buscar producto"
                                        value={busqueda}
                                        onChange={setBusqueda}
                                    />
                                )
                            }
                        />
                        {filtrados.length === 0 ? (
                            <p className="px-4 py-6 text-sm text-tertiary md:px-6">Ningún producto cargado coincide con “{busqueda.trim()}”.</p>
                        ) : (
                            grupos.map(([dia, items]) => (
                                <section key={dia} aria-label={`Cargado ${etiquetaDia(dia).toLowerCase()}`}>
                                    <p className="border-b border-secondary bg-secondary px-4 py-2 text-xs font-semibold text-tertiary md:px-6">
                                        {etiquetaDia(dia)} · {items.length} {items.length === 1 ? "registro" : "registros"}
                                    </p>
                                    <ul className="divide-y divide-secondary">
                                        {items.map((r) => {
                                            const estado = estadoVencimiento(r.vencimiento);
                                            return (
                                                <li
                                                    key={`${r.producto}|${r.censo}|${r.vencimiento}|${r.cargado}|${r.cantidad}`}
                                                    className="flex items-start gap-3 px-4 py-3 md:px-6"
                                                >
                                                    <div className="min-w-0 flex-1">
                                                        <p className="text-sm font-medium text-primary">{r.nombre || "Producto sin nombre"}</p>
                                                        <p className="mt-0.5 text-sm text-tertiary">{r.codigoBarras || r.producto}</p>
                                                        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-secondary">
                                                            <span className="whitespace-nowrap">Vence {dma(r.vencimiento)}</span>
                                                            {estado && (
                                                                <Badge size="sm" type="pill-color" color={estado.color}>
                                                                    {estado.label}
                                                                </Badge>
                                                            )}
                                                            <Badge size="sm" type="pill-color" color={COLOR_CENSO[r.censo] ?? "purple"}>
                                                                {nombreCenso(r.censo)}
                                                            </Badge>
                                                        </div>
                                                    </div>
                                                    <p className="pt-0.5 text-right text-md font-semibold whitespace-nowrap text-primary tabular-nums">
                                                        {unidades(r.cantidad)}
                                                    </p>
                                                    <ButtonUtility
                                                        size="xs"
                                                        color="tertiary"
                                                        icon={Trash01}
                                                        tooltip="Borrar"
                                                        aria-label={`Borrar ${r.nombre || r.producto}, vence ${dma(r.vencimiento)}`}
                                                        onPress={() => setABorrar(r)}
                                                    />
                                                </li>
                                            );
                                        })}
                                    </ul>
                                </section>
                            ))
                        )}
                    </TableCard.Root>
                )}
            </div>

            <ConfirmDialog
                isOpen={!!aBorrar}
                onOpenChange={(abierto) => !abierto && setABorrar(null)}
                title="¿Borrar este registro?"
                description={
                    aBorrar
                        ? `${unidades(aBorrar.cantidad)} de ${aBorrar.nombre || aBorrar.producto}, vence ${dma(aBorrar.vencimiento)} (${nombreCenso(aBorrar.censo)}). No se puede deshacer.`
                        : undefined
                }
                confirmLabel="Borrar"
                tone="destructive"
                icon={Trash01}
                isLoading={borrando}
                onConfirm={borrar}
            />
        </PageContainer>
    );
}
