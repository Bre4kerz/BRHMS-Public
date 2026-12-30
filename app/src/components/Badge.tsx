import { CheckCircle, Clock, XCircle, type Icon as PhosphorIcon } from "@phosphor-icons/react";
import type { RequestStatus } from "../lib/types";

const styles: Record<RequestStatus, { tone: string; icon: PhosphorIcon }> = {
  autorizada: { tone: "text-success", icon: CheckCircle },
  pendiente: { tone: "text-warning", icon: Clock },
  rechazada: { tone: "text-danger", icon: XCircle },
};

const labels: Record<RequestStatus, string> = {
  autorizada: "Autorizada",
  pendiente: "Pendiente",
  rechazada: "Rechazada",
};

/** Status is never color alone: an icon and the label always go with it. */
export function StatusBadge({ status }: { status: RequestStatus }) {
  const { tone, icon: Icon } = styles[status];
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap ${tone}`}>
      <Icon size={12} weight="bold" aria-hidden="true" />
      {labels[status]}
    </span>
  );
}
