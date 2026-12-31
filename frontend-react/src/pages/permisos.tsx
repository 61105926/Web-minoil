import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, Briefcase01, Check, Database01, Eye, InfoCircle, Plus, SearchLg, Trash01, User01, UserPlus01, Users01 } from "@untitledui/icons";
import { NAV_GRUPOS, NAV_ITEMS } from "@/components/app/app-shell";
import { EsqueletoLista } from "@/components/app/esqueleto";
import { PageContainer, PageHeader } from "@/components/app/page-header";
import { toast } from "@/components/app/toast";
import { EmptyState } from "@/components/application/empty-state/empty-state";
import { SlideoutMenu } from "@/components/application/slideout-menus/slideout-menu";
import { Table, TableCard } from "@/components/application/table/table";
import { Badge } from "@/components/base/badges/badges";
import { ButtonGroup, ButtonGroupItem } from "@/components/base/button-group/button-group";
import { Button } from "@/components/base/buttons/button";
import { Checkbox } from "@/components/base/checkbox/checkbox";
import { Input } from "@/components/base/input/input";
import { Select } from "@/components/base/select/select";
import { FeaturedIcon } from "@/components/foundations/featured-icon/featured-icon";
import { usePermisos } from "@/providers/permisos-provider";
import svc, { type Empleado, type Excepcion, type Matriz, type ModuloId, type ModuloInfo, type Permisos, normalizarCargo } from "@/services/permisos.service";
import { cx } from "@/utils/cx";

/** Encabezados cortos para que la matriz entre en pantalla. */
const CORTO: Record<ModuloId, string> = {
    "relevamiento-impostor": "Impostor",
    "reemplazo-cerveza": "Reemplazo",
    "programacion-relevamiento": "Programación",
    "r-15": "R-15",
    materiales: "POP",
    distribuidores: "Distribuidores",
    "control-vehiculo": "Vehículo",
    permisos: "Permisos",
};

const NIVEL_TEXTO: Record<string, string> = { ver: "Ver", registrar: "Registrar", todos: "Ver todos" };
const SIN_ACCESO = "sin-acceso";

const normalizar = (texto: string) => texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const activos = (p: Permisos) => Object.entries(p).filter(([, nivel]) => Boolean(nivel));
const iguales = (a: Permisos, b: Permisos) => {
    const x = activos(a);
    return x.length === activos(b).length && x.every(([modulo, nivel]) => b[modulo as ModuloId] === nivel);
};

const mensaje = (e: any, generico: string): string => {
    const m = e?.response?.data?.message;
    return typeof m === "string" && m ? m : generico;
};

const Aviso = ({ tono = "info", icon, titulo, children }: { tono?: "info" | "error"; icon: typeof InfoCircle; titulo: string; children: ReactNode }) => (
    <div
        className={cx(
            "mt-6 flex items-start gap-3 rounded-xl p-4 ring-1 ring-inset",
            tono === "error" ? "bg-error-primary ring-error_subtle" : "bg-secondary ring-secondary",
        )}
    >
        <FeaturedIcon icon={icon} color={tono === "error" ? "error" : "brand"} theme="light" size="sm" />
        <div className="flex min-w-0 flex-col gap-0.5">
            <p className="text-sm font-semibold text-primary">{titulo}</p>
            <p className="text-sm text-tertiary">{children}</p>
        </div>
    </div>
);

const SelectNivel = ({
    modulo,
    cargo,
    value,
    onChange,
    isDisabled,
}: {
    modulo: ModuloInfo;
    cargo: string;
    value: string | undefined;
    onChange: (nivel: string | null) => void;
    isDisabled?: boolean;
}) => (
    <Select
        size="sm"
        className="w-36"
        aria-label={`${modulo.nombre} para ${cargo}`}
        items={[{ id: SIN_ACCESO, label: "Sin acceso" }, ...modulo.niveles.map((n) => ({ id: n, label: NIVEL_TEXTO[n] ?? n }))]}
        selectedKey={value ?? SIN_ACCESO}
        onSelectionChange={(key) => onChange(key === SIN_ACCESO || key == null ? null : String(key))}
        isDisabled={isDisabled}
    >
        {(item) => <Select.Item id={item.id}>{item.label}</Select.Item>}
    </Select>
);

const nombreModulo = (modulos: ModuloInfo[], id: ModuloId) => modulos.find((m) => m.id === id)?.nombre ?? id;

