/** IceFlow mark (public/logo-mark.png, cropped from public/logo.png) on a white tile so it
 * stays readable on light pages and on the dark sidebar. The text must stay the last <span>:
 * the collapsed sidebar hides it with `[&>span:last-child]:hidden`. */
export function Logo({ className = "" }: { className?: string }) {
  return (
    <div className={`flex items-center gap-2 ${className}`}>
      <img
        src="/logo-mark.png"
        alt=""
        width={36}
        height={36}
        className="size-9 shrink-0 rounded-xl bg-white object-contain p-1 shadow-ice"
      />
      <span className="font-display text-xl font-bold tracking-tight">
        Ice<span className="text-primary">Flow</span>
      </span>
    </div>
  );
}
