import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff, Loader2, Pencil, Plus, Trash2, UserRound, Users } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { MetaManager } from "@/seo/components/MetaManager";

interface CourierProfile {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email: string;
  created_at: string;
}

async function getFunctionErrorMessage(error: { message: string; context?: unknown }) {
  if (!(error.context instanceof Response)) return error.message;

  const responseText = await error.context.clone().text();
  try {
    const responseBody: unknown = JSON.parse(responseText);
    if (
      typeof responseBody === "object" &&
      responseBody !== null &&
      "error" in responseBody &&
      typeof responseBody.error === "string"
    ) {
      return responseBody.error;
    }
  } catch (parseError) {
    if (!(parseError instanceof SyntaxError)) throw parseError;
  }
  return responseText || error.message;
}

const AdminCouriers = () => {
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [editingCourier, setEditingCourier] = useState<CourierProfile | null>(null);
  const [editFirstName, setEditFirstName] = useState("");
  const [editLastName, setEditLastName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editPassword, setEditPassword] = useState("");
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [courierToDelete, setCourierToDelete] = useState<CourierProfile | null>(null);
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const couriersQuery = useQuery({
    queryKey: ["admin", "couriers"],
    queryFn: async (): Promise<CourierProfile[]> => {
      const { data, error } = await supabase.functions.invoke("admin-create-courier", {
        method: "GET",
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      return data as CourierProfile[];
    },
  });
  const courierList = couriersQuery.data ?? [];

  const createCourier = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke("admin-create-courier", {
        body: {
          first_name: firstName.trim(),
          last_name: lastName.trim(),
          email: email.trim(),
          password,
        },
      });
      if (error) throw new Error(await getFunctionErrorMessage(error));
      if (data?.error) throw new Error(data.error);
      return data;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["admin", "couriers"] });
      setFirstName("");
      setLastName("");
      setEmail("");
      setPassword("");
      setShowPassword(false);
      toast({
        title: "Livreur créé",
        description: "Le compte est prêt. Communiquez ses identifiants au livreur de manière sécurisée.",
      });
    },
    onError: (error) => {
      toast({
        variant: "destructive",
        title: "Création impossible",
        description: error.message || "Une erreur est survenue pendant la création du compte.",
      });
    },
  });

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    createCourier.mutate();
  };

  const updateCourier = useMutation({
    mutationFn: async (input: {
      id: string;
      first_name: string;
      last_name: string;
      email: string;
      password?: string;
    }) => {
      const { data, error } = await supabase.functions.invoke("admin-create-courier", {
        method: "PATCH",
        body: input,
      });
      if (error) throw new Error(await getFunctionErrorMessage(error));
      if (data?.error) throw new Error(data.error);
      return data;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["admin", "couriers"] });
      setEditingCourier(null);
      setEditPassword("");
      toast({ title: "Livreur modifié", description: "Les informations du compte ont été mises à jour." });
    },
    onError: (error) => {
      toast({
        variant: "destructive",
        title: "Modification impossible",
        description: error.message || "Impossible de modifier ce livreur.",
      });
    },
  });

  const deleteCourier = useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await supabase.functions.invoke("admin-create-courier", {
        method: "DELETE",
        body: { id },
      });
      if (error) throw new Error(await getFunctionErrorMessage(error));
      if (data?.error) throw new Error(data.error);
      return data;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["admin", "couriers"] });
      setCourierToDelete(null);
      toast({ title: "Livreur supprimé", description: "Le compte ne peut plus se connecter." });
    },
    onError: (error) => {
      toast({
        variant: "destructive",
        title: "Suppression impossible",
        description: error.message || "Impossible de supprimer ce livreur.",
      });
    },
  });

  const openEditDialog = (courier: CourierProfile) => {
    setEditingCourier(courier);
    setEditFirstName(courier.first_name ?? "");
    setEditLastName(courier.last_name ?? "");
    setEditEmail(courier.email);
    setEditPassword("");
    setShowEditPassword(false);
  };

  const handleUpdateSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editingCourier) return;
    updateCourier.mutate({
      id: editingCourier.id,
      first_name: editFirstName.trim(),
      last_name: editLastName.trim(),
      email: editEmail.trim(),
      ...(editPassword ? { password: editPassword } : {}),
    });
  };

  return (
    <>
      <MetaManager title="Gestion des livreurs" />
      <div className="mx-auto max-w-5xl space-y-6">
        <div>
          <h1 className="mt-1 font-serif text-2xl sm:text-3xl">Gestion des livreurs</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Créez des comptes qui donnent accès uniquement à l’espace livreur.
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Plus className="h-5 w-5 text-primary" />
              Ajouter un livreur
            </CardTitle>
            <CardDescription>
              Le livreur se connectera avec son adresse e-mail et le mot de passe initial choisi ici. Le mot de passe ne pourra pas être consulté après création.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="courier-first-name">Prénom</Label>
                <Input
                  id="courier-first-name"
                  value={firstName}
                  onChange={(event) => setFirstName(event.target.value)}
                  autoComplete="given-name"
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="courier-last-name">Nom</Label>
                <Input
                  id="courier-last-name"
                  value={lastName}
                  onChange={(event) => setLastName(event.target.value)}
                  autoComplete="family-name"
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="courier-email">Adresse e-mail</Label>
                <Input
                  id="courier-email"
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  autoComplete="email"
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="courier-password">Mot de passe initial</Label>
                <div className="relative">
                  <Input
                    id="courier-password"
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    autoComplete="new-password"
                    minLength={8}
                    className="pr-10"
                    required
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}
                    title={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}
                    className="absolute right-1 top-1/2 h-8 w-8 -translate-y-1/2"
                    onClick={() => setShowPassword((visible) => !visible)}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </Button>
                </div>
              </div>
              <div className="sm:col-span-2">
                <Button type="submit" disabled={createCourier.isPending} className="w-full sm:w-auto">
                  {createCourier.isPending ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Plus className="mr-2 h-4 w-4" />
                  )}
                  Créer le compte livreur
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Users className="h-5 w-5 text-primary" />
              Livreurs enregistrés
            </CardTitle>
            <CardDescription>
              {courierList.length} compte{courierList.length === 1 ? "" : "s"} livreur
              {courierList.length === 1 ? "" : "s"}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {couriersQuery.isLoading ? (
              <div className="flex justify-center py-8">
                <Loader2 className="h-6 w-6 animate-spin text-primary" />
              </div>
            ) : couriersQuery.isError ? (
              <p className="py-4 text-sm text-destructive">
                Impossible de charger la liste des livreurs : {couriersQuery.error.message}
              </p>
            ) : courierList.length === 0 ? (
              <p className="py-4 text-sm text-muted-foreground">Aucun livreur n’a encore été ajouté.</p>
            ) : (
              <ul className="divide-y divide-border">
                {courierList.map((courier) => (
                  <li key={courier.id} className="flex flex-wrap items-center justify-between gap-3 py-4 first:pt-0 last:pb-0">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                        <UserRound className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate font-medium">
                          {[courier.first_name, courier.last_name].filter(Boolean).join(" ") || "Livreur"}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {courier.email}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Badge variant="secondary" className="mr-1">Actif</Badge>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Modifier ${courier.first_name || "le"} ${courier.last_name || "livreur"}`}
                        title="Modifier le livreur"
                        onClick={() => openEditDialog(courier)}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                        aria-label={`Supprimer ${courier.first_name || "le"} ${courier.last_name || "livreur"}`}
                        title="Supprimer le livreur"
                        onClick={() => setCourierToDelete(courier)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Dialog
          open={!!editingCourier}
          onOpenChange={(open) => {
            if (!open && !updateCourier.isPending) setEditingCourier(null);
          }}
        >
          <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Modifier le livreur</DialogTitle>
              <DialogDescription>
                Modifiez ses coordonnées ou définissez un nouveau mot de passe. Laissez le mot de passe vide pour le conserver.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleUpdateSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="edit-courier-first-name">Prénom</Label>
                <Input
                  id="edit-courier-first-name"
                  value={editFirstName}
                  onChange={(event) => setEditFirstName(event.target.value)}
                  autoComplete="given-name"
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-courier-last-name">Nom</Label>
                <Input
                  id="edit-courier-last-name"
                  value={editLastName}
                  onChange={(event) => setEditLastName(event.target.value)}
                  autoComplete="family-name"
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-courier-email">Adresse e-mail</Label>
                <Input
                  id="edit-courier-email"
                  type="email"
                  value={editEmail}
                  onChange={(event) => setEditEmail(event.target.value)}
                  autoComplete="email"
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-courier-password">Nouveau mot de passe (facultatif)</Label>
                <div className="relative">
                  <Input
                    id="edit-courier-password"
                    type={showEditPassword ? "text" : "password"}
                    value={editPassword}
                    onChange={(event) => setEditPassword(event.target.value)}
                    autoComplete="new-password"
                    minLength={editPassword ? 8 : undefined}
                    placeholder="Laisser vide pour conserver le mot de passe"
                    className="pr-10"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={showEditPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}
                    title={showEditPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}
                    className="absolute right-1 top-1/2 h-8 w-8 -translate-y-1/2"
                    onClick={() => setShowEditPassword((visible) => !visible)}
                  >
                    {showEditPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </Button>
                </div>
              </div>
              <DialogFooter>
                <Button type="submit" disabled={updateCourier.isPending}>
                  {updateCourier.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Enregistrer les modifications
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        <AlertDialog
          open={!!courierToDelete}
          onOpenChange={(open) => {
            if (!open && !deleteCourier.isPending) setCourierToDelete(null);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Supprimer ce livreur ?</AlertDialogTitle>
              <AlertDialogDescription>
                Le compte de {courierToDelete?.first_name} {courierToDelete?.last_name} sera supprimé et ne pourra plus se connecter. Cette action est irréversible.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={deleteCourier.isPending}>Annuler</AlertDialogCancel>
              <AlertDialogAction
                disabled={deleteCourier.isPending}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                onClick={(event) => {
                  event.preventDefault();
                  if (courierToDelete) deleteCourier.mutate(courierToDelete.id);
                }}
              >
                {deleteCourier.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Supprimer le compte
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </>
  );
};

export default AdminCouriers;
