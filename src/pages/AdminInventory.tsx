import { FormEvent, useEffect, useState } from "react";
import { AlertTriangle, Loader2, PackagePlus, Plus, Save, Warehouse } from "lucide-react";
import { Link } from "react-router-dom";
import { useInventory, useSetProductInventory, InventoryItem, InventoryUnit } from "@/hooks/useInventory";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";

type InventoryForm = {
  onHand: string;
  unit: InventoryUnit;
  threshold: string;
  reason: string;
};

const units: { value: InventoryUnit; label: string }[] = [
  { value: "kg", label: "kg" },
  { value: "g", label: "g" },
  { value: "l", label: "L" },
  { value: "ml", label: "ml" },
  { value: "piece", label: "pièce(s)" },
];

const formatQuantity = (quantity: number) =>
  new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 3 }).format(quantity);

const AdminInventory = () => {
  const { data: inventory = [], isLoading, isError, error } = useInventory();
  const updateInventory = useSetProductInventory();
  const { toast } = useToast();
  const [forms, setForms] = useState<Record<string, InventoryForm>>({});
  const [production, setProduction] = useState<Record<string, { amount: string; reason: string }>>({});
  const [isAddStockOpen, setIsAddStockOpen] = useState(false);
  const [newProductId, setNewProductId] = useState("");
  const [newOnHand, setNewOnHand] = useState("0");
  const [newUnit, setNewUnit] = useState<InventoryUnit>("piece");
  const [newThreshold, setNewThreshold] = useState("0");
  const [newReason, setNewReason] = useState("");

  useEffect(() => {
    setForms((current) => {
      const next = { ...current };
      for (const item of inventory) {
        if (!item.initialized) continue;
        next[item.product_id] ??= {
          onHand: String(item.on_hand),
          unit: item.unit,
          threshold: String(item.reorder_threshold),
          reason: "",
        };
      }
      return next;
    });
  }, [inventory]);

  const updateForm = (item: InventoryItem, updates: Partial<InventoryForm>) => {
    setForms((current) => ({
      ...current,
      [item.product_id]: {
        onHand: String(item.on_hand),
        unit: item.unit,
        threshold: String(item.reorder_threshold),
        reason: "",
        ...current[item.product_id],
        ...updates,
      },
    }));
  };

  const changeUnit = (item: InventoryItem, unit: InventoryUnit) => {
    const form = forms[item.product_id] ?? {
      onHand: String(item.on_hand),
      unit: item.unit,
      threshold: String(item.reorder_threshold),
      reason: "",
    };
    const baseUnit = (value: InventoryUnit) => value === "kg" || value === "g"
      ? "mass"
      : value === "l" || value === "ml" ? "volume" : "piece";
    const factor = (value: InventoryUnit) => value === "kg" || value === "l" ? 1000 : 1;
    const converted = (value: string) => {
      if (!value || baseUnit(form.unit) !== baseUnit(unit)) return value;
      const quantity = Number(value);
      if (!Number.isFinite(quantity)) return value;
      return String((quantity * factor(form.unit)) / factor(unit));
    };

    setForms((current) => ({
      ...current,
      [item.product_id]: {
        ...form,
        unit,
        onHand: converted(form.onHand),
        threshold: converted(form.threshold),
      },
    }));
  };

  const saveInventory = async (event: FormEvent, item: InventoryItem) => {
    event.preventDefault();
    const form = forms[item.product_id];
    if (!form?.reason.trim()) {
      toast({ title: "Motif obligatoire", description: "Indiquez pourquoi ce stock est modifié.", variant: "destructive" });
      return;
    }

    try {
      await updateInventory.mutateAsync({
        productId: item.product_id,
        onHand: Number(form.onHand),
        unit: form.unit,
        reorderThreshold: Number(form.threshold),
        reason: form.reason.trim(),
      });
      toast({ title: "Stock enregistré", description: `Le stock de ${item.product_name} a été mis à jour.` });
      updateForm(item, { reason: "" });
    } catch (error) {
      toast({
        title: "Erreur",
        description: error instanceof Error ? error.message : "Impossible d’enregistrer le stock.",
        variant: "destructive",
      });
    }
  };

  const addProduction = async (event: FormEvent, item: InventoryItem) => {
    event.preventDefault();
    const form = production[item.product_id] ?? { amount: "", reason: "" };
    const amount = Number(form.amount);
    if (!Number.isFinite(amount) || amount <= 0 || !form.reason.trim()) {
      toast({ title: "Informations incomplètes", description: "Saisissez une quantité positive et un motif.", variant: "destructive" });
      return;
    }

    try {
      await updateInventory.mutateAsync({
        productId: item.product_id,
        onHand: item.on_hand + amount,
        unit: item.unit,
        reorderThreshold: item.reorder_threshold,
        reason: form.reason.trim(),
        movementType: "production",
      });
      setProduction((current) => ({ ...current, [item.product_id]: { amount: "", reason: "" } }));
      updateForm(item, { onHand: String(item.on_hand + amount), reason: "" });
      toast({ title: "Production ajoutée", description: `${formatQuantity(amount)} ${item.unit} ajoutés au stock.` });
    } catch (error) {
      toast({
        title: "Erreur",
        description: error instanceof Error ? error.message : "Impossible d’ajouter la production.",
        variant: "destructive",
      });
    }
  };

  const lowCount = inventory.filter((item) => item.initialized && (item.physical_low || item.available_low)).length;
  const uninitializedProducts = inventory.filter((item) => !item.initialized);
  const initializedProducts = inventory.filter((item) => item.initialized);
  const uninitializedCount = uninitializedProducts.length;

  const openAddStock = () => {
    const firstProduct = uninitializedProducts[0];
    setNewProductId(firstProduct?.product_id ?? "");
    setNewOnHand("0");
    setNewUnit(firstProduct?.unit ?? "piece");
    setNewThreshold("0");
    setNewReason("");
    setIsAddStockOpen(true);
  };

  const initializeStock = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const product = uninitializedProducts.find((item) => item.product_id === newProductId);
    const onHand = Number(newOnHand);
    const threshold = Number(newThreshold);
    if (!product || !Number.isFinite(onHand) || onHand < 0 ||
      !Number.isFinite(threshold) || threshold < 0 || !newReason.trim()) {
      toast({
        title: "Informations incomplètes",
        description: "Sélectionnez un produit, indiquez des quantités valides et saisissez un motif.",
        variant: "destructive",
      });
      return;
    }

    try {
      await updateInventory.mutateAsync({
        productId: product.product_id,
        onHand,
        unit: newUnit,
        reorderThreshold: threshold,
        reason: newReason.trim(),
      });
      setIsAddStockOpen(false);
      toast({ title: "Stock initialisé", description: `Le stock de ${product.product_name} a été ajouté.` });
    } catch (error) {
      toast({
        title: "Erreur",
        description: error instanceof Error ? error.message : "Impossible d’ajouter ce stock.",
        variant: "destructive",
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-medium text-primary">Gestion opérationnelle</p>
          <h1 className="mt-1 font-serif text-3xl">Stock des produits</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Le stock disponible tient compte des commandes confirmées. La consommation physique est enregistrée à la préparation.
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button
            type="button"
            onClick={openAddStock}
            disabled={uninitializedCount === 0}
          >
            <Plus className="mr-2 h-4 w-4" /> Ajouter un stock
          </Button>
          <Button asChild variant="outline">
            <Link to="/admin/preparation">Liste de préparation</Link>
          </Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Card><CardContent className="flex items-center gap-3 p-4">
          <AlertTriangle className="h-5 w-5 text-amber-600" />
          <div>
            <p className="text-sm font-medium">{lowCount} alerte(s) de seuil bas</p>
            <p className="text-xs text-muted-foreground">Stock physique ou disponible sous le seuil.</p>
          </div>
        </CardContent></Card>
        <Card><CardContent className="flex items-center gap-3 p-4">
          <Warehouse className="h-5 w-5 text-primary" />
          <div>
            <p className="text-sm font-medium">{uninitializedCount} stock(s) à initialiser</p>
            <p className="text-xs text-muted-foreground">Les quantités historiques du catalogue ne sont pas reprises.</p>
          </div>
        </CardContent></Card>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-16"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>
      ) : isError ? (
        <Card>
          <CardContent className="space-y-2 p-8 text-center text-destructive">
            <p>Impossible de charger les stocks.</p>
            {error instanceof Error && <p className="text-sm">{error.message}</p>}
          </CardContent>
        </Card>
      ) : inventory.length === 0 ? (
        <Card><CardContent className="p-8 text-center text-muted-foreground">Aucun produit au catalogue.</CardContent></Card>
      ) : initializedProducts.length === 0 ? (
        <Card>
          <CardContent className="space-y-2 p-8 text-center">
            <p className="font-medium">Aucun stock initialisé</p>
            <p className="text-sm text-muted-foreground">
              Choisissez un produit avec « Ajouter un stock » pour commencer le suivi.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {initializedProducts.map((item) => {
            const form = forms[item.product_id] ?? {
              onHand: String(item.on_hand),
              unit: item.unit,
              threshold: String(item.reorder_threshold),
              reason: "",
            };
            const productionForm = production[item.product_id] ?? { amount: "", reason: "" };
            const isSaving = updateInventory.isPending;

            return (
              <Card key={item.product_id}>
                <CardContent className="space-y-5 p-4 sm:p-5">
                  <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                    <div>
                      <h2 className="font-medium">{item.product_name}</h2>
                      <div className="mt-2 flex flex-wrap gap-2 text-xs">
                        <span className="rounded-full bg-muted px-2.5 py-1">Physique : {formatQuantity(item.on_hand)} {item.unit}</span>
                        <span className="rounded-full bg-muted px-2.5 py-1">Réservé : {formatQuantity(item.reserved_quantity)} {item.unit}</span>
                        <span className="rounded-full bg-primary/10 px-2.5 py-1 text-primary">Disponible : {formatQuantity(item.available_quantity)} {item.unit}</span>
                        {item.initialized && item.physical_low && <span className="rounded-full bg-red-100 px-2.5 py-1 text-red-700">Seuil physique atteint</span>}
                        {item.initialized && item.available_low && <span className="rounded-full bg-red-100 px-2.5 py-1 text-red-700">Seuil disponible atteint</span>}
                      </div>
                    </div>
                  </div>

                  <form onSubmit={(event) => saveInventory(event, item)} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                    <div className="space-y-1.5">
                      <Label>Stock physique</Label>
                      <Input type="number" min="0" step="0.001" value={form.onHand}
                        onChange={(event) => updateForm(item, { onHand: event.target.value })} required />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Unité</Label>
                      <Select value={form.unit} onValueChange={(unit: InventoryUnit) => changeUnit(item, unit)}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {units.map((unit) => (
                            <SelectItem
                              key={unit.value}
                              value={unit.value}
                              disabled={Number(form.onHand) > 0 && unit.value !== form.unit &&
                                ((form.unit === "piece") !== (unit.value === "piece") ||
                                  (["kg", "g"].includes(form.unit) !== ["kg", "g"].includes(unit.value)) ||
                                  (["l", "ml"].includes(form.unit) !== ["l", "ml"].includes(unit.value)))}
                            >
                              {unit.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label>Seuil d’alerte</Label>
                      <Input type="number" min="0" step="0.001" value={form.threshold}
                        onChange={(event) => updateForm(item, { threshold: event.target.value })} required />
                    </div>
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label>Motif de l’ajustement</Label>
                      <Input value={form.reason} placeholder="Stock initial, correction d’inventaire..."
                        onChange={(event) => updateForm(item, { reason: event.target.value })} required />
                    </div>
                    <div className="flex items-end sm:col-span-2 lg:col-span-5">
                      <Button type="submit" disabled={isSaving} className="w-full sm:w-auto">
                        {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                        Enregistrer le stock
                      </Button>
                    </div>
                  </form>

                  <form onSubmit={(event) => addProduction(event, item)} className="grid gap-3 border-t pt-4 sm:grid-cols-[1fr_2fr_auto]">
                    <div className="space-y-1.5">
                      <Label>Ajouter une production ({item.unit})</Label>
                      <Input type="number" min="0.001" step="0.001" value={productionForm.amount}
                        onChange={(event) => setProduction((current) => ({
                          ...current,
                          [item.product_id]: { ...productionForm, amount: event.target.value },
                        }))} required />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Motif</Label>
                      <Input value={productionForm.reason} placeholder="Production du matin..."
                        onChange={(event) => setProduction((current) => ({
                          ...current,
                          [item.product_id]: { ...productionForm, reason: event.target.value },
                        }))} required />
                    </div>
                    <Button type="submit" variant="outline" disabled={isSaving || form.unit !== item.unit} className="self-end">
                      <PackagePlus className="mr-2 h-4 w-4" /> Ajouter
                    </Button>
                  </form>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog open={isAddStockOpen} onOpenChange={setIsAddStockOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Ajouter un stock</DialogTitle>
            <DialogDescription>
              Sélectionnez un produit à initialiser. Les autres produits resteront masqués jusqu’à leur ajout.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={initializeStock} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Produit</Label>
              <Select
                value={newProductId}
                onValueChange={(productId) => {
                  const selectedProduct = uninitializedProducts.find((item) => item.product_id === productId);
                  setNewProductId(productId);
                  if (selectedProduct) setNewUnit(selectedProduct.unit);
                }}
              >
                <SelectTrigger><SelectValue placeholder="Choisir un produit" /></SelectTrigger>
                <SelectContent>
                  {uninitializedProducts.map((item) => (
                    <SelectItem key={item.product_id} value={item.product_id}>
                      {item.product_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Stock physique</Label>
                <Input type="number" min="0" step="0.001" value={newOnHand}
                  onChange={(event) => setNewOnHand(event.target.value)} required />
              </div>
              <div className="space-y-1.5">
                <Label>Unité</Label>
                <Select value={newUnit} onValueChange={(unit: InventoryUnit) => setNewUnit(unit)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {units.map((unit) => (
                      <SelectItem key={unit.value} value={unit.value}>{unit.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Seuil d’alerte</Label>
                <Input type="number" min="0" step="0.001" value={newThreshold}
                  onChange={(event) => setNewThreshold(event.target.value)} required />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Motif</Label>
              <Input value={newReason} placeholder="Stock initial..."
                onChange={(event) => setNewReason(event.target.value)} required />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setIsAddStockOpen(false)}>
                Annuler
              </Button>
              <Button type="submit" disabled={updateInventory.isPending || uninitializedCount === 0}>
                {updateInventory.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Initialiser le stock
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AdminInventory;
