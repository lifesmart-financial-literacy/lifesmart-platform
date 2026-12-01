import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { Route } from "@/lib/router";
import { href, navigate } from "@/lib/router";

const OPTIONS: { value: Route["range"]; label: string }[] = [
  { value: 7, label: "7 days" },
  { value: 28, label: "28 days" },
  { value: 90, label: "90 days" },
];

export function RangeToggle({ route }: { route: Route }) {
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      size="sm"
      value={String(route.range)}
      onValueChange={(v) => {
        if (!v) return;
        const range = Number(v) as Route["range"];
        navigate(href({ range }, route));
      }}
      aria-label="Date range"
    >
      {OPTIONS.map((o) => (
        <ToggleGroupItem key={o.value} value={String(o.value)} aria-label={o.label}>
          {o.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
