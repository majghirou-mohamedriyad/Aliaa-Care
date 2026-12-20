import { useMemo, useState } from "react";
import { format } from "date-fns";
import { AlertTriangle, CalendarDays, CheckCircle2, Loader2, PackageCheck, Plus, ShoppingBasket } from "lucide-react";
import { Link } from "react-router-dom";
import { useInventory, useMarkOrderPrepared, usePreparation, PreparationLine } from "@/hooks/useInventory";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";

const formatQuantity = (quantity: number) =>
  new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 3 }).format(quantity);

type PreparationOrder = {
  order_id: string;
  order_number: string;
  customer_name: string;
  customer_phone: string;
  stock_prepared_at: string | null;
  items: PreparationLine[];
};

const AdminPreparation = () => {
  const [date, setDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const { data: lines = [], isLoading, isError } = usePreparation(date);
  const { data: inventory = [] } = useInventory();
  const markPrepared = useMarkOrderPrepared();
  const { toast } = useToast();

  const orders = useMemo<PreparationOrder[]>(() => {
    const grouped = new Map<string, PreparationOrder>();
    for (const line of lines) {
      const current = grouped.get(line.order_id) ?? {
        order_id: line.order_id,
        order_number: line.order_number,
        customer_name: line.customer_name,
        customer_phone: line.customer_phone,
        stock_prepared_at: line.stock_prepared_at,
        items: [],
      };
      current.items.push(line);
      grouped.set(line.order_id, current);
    }
    return [...grouped.values()];
  }, [lines]);

  const productTotals = useMemo(() => {
    const totals = new Map<string, {
      product_id: string;
      product_name: string;
      required: number;
      reserved: number;
      toPrepare: number;
      unit: string;
    }>();
    for (const line of lines) {
      const current = totals.get(line.product_id) ?? {
        product_id: line.product_id,
        product_name: line.product_name,
        required: 0,
        reserved: 0,
        toPrepare: 0,
        unit: line.unit,
      };
      current.required += line.required_quantity;
      current.reserved += line.reserved_quantity;
      current.toPrepare += line.to_prepare;
      totals.set(line.product_id, current);
    }
    return [...totals.values()].sort((a, b) => a.product_name.localeCompare(b.product_name));
  }, [lines]);

  const prepareOrder = async (order: PreparationOrder) => {
    try {
      await markPrepared.mutateAsync(order.order_id);
      toast({ title: "Préparation validée", description: `Le stock de la commande #${order.order_number} a été consommé.` });
    } catch (error) {
      toast({
        title: "Préparation impossible",
        description: error instanceof Error ? error.message : "Impossible de valider la préparation.",
        variant: "destructive",
      });
    }
  };

  const totalShortage = productTotals.reduce((sum, item) => sum + item.toPrepare, 0);
  const lowProducts = inventory.filter((item) => item.initialized && (item.physical_low || item.available_low));

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-medium text-primary">Commandes confirmées pour préparation</p>
          <h1 className="mt-1 font-serif text-3xl">Liste de préparation</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Le stock réservé est affiché séparément du complément à produire ou ajouter.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline"><Link to="/admin/inventory">Gérer le stock</Link></Button>
          <div className="flex items-center gap-2 rounded-md border bg-background px-3">
            <CalendarDays className="h-4 w-4 text-muted-foreground" />
            <Input type="date" value={date} onChange={(event) => setDate(event.target.value)} className="w-[150px] border-0 px-0 shadow-none" />
          </div>
        </div>
      </div>

      {lowProducts.length > 0 && (
        <Card className="border-amber-300 bg-amber-50/60">
          <CardContent className="flex items-start gap-3 p-4">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
            <div className="text-sm">
              <p className="font-medium text-amber-900">Alerte seuil bas : {lowProducts.length} produit(s)</p>
              <p className="mt-1 text-amber-800">{lowProducts.map((item) => item.product_name).join(", ")}</p>
            </div>
          </CardContent>
        </Card>
      )}

      {productTotals.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-semibold">Totaux à préparer · {date ? format(new Date(`${date}T12:00:00`), "dd/MM/yyyy") : "Date à choisir"}</h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {productTotals.map((item) => (
              <Card key={item.product_id}>
                <CardContent className="space-y-3 p-4">
                  <h3 className="font-medium">{item.product_name}</h3>
                  <div className="grid grid-cols-3 gap-2 text-sm">
                    <div><p className="text-xs text-muted-foreground">Besoin</p><p className="font-semibold">{formatQuantity(item.required)} {item.unit}</p></div>
                    <div><p className="text-xs text-muted-foreground">En stock</p><p className="font-semibold text-primary">{formatQuantity(item.reserved)} {item.unit}</p></div>
                    <div><p className="text-xs text-muted-foreground">À ajouter</p><p className={item.toPrepare > 0 ? "font-semibold text-amber-700" : "font-semibold"}>{formatQuantity(item.toPrepare)} {item.unit}</p></div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
          {totalShortage > 0 && (
            <p className="flex items-center gap-2 text-sm text-amber-700">
              <Plus className="h-4 w-4" /> Ajoutez les quantités manquantes dans la gestion du stock avant de valider les préparations.
            </p>
          )}
        </section>
      )}

      {isLoading ? (
        <div className="flex justify-center py-16"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>
      ) : isError ? (
        <Card><CardContent className="p-8 text-center text-destructive">Impossible de charger la liste de préparation.</CardContent></Card>
      ) : orders.length === 0 ? (
        <Card><CardContent className="p-10 text-center">
          <ShoppingBasket className="mx-auto mb-3 h-10 w-10 text-muted-foreground" />
          <p className="font-medium">Aucune commande en préparation pour cette date</p>
          <p className="mt-1 text-sm text-muted-foreground">Passez une commande confirmée au statut « En préparation » pour la faire apparaître ici.</p>
        </CardContent></Card>
      ) : (
        <section className="space-y-3">
          <h2 className="font-semibold">Détail par commande · {orders.length} commande(s)</h2>
          {orders.map((order) => {
            const shortage = order.items.some((item) => item.to_prepare > 0);
            const prepared = Boolean(order.stock_prepared_at);
            return (
              <Card key={order.order_id}>
                <CardContent className="space-y-4 p-4 sm:p-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="font-mono font-semibold text-primary">Commande #{order.order_number}</p>
                      <p className="mt-1 text-sm">{order.customer_name} · {order.customer_phone}</p>
                    </div>
                    {prepared ? (
                      <span className="inline-flex items-center gap-2 text-sm font-medium text-green-700">
                        <CheckCircle2 className="h-4 w-4" /> Stock préparé
                      </span>
                    ) : (
                      <Button onClick={() => prepareOrder(order)} disabled={shortage || markPrepared.isPending} className="w-full sm:w-auto">
                        {markPrepared.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <PackageCheck className="mr-2 h-4 w-4" />}
                        Valider la préparation
                      </Button>
                    )}
                  </div>
                  <div className="divide-y rounded-md border">
                    {order.items.map((item) => (
                      <div key={item.product_id} className="grid gap-2 p-3 text-sm sm:grid-cols-[1fr_auto_auto_auto] sm:items-center">
                        <span className="font-medium">{item.product_name}</span>
                        <span>Besoin : {formatQuantity(item.required_quantity)} {item.unit}</span>
                        <span className="text-primary">Stock : {formatQuantity(item.reserved_quantity)} {item.unit}</span>
                        <span className={item.to_prepare > 0 ? "font-medium text-amber-700" : "text-muted-foreground"}>
                          À ajouter : {formatQuantity(item.to_prepare)} {item.unit}
                        </span>
                      </div>
                    ))}
                  </div>
                  {shortage && !prepared && (
                    <p className="text-sm text-amber-700">La préparation est bloquée jusqu’à l’ajout des quantités manquantes.</p>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </section>
      )}
    </div>
  );
};

export default AdminPreparation;
