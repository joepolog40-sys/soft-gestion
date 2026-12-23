// Chaque entrée fait passer la base à la version suivante.
// Une entrée publiée ne se modifie plus : on en ajoute une nouvelle à la fin.
//
// Montants en centimes, quantités et heures en millièmes, dates « AAAA-MM-JJ ».
// `source` (fichier d'origine) et `cle_import` (identifiant stable) servent à la reprise des
// anciens dossiers : la relancer retrouve les mêmes lignes au lieu d'en créer de nouvelles.

const V1 = `
CREATE TABLE reglages (
  cle TEXT PRIMARY KEY,
  valeur TEXT NOT NULL
) STRICT;

CREATE TABLE clients (
  id INTEGER PRIMARY KEY,
  nom TEXT NOT NULL CHECK (nom <> ''),
  code TEXT NOT NULL DEFAULT '',
  rue TEXT NOT NULL DEFAULT '',
  numero_rue TEXT NOT NULL DEFAULT '',
  npa TEXT NOT NULL DEFAULT '',
  localite TEXT NOT NULL DEFAULT '',
  pays TEXT NOT NULL DEFAULT 'CH',
  email TEXT NOT NULL DEFAULT '',
  telephone TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  delai_jours INTEGER,
  archive INTEGER NOT NULL DEFAULT 0,
  source TEXT,
  cle_import TEXT UNIQUE
) STRICT;

CREATE TABLE projets (
  id INTEGER PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id),
  numero TEXT NOT NULL DEFAULT '',
  client_final TEXT NOT NULL DEFAULT '',
  lieu TEXT NOT NULL DEFAULT '',
  objet TEXT NOT NULL DEFAULT '',
  reference TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL CHECK (type IN ('technique', 'menuiserie', 'cecb', 'autre')),
  mode TEXT NOT NULL CHECK (mode IN ('heures', 'forfait')),
  tarif_horaire INTEGER NOT NULL,
  tarif_deplacement INTEGER NOT NULL,
  montant_prevu INTEGER,
  dossier TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  archive INTEGER NOT NULL DEFAULT 0,
  source TEXT,
  cle_import TEXT UNIQUE
) STRICT;
CREATE INDEX projets_client ON projets(client_id);

CREATE TABLE etapes (
  id INTEGER PRIMARY KEY,
  projet_id INTEGER NOT NULL REFERENCES projets(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  nom TEXT NOT NULL CHECK (nom <> '')
) STRICT;
CREATE INDEX etapes_projet ON etapes(projet_id, position);

CREATE TABLE heures (
  id INTEGER PRIMARY KEY,
  date TEXT NOT NULL,
  projet_id INTEGER REFERENCES projets(id),
  etape_id INTEGER REFERENCES etapes(id),
  description TEXT NOT NULL DEFAULT '',
  plages TEXT NOT NULL DEFAULT '',
  heures_c INTEGER NOT NULL DEFAULT 0 CHECK (heures_c >= 0),
  heures_nc INTEGER NOT NULL DEFAULT 0 CHECK (heures_nc >= 0),
  trajet TEXT NOT NULL DEFAULT '',
  deplacement INTEGER NOT NULL DEFAULT 0 CHECK (deplacement >= 0),
  source TEXT,
  cle_import TEXT UNIQUE
) STRICT;
CREATE INDEX heures_date ON heures(date);
CREATE INDEX heures_projet ON heures(projet_id, date);

-- Demande d'acompte (DA), facture ou facture finale (FF), avoir (AV).
-- Une pièce se reconnaît à numéro + type + rang ; les pièces d'un projet partagent le numéro.
CREATE TABLE pieces (
  id INTEGER PRIMARY KEY,
  numero TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('DA', 'FF', 'AV')),
  rang INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,
  client_id INTEGER NOT NULL REFERENCES clients(id),
  projet_id INTEGER REFERENCES projets(id),
  statut TEXT NOT NULL CHECK (statut IN ('brouillon', 'emise', 'remplacee')),
  date TEXT,
  delai_jours INTEGER NOT NULL,
  echeance TEXT,
  reference TEXT NOT NULL DEFAULT '',
  objet TEXT NOT NULL DEFAULT '',
  texte TEXT NOT NULL DEFAULT '',
  phrase_fin TEXT NOT NULL DEFAULT '',
  rabais_type TEXT NOT NULL DEFAULT 'aucun' CHECK (rabais_type IN ('aucun', 'pourcent', 'montant')),
  rabais_valeur INTEGER NOT NULL DEFAULT 0,
  rabais_libelle TEXT NOT NULL DEFAULT 'Rabais',
  arrondi TEXT NOT NULL CHECK (arrondi IN ('aucun', '5ct', '1fr')),
  joindre_heures INTEGER NOT NULL DEFAULT 0,
  montrer_nc INTEGER NOT NULL DEFAULT 1,
  base_heures INTEGER NOT NULL DEFAULT 0,
  -- Étapes couvertes par une DA, en JSON ; null = toutes. La valeur null dans la liste = sans étape.
  etapes_choisies TEXT,
  -- Pièce remplacée par cette version, ou pièce créditée par cet avoir.
  corrige_id INTEGER REFERENCES pieces(id),
  -- Figés à l'émission.
  total_cents INTEGER,
  contenu TEXT,
  emise_le TEXT,
  pdf_fichier TEXT,
  pdf_sha256 TEXT,
  source TEXT,
  cle_import TEXT UNIQUE,
  CHECK (statut = 'brouillon' OR (date IS NOT NULL AND total_cents IS NOT NULL))
) STRICT;
-- Les anciennes factures reprises gardent leurs numéros, même en double.
CREATE UNIQUE INDEX pieces_nom ON pieces(numero, type, rang, version) WHERE cle_import IS NULL;
CREATE INDEX pieces_projet ON pieces(projet_id);
CREATE INDEX pieces_client ON pieces(client_id);
CREATE INDEX pieces_date ON pieces(date);

CREATE TABLE lignes (
  id INTEGER PRIMARY KEY,
  piece_id INTEGER NOT NULL REFERENCES pieces(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('titre', 'ligne')),
  description TEXT NOT NULL DEFAULT '',
  unite TEXT NOT NULL DEFAULT '',
  quantite INTEGER NOT NULL DEFAULT 0,
  prix INTEGER NOT NULL DEFAULT 0,
  origine TEXT NOT NULL CHECK (origine IN ('libre', 'heures', 'deplacement', 'etape', 'acompte')),
  etape_id INTEGER REFERENCES etapes(id) ON DELETE SET NULL,
  acompte_id INTEGER REFERENCES pieces(id),
  modifiee INTEGER NOT NULL DEFAULT 0,
  quantite_notee INTEGER,
  CHECK ((origine = 'acompte') = (acompte_id IS NOT NULL))
) STRICT;
CREATE INDEX lignes_piece ON lignes(piece_id, position);
CREATE INDEX lignes_acompte ON lignes(acompte_id);

-- Copie des heures au moment où la pièce est préparée, puis figée à l'émission.
CREATE TABLE piece_heures (
  id INTEGER PRIMARY KEY,
  piece_id INTEGER NOT NULL REFERENCES pieces(id) ON DELETE CASCADE,
  heure_id INTEGER REFERENCES heures(id) ON DELETE SET NULL,
  -- 0 : montrée dans le décompte joint, sans être comptée sur cette pièce.
  facturee INTEGER NOT NULL,
  date TEXT NOT NULL,
  etape_id INTEGER REFERENCES etapes(id) ON DELETE SET NULL,
  description TEXT NOT NULL,
  heures_c INTEGER NOT NULL,
  heures_nc INTEGER NOT NULL,
  trajet TEXT NOT NULL,
  deplacement INTEGER NOT NULL
) STRICT;
CREATE INDEX piece_heures_piece ON piece_heures(piece_id);
CREATE INDEX piece_heures_heure ON piece_heures(heure_id);

CREATE TABLE paiements (
  id INTEGER PRIMARY KEY,
  piece_id INTEGER NOT NULL REFERENCES pieces(id),
  -- null : ancien paiement repris sans date.
  date TEXT,
  montant INTEGER NOT NULL CHECK (montant <> 0),
  note TEXT NOT NULL DEFAULT '',
  source TEXT,
  cle_import TEXT UNIQUE
) STRICT;
CREATE INDEX paiements_piece ON paiements(piece_id);
CREATE INDEX paiements_date ON paiements(date);

CREATE TABLE journal (
  id INTEGER PRIMARY KEY,
  quand TEXT NOT NULL,
  objet TEXT NOT NULL,
  objet_id INTEGER NOT NULL,
  action TEXT NOT NULL,
  detail TEXT NOT NULL
) STRICT;
CREATE INDEX journal_objet ON journal(objet, objet_id);
`