/** Empleados de SAP para elegir a una persona. */
const useEmpleados = () => {
    const [empleados, setEmpleados] = useState<Empleado[] | null>(null);
    const [errorEmpleados, setErrorEmpleados] = useState(false);

    const cargarEmpleados = useCallback(async () => {
        setErrorEmpleados(false);
        try {
            setEmpleados(await svc.empleados());
        } catch {
            setErrorEmpleados(true);
        }
    }, []);

    useEffect(() => {
        cargarEmpleados();
    }, [cargarEmpleados]);

    return { empleados, errorEmpleados, cargarEmpleados };
};

const ComboPersona = ({
    empleados,
    errorEmpleados,
    cargarEmpleados,
    usuario,
    onChange,
    isRequired,
    isDisabled,
    isInvalid,
    hint,
}: ReturnType<typeof useEmpleados> & {
    usuario: string | null;
    onChange: (usuario: string | null) => void;
    isRequired?: boolean;
    isDisabled?: boolean;
    isInvalid?: boolean;
    hint?: string;
}) => (
    <>
        <Select.ComboBox
            label="Persona"
            isRequired={isRequired}
            shortcut={false}
            placeholder={empleados ? "Buscar por nombre" : errorEmpleados ? "No se pudo cargar la lista" : "Cargando empleados..."}
            isDisabled={!empleados || isDisabled}
            items={(empleados ?? []).map((e) => ({
                id: e.usuario,
                label: e.nombre || e.usuario,
                supportingText: `${e.usuario} · ${e.cargo || "sin cargo"}`,
            }))}
            selectedKey={usuario}
            onSelectionChange={(key) => onChange(key ? String(key) : null)}
            isInvalid={isInvalid}
            hint={hint}
        >
            {(item) => (
                <Select.Item id={item.id} supportingText={item.supportingText}>
                    {item.label}
                </Select.Item>
            )}
        </Select.ComboBox>
        {errorEmpleados && (
            <p className="-mt-3 flex items-center gap-1.5 text-sm text-error-primary">
                <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
                No se pudo cargar la lista de empleados.
                <Button color="link-color" size="sm" onPress={cargarEmpleados}>
                    Reintentar
                </Button>
            </p>
        )}
    </>
);

/** Formulario del panel lateral para dar un módulo extra a una persona. */
const FormExcepcion = ({ modulos, onAgregada }: { modulos: ModuloInfo[]; onAgregada: (excepcion: Excepcion) => void }) => {
    const lista = useEmpleados();
    const { empleados } = lista;
    const [usuario, setUsuario] = useState<string | null>(null);
    const [modulo, setModulo] = useState<ModuloId | null>(null);
    const [nivel, setNivel] = useState<string | null>(null);
    const [intento, setIntento] = useState(false);
    const [guardando, setGuardando] = useState(false);
    const [error, setError] = useState("");

    const info = modulos.find((m) => m.id === modulo);
    const conNiveles = (info?.niveles.length ?? 0) > 1;

    const agregar = async () => {
        setIntento(true);
        setError("");
        if (!usuario || !info) return;
        const nivelFinal = conNiveles ? (nivel ?? info.niveles[0]) : info.niveles[0];
        setGuardando(true);
        try {
            await svc.agregarExcepcion({ usuario, modulo: info.id, nivel: nivelFinal });
            onAgregada({ usuario, nombre: empleados?.find((e) => e.usuario === usuario)?.nombre || null, modulo: info.id, nivel: nivelFinal });
        } catch (e) {
            setError(mensaje(e, "No se pudo agregar la excepción. Revisa tu conexión e intenta de nuevo."));
        } finally {
            setGuardando(false);
        }
    };

    return (
        <form
            noValidate
            className="flex flex-col gap-5"
            onSubmit={(e) => {
                e.preventDefault();
                agregar();
            }}
        >
            <ComboPersona
                {...lista}
                usuario={usuario}
                onChange={setUsuario}
                isRequired
                isDisabled={guardando}
                isInvalid={intento && !usuario}
                hint={intento && !usuario ? "Elige a la persona." : undefined}
            />

            <Select
                label="Módulo"
                isRequired
                placeholder="Elige el módulo"
                items={modulos.map((m) => ({ id: m.id, label: m.nombre }))}
                selectedKey={modulo}
                onSelectionChange={(key) => {
                    setModulo(key ? (String(key) as ModuloId) : null);
                    setNivel(null);
                }}
                isInvalid={intento && !modulo}
                hint={intento && !modulo ? "Elige el módulo." : "Se suma a los módulos que ya le da su cargo."}
                isDisabled={guardando}
            >
                {(item) => <Select.Item id={item.id}>{item.label}</Select.Item>}
            </Select>

            {info && conNiveles && (
                <Select
                    label="Nivel"
                    items={info.niveles.map((n) => ({ id: n, label: NIVEL_TEXTO[n] ?? n }))}
                    selectedKey={nivel ?? info.niveles[0]}
                    onSelectionChange={(key) => setNivel(key ? String(key) : null)}
                    hint={info.id === "control-vehiculo" ? "Registrar: solo ve sus registros. Ver todos: ve los de todos los choferes." : undefined}
                    isDisabled={guardando}
                >
                    {(item) => <Select.Item id={item.id}>{item.label}</Select.Item>}
                </Select>
            )}

            <div className="flex flex-col gap-2">
                <Button type="submit" size="lg" iconLeading={Check} isLoading={guardando} showTextWhileLoading className="w-full">
                    {guardando ? "Agregando..." : "Agregar excepción"}
                </Button>
                {error && (
                    <p role="alert" className="flex items-start gap-1.5 text-sm text-error-primary">
                        <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                        {error}
                    </p>
                )}
            </div>
        </form>
    );
};

