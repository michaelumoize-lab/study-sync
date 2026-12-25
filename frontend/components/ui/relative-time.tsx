"use client";

import { formatDistanceToNow } from "date-fns";
import { useIsHydrated } from "@/components/auth/use-is-hydrated";

interface RelativeTimeProps {
  date: Date | string | number;
  fallback?: string;
  className?: string;
}

/**
 * Renders a human-readable relative timestamp ("5 minutes ago") only after
 * client hydration so SSR HTML never mismatches client time (React #418).
 */
export function RelativeTime({
  date,
  fallback = "recently",
  className,
}: RelativeTimeProps) {
  const isHydrated = useIsHydrated();
  const parsed = date instanceof Date ? date : new Date(date);
  const iso = Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString();

  return (
    <time dateTime={iso} className={className} suppressHydrationWarning>
      {isHydrated && iso
        ? formatDistanceToNow(parsed, { addSuffix: true })
        : fallback}
    </time>
  );
}
