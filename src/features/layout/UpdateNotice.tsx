import { Btn } from "../../components/Btn";
import { LAYOUT_COPY } from "./copy";

/** A new version is waiting (F-1001). Rendered into its own root, so it shows over every screen. */
export function UpdateNotice({ onReload, onLater }: { onReload: () => void; onLater: () => void }) {
  return (
    <div className="update-notice">
      <b>{LAYOUT_COPY.update.title}</b>
      <p>{LAYOUT_COPY.update.body}</p>
      <div className="update-actions">
        <Btn kind="primary" className="btn-plain" onClick={onReload}>
          {LAYOUT_COPY.update.reload}
        </Btn>
        <Btn onClick={onLater}>{LAYOUT_COPY.update.later}</Btn>
      </div>
    </div>
  );
}
