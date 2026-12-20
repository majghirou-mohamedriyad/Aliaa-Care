# 📋 Cahier des Charges — Nouvelles Fonctionnalités Aliaa Care

Ce document récapitule les évolutions demandées pour l'espace d'administration et la gestion des commandes d'**Aliaa Care**, en vue de votre validation avant la mise en place.

---

## 1. Gestion du Stock & Déduction Automatique

### Objectif
Suivre en temps réel les quantités disponibles en stock et anticiper les besoins de production.

### Fonctionnement prévu
- **Saisie manuelle du stock :**
  - Unités configurables par produit : kg, g, L, ml ou pièce(s), avec un seuil d'alerte et un motif obligatoire pour chaque ajustement.
  - Les quantités historiques du champ `products.stock` ne sont pas reprises : chaque stock doit être initialisé manuellement.
  - L'administration ajoute les produits au suivi un par un; les produits dont le stock n'est pas initialisé restent masqués dans la page Stock.
- **Réservation à la confirmation et consommation à la préparation :**
  - La confirmation réserve immédiatement la quantité disponible. Le stock disponible diminue, mais le stock physique n'est consommé qu'à la validation de la préparation.
  - Une commande reste confirmable même si le stock est insuffisant : le manque est calculé et affiché comme quantité à produire/ajouter.
  - Une annulation avant préparation libère la réservation. Après préparation, tout retour au stock doit être enregistré manuellement avec son motif.
  - Une modification d'une commande suivie ajuste sa réservation dans la même transaction.
  - Les produits des packs et leurs variantes partagent le stock du produit correspondant.
  - *Exemple :* Stock physique de `10 kg` de granola → Commande de `0,5 kg` confirmée → `9,5 kg` disponibles; à la préparation, `0,5 kg` sont consommés du stock physique.
- **Comparaison « Disponible sur stock » vs « À préparer / ajouter » :**
  - La page **Préparation** filtre par date et ne retient que les commandes au statut **En préparation**.
  - La préparation n'est validable que lorsque toutes les quantités manquantes ont été ajoutées.
  - *Exemple :* Besoin total de `6 kg` de granola avec `5 kg` disponibles en stock → Affichage clair : **`5 kg` dispo sur stock** et **`1 kg` à préparer / ajouter**.
- **Alerte de re-production :**
  - Définition d'un seuil d'alerte par produit (ex. : `2 kg` de granola).
  - Affichage d'une alerte visuelle dès que le stock atteint ou descend sous ce seuil afin de relancer la production à temps.

---

## 2. Liste de Préparation du Matin (To-Do List)

### Objectif
Regrouper chaque matin l'ensemble des commandes à traiter et calculer les quantités totales à préparer par produit avant la répartition colis par colis.

### Fonctionnement prévu
- **Accès rapide / Notification matinale :**
  - Un bouton dédié dans l'espace d'administration (accompagné d'une alerte/compteur matinal) affiche toutes les commandes prêtes à être préparées.
- **Calcul automatique du total par produit :**
  - Addition de toutes les quantités commandées pour chaque produit sur l'ensemble des commandes concernées.
  - *Exemple :* Sur 20 commandes contenant différentes quantités de sellou (`0,5 kg`, `0,25 kg`, `1 kg`, `2 kg`…), l'outil calcule automatiquement le total global à préparer (ex. : **`8 kg` de sellou**).
- **Aide à la répartition :**
  - Une fois la quantité globale préparée, affichage du détail par commande pour faciliter la pesée et la mise en sachet/pot de chaque colis.

---

## 3. Accès Administrateur Limité pour l'Agent de Confirmation

### Objectif
Permettre à un agent de confirmation de gérer les appels clients et les statuts des commandes en toute sécurité, sans accès aux autres données de la boutique.

### Fonctionnement prévu
- **Accès restreint :**
  - L'agent accède uniquement à la page des **Commandes**.
  - Aucun accès au tableau de bord financier, aux produits, packs, promotions, codes promo, avis clients ou paramètres.
- **Droits sur les commandes :**
  - **Visible pour la confirmation :** Code/numéro de commande, nom et coordonnées du client, produits commandés et prix affiché à titre de référence.
  - **Actions autorisées :** Modification **uniquement du statut** des commandes.
  - **Actions bloquées :** Impossible de modifier les prix, d'ajouter/supprimer des produits ou de supprimer une commande.

---

## 4. Mise à Jour & Suivi des Statuts de Commande

### Objectif
Suivre chaque étape de la commande, de la réception jusqu'à l'encaissement final par l'agence de livraison.

### Nouvel enchaînement des statuts
1. **En attente** — Nouvelle commande reçue, à confirmer avec le client.
2. **Confirmé** — Commande validée avec le client.
3. **En phase de préparation** — Commande prise en compte dans la liste de préparation.
4. **Expédié** — Colis remis à l'agence de livraison.
5. **Livré** — Colis reçu par le client, avec possibilité d'envoi du message au client pour lui demander son avis.
6. **Facturé** — Confirme que l'agence de livraison a bien reversé l'argent des commandes livrées.
7. **Annulé** — Commande annulée.

---

## 5. Connexion avec l'API de l'Agence de Livraison (ORTALOG)

### Objectif
Éviter la saisie manuelle des commandes sur le portail **ORTALOG** grâce à un envoi automatique.

### Fonctionnement prévu
- **Déclenchement automatique par statut :**
  - Lorsqu'une commande passe au statut **En phase de préparation**, ses informations sont envoyées automatiquement vers **ORTALOG** via son API.
- **Synchronisation immédiate :**
  - Les informations de la commande et du client (nom, téléphone, ville, adresse, montant à encaisser, référence) apparaissent directement chez **ORTALOG** au statut **« En attente de ramassage »**.

---

## ✅ Points validés

1. **Stock (Produits & Packs) :** Réservation du stock disponible au statut **Confirmé**; consommation physique au moment de valider la préparation; libération automatique si la commande est annulée avant cette étape. Un retour après préparation reste manuel.
2. **Statut déclencheur pour la livraison :** Passage au statut **En phase de préparation**.
3. **Agence de livraison :** Intégration avec l'API **ORTALOG** *(en attente des identifiants API pour le déploiement final)*.