type Origen = "cargo" | "excepcion";
const SIN_CARGO = "(sin-cargo)";
const idDeRuta = (href: string) => href.slice(1) as ModuloId;

/**
 * El menú que vería alguien con lo que está en pantalla (cambios sin guardar incluidos). Repite la regla del
 * backend (permisos.service.ts: permisosDe y mios): su cargo + sus excepciones (gana el nivel mayor); un admin del
 * .env ve todos los módulos con el nivel más alto.
 */
function armarMenu(modulos: ModuloInfo[], delCargo: Permisos, extras: Excepcion[], esAdmin: boolean) {
    const permisos: Permisos = { ...delCargo };
    const origen: Partial<Record<ModuloId, Origen>> = {};
    for (const ex of extras) {
        const niveles = modulos.find((m) => m.id === ex.modulo)?.niveles ?? [];
        const actual = permisos[ex.modulo];
        if (!actual || niveles.indexOf(ex.nivel) > niveles.indexOf(actual)) {
            permisos[ex.modulo] = ex.nivel;
            origen[ex.modulo] = "excepcion";
        }
    }
    // Un admin del servidor ve todo con el nivel más alto: ahí no importa de dónde sale cada módulo.
    if (esAdmin) {
        for (const m of modulos) {
            permisos[m.id] = m.niveles[m.niveles.length - 1];
            delete origen[m.id];
        }
    }
    const items = NAV_ITEMS.filter((item) => permisos[idDeRuta(item.href)]).map((item) => {
        const modulo = idDeRuta(item.href);
        return { item, modulo, nivel: permisos[modulo] ?? "", origen: origen[modulo] ?? ("cargo" as Origen) };
    });
    // Como en el backend: entra al primer módulo de su cargo; si su cargo no tiene ninguno, al de su excepción.
    const inicio = (modulos.find((m) => delCargo[m.id]) ?? modulos.find((m) => permisos[m.id]))?.id ?? null;
    return { items, inicio };
}

