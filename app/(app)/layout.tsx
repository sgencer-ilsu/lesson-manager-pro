import Sidebar from "@/components/Sidebar";
import MobileNav from "@/components/MobileNav";
import MobileTopBar from "@/components/MobileTopBar";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen">
      <Sidebar />
      <div className="flex-1 min-w-0">
        <MobileTopBar />
        <main className="px-4 py-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:px-9 md:py-7 md:pb-7">{children}</main>
      </div>
      <MobileNav />
    </div>
  );
}
