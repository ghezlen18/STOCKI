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
      {/* Deep Atlas Navy squircle */}
      <rect width="128" height="128" rx="28" fill="#0F2942" />
      {/* Subtle OCR Scan-Frame corner brackets */}
      <path
        d="M22 40V26a4 4 0 0 1 4-4h14M106 40V26a4 4 0 0 0-4-4H88M22 88v14a4 4 0 0 0 4 4h14M106 88v14a4 4 0 0 1-4 4H88"
        stroke="#FFFFFF"
        strokeWidth="4.5"
        strokeLinecap="round"
        opacity="0.28"
      />
      {/* 3-Pillar Geometric M Monogram */}
      <path
        d="M34 90V53l18-16 12 11V90H52V60l-6 5.5V90H34z"
        fill="#FFFFFF"
      />
      <rect x="76" y="64" width="12" height="26" rx="2" fill="#FFFFFF" />
      {/* Signature Mrigla Emerald Verified Checkmark */}
      <path
        d="M52 67l12 12 34-38"
        stroke="#10B981"
        strokeWidth="11"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
