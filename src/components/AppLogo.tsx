import Image from "next/image";

export function AppLogo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5 align-middle">
      <Image src="/icon.svg?v=2" width={compact ? 36 : 40} height={compact ? 36 : 40} alt="" unoptimized />
      <span className={`whitespace-nowrap font-sans font-extrabold ${compact ? "text-xl" : "text-xl sm:text-2xl"}`}>
        可乐AI比价
      </span>
    </span>
  );
}
