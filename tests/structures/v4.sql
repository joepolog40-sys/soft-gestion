CREATE TABLE reglages (
  cle TEXT PRIMARY KEY,
  valeur TEXT NOT NULL
) STRICT;
INSERT INTO reglages (cle, valeur) VALUES ('entreprise', '{"nom":"Alex Exemple","rue":"Rue du Rabot","numeroRue":"7","npa":"1000","localite":"Lausanne","pays":"CH","telephone":"021 000 00 00","email":"alex@exemple.ch","ide":""}');
INSERT INTO reglages (cle, valeur) VALUES ('banque', '{"nom":"Alex Exemple et Sam Modèle","rue":"Rue du Rabot","numeroRue":"7","npa":"1000","localite":"Lausanne","pays":"CH","iban":"CH93 0076 2011 6238 5295 7"}');
INSERT INTO reglages (cle, valeur) VALUES ('logo', '""');
INSERT INTO reglages (cle, valeur) VALUES ('facturation', '{"premierNumero":40,"delaiJours":30,"tarifHoraire":10000,"tarifDeplacement":4000,"uniteHeures":"hr","uniteDeplacement":"bloc","libelleHeures":"Prestation technique","libelleDeplacement":"Déplacement","arrondi":"5ct","mentionTva":"montant non soumis à la TVA","phraseFin":"En vous remerciant pour votre confiance","joindreHeures":true,"montrerNc":true}');
INSERT INTO reglages (cle, valeur) VALUES ('devis', '{"validiteJours":30,"acomptePourcent":0,"texte":"En vous remerciant pour votre demande, nous avons le plaisir de vous transmettre notre offre suivante :","conditions":"","phraseFin":"En nous tenant bien évidemment à disposition pour tout complément d''information.\n\nMeilleures salutations","signature":true}');
INSERT INTO reglages (cle, valeur) VALUES ('etapes', '["Validation plans","Production","Fin de pose","Facturation"]');
INSERT INTO reglages (cle, valeur) VALUES ('sousDossiers', '["01_Offres","02_Commandes mat","02-01_Factures","03_Plans d''architecte","04_Prise de mesures","05_Plans de validations","05-01_Plans de productions","06_Communications","07_Logistiques","08_Documentations","09_Calculations","10_Demandes initiales","11_Photos","12_Compléments"]');
INSERT INTO reglages (cle, valeur) VALUES ('dossiers', '{"racine":"","comptabilite":"","excel":"","sauvegarde":""}');
INSERT INTO reglages (cle, valeur) VALUES ('copiesEnAttente', '[{"sorte":"piece","id":1,"reste":["projet","comptabilite"]},{"sorte":"piece","id":2,"reste":["projet","comptabilite"]},{"sorte":"piece","id":3,"reste":["projet","comptabilite"]},{"sorte":"piece","id":4,"reste":["projet","comptabilite"]},{"sorte":"devis","id":2,"reste":["projet"]},{"sorte":"piece","id":7,"reste":["projet","comptabilite"]}]');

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
INSERT INTO clients (id, nom, code, rue, numero_rue, npa, localite, pays, email, telephone, notes, delai_jours, archive, source, cle_import) VALUES (1, 'Menuiserie Inventée SA', 'INV', 'Chemin des Copeaux', '12b', '1700', 'Fribourg', 'CH', 'atelier@exemple.ch', '026 000 00 00', 'Livrer « derrière »', 10, 0, NULL, NULL);
INSERT INTO clients (id, nom, code, rue, numero_rue, npa, localite, pays, email, telephone, notes, delai_jours, archive, source, cle_import) VALUES (2, 'Jeanne Fictive & l''Atelier', '', 'Chemin des Copeaux', '12b', '1700', 'Fribourg', 'CH', '', '', '', NULL, 1, NULL, NULL);
INSERT INTO clients (id, nom, code, rue, numero_rue, npa, localite, pays, email, telephone, notes, delai_jours, archive, source, cle_import) VALUES (3, 'Ancien Client Fictif', '', '', '', '', '', 'CH', '', '', '', NULL, 0, 'Exemple.xlsx', 'c1');
INSERT INTO clients (id, nom, code, rue, numero_rue, npa, localite, pays, email, telephone, notes, delai_jours, archive, source, cle_import) VALUES (4, 'Client au Tarif Changé', 'INV', 'Chemin des Copeaux', '12b', '1700', 'Fribourg', 'CH', '', '', '', NULL, 0, NULL, NULL);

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
INSERT INTO projets (id, client_id, numero, client_final, lieu, objet, reference, type, mode, tarif_horaire, tarif_deplacement, montant_prevu, dossier, notes, archive, source, cle_import) VALUES (1, 1, '12345', 'Famille Dupont-Test', 'Bulle', 'Cuisine', 'INV - A - 12345 - AC', 'technique', 'heures', 10000, 4000, NULL, '', '', 0, NULL, NULL);
INSERT INTO projets (id, client_id, numero, client_final, lieu, objet, reference, type, mode, tarif_horaire, tarif_deplacement, montant_prevu, dossier, notes, archive, source, cle_import) VALUES (2, 2, '', '', 'Bulle', 'Bibliothèque', 'INV - A - 12345 - AC', 'menuiserie', 'forfait', 10000, 4000, 480050, '', 'Chêne', 0, NULL, NULL);
INSERT INTO projets (id, client_id, numero, client_final, lieu, objet, reference, type, mode, tarif_horaire, tarif_deplacement, montant_prevu, dossier, notes, archive, source, cle_import) VALUES (3, 1, '', 'Famille Test', '', 'Armoire', '', 'menuiserie', 'forfait', 10000, 4000, NULL, '', '', 0, NULL, NULL);
INSERT INTO projets (id, client_id, numero, client_final, lieu, objet, reference, type, mode, tarif_horaire, tarif_deplacement, montant_prevu, dossier, notes, archive, source, cle_import) VALUES (4, 4, '54321', 'Famille Dupont-Test', 'Bulle', 'Cuisine', 'INV - A - 12345 - AC', 'technique', 'heures', 10000, 4000, NULL, '', '', 0, NULL, NULL);

