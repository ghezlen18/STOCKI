"use client";

import React from "react";
import { cn } from "@/lib/utils";

export function MriglaLogo({
  size = 40,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("shrink-0 rounded-xl shadow-sm", className)}
      aria-label="MRIGLA ERP Logo"
    >
      {/* Squircle background anchored to active theme deep slate */}
      <rect width="128" height="128" rx="28" fill="var(--brand-sidebar-deep)" />
      {/* Subtle OCR scan corner brackets in theme sky tone */}
      <path
        d="M22 40V26a4 4 0 0 1 4-4h14M106 40V26a4 4 0 0 0-4-4H88M22 88v14a4 4 0 0 0 4 4h14M106 88v14a4 4 0 0 1-4 4H88"
        stroke="var(--brand-sky)"
        strokeWidth="5"
        strokeLinecap="round"
        opacity="0.7"
      />
      {/* 3-Pillar geometric M monogram */}
      <path
        d="M35 88V52l17-15 12 11V88H53V58l-7 6v24H35z"
        fill="#FFFFFF"
      />
      <rect x="76" y="64" width="12" height="24" rx="2" fill="#FFFFFF" />
      {/* Verified Checkmark stroke in theme mint/aqua accent */}
      <path
        d="M54 66l11 11 32-35"
        stroke="var(--brand-mint)"
        strokeWidth="10"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Warm theme accent dot (Peach / California Sun) */}
      <circle cx="98" cy="70" r="6" fill="var(--brand-warm)" />
    </svg>
  );
}
