import type { FC, ReactNode } from "react";
import { AlertTriangle } from "@untitledui/icons";
import { Dialog, Modal, ModalOverlay } from "@/components/application/modals/modal";
import { Button } from "@/components/base/buttons/button";
import { CloseButton } from "@/components/base/buttons/close-button";
import { FeaturedIcon } from "@/components/foundations/featured-icon/featured-icon";

interface ConfirmDialogProps {
    isOpen: boolean;
    onOpenChange: (open: boolean) => void;
    title: string;
    description?: ReactNode;
    confirmLabel?: string;
    cancelLabel?: string;
    /** "destructive" para eliminar o descartar. */
    tone?: "brand" | "destructive";
    icon?: FC<{ className?: string }>;
    isLoading?: boolean;
    onConfirm: () => void;
}

/** Confirmación dentro de la página (reemplaza a window.confirm). */
export const ConfirmDialog = ({
    isOpen,
    onOpenChange,
    title,
    description,
    confirmLabel = "Confirmar",
    cancelLabel = "Cancelar",
    tone = "destructive",
    icon = AlertTriangle,
    isLoading,
    onConfirm,
}: ConfirmDialogProps) => (
    <ModalOverlay isOpen={isOpen} onOpenChange={onOpenChange} isDismissable={!isLoading}>
        <Modal className="max-w-100">
            <Dialog aria-label={title}>
                <div className="relative p-4 sm:p-6">
                    <CloseButton onPress={() => onOpenChange(false)} theme="light" size="lg" className="absolute top-3 right-3" />
                    <FeaturedIcon color={tone === "destructive" ? "error" : "brand"} theme="light" size="lg" icon={icon} />
                    <h2 className="mt-4 text-lg font-semibold text-primary">{title}</h2>
                    {description && <div className="mt-1 text-sm text-tertiary">{description}</div>}
                    <div className="mt-6 flex flex-col-reverse gap-3 sm:grid sm:grid-cols-2">
                        <Button color="secondary" size="lg" isDisabled={isLoading} onPress={() => onOpenChange(false)}>
                            {cancelLabel}
                        </Button>
                        <Button color={tone === "destructive" ? "primary-destructive" : "primary"} size="lg" isLoading={isLoading} onPress={onConfirm}>
                            {confirmLabel}
                        </Button>
                    </div>
                </div>
            </Dialog>
        </Modal>
    </ModalOverlay>
);
