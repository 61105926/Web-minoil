import { AlertCircle, AlertTriangle, CheckCircle, InfoCircle, X } from "@untitledui/icons";
import { Toaster as SonnerToaster, toast as sonner } from "sonner";
import { FeaturedIcon } from "@/components/foundations/featured-icon/featured-icon";

type Tone = "success" | "error" | "warning" | "info";

const tones = {
    success: { color: "success", icon: CheckCircle },
    error: { color: "error", icon: AlertCircle },
    warning: { color: "warning", icon: AlertTriangle },
    info: { color: "brand", icon: InfoCircle },
} as const;

const Notification = ({ id, tone, title, description }: { id: string | number; tone: Tone; title: string; description?: string }) => (
    <div className="flex w-full items-start gap-4 rounded-xl bg-primary_alt p-4 shadow-lg ring-1 ring-secondary_alt sm:w-90">
        <FeaturedIcon color={tones[tone].color} theme="outline" size="md" icon={tones[tone].icon} />
        <div className="min-w-0 flex-1 pt-0.5 pr-6">
            <p className="text-sm font-semibold text-primary">{title}</p>
            {description && <p className="mt-1 text-sm text-tertiary">{description}</p>}
        </div>
        <button
            type="button"
            aria-label="Cerrar aviso"
            onClick={() => sonner.dismiss(id)}
            className="absolute top-2 right-2 flex size-9 items-center justify-center rounded-lg text-fg-quaternary outline-focus-ring hover:bg-primary_hover hover:text-fg-quaternary_hover focus-visible:outline-2"
        >
            <X className="size-5" />
        </button>
    </div>
);

const show = (tone: Tone) => (title: string, description?: string) =>
    sonner.custom((id) => <Notification id={id} tone={tone} title={title} description={description} />, {
        duration: tone === "error" ? 8000 : 5000,
    });

/** Avisos con el estilo de Untitled UI: toast.success("Título", "Detalle"). */
export const toast = {
    success: show("success"),
    error: show("error"),
    warning: show("warning"),
    info: show("info"),
};

export const Toaster = () => <SonnerToaster position="top-right" toastOptions={{ unstyled: true, className: "relative w-full" }} />;
