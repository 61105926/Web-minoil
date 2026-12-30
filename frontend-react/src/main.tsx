import { StrictMode, Suspense, lazy } from "react";
import { I18nProvider } from "react-aria-components";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router";
import { IrAlInicio, RequiereModulo } from "@/components/app/acceso-modulo";
import { RequireAuth } from "@/components/app/require-auth";
import { Toaster } from "@/components/app/toast";
import { LoadingIndicator } from "@/components/application/loading-indicator/loading-indicator";
import { Callback } from "@/pages/callback";
import { NotFound } from "@/pages/not-found";
import { RouteProvider } from "@/providers/router-provider";
import { ThemeProvider } from "@/providers/theme-provider";
import "@/styles/globals.css";

const RelevamientoImpostor = lazy(() => import("@/pages/relevamiento-impostor"));
const ReemplazoCerveza = lazy(() => import("@/pages/reemplazo-cerveza"));
const ProgramacionRelevamiento = lazy(() => import("@/pages/programacion-relevamiento"));
const R15 = lazy(() => import("@/pages/r-15"));
const Materiales = lazy(() => import("@/pages/materiales"));
const Distribuidores = lazy(() => import("@/pages/distribuidores"));
const ControlVehiculo = lazy(() => import("@/pages/control-vehiculo"));
const Permisos = lazy(() => import("@/pages/permisos"));

const Cargando = () => (
    <div className="flex min-h-dvh items-center justify-center">
        <LoadingIndicator type="line-simple" size="md" label="Cargando..." />
    </div>
);

createRoot(document.getElementById("root")!).render(
    <StrictMode>
        {/* Fechas, números y calendarios de React Aria en español de Bolivia (dd/mm/aaaa). */}
        <I18nProvider locale="es-BO">
            <ThemeProvider>
                <BrowserRouter>
                    <RouteProvider>
                        <Suspense fallback={<Cargando />}>
                            <Routes>
                                <Route path="/callback" element={<Callback />} />
                                <Route element={<RequireAuth />}>
                                    {/* Cada módulo se muestra solo si el usuario lo tiene (pantalla de Permisos). */}
                                    <Route element={<RequiereModulo />}>
                                        <Route path="/relevamiento-impostor" element={<RelevamientoImpostor />} />
                                        <Route path="/reemplazo-cerveza" element={<ReemplazoCerveza />} />
                                        <Route path="/programacion-relevamiento" element={<ProgramacionRelevamiento />} />
                                        <Route path="/r-15" element={<R15 />} />
                                        <Route path="/materiales" element={<Materiales />} />
                                        <Route path="/distribuidores" element={<Distribuidores />} />
                                        <Route path="/control-vehiculo" element={<ControlVehiculo />} />
                                        <Route path="/permisos" element={<Permisos />} />
                                    </Route>
                                    {/* Inicio y rutas antiguas: llevan a la primera pantalla que el usuario puede ver. */}
                                    {["/", "/dashboard", "/vacaciones", "/reportes", "/configuracion"].map((path) => (
                                        <Route key={path} path={path} element={<IrAlInicio />} />
                                    ))}
                                    <Route path="*" element={<NotFound />} />
                                </Route>
                            </Routes>
                        </Suspense>
                        <Toaster />
                    </RouteProvider>
                </BrowserRouter>
            </ThemeProvider>
        </I18nProvider>
    </StrictMode>,
);
