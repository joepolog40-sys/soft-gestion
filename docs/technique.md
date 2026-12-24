# Fonctionnement du code

À lire avant de modifier le logiciel. Le code et la base sont en français, comme l'interface.

## Organisation

| Dossier | Contenu |
|---|---|
| `src/commun` | Types et calculs purs, partagés par l'interface et la base : argent, durées, dates, totaux |
| `src/noyau` | Données et règles : SQLite, heures, pièces, PDF, Excel de secours, sauvegardes. Sans Electron, donc testable seul |
| `src/bureau` | Programme Windows : fenêtre, dossiers, e-mail, fermeture |
| `src/ecran` | Interface React. Elle ne lit et n'écrit que par `api.ts` |
| `tests` | Calculs, pièces, PDF et données. `tests/ecran` pilote le vrai logiciel |

Une nouvelle fonction s'ajoute dans `src/noyau`, puis dans `src/noyau/api.ts` : `lecture` si elle ne change rien, `ecriture` sinon. L'interface la voit aussitôt, avec ses types. Après une `ecriture`, les écrans se relisent et l'Excel de secours est mis à jour.

## Règles à ne pas casser

- Montants en centimes entiers, quantités et heures en millièmes entiers. Jamais de calcul en nombres à virgule.
- Dates en texte `AAAA-MM-JJ`, en heure locale.
- Le total d'une pièce est toujours la somme des lignes affichées : `calculerTotaux` est le seul calcul.
- Une pièce s'identifie par numéro, type, rang et version. `DA1`, `DA2` et `FF` d'un projet partagent le numéro.
- Une FF ne part pas si un acompte déduit ou des heures comptées ont changé depuis sa préparation : il faut d'abord « Reprendre ».
- Une pièce émise ne change plus : montant, date, heures jointes et PDF. Une correction est une nouvelle version, ou un avoir. Sinon, elle repasse d'abord en brouillon (voir « Revenir en arrière »).
- Une DA compte les heures qu'aucune autre pièce ne compte. Une FF compte toutes les heures du projet, puis déduit les DA réellement émises à leur montant figé. Des heures ajoutées ou changées après une DA arrivent donc toujours sur la FF.
- Un nouveau tarif ne vaut que pour la suite. Celui des réglages sert aux nouveaux projets. Celui d'un projet vaut pour les heures qu'aucune pièce émise ne compte encore : les autres gardent le leur (`piece_heures.tarif_horaire`, `tarifSql`), y compris sur la FF qui déduit l'acompte et sur une version corrigée. Une étape a donc une ligne par tarif. Un brouillon garde ses prix et prévient, jusqu'à « Reprendre ».
- Une année passée ne change pas quand un tarif, un prix convenu, un mode de facturation ou l'archivage d'un projet change : la table `conditions` garde ce qui valait à chaque date. Passer par `enregistrerProjet` ou `noterConditions` pour les modifier.
- Un devis émis ne change plus : une correction est une nouvelle version, qui remplace l'ancienne à son émission. L'accord du client fige le montant accepté.
- Un devis accepté au forfait est repris ligne par ligne sur la FF, puis compte comme facturé dès qu'une FF émise contient une de ses lignes (`lignes.devis_id`). Rabais et arrondi du devis deviennent des lignes : la somme reprise vaut exactement le montant accepté.
- Les heures NC sont notées et montrées, jamais facturées ni soustraites.
- Aucun fichier existant n'est écrasé dans les dossiers de l'entreprise.
- La structure des données peut changer, mais toute ancienne sauvegarde doit se recharger, complète et juste (voir « Anciennes sauvegardes »).

## Sécurité

