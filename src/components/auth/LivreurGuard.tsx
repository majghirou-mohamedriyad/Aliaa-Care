import { ReactNode, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/context/AuthContext";

export const LivreurGuard = ({ children }: { children: ReactNode }) => {
  const { isLivreur, isLoading } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (!isLoading && !isLivreur) {
      navigate("/auth/login", { replace: true });
    }
  }, [isLivreur, isLoading, navigate]);

  if (isLoading) return (
    <div className="h-screen w-screen flex items-center justify-center bg-background">
      <Loader2 className="h-8 w-8 animate-spin text-primary" />
    </div>
  );

  if (!isLivreur) return null;
  return <>{children}</>;
};