CREATE TABLE etapes (
  id INTEGER PRIMARY KEY,
  projet_id INTEGER NOT NULL REFERENCES projets(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  nom TEXT NOT NULL CHECK (nom <> '')
) STRICT;
INSERT INTO etapes (id, projet_id, position, nom) VALUES (1, 1, 0, 'Validation plans');
INSERT INTO etapes (id, projet_id, position, nom) VALUES (2, 1, 1, 'Production');
INSERT INTO etapes (id, projet_id, position, nom) VALUES (3, 1, 2, 'Fin de pose');
INSERT INTO etapes (id, projet_id, position, nom) VALUES (4, 1, 3, 'Facturation');
INSERT INTO etapes (id, projet_id, position, nom) VALUES (5, 2, 0, 'Validation plans');
INSERT INTO etapes (id, projet_id, position, nom) VALUES (6, 2, 1, 'Production');
INSERT INTO etapes (id, projet_id, position, nom) VALUES (7, 2, 2, 'Fin de pose');
INSERT INTO etapes (id, projet_id, position, nom) VALUES (8, 2, 3, 'Facturation');
INSERT INTO etapes (id, projet_id, position, nom) VALUES (9, 3, 0, 'Validation plans');
INSERT INTO etapes (id, projet_id, position, nom) VALUES (10, 3, 1, 'Production');
INSERT INTO etapes (id, projet_id, position, nom) VALUES (11, 3, 2, 'Fin de pose');
INSERT INTO etapes (id, projet_id, position, nom) VALUES (12, 3, 3, 'Facturation');
INSERT INTO etapes (id, projet_id, position, nom) VALUES (13, 4, 0, 'Validation plans');
INSERT INTO etapes (id, projet_id, position, nom) VALUES (14, 4, 1, 'Production');
INSERT INTO etapes (id, projet_id, position, nom) VALUES (15, 4, 2, 'Fin de pose');
INSERT INTO etapes (id, projet_id, position, nom) VALUES (16, 4, 3, 'Facturation');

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
INSERT INTO heures (id, date, projet_id, etape_id, description, plages, heures_c, heures_nc, trajet, deplacement, source, cle_import) VALUES (1, '2026-11-02', 1, 1, 'Travail', '6-7/930-12', 3500, 500, 'Atelier - Bulle', 500, NULL, NULL);
INSERT INTO heures (id, date, projet_id, etape_id, description, plages, heures_c, heures_nc, trajet, deplacement, source, cle_import) VALUES (2, '2026-11-03', 1, 2, 'Travail', '', 8000, 0, '', 0, NULL, NULL);
INSERT INTO heures (id, date, projet_id, etape_id, description, plages, heures_c, heures_nc, trajet, deplacement, source, cle_import) VALUES (3, '2026-11-02', NULL, NULL, 'Comptabilité', '', 0, 1250, '', 0, NULL, NULL);
INSERT INTO heures (id, date, projet_id, etape_id, description, plages, heures_c, heures_nc, trajet, deplacement, source, cle_import) VALUES (4, '2026-11-10', 1, 3, 'Travail', '', 2250, 0, '', 0, NULL, NULL);
INSERT INTO heures (id, date, projet_id, etape_id, description, plages, heures_c, heures_nc, trajet, deplacement, source, cle_import) VALUES (5, '2026-12-15', 1, NULL, 'Retouche après facture', '', 1000, 0, '', 0, NULL, NULL);
INSERT INTO heures (id, date, projet_id, etape_id, description, plages, heures_c, heures_nc, trajet, deplacement, source, cle_import) VALUES (6, '2026-11-02', 4, NULL, 'Travail', '', 4000, 0, '', 0, NULL, NULL);
INSERT INTO heures (id, date, projet_id, etape_id, description, plages, heures_c, heures_nc, trajet, deplacement, source, cle_import) VALUES (7, '2026-11-02', 4, NULL, 'Travail', '', 2000, 0, '', 0, NULL, NULL);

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
INSERT INTO pieces (id, numero, type, rang, version, client_id, projet_id, statut, date, delai_jours, echeance, reference, objet, texte, phrase_fin, rabais_type, rabais_valeur, rabais_libelle, arrondi, joindre_heures, montrer_nc, base_heures, etapes_choisies, corrige_id, total_cents, contenu, emise_le, pdf_fichier, pdf_sha256, source, cle_import) VALUES (1, '40', 'DA', 1, 1, 1, 1, 'emise', '2026-12-23', 10, '2027-01-02', 'INV - A - 12345 - AC', 'Famille Dupont-Test - Bulle - Cuisine', '', 'En vous remerciant pour votre confiance', 'aucun', 0, 'Rabais', '5ct', 1, 1, 1, '[1]', NULL, 37000, '{"brouillon":false,"nom":"F40 DA1","numero":"40","type":"DA","rang":1,"version":1,"horsProjet":false,"emetteur":{"nom":"Alex Exemple","rue":"Rue du Rabot","numeroRue":"7","npa":"1000","localite":"Lausanne","pays":"CH","telephone":"021 000 00 00","email":"alex@exemple.ch","ide":""},"banque":{"nom":"Alex Exemple et Sam Modèle","rue":"Rue du Rabot","numeroRue":"7","npa":"1000","localite":"Lausanne","pays":"CH","iban":"CH93 0076 2011 6238 5295 7"},"destinataire":{"nom":"Menuiserie Inventée SA","rue":"Chemin des Copeaux","numeroRue":"12b","npa":"1700","localite":"Fribourg","pays":"CH"},"date":"2026-12-23","delaiJours":10,"echeance":"2027-01-02","reference":"INV - A - 12345 - AC","objet":"Famille Dupont-Test - Bulle - Cuisine","texte":"","phraseFin":"En vous remerciant pour votre confiance","mentionTva":"montant non soumis à la TVA","lignes":[{"type":"titre","acompte":false,"description":"Etape 1  ...> Validation plans","unite":"","quantite":0,"prix":0,"total":0},{"type":"ligne","acompte":false,"description":"Prestation technique","unite":"hr","quantite":3500,"prix":10000,"total":35000},{"type":"ligne","acompte":false,"description":"Déplacement","unite":"bloc","quantite":500,"prix":4000,"total":2000}],"rabaisLibelle":"Rabais","totaux":{"sousTotal":37000,"rabais":0,"travaux":37000,"acomptes":0,"arrondi":0,"total":37000},"acomptesPrecedents":[],"avoirSur":null,"messageQr":"F40 DA1 - INV - A - 12345 - AC","decompte":{"chantier":"12345 Famille Dupont-Test - Bulle - Cuisine","reference":"INV - A - 12345 - AC","tarifHoraire":10000,"tarifDeplacement":4000,"montrerNc":true,"etapes":[{"titre":"Etape 1  ...> Validation plans","lignes":[{"date":"2026-11-02","description":"Travail","heuresC":3500,"heuresNc":500,"trajet":"Atelier - Bulle","deplacement":500,"tarifHoraire":10000,"tarifDeplacement":4000}]},{"titre":"Etape 2  ...> Production","lignes":[{"date":"2026-11-03","description":"Travail","heuresC":8000,"heuresNc":0,"trajet":"","deplacement":0,"tarifHoraire":10000,"tarifDeplacement":4000}]},{"titre":"Etape 3  ...> Fin de pose","lignes":[]},{"titre":"Etape 4  ...> Facturation","lignes":[]}]}}', '2026-12-23T16:15:04.006Z', 'factures/2026/F40_INV_DA1_12345_Famille Dupont-Test.pdf', 'c809dc290fd8b3b283767957c29abbba40e246118d0f6a3a4f9f8cb9ea2c6890', NULL, NULL);
INSERT INTO pieces (id, numero, type, rang, version, client_id, projet_id, statut, date, delai_jours, echeance, reference, objet, texte, phrase_fin, rabais_type, rabais_valeur, rabais_libelle, arrondi, joindre_heures, montrer_nc, base_heures, etapes_choisies, corrige_id, total_cents, contenu, emise_le, pdf_fichier, pdf_sha256, source, cle_import) VALUES (2, '40', 'FF', 1, 1, 1, 1, 'remplacee', '2026-12-23', 10, '2027-01-02', 'INV - A - 12345 - AC', 'Famille Dupont-Test - Bulle - Cuisine', '', 'En vous remerciant pour votre confiance', 'aucun', 0, 'Rabais', '5ct', 1, 1, 1, NULL, NULL, 102500, '{"brouillon":false,"nom":"F40 FF","numero":"40","type":"FF","rang":1,"version":1,"horsProjet":false,"emetteur":{"nom":"Alex Exemple","rue":"Rue du Rabot","numeroRue":"7","npa":"1000","localite":"Lausanne","pays":"CH","telephone":"021 000 00 00","email":"alex@exemple.ch","ide":""},"banque":{"nom":"Alex Exemple et Sam Modèle","rue":"Rue du Rabot","numeroRue":"7","npa":"1000","localite":"Lausanne","pays":"CH","iban":"CH93 0076 2011 6238 5295 7"},"destinataire":{"nom":"Menuiserie Inventée SA","rue":"Chemin des Copeaux","numeroRue":"12b","npa":"1700","localite":"Fribourg","pays":"CH"},"date":"2026-12-23","delaiJours":10,"echeance":"2027-01-02","reference":"INV - A - 12345 - AC","objet":"Famille Dupont-Test - Bulle - Cuisine","texte":"","phraseFin":"En vous remerciant pour votre confiance","mentionTva":"montant non soumis à la TVA","lignes":[{"type":"titre","acompte":false,"description":"Etape 1  ...> Validation plans","unite":"","quantite":0,"prix":0,"total":0},{"type":"ligne","acompte":false,"description":"Prestation technique","unite":"hr","quantite":3500,"prix":10000,"total":35000},{"type":"ligne","acompte":false,"description":"Déplacement","unite":"bloc","quantite":500,"prix":4000,"total":2000},{"type":"titre","acompte":false,"description":"Etape 2  ...> Production","unite":"","quantite":0,"prix":0,"total":0},{"type":"ligne","acompte":false,"description":"Prestation technique","unite":"hr","quantite":8000,"prix":10000,"total":80000},{"type":"titre","acompte":false,"description":"Etape 3  ...> Fin de pose","unite":"","quantite":0,"prix":0,"total":0},{"type":"ligne","acompte":false,"description":"Prestation technique","unite":"hr","quantite":2250,"prix":10000,"total":22500},{"type":"titre","acompte":false,"description":"Etape 4  ...> Facturation","unite":"","quantite":0,"prix":0,"total":0},{"type":"ligne","acompte":false,"description":"Prestation technique","unite":"hr","quantite":0,"prix":10000,"total":0},{"type":"ligne","acompte":true,"description":"Moins: Demande d''acompte n°1 (DA1)","unite":"","quantite":1000,"prix":-37000,"total":-37000}],"rabaisLibelle":"Rabais","totaux":{"sousTotal":139500,"rabais":0,"travaux":139500,"acomptes":-37000,"arrondi":0,"total":102500},"acomptesPrecedents":[],"avoirSur":null,"messageQr":"F40 FF - INV - A - 12345 - AC","decompte":{"chantier":"12345 Famille Dupont-Test - Bulle - Cuisine","reference":"INV - A - 12345 - AC","tarifHoraire":10000,"tarifDeplacement":4000,"montrerNc":true,"etapes":[{"titre":"Etape 1  ...> Validation plans","lignes":[{"date":"2026-11-02","description":"Travail","heuresC":3500,"heuresNc":500,"trajet":"Atelier - Bulle","deplacement":500,"tarifHoraire":10000,"tarifDeplacement":4000}]},{"titre":"Etape 2  ...> Production","lignes":[{"date":"2026-11-03","description":"Travail","heuresC":8000,"heuresNc":0,"trajet":"","deplacement":0,"tarifHoraire":10000,"tarifDeplacement":4000}]},{"titre":"Etape 3  ...> Fin de pose","lignes":[{"date":"2026-11-10","description":"Travail","heuresC":2250,"heuresNc":0,"trajet":"","deplacement":0,"tarifHoraire":10000,"tarifDeplacement":4000}]},{"titre":"Etape 4  ...> Facturation","lignes":[]}]}}', '2026-12-23T16:15:04.048Z', 'factures/2026/F40_INV_FF_12345_Famille Dupont-Test.pdf', 'fdf675815a5aae4b59dbb468456b79a224db17973c44aa92d1be94d319bf5310', NULL, NULL);
INSERT INTO pieces (id, numero, type, rang, version, client_id, projet_id, statut, date, delai_jours, echeance, reference, objet, texte, phrase_fin, rabais_type, rabais_valeur, rabais_libelle, arrondi, joindre_heures, montrer_nc, base_heures, etapes_choisies, corrige_id, total_cents, contenu, emise_le, pdf_fichier, pdf_sha256, source, cle_import) VALUES (3, '40', 'FF', 1, 2, 1, 1, 'emise', '2026-12-23', 10, '2027-01-02', 'INV - A - 12345 - AC', 'Famille Dupont-Test - Bulle - Cuisine', '', 'En vous remerciant pour votre confiance', 'aucun', 0, 'Rabais', '5ct', 1, 1, 1, NULL, 2, 102500, '{"brouillon":false,"nom":"F40 FF (version 2)","numero":"40","type":"FF","rang":1,"version":2,"horsProjet":false,"emetteur":{"nom":"Alex Exemple","rue":"Rue du Rabot","numeroRue":"7","npa":"1000","localite":"Lausanne","pays":"CH","telephone":"021 000 00 00","email":"alex@exemple.ch","ide":""},"banque":{"nom":"Alex Exemple et Sam Modèle","rue":"Rue du Rabot","numeroRue":"7","npa":"1000","localite":"Lausanne","pays":"CH","iban":"CH93 0076 2011 6238 5295 7"},"destinataire":{"nom":"Menuiserie Inventée SA","rue":"Chemin des Copeaux","numeroRue":"12b","npa":"1700","localite":"Fribourg","pays":"CH"},"date":"2026-12-23","delaiJours":10,"echeance":"2027-01-02","reference":"INV - A - 12345 - AC","objet":"Famille Dupont-Test - Bulle - Cuisine","texte":"","phraseFin":"En vous remerciant pour votre confiance","mentionTva":"montant non soumis à la TVA","lignes":[{"type":"titre","acompte":false,"description":"Etape 1  ...> Validation plans","unite":"","quantite":0,"prix":0,"total":0},{"type":"ligne","acompte":false,"description":"Prestation technique","unite":"hr","quantite":3500,"prix":10000,"total":35000},{"type":"ligne","acompte":false,"description":"Déplacement","unite":"bloc","quantite":500,"prix":4000,"total":2000},{"type":"titre","acompte":false,"description":"Etape 2  ...> Production","unite":"","quantite":0,"prix":0,"total":0},{"type":"ligne","acompte":false,"description":"Prestation technique","unite":"hr","quantite":8000,"prix":10000,"total":80000},{"type":"titre","acompte":false,"description":"Etape 3  ...> Fin de pose","unite":"","quantite":0,"prix":0,"total":0},{"type":"ligne","acompte":false,"description":"Prestation technique","unite":"hr","quantite":2250,"prix":10000,"total":22500},{"type":"titre","acompte":false,"description":"Etape 4  ...> Facturation","unite":"","quantite":0,"prix":0,"total":0},{"type":"ligne","acompte":false,"description":"Prestation technique","unite":"hr","quantite":0,"prix":10000,"total":0},{"type":"ligne","acompte":true,"description":"Moins: Demande d''acompte n°1 (DA1)","unite":"","quantite":1000,"prix":-37000,"total":-37000}],"rabaisLibelle":"Rabais","totaux":{"sousTotal":139500,"rabais":0,"travaux":139500,"acomptes":-37000,"arrondi":0,"total":102500},"acomptesPrecedents":[],"avoirSur":null,"messageQr":"F40 FF (version 2) - INV - A - 12345 - AC","decompte":{"chantier":"12345 Famille Dupont-Test - Bulle - Cuisine","reference":"INV - A - 12345 - AC","tarifHoraire":10000,"tarifDeplacement":4000,"montrerNc":true,"etapes":[{"titre":"Etape 1  ...> Validation plans","lignes":[{"date":"2026-11-02","description":"Travail","heuresC":3500,"heuresNc":500,"trajet":"Atelier - Bulle","deplacement":500,"tarifHoraire":10000,"tarifDeplacement":4000}]},{"titre":"Etape 2  ...> Production","lignes":[{"date":"2026-11-03","description":"Travail","heuresC":8000,"heuresNc":0,"trajet":"","deplacement":0,"tarifHoraire":10000,"tarifDeplacement":4000}]},{"titre":"Etape 3  ...> Fin de pose","lignes":[{"date":"2026-11-10","description":"Travail","heuresC":2250,"heuresNc":0,"trajet":"","deplacement":0,"tarifHoraire":10000,"tarifDeplacement":4000}]},{"titre":"Etape 4  ...> Facturation","lignes":[]}]}}', '2026-12-23T16:15:04.075Z', 'factures/2026/F40_INV_FF_12345_Famille Dupont-Test_v2.pdf', 'ba45a1c26ffa9b66932e98a401dcba628dc169921a4159e20a1af8569a7a893e', NULL, NULL);
INSERT INTO pieces (id, numero, type, rang, version, client_id, projet_id, statut, date, delai_jours, echeance, reference, objet, texte, phrase_fin, rabais_type, rabais_valeur, rabais_libelle, arrondi, joindre_heures, montrer_nc, base_heures, etapes_choisies, corrige_id, total_cents, contenu, emise_le, pdf_fichier, pdf_sha256, source, cle_import) VALUES (4, '40', 'AV', 1, 1, 1, 1, 'emise', '2026-12-23', 0, '2026-12-23', 'INV - A - 12345 - AC', 'Famille Dupont-Test - Bulle - Cuisine', '', '', 'aucun', 0, 'Rabais', 'aucun', 0, 1, 0, NULL, 3, 102500, '{"brouillon":false,"nom":"F40 AV1","numero":"40","type":"AV","rang":1,"version":1,"horsProjet":false,"emetteur":{"nom":"Alex Exemple","rue":"Rue du Rabot","numeroRue":"7","npa":"1000","localite":"Lausanne","pays":"CH","telephone":"021 000 00 00","email":"alex@exemple.ch","ide":""},"banque":{"nom":"Alex Exemple et Sam Modèle","rue":"Rue du Rabot","numeroRue":"7","npa":"1000","localite":"Lausanne","pays":"CH","iban":"CH93 0076 2011 6238 5295 7"},"destinataire":{"nom":"Menuiserie Inventée SA","rue":"Chemin des Copeaux","numeroRue":"12b","npa":"1700","localite":"Fribourg","pays":"CH"},"date":"2026-12-23","delaiJours":0,"echeance":"2026-12-23","reference":"INV - A - 12345 - AC","objet":"Famille Dupont-Test - Bulle - Cuisine","texte":"","phraseFin":"","mentionTva":"montant non soumis à la TVA","lignes":[{"type":"ligne","acompte":false,"description":"Avoir sur F40 FF (version 2) du 23.12.2026","unite":"forfait","quantite":1000,"prix":102500,"total":102500}],"rabaisLibelle":"Rabais","totaux":{"sousTotal":102500,"rabais":0,"travaux":102500,"acomptes":0,"arrondi":0,"total":102500},"acomptesPrecedents":[],"avoirSur":"F40 FF (version 2) du 23.12.2026","messageQr":"F40 AV1 - INV - A - 12345 - AC","decompte":null}', '2026-12-23T16:15:04.085Z', 'factures/2026/F40_INV_AV1_12345_Famille Dupont-Test.pdf', '46744f1782fd144ae7fba6402a5972e8884e5a1deb9fd9504eda7c1785333269', NULL, NULL);
INSERT INTO pieces (id, numero, type, rang, version, client_id, projet_id, statut, date, delai_jours, echeance, reference, objet, texte, phrase_fin, rabais_type, rabais_valeur, rabais_libelle, arrondi, joindre_heures, montrer_nc, base_heures, etapes_choisies, corrige_id, total_cents, contenu, emise_le, pdf_fichier, pdf_sha256, source, cle_import) VALUES (5, '41', 'DA', 1, 1, 2, 2, 'brouillon', NULL, 30, NULL, 'INV - A - 12345 - AC', 'Bulle - Bibliothèque', '', 'En vous remerciant pour votre confiance', 'aucun', 0, 'Rabais', '5ct', 0, 1, 0, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL);
INSERT INTO pieces (id, numero, type, rang, version, client_id, projet_id, statut, date, delai_jours, echeance, reference, objet, texte, phrase_fin, rabais_type, rabais_valeur, rabais_libelle, arrondi, joindre_heures, montrer_nc, base_heures, etapes_choisies, corrige_id, total_cents, contenu, emise_le, pdf_fichier, pdf_sha256, source, cle_import) VALUES (6, '40', 'FF', 1, 1, 3, NULL, 'emise', '2025-03-01', 30, '2025-03-31', '', '', '', '', 'aucun', 0, 'Rabais', 'aucun', 0, 1, 0, NULL, NULL, 12345, NULL, NULL, NULL, NULL, 'Exemple.xlsx', 'f1');
INSERT INTO pieces (id, numero, type, rang, version, client_id, projet_id, statut, date, delai_jours, echeance, reference, objet, texte, phrase_fin, rabais_type, rabais_valeur, rabais_libelle, arrondi, joindre_heures, montrer_nc, base_heures, etapes_choisies, corrige_id, total_cents, contenu, emise_le, pdf_fichier, pdf_sha256, source, cle_import) VALUES (7, '42', 'DA', 1, 1, 4, 4, 'emise', '2026-12-23', 30, '2027-01-22', 'INV - A - 12345 - AC', 'Famille Dupont-Test - Bulle - Cuisine', '', 'En vous remerciant pour votre confiance', 'aucun', 0, 'Rabais', '5ct', 1, 1, 1, '[null]', NULL, 36000, '{"brouillon":false,"nom":"F42 DA1","numero":"42","type":"DA","rang":1,"version":1,"horsProjet":false,"emetteur":{"nom":"Alex Exemple","rue":"Rue du Rabot","numeroRue":"7","npa":"1000","localite":"Lausanne","pays":"CH","telephone":"021 000 00 00","email":"alex@exemple.ch","ide":""},"banque":{"nom":"Alex Exemple et Sam Modèle","rue":"Rue du Rabot","numeroRue":"7","npa":"1000","localite":"Lausanne","pays":"CH","iban":"CH93 0076 2011 6238 5295 7"},"destinataire":{"nom":"Client au Tarif Changé","rue":"Chemin des Copeaux","numeroRue":"12b","npa":"1700","localite":"Fribourg","pays":"CH"},"date":"2026-12-23","delaiJours":30,"echeance":"2027-01-22","reference":"INV - A - 12345 - AC","objet":"Famille Dupont-Test - Bulle - Cuisine","texte":"","phraseFin":"En vous remerciant pour votre confiance","mentionTva":"montant non soumis à la TVA","lignes":[{"type":"titre","acompte":false,"description":"Autres travaux","unite":"","quantite":0,"prix":0,"total":0},{"type":"ligne","acompte":false,"description":"Prestation technique","unite":"hr","quantite":4000,"prix":9000,"total":36000}],"rabaisLibelle":"Rabais","totaux":{"sousTotal":36000,"rabais":0,"travaux":36000,"acomptes":0,"arrondi":0,"total":36000},"acomptesPrecedents":[],"avoirSur":null,"messageQr":"F42 DA1 - INV - A - 12345 - AC","decompte":{"chantier":"54321 Famille Dupont-Test - Bulle - Cuisine","reference":"INV - A - 12345 - AC","tarifHoraire":9000,"tarifDeplacement":4000,"montrerNc":true,"etapes":[{"titre":"Etape 1  ...> Validation plans","lignes":[]},{"titre":"Etape 2  ...> Production","lignes":[]},{"titre":"Etape 3  ...> Fin de pose","lignes":[]},{"titre":"Etape 4  ...> Facturation","lignes":[]},{"titre":"Autres travaux","lignes":[{"date":"2026-11-02","description":"Travail","heuresC":4000,"heuresNc":0,"trajet":"","deplacement":0,"tarifHoraire":9000,"tarifDeplacement":4000}]}]}}', '2026-12-23T16:15:04.159Z', 'factures/2026/F42_INV_DA1_54321_Famille Dupont-Test.pdf', 'f7afc13b0882bd7eeee1b3bb74c0002c8a4db212c9609cd8e4001e3b87b6952b', NULL, NULL);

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
  quantite_notee INTEGER, devis_id INTEGER REFERENCES devis(id),
  CHECK ((origine = 'acompte') = (acompte_id IS NOT NULL))
) STRICT;
INSERT INTO lignes (id, piece_id, position, type, description, unite, quantite, prix, origine, etape_id, acompte_id, modifiee, quantite_notee, devis_id) VALUES (1, 1, 0, 'titre', 'Etape 1  ...> Validation plans', '', 0, 0, 'etape', 1, NULL, 0, NULL, NULL);
INSERT INTO lignes (id, piece_id, position, type, description, unite, quantite, prix, origine, etape_id, acompte_id, modifiee, quantite_notee, devis_id) VALUES (2, 1, 1, 'ligne', 'Prestation technique', 'hr', 3500, 10000, 'heures', 1, NULL, 0, 3500, NULL);
INSERT INTO lignes (id, piece_id, position, type, description, unite, quantite, prix, origine, etape_id, acompte_id, modifiee, quantite_notee, devis_id) VALUES (3, 1, 2, 'ligne', 'Déplacement', 'bloc', 500, 4000, 'deplacement', 1, NULL, 0, 500, NULL);
INSERT INTO lignes (id, piece_id, position, type, description, unite, quantite, prix, origine, etape_id, acompte_id, modifiee, quantite_notee, devis_id) VALUES (4, 2, 0, 'titre', 'Etape 1  ...> Validation plans', '', 0, 0, 'etape', 1, NULL, 0, NULL, NULL);
INSERT INTO lignes (id, piece_id, position, type, description, unite, quantite, prix, origine, etape_id, acompte_id, modifiee, quantite_notee, devis_id) VALUES (5, 2, 1, 'ligne', 'Prestation technique', 'hr', 3500, 10000, 'heures', 1, NULL, 0, 3500, NULL);
INSERT INTO lignes (id, piece_id, position, type, description, unite, quantite, prix, origine, etape_id, acompte_id, modifiee, quantite_notee, devis_id) VALUES (6, 2, 2, 'ligne', 'Déplacement', 'bloc', 500, 4000, 'deplacement', 1, NULL, 0, 500, NULL);
INSERT INTO lignes (id, piece_id, position, type, description, unite, quantite, prix, origine, etape_id, acompte_id, modifiee, quantite_notee, devis_id) VALUES (7, 2, 3, 'titre', 'Etape 2  ...> Production', '', 0, 0, 'etape', 2, NULL, 0, NULL, NULL);
INSERT INTO lignes (id, piece_id, position, type, description, unite, quantite, prix, origine, etape_id, acompte_id, modifiee, quantite_notee, devis_id) VALUES (8, 2, 4, 'ligne', 'Prestation technique', 'hr', 8000, 10000, 'heures', 2, NULL, 0, 8000, NULL);
INSERT INTO lignes (id, piece_id, position, type, description, unite, quantite, prix, origine, etape_id, acompte_id, modifiee, quantite_notee, devis_id) VALUES (9, 2, 5, 'titre', 'Etape 3  ...> Fin de pose', '', 0, 0, 'etape', 3, NULL, 0, NULL, NULL);
INSERT INTO lignes (id, piece_id, position, type, description, unite, quantite, prix, origine, etape_id, acompte_id, modifiee, quantite_notee, devis_id) VALUES (10, 2, 6, 'ligne', 'Prestation technique', 'hr', 2250, 10000, 'heures', 3, NULL, 0, 2250, NULL);
INSERT INTO lignes (id, piece_id, position, type, description, unite, quantite, prix, origine, etape_id, acompte_id, modifiee, quantite_notee, devis_id) VALUES (11, 2, 7, 'titre', 'Etape 4  ...> Facturation', '', 0, 0, 'etape', 4, NULL, 0, NULL, NULL);
INSERT INTO lignes (id, piece_id, position, type, description, unite, quantite, prix, origine, etape_id, acompte_id, modifiee, quantite_notee, devis_id) VALUES (12, 2, 8, 'ligne', 'Prestation technique', 'hr', 0, 10000, 'heures', 4, NULL, 0, 0, NULL);
INSERT INTO lignes (id, piece_id, position, type, description, unite, quantite, prix, origine, etape_id, acompte_id, modifiee, quantite_notee, devis_id) VALUES (13, 2, 9, 'ligne', 'Moins: Demande d''acompte n°1 (DA1)', '', 1000, -37000, 'acompte', NULL, 1, 0, NULL, NULL);
INSERT INTO lignes (id, piece_id, position, type, description, unite, quantite, prix, origine, etape_id, acompte_id, modifiee, quantite_notee, devis_id) VALUES (14, 3, 0, 'titre', 'Etape 1  ...> Validation plans', '', 0, 0, 'etape', 1, NULL, 0, NULL, NULL);
INSERT INTO lignes (id, piece_id, position, type, description, unite, quantite, prix, origine, etape_id, acompte_id, modifiee, quantite_notee, devis_id) VALUES (15, 3, 1, 'ligne', 'Prestation technique', 'hr', 3500, 10000, 'heures', 1, NULL, 0, 3500, NULL);
INSERT INTO lignes (id, piece_id, position, type, description, unite, quantite, prix, origine, etape_id, acompte_id, modifiee, quantite_notee, devis_id) VALUES (16, 3, 2, 'ligne', 'Déplacement', 'bloc', 500, 4000, 'deplacement', 1, NULL, 0, 500, NULL);
INSERT INTO lignes (id, piece_id, position, type, description, unite, quantite, prix, origine, etape_id, acompte_id, modifiee, quantite_notee, devis_id) VALUES (17, 3, 3, 'titre', 'Etape 2  ...> Production', '', 0, 0, 'etape', 2, NULL, 0, NULL, NULL);
INSERT INTO lignes (id, piece_id, position, type, description, unite, quantite, prix, origine, etape_id, acompte_id, modifiee, quantite_notee, devis_id) VALUES (18, 3, 4, 'ligne', 'Prestation technique', 'hr', 8000, 10000, 'heures', 2, NULL, 0, 8000, NULL);
INSERT INTO lignes (id, piece_id, position, type, description, unite, quantite, prix, origine, etape_id, acompte_id, modifiee, quantite_notee, devis_id) VALUES (19, 3, 5, 'titre', 'Etape 3  ...> Fin de pose', '', 0, 0, 'etape', 3, NULL, 0, NULL, NULL);
INSERT INTO lignes (id, piece_id, position, type, description, unite, quantite, prix, origine, etape_id, acompte_id, modifiee, quantite_notee, devis_id) VALUES (20, 3, 6, 'ligne', 'Prestation technique', 'hr', 2250, 10000, 'heures', 3, NULL, 0, 2250, NULL);
INSERT INTO lignes (id, piece_id, position, type, description, unite, quantite, prix, origine, etape_id, acompte_id, modifiee, quantite_notee, devis_id) VALUES (21, 3, 7, 'titre', 'Etape 4  ...> Facturation', '', 0, 0, 'etape', 4, NULL, 0, NULL, NULL);
INSERT INTO lignes (id, piece_id, position, type, description, unite, quantite, prix, origine, etape_id, acompte_id, modifiee, quantite_notee, devis_id) VALUES (22, 3, 8, 'ligne', 'Prestation technique', 'hr', 0, 10000, 'heures', 4, NULL, 0, 0, NULL);
INSERT INTO lignes (id, piece_id, position, type, description, unite, quantite, prix, origine, etape_id, acompte_id, modifiee, quantite_notee, devis_id) VALUES (23, 3, 9, 'ligne', 'Moins: Demande d''acompte n°1 (DA1)', '', 1000, -37000, 'acompte', NULL, 1, 0, NULL, NULL);
INSERT INTO lignes (id, piece_id, position, type, description, unite, quantite, prix, origine, etape_id, acompte_id, modifiee, quantite_notee, devis_id) VALUES (24, 4, 0, 'ligne', 'Avoir sur F40 FF (version 2) du 23.12.2026', 'forfait', 1000, 102500, 'libre', NULL, NULL, 0, NULL, NULL);
INSERT INTO lignes (id, piece_id, position, type, description, unite, quantite, prix, origine, etape_id, acompte_id, modifiee, quantite_notee, devis_id) VALUES (25, 5, 0, 'ligne', 'Acompte', 'forfait', 1000, 150000, 'libre', NULL, NULL, 0, NULL, NULL);
INSERT INTO lignes (id, piece_id, position, type, description, unite, quantite, prix, origine, etape_id, acompte_id, modifiee, quantite_notee, devis_id) VALUES (26, 6, 0, 'ligne', 'Pose', '', 1000, 12345, 'libre', NULL, NULL, 0, NULL, NULL);
INSERT INTO lignes (id, piece_id, position, type, description, unite, quantite, prix, origine, etape_id, acompte_id, modifiee, quantite_notee, devis_id) VALUES (27, 7, 0, 'titre', 'Autres travaux', '', 0, 0, 'etape', NULL, NULL, 0, NULL, NULL);
INSERT INTO lignes (id, piece_id, position, type, description, unite, quantite, prix, origine, etape_id, acompte_id, modifiee, quantite_notee, devis_id) VALUES (28, 7, 1, 'ligne', 'Prestation technique', 'hr', 4000, 9000, 'heures', NULL, NULL, 0, 4000, NULL);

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
, tarif_horaire INTEGER NOT NULL DEFAULT 0, tarif_deplacement INTEGER NOT NULL DEFAULT 0) STRICT;
INSERT INTO piece_heures (id, piece_id, heure_id, facturee, date, etape_id, description, heures_c, heures_nc, trajet, deplacement, tarif_horaire, tarif_deplacement) VALUES (1, 1, 1, 1, '2026-11-02', 1, 'Travail', 3500, 500, 'Atelier - Bulle', 500, 10000, 4000);
INSERT INTO piece_heures (id, piece_id, heure_id, facturee, date, etape_id, description, heures_c, heures_nc, trajet, deplacement, tarif_horaire, tarif_deplacement) VALUES (2, 1, 2, 0, '2026-11-03', 2, 'Travail', 8000, 0, '', 0, 10000, 4000);
INSERT INTO piece_heures (id, piece_id, heure_id, facturee, date, etape_id, description, heures_c, heures_nc, trajet, deplacement, tarif_horaire, tarif_deplacement) VALUES (3, 2, 1, 1, '2026-11-02', 1, 'Travail', 3500, 500, 'Atelier - Bulle', 500, 10000, 4000);
INSERT INTO piece_heures (id, piece_id, heure_id, facturee, date, etape_id, description, heures_c, heures_nc, trajet, deplacement, tarif_horaire, tarif_deplacement) VALUES (4, 2, 2, 1, '2026-11-03', 2, 'Travail', 8000, 0, '', 0, 10000, 4000);
INSERT INTO piece_heures (id, piece_id, heure_id, facturee, date, etape_id, description, heures_c, heures_nc, trajet, deplacement, tarif_horaire, tarif_deplacement) VALUES (5, 2, 4, 1, '2026-11-10', 3, 'Travail', 2250, 0, '', 0, 10000, 4000);
INSERT INTO piece_heures (id, piece_id, heure_id, facturee, date, etape_id, description, heures_c, heures_nc, trajet, deplacement, tarif_horaire, tarif_deplacement) VALUES (6, 3, 1, 1, '2026-11-02', 1, 'Travail', 3500, 500, 'Atelier - Bulle', 500, 10000, 4000);
INSERT INTO piece_heures (id, piece_id, heure_id, facturee, date, etape_id, description, heures_c, heures_nc, trajet, deplacement, tarif_horaire, tarif_deplacement) VALUES (7, 3, 2, 1, '2026-11-03', 2, 'Travail', 8000, 0, '', 0, 10000, 4000);
INSERT INTO piece_heures (id, piece_id, heure_id, facturee, date, etape_id, description, heures_c, heures_nc, trajet, deplacement, tarif_horaire, tarif_deplacement) VALUES (8, 3, 4, 1, '2026-11-10', 3, 'Travail', 2250, 0, '', 0, 10000, 4000);
INSERT INTO piece_heures (id, piece_id, heure_id, facturee, date, etape_id, description, heures_c, heures_nc, trajet, deplacement, tarif_horaire, tarif_deplacement) VALUES (9, 4, 1, 0, '2026-11-02', 1, 'Travail', 3500, 500, 'Atelier - Bulle', 500, 10000, 4000);
INSERT INTO piece_heures (id, piece_id, heure_id, facturee, date, etape_id, description, heures_c, heures_nc, trajet, deplacement, tarif_horaire, tarif_deplacement) VALUES (10, 4, 2, 0, '2026-11-03', 2, 'Travail', 8000, 0, '', 0, 10000, 4000);
INSERT INTO piece_heures (id, piece_id, heure_id, facturee, date, etape_id, description, heures_c, heures_nc, trajet, deplacement, tarif_horaire, tarif_deplacement) VALUES (11, 4, 4, 0, '2026-11-10', 3, 'Travail', 2250, 0, '', 0, 10000, 4000);
INSERT INTO piece_heures (id, piece_id, heure_id, facturee, date, etape_id, description, heures_c, heures_nc, trajet, deplacement, tarif_horaire, tarif_deplacement) VALUES (12, 7, 6, 1, '2026-11-02', NULL, 'Travail', 4000, 0, '', 0, 9000, 4000);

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
INSERT INTO paiements (id, piece_id, date, montant, note, source, cle_import) VALUES (1, 1, '2026-12-01', 10000, 'Virement', NULL, NULL);
INSERT INTO paiements (id, piece_id, date, montant, note, source, cle_import) VALUES (2, 6, NULL, 12345, 'Date inconnue', 'Exemple.xlsx', 'v1');