- Un chemin lu dans la base n'est jamais donné tel quel à Windows. Un PDF passe par `pdfGarde` (`fichiers.ts`), un dossier par `ouvrirDossier` (`main.ts`), qui n'ouvre rien d'autre qu'un dossier.
- `ranger` refuse d'écrire hors du dossier prévu. Un numéro de facture sert de nom de dossier : il est contrôlé à la saisie et à la reprise.
- Le programme ne répond qu'à la page du logiciel (`deLaPage`), et toutes les permissions du navigateur sont refusées.
- L'installateur téléchargé est comparé à son empreinte juste avant de recevoir les droits d'administrateur.
- Dans `publier.yml`, le travail qui installe les modules n'a aucun jeton pour publier. Celui qui publie n'installe aucun module. Garder les deux séparés.
- Ces règles sont vérifiées par `tests/securite.test.ts`, `tests/misesAJour.test.ts` et `tests/ecran`.

## Revenir en arrière

`src/noyau/retrait.ts`. Tout document émis peut repasser en brouillon ou être supprimé. `prevoirRetrait` dit à l'écran ce que cela change, ou ce qui l'empêche et quoi faire d'abord.

- Rien n'est à libérer à la main : heures, acomptes, devis, numéros et totaux ne regardent que les pièces émises. Une nouvelle règle doit faire de même.
- L'ordre est imposé : la FF avant la DA qu'elle déduit, l'avoir avant le retour en brouillon de sa facture, la FF puis la réponse du client avant le devis.
- Une version corrigée remise en brouillon ne ranime pas l'ancienne : plus rien ne compte jusqu'à la nouvelle émission. La suppression emporte les anciennes versions, les avoirs et la correction en préparation.
- Les paiements notés sont retirés. Pour seulement remettre une facture à encaisser : `annulerPaiements`.
- Les copies du PDF sont retirées du projet et de la comptabilité, seulement si le logiciel les a faites : document émis ici (`contenu` rempli), empreinte identique, original intact dans les données, dossier principal actuel. Le PDF d'une facture reprise, un autre fichier et tout ancien dossier principal ne sont jamais touchés. Ce qui échoue est réessayé (`copiesARetirer`), comme les copies en attente. L'original reste dans les données, et le nouveau PDF du même nom va dans un sous-dossier (`archiver`).
- Avant une suppression, une copie de la base est faite dans `sauvegardes`, sur l'ordinateur seulement. Le contenu supprimé reste aussi dans `journal`.
- Pour une année passée, l'écran prévient avant et le bilan de cette année le rappelle ensuite.
- Un projet sans facture ni devis accepté se supprime avec ses heures.

## Dossiers de l'entreprise

