import { useState } from "react";

import type { AiAdminClient } from "@/data/aiAdmin";
import { ADMIN_COPY as COPY } from "./copy";
import { AccountsSection } from "./AccountsSection";
import { AuditSection } from "./AuditSection";
import { AiConfigSection } from "./AiConfigSection";
import { CharactersSection } from "./CharactersSection";
import { CreditsSection } from "./CreditsSection";
import { GrantSettingsSection } from "./GrantSettingsSection";
import { KeysSection } from "./KeysSection";
import { PendingSection } from "./PendingSection";
import { SpendSection } from "./SpendSection";

export function AdminPage({
  client,
  isOwner,
  onBack,
}: {
  client: AiAdminClient;
  isOwner: boolean;
  onBack: () => void;
}) {
  const [prefill, setPrefill] = useState<{ userId: string; nonce: number } | null>(null);
  return (
    <div className="admin-page">
      <div className="admin-topbar">
        <a
          href="/"
          className="text-btn"
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
            e.preventDefault();
            onBack();
          }}
        >
          ← {COPY.back}
        </a>
      </div>
      <div className="admin-page-head">
        <p className="eyebrow">{isOwner ? COPY.eyebrow : COPY.eyebrowAdmin}</p>
        <h1>{COPY.title}</h1>
      </div>
      <div className="admin-body">
        <SpendSection client={client} />
        <AiConfigSection client={client} />
        <PendingSection
          client={client}
          onAddCredits={(userId) => setPrefill((p) => ({ userId, nonce: (p?.nonce ?? 0) + 1 }))}
        />
        <AccountsSection
          client={client}
          onAddCredits={(userId) => setPrefill((p) => ({ userId, nonce: (p?.nonce ?? 0) + 1 }))}
        />
        <CreditsSection client={client} prefill={prefill} />
        <GrantSettingsSection client={client} />
        <CharactersSection client={client} />
        <KeysSection client={client} canEditKeys={isOwner} />
        <AuditSection client={client} />
      </div>
    </div>
  );
}
