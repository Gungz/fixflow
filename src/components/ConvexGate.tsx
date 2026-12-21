"use client";

import { ConvexProvider, ConvexReactClient } from "convex/react";
import { useMemo, useSyncExternalStore, type ReactNode } from "react";

const subscribe = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

let cachedClient: { url: string; client: ConvexReactClient } | null = null;

function getConvexClient(url: string): ConvexReactClient {
  if (!cachedClient || cachedClient.url !== url) {
    cachedClient = { url, client: new ConvexReactClient(url) };
  }
  return cachedClient.client;
}

export function ConvexGate({ children }: { children: ReactNode }) {
  const url = process.env.NEXT_PUBLIC_CONVEX_URL;
  const mounted = useSyncExternalStore(
    subscribe,
    getClientSnapshot,
    getServerSnapshot,
  );
  // Construct the client only after hydration: ConvexReactClient uses
  // Math.random(), which Next.js rejects during static prerendering.
  const client = useMemo(
    () => (mounted && url ? getConvexClient(url) : null),
    [mounted, url],
  );

  if (!url) {
    return (
      <div className="ff-setup" role="status">
        <strong>Backend not configured yet.</strong>
        <p>
          Add <code translate="no">NEXT_PUBLIC_CONVEX_URL</code> to{" "}
          <code translate="no">.env.local</code> and run{" "}
          <code translate="no">npx convex dev</code> to create or link a Convex
          deployment.
        </p>
      </div>
    );
  }

  if (!client) {
    return (
      <p className="ff-status" role="status" aria-live="polite">
        Connecting to FixFlow…
      </p>
    );
  }

  return <ConvexProvider client={client}>{children}</ConvexProvider>;
}
