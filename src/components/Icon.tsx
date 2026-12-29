import { ICONS, type IconName } from "./icon-paths";

export type { IconName };

/** A line icon. Always decoration: the words beside it, or the button's aria-label, say what it means. */
export function Icon({ name, className = "size-5" }: { name: IconName; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"
      className={`inline-block shrink-0 align-[-0.2em] ${className}`} dangerouslySetInnerHTML={{ __html: ICONS[name] }} />
  );
}