CREATE TABLE journal (
  id INTEGER PRIMARY KEY,
  quand TEXT NOT NULL,
  objet TEXT NOT NULL,
  objet_id INTEGER NOT NULL,
  action TEXT NOT NULL,
  detail TEXT NOT NULL
) STRICT;
INSERT INTO journal (id, quand, objet, objet_id, action, detail) VALUES (1, '2026-12-23T16:15:03.928Z', 'piece', 1, 'créée', '{"numero":"40","type":"DA"}');
INSERT INTO journal (id, quand, objet, objet_id, action, detail) VALUES (2, '2026-12-23T16:15:04.007Z', 'piece', 1, 'émise', '{"nom":"F40 DA1","total":37000,"date":"2026-12-23"}');
INSERT INTO journal (id, quand, objet, objet_id, action, detail) VALUES (3, '2026-12-23T16:15:04.010Z', 'paiement', 1, 'enregistré', '{"piece":"F40 DA1","montant":10000,"date":"2026-12-01"}');
INSERT INTO journal (id, quand, objet, objet_id, action, detail) VALUES (4, '2026-12-23T16:15:04.014Z', 'piece', 2, 'créée', '{"numero":"40","type":"FF"}');
INSERT INTO journal (id, quand, objet, objet_id, action, detail) VALUES (5, '2026-12-23T16:15:04.048Z', 'piece', 2, 'émise', '{"nom":"F40 FF","total":102500,"date":"2026-12-23"}');
INSERT INTO journal (id, quand, objet, objet_id, action, detail) VALUES (6, '2026-12-23T16:15:04.051Z', 'piece', 3, 'correction préparée', '{"corrige":"F40 FF"}');
INSERT INTO journal (id, quand, objet, objet_id, action, detail) VALUES (7, '2026-12-23T16:15:04.075Z', 'piece', 3, 'émise', '{"nom":"F40 FF (version 2)","total":102500,"date":"2026-12-23"}');
INSERT INTO journal (id, quand, objet, objet_id, action, detail) VALUES (8, '2026-12-23T16:15:04.085Z', 'piece', 4, 'émise', '{"nom":"F40 AV1","total":102500,"date":"2026-12-23"}');
INSERT INTO journal (id, quand, objet, objet_id, action, detail) VALUES (9, '2026-12-23T16:15:04.089Z', 'piece', 5, 'créée', '{"numero":"41","type":"DA"}');
INSERT INTO journal (id, quand, objet, objet_id, action, detail) VALUES (10, '2026-12-23T16:15:04.092Z', 'devis', 1, 'créé', '{}');
INSERT INTO journal (id, quand, objet, objet_id, action, detail) VALUES (11, '2026-12-23T16:15:04.104Z', 'devis', 1, 'émis', '{"nom":"Devis 26-01","total":150000,"date":"2026-12-23"}');
INSERT INTO journal (id, quand, objet, objet_id, action, detail) VALUES (12, '2026-12-23T16:15:04.107Z', 'devis', 2, 'nouvelle version préparée', '{"corrige":"Devis 26-01"}');
INSERT INTO journal (id, quand, objet, objet_id, action, detail) VALUES (13, '2026-12-23T16:15:04.115Z', 'devis', 2, 'émis', '{"nom":"Devis 26-01 (version 2)","total":150000,"date":"2026-12-23"}');
INSERT INTO journal (id, quand, objet, objet_id, action, detail) VALUES (14, '2026-12-23T16:15:04.120Z', 'devis', 2, 'accepté', '{"nom":"Devis 26-01 (version 2)","total":150000,"date":"2026-12-20","facturation":"forfait"}');
INSERT INTO journal (id, quand, objet, objet_id, action, detail) VALUES (15, '2026-12-23T16:15:04.126Z', 'devis', 3, 'créé', '{}');
INSERT INTO journal (id, quand, objet, objet_id, action, detail) VALUES (16, '2026-12-23T16:15:04.129Z', 'bilan', 2026, 'enregistré', '{"stockCents":120000,"travauxCents":null,"partPrivee":2500,"remarques":"Stock compté le 31"}');
INSERT INTO journal (id, quand, objet, objet_id, action, detail) VALUES (17, '2026-12-23T16:15:04.137Z', 'piece', 7, 'créée', '{"numero":"42","type":"DA"}');
INSERT INTO journal (id, quand, objet, objet_id, action, detail) VALUES (18, '2026-12-23T16:15:04.159Z', 'piece', 7, 'émise', '{"nom":"F42 DA1","total":36000,"date":"2026-12-23"}');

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
INSERT INTO devis (id, numero, version, client_id, projet_id, statut, date, validite_jours, valable_jusqu, client_final, lieu, objet, reference, type, texte, conditions, phrase_fin, acompte_pourcent, signature, rabais_type, rabais_valeur, rabais_libelle, arrondi, corrige_id, total_cents, contenu, emis_le, pdf_fichier, pdf_sha256, decide_le, accepte_cents, facturation, source, cle_import) VALUES (1, '26-01', 1, 1, NULL, 'remplace', '2026-12-23', 30, '2027-01-22', 'Famille Test', '', 'Armoire', '', 'menuiserie', 'En vous remerciant pour votre demande, nous avons le plaisir de vous transmettre notre offre suivante :', '', 'En nous tenant bien évidemment à disposition pour tout complément d''information.

Meilleures salutations', 0, 1, 'aucun', 0, 'Rabais', '5ct', NULL, 150000, '{"brouillon":false,"nom":"Devis 26-01","numero":"26-01","version":1,"emetteur":{"nom":"Alex Exemple","rue":"Rue du Rabot","numeroRue":"7","npa":"1000","localite":"Lausanne","pays":"CH","telephone":"021 000 00 00","email":"alex@exemple.ch","ide":""},"destinataire":{"nom":"Menuiserie Inventée SA","rue":"Chemin des Copeaux","numeroRue":"12b","npa":"1700","localite":"Fribourg","pays":"CH"},"date":"2026-12-23","validiteJours":30,"valableJusqu":"2027-01-22","concerne":"Famille Test - Armoire","reference":"","texte":"En vous remerciant pour votre demande, nous avons le plaisir de vous transmettre notre offre suivante :","compris":[{"titre":"","montant":150000,"lignes":[{"description":"Caissons","unite":"pc","quantite":2000,"prix":75000,"total":150000}]}],"variantes":[],"options":[{"titre":"Éclairage","montant":19800,"lignes":[{"description":"Lampes","unite":"pc","quantite":2000,"prix":9900,"total":19800}]}],"rabaisLibelle":"Rabais","totaux":{"sousTotal":150000,"rabais":0,"travaux":150000,"acomptes":0,"arrondi":0,"total":150000},"mentionTva":"montant non soumis à la TVA","acomptePourcent":0,"acompteCents":0,"delaiJours":10,"conditions":"","phraseFin":"En nous tenant bien évidemment à disposition pour tout complément d''information.\n\nMeilleures salutations","signature":true}', '2026-12-23T16:15:04.104Z', 'devis/2026/Devis_26-01_INV_Armoire.pdf', '2a73afd7b5284a41e45a78d63f47a043faae8cc46d45d7a91db03a377a2b04fe', NULL, NULL, NULL, NULL, NULL);
INSERT INTO devis (id, numero, version, client_id, projet_id, statut, date, validite_jours, valable_jusqu, client_final, lieu, objet, reference, type, texte, conditions, phrase_fin, acompte_pourcent, signature, rabais_type, rabais_valeur, rabais_libelle, arrondi, corrige_id, total_cents, contenu, emis_le, pdf_fichier, pdf_sha256, decide_le, accepte_cents, facturation, source, cle_import) VALUES (2, '26-01', 2, 1, 3, 'accepte', '2026-12-23', 30, '2027-01-22', 'Famille Test', '', 'Armoire', '', 'menuiserie', 'En vous remerciant pour votre demande, nous avons le plaisir de vous transmettre notre offre suivante :', '', 'En nous tenant bien évidemment à disposition pour tout complément d''information.

Meilleures salutations', 0, 1, 'aucun', 0, 'Rabais', '5ct', 1, 150000, '{"brouillon":false,"nom":"Devis 26-01 (version 2)","numero":"26-01","version":2,"emetteur":{"nom":"Alex Exemple","rue":"Rue du Rabot","numeroRue":"7","npa":"1000","localite":"Lausanne","pays":"CH","telephone":"021 000 00 00","email":"alex@exemple.ch","ide":""},"destinataire":{"nom":"Menuiserie Inventée SA","rue":"Chemin des Copeaux","numeroRue":"12b","npa":"1700","localite":"Fribourg","pays":"CH"},"date":"2026-12-23","validiteJours":30,"valableJusqu":"2027-01-22","concerne":"Famille Test - Armoire","reference":"","texte":"En vous remerciant pour votre demande, nous avons le plaisir de vous transmettre notre offre suivante :","compris":[{"titre":"","montant":150000,"lignes":[{"description":"Caissons","unite":"pc","quantite":2000,"prix":75000,"total":150000}]}],"variantes":[],"options":[{"titre":"Éclairage","montant":19800,"lignes":[{"description":"Lampes","unite":"pc","quantite":2000,"prix":9900,"total":19800}]}],"rabaisLibelle":"Rabais","totaux":{"sousTotal":150000,"rabais":0,"travaux":150000,"acomptes":0,"arrondi":0,"total":150000},"mentionTva":"montant non soumis à la TVA","acomptePourcent":0,"acompteCents":0,"delaiJours":10,"conditions":"","phraseFin":"En nous tenant bien évidemment à disposition pour tout complément d''information.\n\nMeilleures salutations","signature":true}', '2026-12-23T16:15:04.114Z', 'devis/2026/Devis_26-01_INV_Armoire_v2.pdf', '770a8c824b3aa14e7456e3f4205d3e3e17adb0799628eaf5c2d03f6f0274ff66', '2026-12-20', 150000, 'forfait', NULL, NULL);
INSERT INTO devis (id, numero, version, client_id, projet_id, statut, date, validite_jours, valable_jusqu, client_final, lieu, objet, reference, type, texte, conditions, phrase_fin, acompte_pourcent, signature, rabais_type, rabais_valeur, rabais_libelle, arrondi, corrige_id, total_cents, contenu, emis_le, pdf_fichier, pdf_sha256, decide_le, accepte_cents, facturation, source, cle_import) VALUES (3, '26-02', 1, 1, 1, 'brouillon', NULL, 30, NULL, 'Famille Dupont-Test', 'Bulle', 'Cuisine', 'INV - A - 12345 - AC', 'technique', 'En vous remerciant pour votre demande, nous avons le plaisir de vous transmettre notre offre suivante :', '', 'En nous tenant bien évidemment à disposition pour tout complément d''information.

Meilleures salutations', 0, 1, 'aucun', 0, 'Rabais', '5ct', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL);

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
INSERT INTO devis_lignes (id, devis_id, position, type, description, unite, quantite, prix, choix, retenu) VALUES (1, 1, 0, 'ligne', 'Caissons', 'pc', 2000, 75000, 'compris', 0);
INSERT INTO devis_lignes (id, devis_id, position, type, description, unite, quantite, prix, choix, retenu) VALUES (2, 1, 1, 'titre', 'Éclairage', '', 0, 0, 'option', 0);
INSERT INTO devis_lignes (id, devis_id, position, type, description, unite, quantite, prix, choix, retenu) VALUES (3, 1, 2, 'ligne', 'Lampes', 'pc', 2000, 9900, 'compris', 0);
INSERT INTO devis_lignes (id, devis_id, position, type, description, unite, quantite, prix, choix, retenu) VALUES (4, 2, 0, 'ligne', 'Caissons', 'pc', 2000, 75000, 'compris', 0);
INSERT INTO devis_lignes (id, devis_id, position, type, description, unite, quantite, prix, choix, retenu) VALUES (5, 2, 1, 'titre', 'Éclairage', '', 0, 0, 'option', 0);
INSERT INTO devis_lignes (id, devis_id, position, type, description, unite, quantite, prix, choix, retenu) VALUES (6, 2, 2, 'ligne', 'Lampes', 'pc', 2000, 9900, 'compris', 0);
INSERT INTO devis_lignes (id, devis_id, position, type, description, unite, quantite, prix, choix, retenu) VALUES (7, 3, 0, 'ligne', '', '', 1000, 0, 'compris', 0);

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
INSERT INTO depenses (id, date, numero, montant, categorie, fournisseur, description, justificatif, paye_le, source, cle_import) VALUES (1, '2026-05-04', '12', 45990, 'marchandises', 'Bois Fictif SA', 'Panneaux', 'facture', '2026-05-20', NULL, NULL);
INSERT INTO depenses (id, date, numero, montant, categorie, fournisseur, description, justificatif, paye_le, source, cle_import) VALUES (2, '2026-12-22', '13', -1500, 'marchandises', '', 'Retour', '', NULL, NULL, NULL);

CREATE TABLE bilans (
  annee INTEGER PRIMARY KEY,
  stock_cents INTEGER,
  travaux_cents INTEGER,
  -- Part privée du véhicule, en centièmes de pour cent.
  part_privee INTEGER,
  remarques TEXT NOT NULL DEFAULT ''
) STRICT;
INSERT INTO bilans (annee, stock_cents, travaux_cents, part_privee, remarques) VALUES (2026, 120000, NULL, 2500, 'Stock compté le 31');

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
INSERT INTO conditions (id, projet_id, depuis, mode, tarif_horaire, tarif_deplacement, montant_prevu, archive) VALUES (1, 1, '', 'heures', 10000, 4000, NULL, 0);
INSERT INTO conditions (id, projet_id, depuis, mode, tarif_horaire, tarif_deplacement, montant_prevu, archive) VALUES (2, 2, '', 'forfait', 10000, 4000, 480050, 0);
INSERT INTO conditions (id, projet_id, depuis, mode, tarif_horaire, tarif_deplacement, montant_prevu, archive) VALUES (3, 3, '', 'forfait', 10000, 4000, NULL, 0);
INSERT INTO conditions (id, projet_id, depuis, mode, tarif_horaire, tarif_deplacement, montant_prevu, archive) VALUES (4, 4, '', 'heures', 9000, 4000, NULL, 0);
INSERT INTO conditions (id, projet_id, depuis, mode, tarif_horaire, tarif_deplacement, montant_prevu, archive) VALUES (5, 4, '2026-12-23', 'heures', 10000, 4000, NULL, 0);

CREATE INDEX projets_client ON projets(client_id);

CREATE INDEX etapes_projet ON etapes(projet_id, position);

CREATE INDEX heures_date ON heures(date);

CREATE INDEX heures_projet ON heures(projet_id, date);

CREATE UNIQUE INDEX pieces_nom ON pieces(numero, type, rang, version) WHERE cle_import IS NULL;

CREATE INDEX pieces_projet ON pieces(projet_id);

CREATE INDEX pieces_client ON pieces(client_id);

CREATE INDEX pieces_date ON pieces(date);

CREATE INDEX lignes_piece ON lignes(piece_id, position);

CREATE INDEX lignes_acompte ON lignes(acompte_id);

CREATE INDEX piece_heures_piece ON piece_heures(piece_id);

CREATE INDEX piece_heures_heure ON piece_heures(heure_id);

CREATE INDEX paiements_piece ON paiements(piece_id);

CREATE INDEX paiements_date ON paiements(date);

CREATE INDEX journal_objet ON journal(objet, objet_id);

CREATE UNIQUE INDEX devis_nom ON devis(numero, version) WHERE cle_import IS NULL;

CREATE INDEX devis_client ON devis(client_id);

CREATE INDEX devis_projet ON devis(projet_id);

CREATE INDEX devis_lignes_devis ON devis_lignes(devis_id, position);

CREATE INDEX lignes_devis ON lignes(devis_id);

CREATE INDEX depenses_date ON depenses(date);

CREATE UNIQUE INDEX conditions_projet ON conditions(projet_id, depuis);

PRAGMA user_version = 4;
