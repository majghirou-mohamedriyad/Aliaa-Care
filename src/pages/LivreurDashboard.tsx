import { useMemo, useState } from "react";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { CheckCircle2, ChevronDown, Clock3, FileText, Loader2, MapPin, Phone, Search, Truck, XCircle } from "lucide-react";
import { useOrders, useUpdateOrderStatus } from "@/hooks/useOrders";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { MetaManager } from "@/seo/components/MetaManager";

const LivreurDashboard = () => {
  const { data: orders = [], isLoading, isError } = useOrders();
  const updateStatus = useUpdateOrderStatus();
  const { toast } = useToast();
  const [search, setSearch] = useState("");

  const activeOrders = useMemo(() => {
    const query = search.trim().toLowerCase();
    return orders.filter((order) => {
      if (!["confirmed", "preparing", "shipped"].includes(order.status)) return false;
      if (order.status === "preparing" && !order.stock_prepared_at) return false;
      if (!query) return true;
      return [
        order.order_number,
        order.customer_name,
        order.customer_phone,
        order.customer_address,
        order.customer_city,
        order.customer_region,
      ].some((value) => value?.toLowerCase().includes(query));
    });
  }, [orders, search]);

  const handleStatus = async (orderId: string, status: "delivered" | "cancelled", history: any[] = []) => {
    try {
      await updateStatus.mutateAsync({ id: orderId, status, currentHistory: history });
      toast({
        title: status === "delivered" ? "Livraison confirmée" : "Commande annulée",
        description: status === "delivered"
          ? "La commande a été marquée comme livrée."
          : "La livraison a été annulée.",
      });
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Erreur",
        description: error?.message || "Impossible de mettre à jour la commande.",
      });
    }
  };

  return (
    <>
      <MetaManager title="Espace livreur" />
      <div className="min-w-0 space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <p className="text-sm font-medium text-primary">Livraisons du jour</p>
            <h1 className="mt-1 font-serif text-2xl sm:text-3xl">Mes commandes</h1>
          </div>
          <Badge variant="secondary" className="w-fit px-3 py-1.5">
            {activeOrders.length} à livrer
          </Badge>
        </div>

        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Rechercher une commande ou un client..."
            className="h-12 pl-10"
          />
        </div>

        {isLoading ? (
          <div className="flex min-h-48 items-center justify-center sm:h-64">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
          </div>
        ) : isError ? (
          <Card><CardContent className="p-8 text-center text-destructive">Impossible de charger les commandes.</CardContent></Card>
        ) : activeOrders.length === 0 ? (
          <Card><CardContent className="p-10 text-center">
            <CheckCircle2 className="mx-auto mb-3 h-10 w-10 text-primary" />
            <p className="font-medium">Aucune livraison en attente</p>
            <p className="mt-1 text-sm text-muted-foreground">Les nouvelles commandes confirmées apparaîtront ici.</p>
          </CardContent></Card>
        ) : (
          <div className="space-y-3">
            {activeOrders.map((order) => (
              <Card key={order.id} className="overflow-hidden">
                <CardContent className="p-0">
                  <div className="flex min-w-0 items-center justify-between gap-3 border-b border-border px-3 py-3 sm:px-4">
                    <div className="min-w-0">
                      <p className="text-xs text-muted-foreground">Commande</p>
                      <p className="truncate font-mono font-semibold text-primary">#{order.order_number}</p>
                    </div>
                    <Badge className="shrink-0" variant={order.status === "shipped" ? "default" : "secondary"}>
                      {order.status === "shipped" ? "Expédiée" : order.status === "preparing" ? "Prête à livrer" : "Confirmée"}
                    </Badge>
                  </div>
                  <div className="space-y-3 p-3 sm:p-4">
                    <div className="min-w-0">
                      <p className="break-words font-semibold">{order.customer_name}</p>
                      <p className="mt-1 flex min-w-0 items-start gap-2 text-sm text-muted-foreground">
                        <MapPin className="h-4 w-4 shrink-0" />
                        <span className="min-w-0 break-words">
                          {order.customer_address}, {order.customer_city}{order.customer_region ? `, ${order.customer_region}` : ""}
                        </span>
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
                      <a
                        href={`tel:${order.customer_phone}`}
                        className="inline-flex h-10 shrink-0 items-center gap-2 rounded-md border px-3 font-medium hover:bg-muted"
                      >
                        <Phone className="h-4 w-4 shrink-0" />
                        <span>Appeler · {order.customer_phone}</span>
                      </a>
                      <span className="inline-flex min-w-0 items-center gap-2 text-muted-foreground">
                        <Clock3 className="h-4 w-4" />
                        <span className="truncate">
                          {format(new Date(order.created_at), "dd MMM yyyy, HH:mm", { locale: fr })}
                        </span>
                      </span>
                      <span className="ml-auto shrink-0 font-semibold">{order.total.toLocaleString("fr-MA")} DH</span>
                    </div>
                  </div>
                  <details className="group border-t border-border">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-3 py-3 text-sm font-medium text-primary sm:px-4 [&::-webkit-details-marker]:hidden">
                      <span>
                        Détails de la commande ({order.items?.length ?? 0} article{order.items?.length === 1 ? "" : "s"})
                      </span>
                      <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
                    </summary>
                    <div className="space-y-3 px-3 pb-4 sm:px-4">
                      {order.items?.length ? (
                        <ul className="divide-y divide-border rounded-md border border-border">
                          {order.items.map((item, index) => (
                            <li
                              key={item.id ?? `${item.product_id ?? item.product_name}-${index}`}
                              className="flex flex-col gap-1 p-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4"
                            >
                              <div className="min-w-0">
                                <p className="break-words text-sm font-medium">
                                  {item.quantity} × {item.product_name}
                                </p>
                                {item.selected_weight && (
                                  <p className="text-xs text-muted-foreground">
                                    Poids : {item.selected_weight}
                                    {/^\d+(\.\d+)?$/.test(String(item.selected_weight).trim()) ? " g" : ""}
                                  </p>
                                )}
                                {item.selected_flavors && item.selected_flavors.length > 0 && (
                                  <p className="break-words text-xs text-muted-foreground">
                                    Options : {item.selected_flavors.join(", ")}
                                  </p>
                                )}
                              </div>
                              <p className="shrink-0 text-sm font-medium sm:text-right">
                                {(item.unit_price * item.quantity).toLocaleString("fr-MA")} DH
                              </p>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-sm text-muted-foreground">Aucun détail d’article disponible.</p>
                      )}
                      {order.notes && (
                        <div className="flex items-start gap-2 rounded-md bg-muted/50 p-3 text-sm">
                          <FileText className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                          <p className="min-w-0 break-words">
                            <span className="font-medium">Note de livraison : </span>
                            {order.notes}
                          </p>
                        </div>
                      )}
                    </div>
                  </details>
                  <div className="grid grid-cols-2 gap-2 border-t border-border p-3">
                    <Button
                      variant="outline"
                      className="h-11 min-w-0 gap-1 border-destructive/30 px-2 text-xs text-destructive sm:gap-2 sm:px-4 sm:text-sm"
                      disabled={updateStatus.isPending}
                      onClick={() => handleStatus(order.id, "cancelled", order.status_history)}
                    >
                      <XCircle className="h-4 w-4 shrink-0" /> Annuler
                    </Button>
                    <Button
                      className="h-11 min-w-0 gap-1 px-2 text-xs sm:gap-2 sm:px-4 sm:text-sm"
                      disabled={updateStatus.isPending || order.status === "confirmed"}
                      onClick={() => handleStatus(order.id, "delivered", order.status_history)}
                    >
                      {updateStatus.isPending
                        ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                        : <Truck className="h-4 w-4 shrink-0" />}
                      {order.status === "confirmed" ? "En préparation" : "Livrée"}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    </>
  );
};

export default LivreurDashboard;
