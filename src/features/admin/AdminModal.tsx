import { useState } from "react";

import { Icon } from "@/components/Icon";
import { Modal } from "@/components/Modal";
import type { AiAdminClient } from "@/data/aiAdmin";
import { ADMIN_COPY as COPY } from "./copy";
import { AuditSection } from "./AuditSection";
import { AiConfigSection } from "./AiConfigSection";
import { CharactersSection } from "./CharactersSection";
import { CreditsSection } from "./CreditsSection";
import { GrantSettingsSection } from "./GrantSettingsSection";
import { KeysSection } from "./KeysSection";
import { PendingSection } from "./PendingSection";
import { SpendSection } from "./SpendSection";

export function AdminModal({
  client,
  isOwner,
  onClose,
}: {
  client: AiAdminClient;
  isOwner: boolean;
  onClose: () => void;
}) {
  const [prefill, setPrefill] = useState<{ userId: string; nonce: number } | null>(null);
  return (
    <Modal wide onClose={onClose}>
      <div className="modal-header">
        <div>
          <p className="eyebrow">{isOwner ? COPY.eyebrow : COPY.eyebrowAdmin}</p>
          <h2>{COPY.title}</h2>
        </div>
        <button className="icon-btn" onClick={onClose} aria-label={COPY.close}>
          <Icon name="close" />
        </button>
      </div>
      <div className="admin-body">
        <SpendSection client={client} />
        <AiConfigSection client={client} />
        <PendingSection
          client={client}
          onAddCredits={(userId) => setPrefill((p) => ({ userId, nonce: (p?.nonce ?? 0) + 1 }))}
        />
        <CreditsSection client={client} prefill={prefill} />
        <GrantSettingsSection client={client} />
        <CharactersSection client={client} />
        <KeysSection client={client} canEditKeys={isOwner} />
        <AuditSection client={client} />
      </div>
    </Modal>
  );
}
