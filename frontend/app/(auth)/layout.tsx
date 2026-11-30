import Image from "next/image";
import Link from "next/link";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-muted/30 flex min-h-screen flex-col items-center justify-center gap-6 p-6">
      <Link href="/" aria-label="Boardy home" className="relative h-12 w-40">
        <Image src="/logo.png" alt="Boardy" fill priority className="object-contain" />
      </Link>
      <div className="bg-background w-full max-w-sm rounded-xl border p-6 shadow-sm">{children}</div>
    </div>
  );
}
