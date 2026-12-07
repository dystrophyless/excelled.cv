import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Toaster } from "@/components/ui";
import { clearPrivateQueriesOnAccountChange, dropPrivateDataNow } from "@/features/auth/private-data";
import { listenSessionChange } from "@/features/auth/session-channel";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false },
  },
});

// Whatever the way in (sign-in, verify, reset, a refetch of the account), another account never sees this one's cache
clearPrivateQueriesOnAccountChange(queryClient);
// …and so does a sign-out or account change made in another tab: clear at once, then ask `me` again
listenSessionChange((kind) => dropPrivateDataNow(queryClient, kind));

export function Providers({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      {children}
      <Toaster />
    </QueryClientProvider>
  );
}
