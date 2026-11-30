import { RenameBoardProvider } from "@/providers/rename-board-provider";

/** Signed-in area. Access is enforced by proxy.ts; nothing here reads cookies. */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <RenameBoardProvider>{children}</RenameBoardProvider>;
}
