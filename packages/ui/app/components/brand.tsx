import { AudioLines } from 'lucide-react';

export function Brand() {
  return (
    <div className="flex items-center gap-3">
      <span className="grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground">
        <AudioLines aria-hidden="true" className="size-4" />
      </span>
      <span className="text-sm font-semibold tracking-tight">Whatsapify</span>
    </div>
  );
}
