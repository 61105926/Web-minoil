import { Lock01 } from "@untitledui/icons";
import { Navigate, Outlet, useLocation } from "react-router";
import { NAV_ITEMS } from "@/components/app/app-shell";
import { PageContainer } from "@/components/app/page-header";
import { EmptyState } from "@/components/application/empty-state/empty-state";
import { Button } from "@/components/base/buttons/button";
import { usePermisos } from "@/providers/permisos-provider";

const PantallaBloqueada = ({ titulo, detalle, conBoton = true }: { titulo: string; detalle: string; conBoton?: boolean }) => (
    <PageContainer narrow>
        <EmptyState size="md" className="py-16">
            <EmptyState.Header pattern="none">
                <EmptyState.FeaturedIcon icon={Lock01} color="gray" />
            </EmptyState.Header>
            <EmptyState.Content>
                <EmptyState.Title>{titulo}</EmptyState.Title>
                <EmptyState.Description>{detalle}</EmptyState.Description>
            </EmptyState.Content>
            {conBoton && (
                <EmptyState.Footer>
                    <Button color="secondary" href="/">
                        Ir al inicio
                    </Button>
                </EmptyState.Footer>
            )}
        </EmptyState>
    </PageContainer>
);

/** Pantalla para un módulo que el usuario no tiene. "Ir al inicio" lleva al inicio que le corresponde. */
export const SinAcceso = ({ modulo }: { modulo?: string }) => (
    <PantallaBloqueada
        titulo={modulo ? `No tienes acceso a ${modulo}` : "No tienes acceso a este módulo"}
        detalle="Tu cargo no tiene permiso para ver este módulo."
    />
);

/** Envuelve las rutas de los módulos: si el usuario no tiene el módulo, muestra SinAcceso en vez de la pantalla. */
export const RequiereModulo = () => {
    const { puedeVer } = usePermisos();
    const ruta = `/${useLocation().pathname.split("/")[1] ?? ""}`;
    if (puedeVer(ruta)) return <Outlet />;
    return <SinAcceso modulo={NAV_ITEMS.find((item) => item.href === ruta)?.label} />;
};

/** "/" y las rutas antiguas: llevan a la primera pantalla que el usuario puede ver. */
export const IrAlInicio = () => {
    const { inicio } = usePermisos();
    if (inicio) return <Navigate to={inicio} replace />;
    return (
        <PantallaBloqueada
            titulo="Aún no tienes módulos asignados"
            detalle="Pide a Sistemas que le den módulos a tu cargo. Cuando lo hagan, recarga esta página."
            conBoton={false}
        />
    );
};
