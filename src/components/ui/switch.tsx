"use client";
import * as S from "@radix-ui/react-switch";

export function Switch(p: React.ComponentProps<typeof S.Root>) {
  return (
    <S.Root className="relative h-6 w-11 shrink-0 cursor-pointer rounded-full bg-slate-300 transition-colors data-[state=checked]:bg-indigo-700 disabled:opacity-50" {...p}>
      <S.Thumb className="block h-5 w-5 translate-x-0.5 rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-[22px]" />
    </S.Root>
  );
}
