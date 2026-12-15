import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type CalendarDate, today } from "@internationalized/date";
import { AlertCircle, Car01, Image01, Lock01, Plus, SearchLg } from "@untitledui/icons";
import { EsqueletoLista } from "@/components/app/esqueleto";
import { PageContainer, PageHeader } from "@/components/app/page-header";
import { Paginacion } from "@/components/app/paginacion";
import { DateRangePicker } from "@/components/application/date-picker/date-range-picker";
import { EmptyState } from "@/components/application/empty-state/empty-state";
import { SlideoutMenu } from "@/components/application/slideout-menus/slideout-menu";
import { Table, TableCard } from "@/components/application/table/table";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { FormularioControl, formatoKm } from "@/components/control-vehiculo/formulario-control";
import { IndicadorCombustible } from "@/components/control-vehiculo/nivel-combustible";
import { VisorFoto, formatoFecha } from "@/components/control-vehiculo/visor-foto";
import { FeaturedIcon } from "@/components/foundations/featured-icon/featured-icon";
import svc, { type RegistroVehiculo } from "@/services/control-vehiculo.service";
import { perfilVehiculoActual } from "@/utils/perfil-vehiculo";

const ZONA = "America/La_Paz";
const POR_PAGINA = 20;
/** El backend devuelve como máximo esta cantidad por consulta. */
const MAX_FILAS = 1000;

const normalizar = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Hook común: carga los registros y expone el estado de carga y de error. */
function useRegistros(rango?: { desde: string; hasta: string }) {
    const [registros, setRegistros] = useState<RegistroVehiculo[]>([]);
    const [cargando, setCargando] = useState(true);
    const [error, setError] = useState(false);
    const desde = rango?.desde;
    const hasta = rango?.hasta;

    const cargar = useCallback(async () => {
        setCargando(true);
        setError(false);
        try {
            setRegistros(await svc.listar(desde && hasta ? { desde, hasta } : undefined));
        } catch {
            setError(true);
        } finally {
            setCargando(false);
        }
    }, [desde, hasta]);

    useEffect(() => {
        cargar();
    }, [cargar]);

    return { registros, cargando, error, cargar };
}

const ErrorCarga = ({ onReintentar }: { onReintentar: () => void }) => (
    <EmptyState size="sm" className="py-10">
        <EmptyState.Header pattern="none">
            <EmptyState.FeaturedIcon icon={AlertCircle} color="error" />
        </EmptyState.Header>
        <EmptyState.Content>
            <EmptyState.Title>No se pudieron cargar los registros</EmptyState.Title>
            <EmptyState.Description>Revisa tu conexión e intenta de nuevo.</EmptyState.Description>
        </EmptyState.Content>
        <EmptyState.Footer>
            <Button color="secondary" onPress={onReintentar}>
                Reintentar
            </Button>
        </EmptyState.Footer>
    </EmptyState>
);

// ---------------- Chofer ----------------

