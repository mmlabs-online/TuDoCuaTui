import { useEffect, useState } from "react";

import type { AiAdminClient } from "@/data/aiAdmin";

/** True only once `me()` says owner. Fails closed; the server still enforces access. */
export function useIsOwner(client: AiAdminClient): boolean {
  const [owner, setOwner] = useState(false);
  useEffect(() => {
    let alive = true;
    client.me().then(
      (m) => alive && setOwner(m.role === "owner"),
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [client]);
  return owner;
}
