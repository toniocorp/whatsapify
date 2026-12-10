import { Gradient } from '@/components/ui/gradient';

export function RewindGradient({ colors, seed = 0 }: { colors: string[]; seed?: number }) {
  return (
    <Gradient
      className="absolute inset-0 z-0 size-full"
      colors={colors}
      fallback={`linear-gradient(135deg, ${colors.join(', ')})`}
      seed={seed}
      intensity={1.35}
      contrast={0.9}
      warp={1.2}
    />
  );
}