// Devis. Un titre marqué « option » ou « variante » vaut pour toutes les lignes qui le suivent, jusqu'au titre suivant.
const V2 = `
CREATE TABLE devis (
  id INTEGER PRIMARY KEY,
  numero TEXT NOT NULL CHECK (numero <> ''),
  version INTEGER NOT NULL DEFAULT 1,
  client_id INTEGER NOT NULL REFERENCES clients(id),
  -- Projet créé ou complété à l'acceptation, ou projet pour lequel le devis est fait.
  projet_id INTEGER REFERENCES projets(id),
  statut TEXT NOT NULL CHECK (statut IN ('brouillon', 'emis', 'accepte', 'refuse', 'remplace')),
  date TEXT,
  -- null : pas de durée de validité.
  validite_jours INTEGER,
  valable_jusqu TEXT,
  client_final TEXT NOT NULL DEFAULT '',
  lieu TEXT NOT NULL DEFAULT '',
  objet TEXT NOT NULL DEFAULT '',
  reference TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL CHECK (type IN ('technique', 'menuiserie', 'cecb', 'autre')),
  texte TEXT NOT NULL DEFAULT '',
  conditions TEXT NOT NULL DEFAULT '',
  phrase_fin TEXT NOT NULL DEFAULT '',
  -- Acompte à la commande, en centièmes de pour cent. 0 : aucun.
  acompte_pourcent INTEGER NOT NULL DEFAULT 0,
  signature INTEGER NOT NULL DEFAULT 0,
  rabais_type TEXT NOT NULL DEFAULT 'aucun' CHECK (rabais_type IN ('aucun', 'pourcent', 'montant')),
  rabais_valeur INTEGER NOT NULL DEFAULT 0,
  rabais_libelle TEXT NOT NULL DEFAULT 'Rabais',
  arrondi TEXT NOT NULL CHECK (arrondi IN ('aucun', '5ct', '1fr')),
  -- Devis remplacé par cette version.
  corrige_id INTEGER REFERENCES devis(id),
  -- Figés à l'émission. Avec des variantes, le total est celui de la moins chère.
  total_cents INTEGER,
  contenu TEXT,
  emis_le TEXT,
  pdf_fichier TEXT,
  pdf_sha256 TEXT,
  -- Réponse du client. « forfait » : facturé au prix du devis. « heures » : devis indicatif, les heures réelles sont facturées.
  decide_le TEXT,
  accepte_cents INTEGER,
  facturation TEXT CHECK (facturation IN ('forfait', 'heures')),
  source TEXT,
  cle_import TEXT UNIQUE,
  CHECK (statut = 'brouillon' OR (date IS NOT NULL AND total_cents IS NOT NULL)),
  CHECK ((statut = 'accepte') = (accepte_cents IS NOT NULL)),
  CHECK ((statut = 'accepte') = (facturation IS NOT NULL))
) STRICT;
CREATE UNIQUE INDEX devis_nom ON devis(numero, version) WHERE cle_import IS NULL;
CREATE INDEX devis_client ON devis(client_id);
CREATE INDEX devis_projet ON devis(projet_id);

CREATE TABLE devis_lignes (
  id INTEGER PRIMARY KEY,
  devis_id INTEGER NOT NULL REFERENCES devis(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('titre', 'ligne')),
  description TEXT NOT NULL DEFAULT '',
  unite TEXT NOT NULL DEFAULT '',
  quantite INTEGER NOT NULL DEFAULT 0,
  prix INTEGER NOT NULL DEFAULT 0,
  choix TEXT NOT NULL DEFAULT 'compris' CHECK (choix IN ('compris', 'option', 'variante')),
  -- Option ou variante choisie par le client.
  retenu INTEGER NOT NULL DEFAULT 0,
  CHECK (type = 'titre' OR choix = 'compris')
) STRICT;
CREATE INDEX devis_lignes_devis ON devis_lignes(devis_id, position);

-- Ligne de facture reprise d'un devis accepté.
ALTER TABLE lignes ADD COLUMN devis_id INTEGER REFERENCES devis(id);
CREATE INDEX lignes_devis ON lignes(devis_id);
`

