"use client";

import { useAuth } from "@clerk/nextjs";
import { ConvexReactClient, useConvexAuth, useMutation } from "convex/react";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import { useEffect, useState } from "react";
import { api } from "@/convex/_generated/api";

const url = process.env.NEXT_PUBLIC_CONVEX_URL;
if (!url) throw new Error("NEXT_PUBLIC_CONVEX_URL is not set (run `npx convex dev`).");
const convex = new ConvexReactClient(url);

export function ConvexClientProvider({ children }: { children: React.ReactNode }) {
  return (
    <ConvexProviderWithClerk client={convex} useAuth={useAuth}>
      <SyncUser />
      {children}
    </ConvexProviderWithClerk>
  );
}

/** Upserts the Convex user row from the Clerk JWT once per sign-in. */
function SyncUser() {
  const { isAuthenticated } = useConvexAuth();
  const store = useMutation(api.users.store);
  const [synced, setSynced] = useState(false);
  useEffect(() => {
    if (!isAuthenticated) {
      setSynced(false);
      return;
    }
    if (synced) return;
    store({})
      .then(() => setSynced(true))
      .catch((err) => console.error("Failed to sync user", err));
  }, [isAuthenticated, synced, store]);
  return null;
}
