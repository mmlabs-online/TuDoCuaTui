import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { probeServer } from "./data/serverProbe";
import { ServerUnavailable } from "./features/layout/ServerUnavailable";
import { UpdateNotice } from "./features/layout/UpdateNotice";
import { watchForUpdate } from "./lib/appUpdate";
import { takeTokenHash } from "./lib/boot";
import { clearLegacyAuthKeys } from "./lib/legacySession";
import { startup, type View } from "./lib/startup";
import { applySavedTheme } from "./lib/theme";
import "./index.css";

applySavedTheme();
if (import.meta.env.PROD) clearLegacyAuthKeys();

// Before any request: the verify-email / reset-password token must leave the address bar first (D36).
const link = takeTokenHash();

const root = ReactDOM.createRoot(document.getElementById("root")!);

async function show(v: View) {
  if (v.kind === "unavailable") {
    root.render(<ServerUnavailable dev={v.dev} onRetry={v.retry} />);
    return;
  }
  if (v.kind === "devApp") {
    // `pnpm dev` only: the dev proxy adds the token server-side, so there is no sign-in and no getToken.
    root.render(
      <React.StrictMode>
        <App />
      </React.StrictMode>,
    );
    return;
  }
  // Lazy: the auth code loads only here. A failed load never falls back to anything.
  const { default: AuthRoot } = await import("./features/auth/AuthRoot");
  root.render(
    <React.StrictMode>
      <AuthRoot
        verifyHash={link?.page === "verify" ? link.hash : null}
        resetHash={link?.page === "reset" ? link.hash : null}
        renderApp={(p) => <App {...p} />}
      />
    </React.StrictMode>,
  );
}

void startup({ probe: () => probeServer(), dev: import.meta.env.DEV, show });

// Not on a token link: that page came from the network, and a reload would lose the one-time token.
if (import.meta.env.PROD && !link) {
  const updates = ReactDOM.createRoot(document.getElementById("update")!);
  watchForUpdate({
    onReady: (apply) =>
      updates.render(<UpdateNotice onReload={apply} onLater={() => updates.render(null)} />),
  });
}
