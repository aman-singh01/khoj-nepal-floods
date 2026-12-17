"use client";

import { Analytics } from "@vercel/analytics/next";
import { analyticsUrl } from "@/lib/analytics-url";

/** Vercel Web Analytics (no cookies), with every URL cleaned before it is sent. */
export function VisitCounter() {
  return (
    <Analytics
      beforeSend={(event) => {
        const url = analyticsUrl(event.url);
        return url ? { ...event, url } : null;
      }}
    />
  );
}
