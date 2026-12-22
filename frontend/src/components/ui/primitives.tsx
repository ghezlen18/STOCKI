import React from "react";
import { cn } from "@/lib/utils";

export function Card({
  className,
  style,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      style={{ borderColor: "var(--brand-card-border)", ...style }}
      className={cn(
        "rounded-2xl border bg-white text-slate-900 shadow-[0_1px_3px_rgba(15,41,66,0.05)] transition-colors",
        className
      )}
      {...props}
    />
  );
}

export function CardHeader({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("flex flex-col space-y-1 p-5 pb-3", className)} {...props} />
  );
}

export function CardTitle({
  className,
  ...props
}: React.HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h3
      className={cn("text-base font-semibold leading-none tracking-tight text-slate-900", className)}
      {...props}
    />
  );
}

export function CardDescription({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>) {
  return (
    <p className={cn("text-sm text-slate-500", className)} {...props} />
  );
}

export function CardContent({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("p-5 pt-2", className)} {...props} />;
}

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "default" | "secondary" | "outline" | "destructive" | "success" | "ghost";
  size?: "sm" | "md" | "lg";
}

export function Button({
  className,
  variant = "default",
  size = "md",
  ...props
}: ButtonProps) {
  const variants: Record<string, string> = {
    default: "mrigla-btn-primary shadow-sm",
    secondary: "bg-[var(--brand-sky-soft)] text-slate-900 hover:brightness-95 border border-[var(--brand-sky)]/50",
    outline: "border border-[var(--brand-card-border)] bg-white text-slate-800 hover:bg-[var(--brand-sky-soft)]/60",
    destructive: "bg-rose-600 text-white hover:bg-rose-700 shadow-sm",
    success: "bg-[var(--brand-mint-strong)] text-white hover:brightness-95 shadow-sm",
    ghost: "text-slate-700 hover:bg-[var(--brand-sky-soft)]/70",
  };
  const sizes: Record<string, string> = {
    sm: "h-8 px-3 text-xs rounded-lg",
    md: "h-10 px-4 text-sm rounded-xl",
    lg: "h-12 px-5 text-base rounded-xl",
  };
  return (
    <button
      className={cn(
        "inline-flex items-center justify-center gap-2 font-semibold transition-all focus:outline-none focus:ring-2 focus:ring-[var(--brand-sky-strong)] focus:ring-offset-1 disabled:opacity-50 disabled:pointer-events-none",
        variants[variant],
        sizes[size],
        className
      )}
      {...props}
    />
  );
}

export function Badge({
  className,
  variant = "neutral",
  style,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & {
  variant?: "neutral" | "success" | "warning" | "danger" | "info";
}) {
  const customStyle: React.CSSProperties =
    variant === "success"
      ? {
          backgroundColor: "var(--brand-mint-soft)",
          borderColor: "var(--brand-mint)",
          color: "var(--brand-mint-strong)",
        }
      : variant === "warning"
      ? {
          backgroundColor: "var(--brand-warm)",
          borderColor: "var(--brand-warm-border)",
          color: "var(--brand-warm-text)",
        }
      : variant === "info"
      ? {
          backgroundColor: "var(--brand-sky-soft)",
          borderColor: "var(--brand-sky)",
          color: "var(--brand-primary)",
        }
      : {};

  const styles: Record<string, string> = {
    neutral: "bg-slate-100 text-slate-700 border-slate-200",
    success: "",
    warning: "",
    danger: "bg-rose-50 text-rose-700 border-rose-200",
    info: "",
  };
  return (
    <span
      style={{ ...customStyle, ...style }}
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold",
        styles[variant],
        className
      )}
      {...props}
    />
  );
}

export function Input({
  className,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        "flex h-9 w-full rounded-xl border border-[var(--brand-card-border)] bg-white px-3 py-1 text-sm text-slate-900 shadow-sm transition-colors placeholder:text-slate-400 focus:border-[var(--brand-sky-strong)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-sky)]/40 disabled:bg-slate-50",
        className
      )}
      {...props}
    />
  );
}
