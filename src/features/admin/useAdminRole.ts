import { useEffect, useState } from "react";

import type { AiAdminClient } from "@/data/aiAdmin";

/** From one `me()` call. Fails closed to all false; the server still enforces access. */
export function useAdminRole(client: AiAdminClient): { canAdmin: boolean; isOwner: boolean } {
  const [role, setRole] = useState({ canAdmin: false, isOwner: false });
  useEffect(() => {
    let alive = true;
    client.me().then(
      (m) => alive && setRole({ canAdmin: m.role !== "user", isOwner: m.role === "owner" }),
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [client]);
  return role;
}
