import { type PropsWithChildren, useEffect, useState } from "react";
import { Announcement01, CalendarCheck01, X as CloseIcon, LogOut01, Menu02, Moon01, PackageSearch, RefreshCw05, Sun, Truck01 } from "@untitledui/icons";
import {
    Button as AriaButton,
    Dialog as AriaDialog,
    DialogTrigger as AriaDialogTrigger,
    Modal as AriaModal,
    ModalOverlay as AriaModalOverlay,
} from "react-aria-components";
import { useLocation } from "react-router";
import { NavList } from "@/components/application/app-navigation/base-components/nav-list";
import type { NavItemType } from "@/components/application/app-navigation/config";
import { Avatar } from "@/components/base/avatar/avatar";
import { ButtonUtility } from "@/components/base/buttons/button-utility";
import { useTheme } from "@/providers/theme-provider";
import authService from "@/services/auth.service";
import { cx } from "@/utils/cx";

export const NAV_ITEMS: NavItemType[] = [
    { label: "Relevamiento de Impostor", href: "/relevamiento-impostor", icon: PackageSearch },
    { label: "Reemplazo de cerveza", href: "/reemplazo-cerveza", icon: RefreshCw05 },
    { label: "Programación Relevamiento", href: "/programacion-relevamiento", icon: CalendarCheck01 },
    { label: "Materiales POP", href: "/materiales", icon: Announcement01 },
    { label: "Distribuidores", href: "/distribuidores", icon: Truck01 },
];

const SIDEBAR_WIDTH = 280;

const useIsDark = () => {
    const { theme } = useTheme();
    if (theme !== "system") return theme === "dark";
    return typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;
};

export const MinoilLogo = ({ className }: { className?: string }) => {
    const dark = useIsDark();
    return <img src={dark ? "/logo-minoil-dark.png" : "/logo-minoil.png"} alt="Minoil S.A." className={cx("h-7 w-auto", className)} />;
};

const ThemeToggle = () => {
    const { setTheme } = useTheme();
    const dark = useIsDark();
    return (
        <ButtonUtility
            size="sm"
            color="tertiary"
            icon={dark ? Sun : Moon01}
            tooltip={dark ? "Tema claro" : "Tema oscuro"}
            onPress={() => setTheme(dark ? "light" : "dark")}
        />
    );
};

const UserCard = () => {
    const user = authService.getUser();
    const name: string = user?.fullName || user?.username || "Usuario";
    const initials = name
        .split(/[\s.]+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase())
        .join("");

    return (
        <div className="flex items-center gap-3 rounded-xl p-3 ring-1 ring-secondary ring-inset">
            <Avatar size="md" initials={initials || "U"} alt={name} />
            <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-primary">{name}</p>
                {user?.email && <p className="truncate text-sm text-tertiary">{user.email}</p>}
            </div>
            <ButtonUtility size="sm" color="tertiary" icon={LogOut01} tooltip="Cerrar sesión" onPress={() => authService.logout()} />
        </div>
    );
};

const SidebarContent = ({ activeUrl }: { activeUrl: string }) => (
    <aside
        style={{ "--width": `${SIDEBAR_WIDTH}px` } as React.CSSProperties}
        className="flex h-full w-full max-w-full flex-col justify-between overflow-auto border-secondary bg-primary pt-4 md:border-r lg:w-(--width) lg:pt-5"
    >
        <div className="flex items-center justify-between gap-3 px-4 lg:px-5">
            <MinoilLogo />
            <ThemeToggle />
        </div>

        <NavList activeUrl={activeUrl} items={NAV_ITEMS} />

        <div className="mt-auto px-4 py-4 lg:py-5">
            <UserCard />
        </div>
    </aside>
);

/** Cabecera con menú desplegable para pantallas chicas; se cierra al navegar. */
const MobileHeader = ({ activeUrl }: { activeUrl: string }) => {
    const [isOpen, setOpen] = useState(false);
    useEffect(() => setOpen(false), [activeUrl]);

    return (
        <AriaDialogTrigger isOpen={isOpen} onOpenChange={setOpen}>
            <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-secondary bg-primary p-3 pl-4 lg:hidden">
                <MinoilLogo className="h-6" />
                <AriaButton
                    aria-label="Abrir menú"
                    className="flex items-center justify-center rounded-lg p-2 text-fg-secondary outline-focus-ring hover:bg-primary_hover focus-visible:outline-2 focus-visible:outline-offset-2"
                >
                    <Menu02 className="size-6" />
                </AriaButton>
            </header>

            <AriaModalOverlay
                isDismissable
                className={({ isEntering, isExiting }) =>
                    cx(
                        "fixed inset-0 z-50 cursor-pointer bg-overlay/70 pr-16 backdrop-blur-md lg:hidden",
                        isEntering && "duration-300 ease-in-out animate-in fade-in",
                        isExiting && "duration-200 ease-in-out animate-out fade-out",
                    )
                }
            >
                <AriaButton
                    aria-label="Cerrar menú"
                    onPress={() => setOpen(false)}
                    className="fixed top-2.5 right-3 flex cursor-pointer items-center justify-center rounded-lg p-2 text-fg-white/70 outline-focus-ring hover:bg-white/10 hover:text-fg-white focus-visible:outline-2"
                >
                    <CloseIcon className="size-6" />
                </AriaButton>
                <AriaModal className="w-full max-w-74 cursor-auto will-change-transform">
                    <AriaDialog aria-label="Menú" className="h-dvh outline-hidden">
                        <SidebarContent activeUrl={activeUrl} />
                    </AriaDialog>
                </AriaModal>
            </AriaModalOverlay>
        </AriaDialogTrigger>
    );
};

/** Layout de todas las pantallas autenticadas: menú lateral fijo en escritorio, cabecera con menú en móvil. */
export const AppShell = ({ children }: PropsWithChildren) => {
    const { pathname } = useLocation();

    return (
        <div className="flex min-h-dvh flex-col bg-primary lg:flex-row">
            <MobileHeader activeUrl={pathname} />

            <div className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:flex">
                <SidebarContent activeUrl={pathname} />
            </div>
            <div style={{ paddingLeft: SIDEBAR_WIDTH }} className="invisible hidden lg:block" />

            <main className="min-w-0 flex-1 bg-primary">{children}</main>
        </div>
    );
};
