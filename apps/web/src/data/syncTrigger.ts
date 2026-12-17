// Writes ask for a sync without importing the engine (and Supabase) into every screen
type Listener = () => void;
let listener: Listener | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

export function onSyncRequested(next: Listener | null): void {
  listener = next;
}

// Several quick edits are sent together
export function requestSync(delayMs = 500): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    listener?.();
  }, delayMs);
}
