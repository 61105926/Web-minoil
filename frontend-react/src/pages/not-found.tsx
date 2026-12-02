import { ArrowLeft, SearchLg } from "@untitledui/icons";
import { useNavigate } from "react-router";
import { EmptyState } from "@/components/application/empty-state/empty-state";
import { Button } from "@/components/base/buttons/button";

export function NotFound() {
    const navigate = useNavigate();

    return (
        <div className="flex min-h-[70dvh] items-center justify-center px-4">
            <EmptyState size="md">
                <EmptyState.Header>
                    <EmptyState.FeaturedIcon icon={SearchLg} color="gray" />
                </EmptyState.Header>
                <EmptyState.Content>
                    <EmptyState.Title>No encontramos esta página</EmptyState.Title>
                    <EmptyState.Description>La dirección no existe o fue movida.</EmptyState.Description>
                </EmptyState.Content>
                <EmptyState.Footer>
                    <Button color="secondary" iconLeading={ArrowLeft} onPress={() => navigate(-1)}>
                        Volver
                    </Button>
                    <Button onPress={() => navigate("/relevamiento-impostor")}>Ir al inicio</Button>
                </EmptyState.Footer>
            </EmptyState>
        </div>
    );
}