// Dépenses, et ce qui se saisit à la main pour la fin d'année.
const V3 = `
CREATE TABLE depenses (
  id INTEGER PRIMARY KEY,
  date TEXT NOT NULL,
  -- Numéro inscrit sur le ticket ou la facture classée.
  numero TEXT NOT NULL DEFAULT '',
  -- Négatif : remboursement ou note de crédit d'un fournisseur.
  montant INTEGER NOT NULL CHECK (montant <> 0),
  categorie TEXT NOT NULL,
  fournisseur TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  justificatif TEXT NOT NULL DEFAULT '' CHECK (justificatif IN ('', 'ticket', 'facture')),
  -- null : pas encore payée.
  paye_le TEXT,
  source TEXT,
  cle_import TEXT UNIQUE
) STRICT;
CREATE INDEX depenses_date ON depenses(date);

-- Une ligne par année. travaux_cents null : la proposition du logiciel est reprise.
CREATE TABLE bilans (
  annee INTEGER PRIMARY KEY,
  stock_cents INTEGER,
  travaux_cents INTEGER,
  -- Part privée du véhicule, en centièmes de pour cent.
  part_privee INTEGER,
  remarques TEXT NOT NULL DEFAULT ''
) STRICT;
`

// Un changement de tarif, de prix convenu ou d'archivage ne vaut que pour la suite : le passé garde ses conditions.
const V4 = `
-- Tarifs auxquels ces heures sont comptées sur la pièce. Jusqu'ici, c'étaient toujours ceux du projet.
ALTER TABLE piece_heures ADD COLUMN tarif_horaire INTEGER NOT NULL DEFAULT 0;
ALTER TABLE piece_heures ADD COLUMN tarif_deplacement INTEGER NOT NULL DEFAULT 0;
UPDATE piece_heures SET
  tarif_horaire = coalesce((SELECT p.tarif_horaire FROM pieces f JOIN projets p ON p.id = f.projet_id WHERE f.id = piece_id), 0),
  tarif_deplacement = coalesce((SELECT p.tarif_deplacement FROM pieces f JOIN projets p ON p.id = f.projet_id WHERE f.id = piece_id), 0);

-- Conditions d'un projet à partir de ce jour. depuis vide : depuis le début.
CREATE TABLE conditions (
  id INTEGER PRIMARY KEY,
  projet_id INTEGER NOT NULL REFERENCES projets(id) ON DELETE CASCADE,
  depuis TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('heures', 'forfait')),
  tarif_horaire INTEGER NOT NULL,
  tarif_deplacement INTEGER NOT NULL,
  montant_prevu INTEGER,
  archive INTEGER NOT NULL
) STRICT;
CREATE UNIQUE INDEX conditions_projet ON conditions(projet_id, depuis);
INSERT INTO conditions (projet_id, depuis, mode, tarif_horaire, tarif_deplacement, montant_prevu, archive)
  SELECT id, '', mode, tarif_horaire, tarif_deplacement, montant_prevu, archive FROM projets ORDER BY id;
`

export const MIGRATIONS: readonly string[] = [V1, V2, V3, V4]
