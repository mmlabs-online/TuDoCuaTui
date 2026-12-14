import { useEffect, useState } from "react";

import type { AiAdminClient } from "@/data/aiAdmin";

/** From one `me()` call. Fails closed to no access (`ready` true); the server still enforces access. */
export function useAdminRole(client: AiAdminClient): {
  canAdmin: boolean;
  isOwner: boolean;
  ready: boolean;
} {
  const [role, setRole] = useState({ canAdmin: false, isOwner: false, ready: false });
  useEffect(() => {
    let alive = true;
    client.me().then(
      (m) =>
        alive && setRole({ canAdmin: m.role !== "user", isOwner: m.role === "owner", ready: true }),
      () => alive && setRole({ canAdmin: false, isOwner: false, ready: true }),
    );
    return () => {
      alive = false;
    };
  }, [client]);
  return role;
}