`src/noyau/dossiers.ts` propose et crée les dossiers, à partir du dossier racine choisi dans les réglages (vide : rien n'est créé). Un dossier déjà là est repris tel quel, retrouvé par son nom ou par le numéro du projet, et ne reçoit pas de sous-dossiers.

| Projet | Dossier |
|---|---|
| Technique ou autre | `01_<Entreprise>\<numéro client - lieu - objet>`, avec les sous-dossiers des réglages |
| Menuiserie | `01_Particuliers\<client>` |
| Certificat | `00_CECB\<numéro>` ; ses factures dans `00_CECB\F..` |

Le chemin d'un projet est gardé dans `projets.dossier`. Renommer un client ou un projet ne renomme aucun dossier. Ce chemin se choisit aussi à la main dans « Modifier » : ce choix reste, tant que le dossier existe dans la racine.

### Reconnaître un dossier

Majuscules, accents, espaces, tirets et forme juridique (SA, Sàrl…) ne comptent pas. Un projet technique se reconnaît aussi à son numéro, même avec deux chiffres inversés si le libellé est le même et qu'aucun autre projet ne le revendique. Dans le doute, aucun dossier n'est choisi.

### Changer de dossier racine

`changerReglages` relie les projets à leurs dossiers dans la nouvelle racine, sans rien créer ni déplacer. La comptabilité et l'Excel de secours suivent s'ils étaient dans l'ancienne. Un projet introuvable dans la nouvelle garde son ancien chemin. `relierDossiers` fait la même recherche au démarrage, pour un dossier renommé. `problemesDossiers` liste dans les réglages ce qui empêcherait de ranger un fichier au bon endroit.

### Copies en attente

L'original d'un PDF est toujours dans les données. Ses copies dans le projet et la comptabilité sont notées en attente dans la même transaction que l'émission (`copiesEnAttente`, dans la table `reglages`), puis rayées une fois faites. `refaireCopies` reprend celles qui restent au démarrage, toutes les dix minutes et quand un dossier est choisi. Un fichier identique n'est pas copié deux fois.

## Devis

- `src/commun/devis.ts` fait tous les calculs. Un titre porte `choix` (compris, option, variante), valable pour les lignes qui le suivent jusqu'au titre suivant. Les options restent hors du total. Avec des variantes, chacune a son total, et la liste montre la moins chère.
- Accepter un devis (`accepterDevis`) crée le projet ou complète un projet existant, et prépare la DA si un acompte à la commande est prévu. `forfait` : facturé au prix du devis. `heures` : devis indicatif, seules les heures réelles sont facturées.
- Le prix convenu d'un projet (`convenuCents`) est la somme des devis acceptés au forfait et de `projets.montant_prevu`, saisi à la main pour un accord sans devis dans le logiciel.
- Le PDF est gardé dans `devis\<année>`, avec une copie dans `01_Offres` du projet, ou dans `Devis` chez un particulier.

## Dépenses et fin d'année

- `depenses.paye_le` vide : pas encore payée. Au 31 décembre, ce qui n'est pas payé à cette date est une dette.
- `src/noyau/bilan.ts` calcule tout à partir des données actuelles, sur les dates des factures (`pieces.date`) et des paiements. Rien n'est figé : seuls le stock, les travaux en cours corrigés, la part privée et les remarques sont gardés (`bilans`).
- Travaux en cours : une estimation par projet non archivé, calculée comme le reste à facturer mais à la date voulue. À l'heure, les heures qu'aucune FF émise ne compte ; au forfait, les heures au tarif sans dépasser le prix convenu ; dans les deux cas, moins toutes les DA pas encore déduites, à leur montant.
- Les exports vont dans `Bilans`, à côté de l'Excel de secours, sans remplacer un ancien.

## Données

Tout est dans `%APPDATA%\Soft Gestion\donnees` : `gestion.sqlite`, `factures\<année>` et `devis\<année>` pour les PDF émis et `sauvegardes`. Une mise à jour ou une désinstallation n'y touche pas.

### Sauvegardes

`src/noyau/sauvegarde.ts`. À l'ouverture et à la fermeture du logiciel, ou à l'arrêt de Windows (une sauvegarde qui échoue est réessayée toutes les dix minutes) : une copie vérifiée de la base dans `sauvegardes`, puis la même, avec les PDF, dans `Sauvegarde Soft Gestion` du dossier choisi dans les réglages. L'essai utilise `Sauvegarde Soft Gestion (essai)`. On garde 30 jours et la première copie de chaque mois.

- Une sauvegarde du jour que ce logiciel n'a pas écrite lui-même (autre ordinateur, avant une restauration) est mise de côté, jamais remplacée. `etat-sauvegarde.json` garde son empreinte et la date du dernier succès ou échec.
- Une sauvegarde rechargée n'est pas crue sur parole, car le dossier choisi peut être partagé. Seuls les PDF sont copiés, une base avec un déclencheur ou une vue est refusée, et `apercuSauvegarde` montre le compte bancaire et les dossiers qu'elle remettrait.
- « Réussie » veut dire écrite dans le dossier. Le logiciel ne sait pas si kDrive l'a déjà envoyée en ligne.
- `restaurer` travaille sur une copie : contrôle, migrations, PDF, puis remplacement. En cas d'échec, les données en place n'ont pas bougé.

### Anciennes sauvegardes

`tests/structures` contient, pour chaque version de la structure, une base inventée produite par le code de l'époque (`v3.sql`) et tout ce que le logiciel en montrait (`v3.attendu.json`). `tests/anciennes.test.ts` recharge chacune d'elles à chaque modification et compare chaque fiche et chaque total.

**Versions sautées.** Un logiciel installé retient le numéro de sa structure (`user_version`), jamais celui de sa version. `migrer` fait une à une toutes les étapes qui lui manquent : passer de la 0.2.2 à la dernière donne la même base que passer par chacune. Cela tient à une condition : la place et le contenu d'une étape publiée ne changent plus. Sinon, un logiciel qui l'a déjà faite croirait avoir le changement et ne le recevrait jamais.

- `tests/publiees.test.ts` compare les étapes et les bases d'exemple à celles de chaque version publiée, lues dans les tags Git.
- `tests/anciennes.test.ts` met à jour chaque structure d'un coup et étape par étape, et compare. Il vérifie aussi qu'une étape qui échoue n'est pas notée comme faite.
- Deux branches qui ajoutent chacune une étape : la dernière fusionnée passe à la fin et se fige à nouveau.
- Tout changement de ce qui est enregistré suit la même règle, aussi hors des tables : JSON des réglages, `mode.json`, `etat-sauvegarde.json`. Soit une étape de `MIGRATIONS` le convertit, soit le code sait toujours lire l'ancienne forme. Ne jamais supposer que la version précédente était installée.

Pour changer la structure :

1. Ajouter une entrée à la fin de `MIGRATIONS`, qui garde ou convertit toutes les données existantes.
2. Compléter `remplir` et `relever` dans `tests/figer.ts` pour les nouvelles tables.
3. Lancer une fois `npm run figer-structure` et ajouter les deux fichiers créés.

Si un test échoue, corriger la migration. Les fichiers déjà dans `tests/structures` ne changent jamais ; seule la lecture `relever` s'adapte à une nouvelle structure. Pour vérifier une vraie sauvegarde, sur sa machine et jamais dans GitHub : `SAUVEGARDE=<fichier> npx vitest run tests/anciennes.test.ts`.

**Mode essai** (`src/noyau/essai.ts`) : retiré, un logiciel neuf travaille tout de suite sur les vraies données. Un essai commencé avec une version jusqu'à la 0.2.2 continue après la mise à jour, dans `test` sur le Bureau, avec un bandeau et un seul choix : le terminer. Ses données ne se mélangent jamais aux vraies et restent dans `test`. `essaiEnCours` le reconnaît à sa base et à `%APPDATA%\Soft Gestion\mode.json` (absent : les anciennes versions démarraient en essai). `ctx.essai` porte ce dossier : `lireReglages` y fixe alors `dossiers`, et `dossierEcriture` y remplace le vrai dossier d'un projet repris. Tout code qui écrit un fichier doit passer par eux.

La structure est dans `src/noyau/migrations.ts`. Une version publiée ne se modifie plus : pour changer la structure, ajouter une entrée à la fin de `MIGRATIONS`. Une copie de la base est faite avant chaque changement de structure.

## Reprise de données existantes

Réglages, « Charger des données existantes… » lit un fichier JSON préparé à l'avance. Ses types, commentés, sont `FichierReprise` dans `src/noyau/reprise.ts`. Le fichier contient des données réelles : jamais dans ce dépôt.

- Chaque élément a une `cle` unique et stable. Au rechargement, une clé déjà connue est laissée telle quelle, même si l'élément a été corrigé dans le logiciel. Pour reprendre à nouveau un élément, il faut d'abord le supprimer.
- Tout est chargé, ou rien. Un total différent de la somme des lignes, une clé inconnue, une date fausse ou un PDF abîmé arrête tout.
- Les factures et devis sont repris comme déjà émis, avec le montant du document d'origine, même faux. Une ligne imprimée mais jamais comptée devient un `titre`, sans montant.
- `heures` d'une pièce : les heures qu'elle a déjà facturées. Le reste à facturer du projet en dépend.
- Un paiement sans date connue a `date: null`.
- Les PDF sont copiés dans le dossier des données, jamais dans les dossiers du menuisier.
- Les réglages ne remplissent que ce qui est vide.

## Mises à jour

`src/bureau/misesAJour.ts` suit `electron-updater` : recherche au démarrage puis toutes les quatre heures, téléchargement en arrière-plan, installation seulement après un clic. Avant d'installer, les données sont sauvegardées ; si la sauvegarde échoue, rien n'est installé. `elevation.ts` attend le « Oui » de Windows avant de fermer le logiciel.

Les versions viennent des « Releases » du dépôt public `soft-gestion` (`build.publish` dans `package.json`), publiées par `.github/workflows/publier.yml` avec le jeton intégré de GitHub. Il n'y a aucune clé à gérer, ni aucun jeton dans le logiciel. Ce dépôt doit rester public : sinon le logiciel installé ne pourrait plus lire ses mises à jour. Ne jamais changer `appId`, `productName` ni le nom du dépôt après la première installation : le logiciel installé ne trouverait plus ses mises à jour ou ses données.

GitHub teste une vraie mise à jour sous Windows (`tests/maj`) : avant la fusion depuis un serveur local, puis après chaque publication depuis GitHub (`verifier-publication.yml`). Les deux partent de la première version publiée et sautent toutes les autres. La question de Windows n'y apparaît pas : à essayer sur un vrai PC.

## Suivi des modules

Les versions sont figées par `package-lock.json` et embarquées dans chaque installateur : un module publié ailleurs ne change jamais un logiciel installé. Le suivi sert à ne pas laisser vieillir le logiciel. `npm run etat` montre les retards, les failles connues et le support d'Electron, sans rien changer.

**Chaque mois**

1. `npm ci`, puis `npm run etat`. Dates du support : [calendrier d'Electron](https://releases.electronjs.org/schedule).
2. Mettre à jour les modules sur une branche, sans rétrograder ceux que npm annonce plus anciens. Lire les notes de version d'Electron, d'electron-updater et de swissqrbill.
3. Lancer `npm run types`, `npm test`, `npm run test:electron` et `npm run test:ecran`, puis ouvrir la pull request, qui teste aussi l'installation et la mise à jour sous Windows.
4. Un module qui fait échouer un test garde son ancienne version. Ne jamais adapter un test pour faire passer un module.

**Electron**

- Trois versions majeures sont soutenues à la fois. En passer une sur deux suffit, avant la fin de support de celle en place.
- Suivre sa version de Node dans les workflows et dans `target` (`outils/construire.mjs`), et sa version de Chromium dans `vite.config.mts`.
- Une publication qui change la version majeure d'Electron ne change pas la structure des données : la version précédente peut alors être réinstallée sur la même base. Après une migration, elle refuse de l'ouvrir.
- Après ce changement, vérifier sur un vrai PC : le « Oui » de Windows, le programme de courrier et un bulletin QR lu par une application bancaire, sans valider le paiement.

**En cas de défaut publié :** publier un numéro plus grand avec les anciens modules. Si le logiciel ne démarre plus, réinstaller à la main la version précédente depuis « Releases ».

Une faille d'un module livré se corrige sans attendre le mois suivant. Celle d'un outil de fabrication attend. Réglages, « Copier les versions » donne ce qui est installé sur un poste.

**Chaque année, en janvier :** norme QR de SIX, TVA et impôts, versions de Windows encore corrigées.

## Prévu pour la suite

- **Reprise des anciens dossiers :** voir « Reprise de données existantes ». Les tables `clients`, `projets`, `heures`, `devis`, `pieces` et `paiements` ont `source` (fichier d'origine) et `cle_import` (identifiant stable, unique). Les anciennes factures peuvent garder des numéros en double.
- **TVA :** aucune aujourd'hui, seulement la mention réglable. Un taux par ligne demandera une nouvelle migration et une ligne de plus dans `calculerTotaux`.
