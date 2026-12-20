import { LogOut, PackageCheck } from "lucide-react";
import { Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";

export function LivreurLayout() {
  const { signOut, profile } = useAuth();
  const navigate = useNavigate();

  const handleSignOut = async () => {
    await signOut();
    navigate("/auth/login", { replace: true });
  };

  return (
    <div className="min-h-[100dvh] bg-[#f5f7f2]">
      <header className="sticky top-0 z-20 border-b border-border bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-2 px-3 sm:px-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary text-primary-foreground">
              <PackageCheck className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold leading-tight">Espace livreur</p>
              <p className="truncate text-xs text-muted-foreground">
                {profile?.first_name || "Livreur"} {profile?.last_name || ""}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            aria-label="Déconnexion"
            title="Déconnexion"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center gap-2 rounded-md text-sm font-medium text-destructive hover:bg-destructive/10 sm:w-auto sm:px-3"
          >
            <LogOut className="h-4 w-4" />
            <span className="hidden sm:inline">Déconnexion</span>
          </button>
        </div>
      </header>
      <main className="mx-auto w-full min-w-0 max-w-5xl px-3 py-4 sm:p-6">
        <Outlet />
      </main>
    </div>
  );
}
