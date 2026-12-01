import { Icon } from "@/components/Icon";
import { Modal } from "@/components/Modal";
import type { AiAdminClient } from "@/data/aiAdmin";
import { ADMIN_COPY as COPY } from "./copy";
import { KeysSection } from "./KeysSection";
import { SpendSection } from "./SpendSection";

export function AdminModal({ client, onClose }: { client: AiAdminClient; onClose: () => void }) {
  return (
    <Modal wide onClose={onClose}>
      <div className="modal-header">
        <div>
          <p className="eyebrow">{COPY.eyebrow}</p>
          <h2>{COPY.title}</h2>
        </div>
        <button className="icon-btn" onClick={onClose} aria-label={COPY.close}>
          <Icon name="close" />
        </button>
      </div>
      <div className="admin-body">
        <SpendSection client={client} />
        <KeysSection client={client} />
      </div>
    </Modal>
  );
}