const VerComo = ({
    matriz,
    borrador,
    excepciones,
    modificados,
}: {
    matriz: Matriz;
    borrador: Record<string, Permisos>;
    excepciones: Excepcion[];
    modificados: Set<string>;
}) => {
    const lista = useEmpleados();
    const [modo, setModo] = useState<"cargo" | "persona">("cargo");
    const [cargo, setCargo] = useState<string | null>(null);
    const [usuario, setUsuario] = useState<string | null>(null);

    const persona = modo === "persona" ? lista.empleados?.find((e) => e.usuario === usuario) : undefined;
    const clave = modo === "cargo" ? cargo : persona ? normalizarCargo(persona.cargo) : null;
    const fila = clave == null ? undefined : matriz.cargos.find((c) => c.cargo === clave);
    const esAdmin = persona ? matriz.admins.includes(persona.usuario) : false;
    const menu =
        clave == null
            ? null
            : armarMenu(matriz.modulos, borrador[clave] ?? {}, persona ? excepciones.filter((e) => e.usuario === persona.usuario) : [], esAdmin);
    const conCambios = clave != null && modificados.has(clave);

    return (
        <div className="flex flex-col gap-5">
            <ButtonGroup
                size="sm"
                aria-label="Ver el menú de"
                disallowEmptySelection
                selectedKeys={new Set([modo])}
                onSelectionChange={(keys) => {
                    const elegido = [...keys][0];
                    if (elegido === "cargo" || elegido === "persona") setModo(elegido);
                }}
            >
                <ButtonGroupItem id="cargo" iconLeading={Briefcase01}>
                    Un cargo
                </ButtonGroupItem>
                <ButtonGroupItem id="persona" iconLeading={User01}>
                    Una persona
                </ButtonGroupItem>
            </ButtonGroup>

            {modo === "cargo" ? (
                <Select.ComboBox
                    label="Cargo"
                    shortcut={false}
                    placeholder="Buscar cargo"
                    items={matriz.cargos.map((c) => ({
                        id: c.cargo || SIN_CARGO,
                        label: c.etiqueta,
                        supportingText: c.personas ? `${c.personas} ${c.personas === 1 ? "persona" : "personas"}` : "nadie",
                    }))}
                    selectedKey={cargo == null ? null : cargo || SIN_CARGO}
                    onSelectionChange={(key) => setCargo(key == null ? null : key === SIN_CARGO ? "" : String(key))}
                >
                    {(item) => (
                        <Select.Item id={item.id} supportingText={item.supportingText}>
                            {item.label}
                        </Select.Item>
                    )}
                </Select.ComboBox>
            ) : (
                <ComboPersona
                    {...lista}
                    usuario={usuario}
                    onChange={setUsuario}
                    hint={persona ? `Cargo: ${fila?.etiqueta || persona.cargo || "sin cargo"}` : "Incluye sus excepciones."}
                />
            )}

            {!menu ? (
                <p className="text-sm text-tertiary">{modo === "cargo" ? "Elige un cargo para ver su menú." : "Elige a una persona para ver su menú."}</p>
            ) : (
                <section aria-label="Vista previa del menú" className="flex flex-col gap-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-secondary">Su menú</p>
                        <div className="flex flex-wrap gap-1.5">
                            {esAdmin && (
                                <Badge size="sm" type="pill-color" color="gray">
                                    Admin del servidor
                                </Badge>
                            )}
                            {conCambios && (
                                <Badge size="sm" type="pill-color" color="brand">
                                    Con cambios sin guardar
                                </Badge>
                            )}
                        </div>
                    </div>
                    {menu.items.length === 0 ? (
                        <div className="rounded-xl bg-secondary p-4 ring-1 ring-secondary ring-inset">
                            <p className="text-sm font-semibold text-primary">No ve ningún módulo</p>
                            <p className="mt-0.5 text-sm text-tertiary">Al entrar le aparece “Aún no tienes módulos asignados”.</p>
                        </div>
                    ) : (
                        <>
                            {/* Por áreas, como el menú real: un área sin módulos para esta persona no aparece. */}
                            <div className="flex flex-col gap-3 rounded-xl bg-primary p-2 shadow-xs ring-1 ring-secondary ring-inset">
                                {NAV_GRUPOS.map((grupo) => {
                                    const delGrupo = menu.items.filter(({ item }) => grupo.items.includes(item));
                                    if (!delGrupo.length) return null;
                                    return (
                                        <div key={grupo.titulo} role="group" aria-label={grupo.titulo}>
                                            <p className="px-3 pt-1 pb-1 text-xs font-bold text-quaternary uppercase">{grupo.titulo}</p>
                                            <ul className="flex flex-col gap-0.5">
                                                {delGrupo.map(({ item, modulo, nivel, origen }) => (
                                                    <li
                                                        key={modulo}
                                                        className={cx("flex items-center gap-3 rounded-md px-3 py-2", modulo === menu.inicio && "bg-secondary")}
                                                    >
                                                        <span aria-hidden="true" className="flex shrink-0">
                                                            <item.icon className="size-5 text-fg-quaternary" />
                                                        </span>
                                                        <span className="min-w-0 flex-1 truncate text-sm font-semibold text-secondary">{item.label}</span>
                                                        {(matriz.modulos.find((m) => m.id === modulo)?.niveles.length ?? 0) > 1 && (
                                                            <Badge size="sm" type="pill-color" color="gray">
                                                                {NIVEL_TEXTO[nivel] ?? nivel}
                                                            </Badge>
                                                        )}
                                                        {origen === "excepcion" && (
                                                            <Badge size="sm" type="pill-color" color="brand">
                                                                Excepción
                                                            </Badge>
                                                        )}
                                                    </li>
                                                ))}
                                            </ul>
                                        </div>
                                    );
                                })}
                            </div>
                            <p className="text-sm text-tertiary">
                                {menu.inicio && (
                                    <>
                                        Al entrar va a <span className="font-medium text-secondary">{nombreModulo(matriz.modulos, menu.inicio)}</span>.{" "}
                                    </>
                                )}
                                {esAdmin
                                    ? "Es admin del servidor (PERMISOS_ADMINS): ve todos los módulos, también los que se agreguen después."
                                    : "Lo que no está en esta lista no lo ve en el menú ni puede abrirlo."}
                            </p>
                        </>
                    )}
                </section>
            )}
        </div>
    );
};

