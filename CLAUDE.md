# Consignes pour Claude

- Écrire à Jo en français.
- **Ce dépôt est public.** Aucune donnée réelle, ni dans le code, ni dans les commits, ni dans les pull requests : ni clients, ni factures, ni IBAN, ni fichiers Excel, ni informations personnelles sur l'utilisateur du logiciel.
- Le besoin est décrit dans le brief, gardé hors de ce dépôt : `/mnt/project-files/brief/brief-logiciel-gestion.md`. Lire d'abord ses points 1 à 3.
- **Chaque modification reste compatible avec les bases de données de toutes les versions publiées.** Une mise à jour ou le rechargement d'une ancienne sauvegarde ne perd et ne change aucune donnée. Ne jamais modifier une migration publiée ni les fichiers de `tests/structures` : voir « Anciennes sauvegardes » dans `docs/technique.md`.
- **Une mise à jour marche quel que soit le nombre de versions sautées.** Un changement de structure est toujours une nouvelle étape à la fin de `MIGRATIONS`. Ne jamais supposer que la version précédente était installée. Vérifié par `tests/publiees.test.ts` (récupérer d'abord les tags : `git fetch --tags`) et par une vraie mise à jour depuis la première version publiée.
- Avant de modifier le code : `docs/technique.md`. Lancer ensuite `npm run types`, `npm test`, `npm run test:electron` et, pour un écran, `npm run test:ecran` (sous Linux : `xvfb-run -a`).
