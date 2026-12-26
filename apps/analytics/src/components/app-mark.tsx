import { cn } from "@/lib/utils";

/** Monochrome app tile: black ink in light, inverted in dark, echoing the accounts launcher. */
export function AppMark({
  name,
  size = "md",
  className,
}: {
  name: string;
  size?: "sm" | "md";
  className?: string;
}) {
  const letter = name.trim().charAt(0).toUpperCase() || "?";
  return (
    <span aria-hidden className={cn("app-mark", size === "sm" && "app-mark-sm", className)}>
      {letter}
    </span>
  );
}