const VistaChofer = () => {
    const { registros, cargando, error, cargar } = useRegistros();
    const [fotoDe, setFotoDe] = useState<RegistroVehiculo | null>(null);

    return (
        <PageContainer narrow>
            <PageHeader title="Control de vehículo" description="Registra la placa, el kilometraje, el combustible y una foto." />

            <div className="mt-6 rounded-xl bg-primary p-4 shadow-xs ring-1 ring-secondary sm:p-6">
                <FormularioControl historial={registros} prellenarPlaca onGuardado={cargar} />
            </div>

            <section className="mt-8" aria-labelledby="titulo-ultimos">
                <h2 id="titulo-ultimos" className="text-lg font-semibold text-primary">
                    Tus últimos registros
                </h2>
                <div className="mt-3">
                    {cargando && registros.length === 0 ? (
                        <EsqueletoLista filas={3} />
                    ) : error ? (
                        <ErrorCarga onReintentar={cargar} />
                    ) : registros.length === 0 ? (
                        <p className="rounded-xl bg-secondary px-4 py-5 text-sm text-tertiary">Todavía no tienes registros. El primero aparecerá aquí.</p>
                    ) : (
                        <ul className="divide-y divide-secondary overflow-hidden rounded-xl bg-primary ring-1 ring-secondary">
                            {registros.map((r) => (
                                <li key={r.id} className="flex items-center justify-between gap-3 px-4 py-3">
                                    <div className="min-w-0">
                                        <p className="text-sm font-medium text-primary">{formatoFecha(r.fecha)}</p>
                                        <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-tertiary">
                                            <span className="font-mono text-secondary">{r.placa}</span>
                                            <span className="tabular-nums">{formatoKm(r.kilometraje)} km</span>
                                            <IndicadorCombustible nivel={r.nivelCombustible} />
                                        </p>
                                    </div>
                                    <Button
                                        size="sm"
                                        color="secondary"
                                        iconLeading={Image01}
                                        onPress={() => setFotoDe(r)}
                                        aria-label={`Ver foto del ${formatoFecha(r.fecha)}`}
                                    >
                                        <span className="max-sm:hidden">Ver foto</span>
                                    </Button>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            </section>

            <VisorFoto registro={fotoDe} onClose={() => setFotoDe(null)} />
        </PageContainer>
    );
};

// ---------------- Jefe de distribución ----------------

interface Rango {
    start: CalendarDate;
    end: CalendarDate;
}

const ultimos7Dias = (): Rango => {
    const hoy = today(ZONA);
    return { start: hoy.subtract({ days: 6 }), end: hoy };
};

const VistaJefe = () => {
    const [rango, setRango] = useState<Rango>(ultimos7Dias);
    const [borrador, setBorrador] = useState<Rango>(rango);
    const aplicado = useRef(false);
    const { registros, cargando, error, cargar } = useRegistros({ desde: rango.start.toString(), hasta: rango.end.toString() });
    const [busqueda, setBusqueda] = useState("");
    const [pagina, setPagina] = useState(1);
    const [formAbierto, setFormAbierto] = useState(false);
    const [fotoDe, setFotoDe] = useState<RegistroVehiculo | null>(null);

    const filtrados = useMemo(() => {
        const q = normalizar(busqueda.trim());
        if (!q) return registros;
        return registros.filter((r) => [r.placa, r.nombre ?? "", r.usuario].some((v) => normalizar(v).includes(q)));
    }, [registros, busqueda]);

    useEffect(() => setPagina(1), [busqueda, rango]);

    const totalPaginas = Math.max(1, Math.ceil(filtrados.length / POR_PAGINA));
    const visibles = filtrados.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA);

    return (
        <PageContainer>
            <PageHeader
                title="Control de vehículo"
                description="Kilometraje, combustible y foto que registran los choferes."
                actions={
                    <Button iconLeading={Plus} onPress={() => setFormAbierto(true)}>
                        Nuevo registro
                    </Button>
                }
            />

            <TableCard.Root className="mt-6">
                <TableCard.Header
                    title="Registros"
                    badge={cargando ? undefined : `${filtrados.length} ${filtrados.length === 1 ? "registro" : "registros"}`}
                    contentTrailing={
                        <div className="flex w-full flex-col gap-3 sm:flex-row md:w-auto">
                            <DateRangePicker
                                aria-label="Rango de fechas"
                                value={borrador}
                                onChange={(v) => v && setBorrador({ start: v.start as CalendarDate, end: v.end as CalendarDate })}
                                onOpenChange={(abierto) => {
                                    if (abierto) aplicado.current = false;
                                    // Si se cierra sin "Aplicar" (Cancelar o clic afuera), vuelve al rango vigente.
                                    else if (!aplicado.current) setBorrador(rango);
                                }}
                                onApply={() => {
                                    aplicado.current = true;
                                    setRango(borrador);
                                }}
                                maxValue={today(ZONA)}
                            />
                            <Input
                                className="w-full sm:w-64"
                                icon={SearchLg}
                                aria-label="Buscar por placa o chofer"
                                placeholder="Buscar placa o chofer"
                                value={busqueda}
                                onChange={setBusqueda}
                            />
                        </div>
                    }
                />

                {cargando && registros.length === 0 ? (
                    <EsqueletoLista filas={6} className="p-4" />
                ) : error ? (
                    <ErrorCarga onReintentar={cargar} />
                ) : filtrados.length === 0 ? (
                    <EmptyState size="sm" className="py-12">
                        <EmptyState.Header pattern="none">
                            <EmptyState.FeaturedIcon icon={busqueda ? SearchLg : Car01} color="gray" />
                        </EmptyState.Header>
                        <EmptyState.Content>
                            <EmptyState.Title>{busqueda ? "Sin resultados" : "No hay registros en estas fechas"}</EmptyState.Title>
                            <EmptyState.Description>{busqueda ? "Prueba con otra placa o nombre." : "Elige otro rango de fechas."}</EmptyState.Description>
                        </EmptyState.Content>
                    </EmptyState>
                ) : (
                    <>
                        <Table aria-label="Registros de vehículos" size="sm">
                            <Table.Header>
                                <Table.Head id="fecha" label="Fecha" isRowHeader />
                                <Table.Head id="chofer" label="Chofer" />
                                <Table.Head id="placa" label="Placa" />
                                <Table.Head id="km" label="Kilometraje" />
                                <Table.Head id="combustible" label="Combustible" />
                                <Table.Head id="foto" label="Foto" />
                            </Table.Header>
                            <Table.Body>
                                {visibles.map((r) => (
                                    <Table.Row key={r.id} id={String(r.id)}>
                                        <Table.Cell className="whitespace-nowrap">{formatoFecha(r.fecha)}</Table.Cell>
                                        <Table.Cell>
                                            <div className="min-w-0">
                                                <p className="font-medium whitespace-nowrap text-primary">{r.nombre || r.usuario}</p>
                                                {r.nombre && <p className="text-xs text-tertiary">{r.usuario}</p>}
                                            </div>
                                        </Table.Cell>
                                        <Table.Cell className="font-mono font-medium text-primary">{r.placa}</Table.Cell>
                                        <Table.Cell className="whitespace-nowrap tabular-nums">{formatoKm(r.kilometraje)} km</Table.Cell>
                                        <Table.Cell>
                                            <IndicadorCombustible nivel={r.nivelCombustible} />
                                        </Table.Cell>
                                        <Table.Cell>
                                            <Button
                                                size="sm"
                                                color="link-color"
                                                iconLeading={Image01}
                                                onPress={() => setFotoDe(r)}
                                                aria-label={`Ver foto de ${r.placa}, ${formatoFecha(r.fecha)}`}
                                            >
                                                Ver
                                            </Button>
                                        </Table.Cell>
                                    </Table.Row>
                                ))}
                            </Table.Body>
                        </Table>
                        {registros.length >= MAX_FILAS && (
                            <p className="border-t border-secondary px-4 py-3 text-sm text-tertiary md:px-6">
                                Se muestran los {MAX_FILAS} registros más recientes del rango. Acota las fechas para ver los anteriores.
                            </p>
                        )}
                        <Paginacion
                            className="border-t border-secondary px-4 py-3 md:px-6"
                            page={pagina}
                            total={totalPaginas}
                            items={filtrados.length}
                            pageSize={POR_PAGINA}
                            onChange={setPagina}
                        />
                    </>
                )}
            </TableCard.Root>

            <SlideoutMenu isOpen={formAbierto} onOpenChange={setFormAbierto} isDismissable dialogLabel="Nuevo registro de vehículo" modalClassName="max-w-md">
                <SlideoutMenu.Header onClose={() => setFormAbierto(false)} className="flex items-start gap-4 pb-1">
                    <FeaturedIcon color="brand" theme="light" size="md" icon={Car01} />
                    <div className="pr-8">
                        <h2 className="text-lg font-semibold text-primary">Nuevo registro</h2>
                        <p className="text-sm text-tertiary">Placa, kilometraje, combustible y foto.</p>
                    </div>
                </SlideoutMenu.Header>
                <SlideoutMenu.Content className="pb-6">
                    <FormularioControl
                        historial={registros}
                        onGuardado={() => {
                            setFormAbierto(false);
                            cargar();
                        }}
                    />
                </SlideoutMenu.Content>
            </SlideoutMenu>

            <VisorFoto registro={fotoDe} onClose={() => setFotoDe(null)} />
        </PageContainer>
    );
};

// ---------------- Sin acceso ----------------

const SinAcceso = () => (
    <PageContainer narrow>
        <EmptyState size="md" className="py-16">
            <EmptyState.Header pattern="none">
                <EmptyState.FeaturedIcon icon={Lock01} color="gray" />
            </EmptyState.Header>
            <EmptyState.Content>
                <EmptyState.Title>No tienes acceso a Control de vehículo</EmptyState.Title>
                <EmptyState.Description>Este módulo es solo para choferes y jefes de distribución.</EmptyState.Description>
            </EmptyState.Content>
            <EmptyState.Footer>
                <Button color="secondary" href="/">
                    Ir al inicio
                </Button>
            </EmptyState.Footer>
        </EmptyState>
    </PageContainer>
);

export default function ControlVehiculo() {
    const perfil = perfilVehiculoActual();
    if (!perfil) return <SinAcceso />;
    return perfil === "jefe" ? <VistaJefe /> : <VistaChofer />;
}
