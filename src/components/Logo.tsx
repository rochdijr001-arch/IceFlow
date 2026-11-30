import { Snowflake } from "lucide-react";
export function Logo({ className = "" }: { className?: string }) {
  return (
    <div className={`flex items-center gap-2 ${className}`}>
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-gradient-ice text-primary-foreground shadow-ice">
        <Snowflake className="size-5" />
      </span>
      <span className="font-display text-xl font-bold tracking-tight">
        Ice<span className="text-primary">Flow</span>
      </span>
    </div>
  );
}
