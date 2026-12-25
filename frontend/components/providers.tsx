"use client";

import { QueryClientProvider } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { deleteUserPlugin } from "@/lib/auth/delete-user-plugin";
import { authClient } from "@/lib/auth-client";
import { lastLoginMethodPlugin } from "@/lib/auth/last-login-method-plugin";
import { multiSessionPlugin } from "@/lib/auth/multi-session-plugin";
import { getQueryClient } from "@/lib/query-client";
import type { AuthProviderProps } from "@better-auth-ui/react";
import { AuthProvider } from "./auth/auth-provider";
import { Toaster } from "./ui/sonner";

export function Providers({
  children,
  socialProviders = [],
}: {
  children: ReactNode;
  socialProviders?: AuthProviderProps["socialProviders"];
}) {
  const router = useRouter();
  const queryClient = getQueryClient();

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider
        authClient={authClient}
        redirectTo="/dashboard"
        emailAndPassword={{
          enabled: true,
          requireEmailVerification: true,
        }}
        socialProviders={socialProviders}
        navigate={({ to, replace }) =>
          replace ? router.replace(to) : router.push(to)
        }
        plugins={[
          deleteUserPlugin(),
          lastLoginMethodPlugin(),
          multiSessionPlugin(),
        ]}
        Link={Link}
      >
        {children}

        <Toaster />
      </AuthProvider>
    </QueryClientProvider>
  );
}
