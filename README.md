# Soft Gestion

Logiciel de gestion Windows pour une menuiserie : clients, projets, devis, heures, acomptes, factures avec bulletin QR et paiements.

Le fonctionnement du code est décrit dans [docs/technique.md](docs/technique.md).

**Ce dépôt est public. Aucune donnée réelle ici** : ni clients, ni factures, ni IBAN, ni fichiers Excel. Les tests utilisent des exemples inventés.

## Commandes

| Commande | Effet |
|---|---|
| `npm ci` | Installe ce qu'il faut |
| `npm run demarrer` | Lance le logiciel |
| `npm run types` et `npm test` | Vérifie le code, les calculs et les PDF |
| `npm run test:electron` | Rejoue ces tests avec le Node et le SQLite d'Electron |
| `npm run etat` | Montre les modules en retard, les failles connues et le support d'Electron |
| `npm run test:ecran` | Rejoue des parcours complets dans le logiciel |
| `npm run installateur` | Crée l'installateur Windows, sur Windows |

Pour essayer sans toucher aux données habituelles, indiquer un dossier vide dans la variable `SOFT_GESTION_DONNEES`.

## Publier une version

Sur GitHub : onglet Actions, « Publier une version », « Run workflow », puis un numéro plus grand que le précédent (1.0.0, puis 1.0.1). Les tests passent d'abord ; s'ils échouent, rien n'est publié. Le logiciel installé annonce ensuite la nouvelle version.

Le logiciel installé lit ici ses mises à jour, sans clé ni mot de passe. Pour une première installation, télécharger le fichier `.exe` de la dernière version, sous « Releases ».

L'installateur d'essai se télécharge aussi depuis GitHub : onglet Actions, « Vérifier et construire », puis `installateur-windows`.
