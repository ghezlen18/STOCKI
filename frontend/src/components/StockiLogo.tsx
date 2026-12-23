import React from "react";
import { cn } from "@/lib/utils";

/**
 * STOCKI ERP Square Icon Mark — matches Concept C's signature Solar Yellow "و"
 * enclosing a 3-face isometric shipping box, framed by subtle OCR scanner corner brackets
 * on Royal Cobalt (#1B56C6).
 */
export function StockiIcon({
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
      aria-label="STOCKI ERP Logo"
    >
      <rect width="128" height="128" rx="28" fill="#1B56C6" />
      <path
        d="M18 34V22a4 4 0 0 1 4-4h12M110 34V22a4 4 0 0 0-4-4H94M18 94v12a4 4 0 0 0 4 4h12M110 94v12a4 4 0 0 1-4 4H94"
        stroke="#FFCA18"
        strokeWidth="5"
        strokeLinecap="round"
        opacity="0.72"
      />
      <circle cx="64" cy="56" r="30" stroke="#FFCA18" strokeWidth="13.5" />
      <path
        d="M88 70C84 88 70 99 50 102"
        stroke="#FFCA18"
        strokeWidth="13.5"
        strokeLinecap="round"
      />
      <polygon points="64,38 79,46.5 64,55 49,46.5" fill="#FFCA18" />
      <polygon points="49,48.5 62.5,56.5 62.5,73 49,65" fill="#FFCA18" />
      <polygon points="79,48.5 65.5,56.5 65.5,73 79,65" fill="#FFFFFF" />
    </svg>
  );
}

/**
 * Concept C Full Horizontal Bilingual Banner — "ستوكي" Box-in-و + "STOCKI" OCR Barcode "I"
 */
export function StockiHeroLogo({
  className,
}: {
  className?: string;
}) {
  return (
    <img
      src="/stocki-hybrid.svg"
      alt="STOCKI / ستوكي Smart ERP — B+C Hybrid Vector Logo"
      className={cn("select-none", className)}
    />
  );
}