export default function PermisosPage() {
    const { recargar } = usePermisos();
    const [matriz, setMatriz] = useState<Matriz | null>(null);
    const [error, setError] = useState(false);
    const [borrador, setBorrador] = useState<Record<string, Permisos>>({});
    const [excepciones, setExcepciones] = useState<Excepcion[]>([]);
    const [busqueda, setBusqueda] = useState("");
    const [soloSinModulos, setSoloSinModulos] = useState(false);
    const [guardando, setGuardando] = useState(false);
    const [nuevaAbierta, setNuevaAbierta] = useState(false);
    const [verComoAbierto, setVerComoAbierto] = useState(false);
    const [quitando, setQuitando] = useState<string | null>(null);

    const cargar = useCallback(async () => {
        setError(false);
        try {
            const m = await svc.matriz();
            setMatriz(m);
            setBorrador(Object.fromEntries(m.cargos.map((c) => [c.cargo, { ...c.permisos }])));
            setExcepciones(m.excepciones);
        } catch {
            setError(true);
        }
    }, []);

    useEffect(() => {
        cargar();
    }, [cargar]);

    const modificados = useMemo(
        () => new Set((matriz?.cargos ?? []).filter((c) => !iguales(c.permisos, borrador[c.cargo] ?? {})).map((c) => c.cargo)),
        [matriz, borrador],
    );
    const hayCambios = modificados.size > 0;

    // Avisar antes de cerrar o recargar la pestaña con cambios sin guardar.
    useEffect(() => {
        if (!hayCambios) return;
        const avisar = (e: BeforeUnloadEvent) => e.preventDefault();
        window.addEventListener("beforeunload", avisar);
        return () => window.removeEventListener("beforeunload", avisar);
    }, [hayCambios]);

    const sinModulos = (cargo: string) => activos(borrador[cargo] ?? {}).length === 0;
    const totalSinModulos = (matriz?.cargos ?? []).filter((c) => sinModulos(c.cargo)).length;

    const filas = useMemo(() => {
        const q = normalizar(busqueda.trim());
        return (matriz?.cargos ?? []).filter((c) => (!q || normalizar(c.etiqueta).includes(q)) && (!soloSinModulos || sinModulos(c.cargo)));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [matriz, busqueda, soloSinModulos, borrador]);

    const cambiar = (cargo: string, modulo: ModuloId, nivel: string | null) =>
        setBorrador((actual) => {
            const permisos = { ...(actual[cargo] ?? {}) };
            if (nivel) permisos[modulo] = nivel;
            else delete permisos[modulo];
            return { ...actual, [cargo]: permisos };
        });

    const descartar = () => matriz && setBorrador(Object.fromEntries(matriz.cargos.map((c) => [c.cargo, { ...c.permisos }])));

    const guardar = async () => {
        if (!matriz) return;
        const enviado = Object.fromEntries(matriz.cargos.map((c) => [c.cargo, { ...(borrador[c.cargo] ?? {}) }]));
        setGuardando(true);
        try {
            const cambios = await svc.guardarMatriz(matriz.cargos.map((c) => ({ cargo: c.cargo, permisos: enviado[c.cargo] })));
            // Lo guardado es justo lo que se mandó: no se vuelve a pedir la matriz (eso consulta la lista de empleados de SAP y tarda).
            setMatriz((m) => m && { ...m, modoInicial: false, cargos: m.cargos.map((c) => ({ ...c, permisos: enviado[c.cargo] ?? {} })) });
            toast.success(
                "Permisos guardados",
                cambios ? "Cada persona los verá en menos de un minuto, sin recargar la página." : "Se guardaron los permisos que estaban en pantalla.",
            );
            recargar();
        } catch (e: any) {
            toast.error(
                "No se pudieron guardar los permisos",
                e?.code === "ECONNABORTED"
                    ? "El servidor tardó demasiado en responder. Recarga la página para ver si se guardaron."
                    : mensaje(e, "Revisa tu conexión e intenta de nuevo."),
            );
        } finally {
            setGuardando(false);
        }
    };

    const quitar = async (ex: Excepcion) => {
        const clave = `${ex.usuario}/${ex.modulo}`;
        setQuitando(clave);
        try {
            await svc.quitarExcepcion(ex.usuario, ex.modulo);
            setExcepciones((lista) => lista.filter((x) => `${x.usuario}/${x.modulo}` !== clave));
            toast.success("Excepción quitada", `${ex.nombre || ex.usuario} ya no tiene ${nombreModulo(matriz?.modulos ?? [], ex.modulo)} por excepción.`);
            recargar();
        } catch (e) {
            toast.error("No se pudo quitar la excepción", mensaje(e, "Revisa tu conexión e intenta de nuevo."));
        } finally {
            setQuitando(null);
        }
    };

    const puedeGuardar = Boolean(matriz && !matriz.tablaFalta && (hayCambios || matriz.modoInicial));

    return (
        <PageContainer>
            <PageHeader
                title="Permisos"
                description="Qué módulos ve cada cargo. Los cambios le llegan a cada persona en menos de un minuto."
                actions={
                    matriz && (
                        <div className="flex flex-wrap items-center gap-3">
                            {hayCambios && (
                                <span className="text-sm text-tertiary">
                                    {modificados.size} {modificados.size === 1 ? "cargo modificado" : "cargos modificados"}
                                </span>
                            )}
                            {hayCambios && (
                                <Button color="secondary" onPress={descartar} isDisabled={guardando}>
                                    Descartar
                                </Button>
                            )}
                            <Button iconLeading={Check} onPress={guardar} isLoading={guardando} showTextWhileLoading isDisabled={!puedeGuardar}>
                                Guardar cambios
                            </Button>
                        </div>
                    )
                }
            />

            {matriz?.tablaFalta ? (
                <Aviso tono="error" icon={Database01} titulo="Faltan las tablas de permisos en HANA">
                    Ejecuta backend/sql/permisos.sql para poder guardar. Mientras tanto, cada cargo ve los módulos de siempre.
                </Aviso>
            ) : (
                matriz?.modoInicial && (
                    <Aviso icon={InfoCircle} titulo="Estos son los permisos de siempre">
                        Todavía no se guardó ninguna configuración. Revisa la tabla, cambia lo que haga falta y guarda para empezar a manejar los permisos desde
                        aquí. Desde ese momento, un cargo sin módulos marcados no ve ninguno.
                    </Aviso>
                )
            )}

            <TableCard.Root className="mt-6">
                <TableCard.Header
                    title="Permisos por cargo"
                    badge={matriz ? `${matriz.cargos.length} cargos` : undefined}
                    description="Los cargos salen de SAP. Uno nuevo aparece aquí sin módulos."
                    contentTrailing={
                        <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-center md:w-auto">
                            <Checkbox label={`Solo sin módulos (${totalSinModulos})`} isSelected={soloSinModulos} onChange={setSoloSinModulos} />
                            <Input
                                className="w-full sm:w-64"
                                icon={SearchLg}
                                aria-label="Buscar cargo"
                                placeholder="Buscar cargo"
                                value={busqueda}
                                onChange={setBusqueda}
                            />
                            <Button color="secondary" iconLeading={Eye} onPress={() => setVerComoAbierto(true)} isDisabled={!matriz}>
                                Ver como
                            </Button>
                        </div>
                    }
                />

                {error ? (
                    <EmptyState size="sm" className="py-12">
                        <EmptyState.Header pattern="none">
                            <EmptyState.FeaturedIcon icon={AlertCircle} color="error" />
                        </EmptyState.Header>
                        <EmptyState.Content>
                            <EmptyState.Title>No se pudieron cargar los permisos</EmptyState.Title>
                            <EmptyState.Description>Revisa tu conexión e intenta de nuevo.</EmptyState.Description>
                        </EmptyState.Content>
                        <EmptyState.Footer>
                            <Button color="secondary" onPress={cargar}>
                                Reintentar
                            </Button>
                        </EmptyState.Footer>
                    </EmptyState>
                ) : !matriz ? (
                    <EsqueletoLista filas={8} className="p-4" />
                ) : filas.length === 0 ? (
                    <EmptyState size="sm" className="py-12">
                        <EmptyState.Header pattern="none">
                            <EmptyState.FeaturedIcon icon={SearchLg} color="gray" />
                        </EmptyState.Header>
                        <EmptyState.Content>
                            <EmptyState.Title>{soloSinModulos && !busqueda ? "Todos los cargos tienen módulos" : "Sin resultados"}</EmptyState.Title>
                            <EmptyState.Description>{busqueda ? "Prueba con otro nombre de cargo." : "No hay cargos para mostrar."}</EmptyState.Description>
                        </EmptyState.Content>
                    </EmptyState>
                ) : (
                    // Cargo ocupa el ancho libre y los módulos tienen ancho fijo: marcar una casilla no mueve las columnas.
                    <Table aria-label="Permisos por cargo" size="sm" className="min-w-[960px]">
                        <Table.Header>
                            <Table.Head id="cargo" label="Cargo" isRowHeader className="w-full" />
                            {matriz.modulos.map((m) => (
                                <Table.Head
                                    key={m.id}
                                    id={m.id}
                                    label={CORTO[m.id]}
                                    className={cx("px-3", m.niveles.length > 1 ? "w-42" : m.id === "permisos" ? "w-24" : "w-28")}
                                />
                            ))}
                        </Table.Header>
                        <Table.Body>
                            {filas.map((c) => {
                                const permisos = borrador[c.cargo] ?? {};
                                return (
                                    <Table.Row key={c.cargo || "(sin-cargo)"} id={c.cargo || "(sin-cargo)"}>
                                        <Table.Cell>
                                            <div className="flex min-w-0 flex-col gap-1">
                                                <span className="truncate font-medium text-primary" title={c.etiqueta}>
                                                    {c.etiqueta}
                                                </span>
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    <span className="text-xs text-tertiary">
                                                        {c.personas ? `${c.personas} ${c.personas === 1 ? "persona" : "personas"}` : "Nadie tiene este cargo"}
                                                    </span>
                                                    {sinModulos(c.cargo) && (
                                                        <Badge size="sm" type="pill-color" color="warning">
                                                            Sin módulos
                                                        </Badge>
                                                    )}
                                                    {modificados.has(c.cargo) && (
                                                        <Badge size="sm" type="pill-color" color="brand">
                                                            Sin guardar
                                                        </Badge>
                                                    )}
                                                </div>
                                            </div>
                                        </Table.Cell>
                                        {matriz.modulos.map((m) => (
                                            <Table.Cell key={m.id} className="px-3">
                                                {m.niveles.length > 1 ? (
                                                    <SelectNivel
                                                        modulo={m}
                                                        cargo={c.etiqueta}
                                                        value={permisos[m.id]}
                                                        onChange={(nivel) => cambiar(c.cargo, m.id, nivel)}
                                                        isDisabled={guardando}
                                                    />
                                                ) : (
                                                    <Checkbox
                                                        aria-label={`${m.nombre} para ${c.etiqueta}`}
                                                        isSelected={Boolean(permisos[m.id])}
                                                        onChange={(marcado) => cambiar(c.cargo, m.id, marcado ? m.niveles[0] : null)}
                                                        isDisabled={guardando}
                                                    />
                                                )}
                                            </Table.Cell>
                                        ))}
                                    </Table.Row>
                                );
                            })}
                        </Table.Body>
                    </Table>
                )}
            </TableCard.Root>

            <TableCard.Root className="mt-6">
                <TableCard.Header
                    title="Excepciones por persona"
                    badge={matriz && !matriz.modoInicial ? `${excepciones.length}` : undefined}
                    description="Módulos extra para una persona, además de los de su cargo."
                    contentTrailing={
                        <Button color="secondary" iconLeading={Plus} onPress={() => setNuevaAbierta(true)} isDisabled={!matriz || matriz.modoInicial}>
                            Agregar excepción
                        </Button>
                    }
                />
                {!matriz ? (
                    <EsqueletoLista filas={2} className="p-4" />
                ) : matriz.modoInicial ? (
                    <EmptyState size="sm" className="py-10">
                        <EmptyState.Header pattern="none">
                            <EmptyState.FeaturedIcon icon={Users01} color="gray" />
                        </EmptyState.Header>
                        <EmptyState.Content>
                            <EmptyState.Title>Primero guarda los permisos por cargo</EmptyState.Title>
                            <EmptyState.Description>Las excepciones se suman a una configuración ya guardada.</EmptyState.Description>
                        </EmptyState.Content>
                    </EmptyState>
                ) : excepciones.length === 0 ? (
                    <EmptyState size="sm" className="py-10">
                        <EmptyState.Header pattern="none">
                            <EmptyState.FeaturedIcon icon={Users01} color="gray" />
                        </EmptyState.Header>
                        <EmptyState.Content>
                            <EmptyState.Title>Nadie tiene excepciones</EmptyState.Title>
                            <EmptyState.Description>Úsalas para darle a una persona un módulo que su cargo no tiene.</EmptyState.Description>
                        </EmptyState.Content>
                    </EmptyState>
                ) : (
                    <Table aria-label="Excepciones por persona" size="sm">
                        <Table.Header>
                            <Table.Head id="persona" label="Persona" isRowHeader />
                            <Table.Head id="modulo" label="Módulo" />
                            <Table.Head id="acciones" label="" />
                        </Table.Header>
                        <Table.Body>
                            {excepciones.map((ex) => (
                                <Table.Row key={`${ex.usuario}/${ex.modulo}`} id={`${ex.usuario}/${ex.modulo}`}>
                                    <Table.Cell>
                                        <p className="font-medium text-primary">{ex.nombre || ex.usuario}</p>
                                        {ex.nombre && <p className="text-xs text-tertiary">{ex.usuario}</p>}
                                    </Table.Cell>
                                    <Table.Cell>
                                        {nombreModulo(matriz.modulos, ex.modulo)}
                                        {(matriz.modulos.find((m) => m.id === ex.modulo)?.niveles.length ?? 0) > 1 && (
                                            <span className="text-tertiary"> · {NIVEL_TEXTO[ex.nivel] ?? ex.nivel}</span>
                                        )}
                                    </Table.Cell>
                                    <Table.Cell className="text-right">
                                        <Button
                                            size="sm"
                                            color="tertiary"
                                            iconLeading={Trash01}
                                            isLoading={quitando === `${ex.usuario}/${ex.modulo}`}
                                            onPress={() => quitar(ex)}
                                            aria-label={`Quitar ${nombreModulo(matriz.modulos, ex.modulo)} a ${ex.nombre || ex.usuario}`}
                                        >
                                            Quitar
                                        </Button>
                                    </Table.Cell>
                                </Table.Row>
                            ))}
                        </Table.Body>
                    </Table>
                )}
            </TableCard.Root>

            <SlideoutMenu isOpen={nuevaAbierta} onOpenChange={setNuevaAbierta} isDismissable dialogLabel="Agregar excepción" modalClassName="max-w-md">
                <SlideoutMenu.Header onClose={() => setNuevaAbierta(false)} className="flex items-start gap-4 pb-1">
                    <FeaturedIcon color="brand" theme="light" size="md" icon={UserPlus01} />
                    <div className="pr-8">
                        <h2 className="text-lg font-semibold text-primary">Agregar excepción</h2>
                        <p className="text-sm text-tertiary">Dale a una persona un módulo que su cargo no tiene.</p>
                    </div>
                </SlideoutMenu.Header>
                <SlideoutMenu.Content className="pb-6">
                    {matriz && (
                        <FormExcepcion
                            modulos={matriz.modulos}
                            onAgregada={(nueva) => {
                                setExcepciones((lista) => [...lista.filter((x) => !(x.usuario === nueva.usuario && x.modulo === nueva.modulo)), nueva]);
                                setNuevaAbierta(false);
                                toast.success("Excepción agregada", `${nueva.nombre || nueva.usuario} ahora ve ${nombreModulo(matriz.modulos, nueva.modulo)}.`);
                                recargar();
                            }}
                        />
                    )}
                </SlideoutMenu.Content>
            </SlideoutMenu>
            <SlideoutMenu isOpen={verComoAbierto} onOpenChange={setVerComoAbierto} isDismissable dialogLabel="Ver como" modalClassName="max-w-md">
                <SlideoutMenu.Header onClose={() => setVerComoAbierto(false)} className="flex items-start gap-4 pb-1">
                    <FeaturedIcon color="brand" theme="light" size="md" icon={Eye} />
                    <div className="pr-8">
                        <h2 className="text-lg font-semibold text-primary">Ver como</h2>
                        <p className="text-sm text-tertiary">El menú que vería un cargo o una persona con lo que está en pantalla, antes de guardar.</p>
                    </div>
                </SlideoutMenu.Header>
                <SlideoutMenu.Content className="pb-6">
                    {matriz && <VerComo matriz={matriz} borrador={borrador} excepciones={excepciones} modificados={modificados} />}
                </SlideoutMenu.Content>
            </SlideoutMenu>
        </PageContainer>
    );
}
