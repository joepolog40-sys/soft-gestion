import { createHash } from 'node:crypto'
import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { arrondir } from '../commun/argent'
import { ajouterJours, estDate, formaterDate } from '../commun/dates'
import { nomDevis } from '../commun/devis'
import { erreurIban } from '../commun/iban'
import { calculerTotaux, descriptifProjet, libelleRabais, ligneLisible, MONTANT_MAX, montantLigne, nomPiece, titreEtape, typeCourt } from '../commun/pieces'
import type {
  Adresse, BrouillonSaisi, Controle, Emission, Heure, Ligne, NouvellePiece, Paiement, PieceBase, PieceDetail, PieceResume, Projet,
} from '../commun/types'
import { ErreurMetier, noter, type Contexte } from './base'
import { lireClient } from './clients'
import type { ContenuPiece, Decompte } from './contenu'
import { devisAFacturer, lignesDuDevis } from './devis'
import { archiver, copierDansDossiers, nomFichierArchive, noterAttente, pdfGarde, type EchecCopie, type LieuCopie } from './fichiers'
import { genererPdf } from './pdf'
import { lireEtapes, lireProjet } from './projets'
import { lireReglages } from './reglages'
import { AVOIR_SQL, PAYE_SQL, tarifSql } from './soldes'

export type LignePiece = PieceBase & Pick<PieceDetail,
  | 'texte' | 'phraseFin' | 'rabaisType' | 'rabaisValeur' | 'rabaisLibelle' | 'arrondi' | 'joindreHeures' | 'montrerNc' | 'baseHeures'> & {
  etapesChoisies: string | null
  echeance: string | null
  totalCents: number | null
  contenu: string | null
  pdfFichier: string | null
  pdfSha256: string | null
}

const COLONNES_LIGNE = 'type, description, unite, quantite, prix, origine, etape_id, acompte_id, modifiee, quantite_notee, devis_id'

export function lirePiece(ctx: Contexte, id: number): LignePiece {
  const p = ctx.base.une<LignePiece>('SELECT * FROM pieces WHERE id = ?', id)
  if (!p) throw new ErreurMetier("Cette facture n'existe plus.")
  return p
}

function lireBrouillon(ctx: Contexte, id: number): LignePiece {
  const p = lirePiece(ctx, id)
  if (p.statut !== 'brouillon') throw new ErreurMetier(`${nomPiece(p)} est déjà émise. Pour la changer, créez une version corrigée.`)
  return p
}

const lireLignes = (ctx: Contexte, id: number): Ligne[] =>
  ctx.base.toutes<Ligne>(`SELECT ${COLONNES_LIGNE} FROM lignes WHERE piece_id = ? ORDER BY position, id`, id)

function ecrireLignes(ctx: Contexte, id: number, lignes: Ligne[]): void {
  ctx.base.executer('DELETE FROM lignes WHERE piece_id = ?', id)
  lignes.forEach((l, position) => {
    ctx.base.inserer('lignes', {
      pieceId: id, position, type: l.type, description: l.description, unite: l.unite, quantite: l.quantite, prix: l.prix,
      origine: l.origine, etapeId: l.etapeId, acompteId: l.acompteId, modifiee: l.modifiee, quantiteNotee: l.quantiteNotee, devisId: l.devisId,
    })
  })
}

// ---------------------------------------------------------------- Lecture

export function listerPieces(ctx: Contexte, filtre: { projetId?: number; clientId?: number } = {}): PieceResume[] {
  const conditions = ['1 = 1']
  const params: number[] = []
  if (filtre.projetId !== undefined) { conditions.push('f.projet_id = ?'); params.push(filtre.projetId) }
  if (filtre.clientId !== undefined) { conditions.push('f.client_id = ?'); params.push(filtre.clientId) }
  return resumer(ctx, conditions.join(' AND '), ...params)
}

function resumer(ctx: Contexte, condition: string, ...params: number[]): PieceResume[] {
  type Jointe = LignePiece & Pick<Projet, 'clientFinal' | 'lieu'> &
    { clientNom: string; projetNumero: string | null; projetObjet: string | null; payeCents: number; avoirCents: number; dernierPaiement: string | null }
  return ctx.base.toutes<Jointe>(`
    SELECT f.id, f.numero, f.type, f.rang, f.version, f.client_id, f.projet_id, f.statut, f.date, f.delai_jours, f.echeance,
      f.reference, f.objet, f.corrige_id, f.total_cents, f.rabais_type, f.rabais_valeur, f.arrondi,
      c.nom AS client_nom, p.numero AS projet_numero, p.client_final, p.lieu, p.objet AS projet_objet,
      ${PAYE_SQL} AS paye_cents, ${AVOIR_SQL} AS avoir_cents,
      (SELECT max(v.date) FROM paiements v WHERE v.piece_id = f.id) AS dernier_paiement
    FROM pieces f JOIN clients c ON c.id = f.client_id LEFT JOIN projets p ON p.id = f.projet_id
    WHERE ${condition}
    ORDER BY f.statut <> 'brouillon', f.date DESC, CAST(f.numero AS REAL) DESC, f.type DESC, f.rang DESC, f.version DESC`, ...params)
    .map((p) => {
      const totalCents = p.totalCents ?? calculerTotaux({ ...p, lignes: lireLignes(ctx, p.id) }).total
      const projet = p.projetId === null ? null
        : [p.projetNumero, descriptifProjet({ clientFinal: p.clientFinal, lieu: p.lieu, objet: p.projetObjet ?? '' })].filter(Boolean).join(' ')
      return {
        id: p.id, numero: p.numero, type: p.type, rang: p.rang, version: p.version, clientId: p.clientId, projetId: p.projetId,
        statut: p.statut, date: p.date, delaiJours: p.delaiJours, echeance: p.echeance, reference: p.reference, objet: p.objet,
        corrigeId: p.corrigeId, nom: nomPiece(p), clientNom: p.clientNom, projetNom: projet, totalCents,
        payeCents: p.payeCents, avoirCents: p.avoirCents,
        soldeCents: p.statut === 'emise' && p.type !== 'AV' ? totalCents - p.payeCents - p.avoirCents : 0,
        dernierPaiement: p.dernierPaiement,
      }
    })
}

export function lirePieceDetail(ctx: Contexte, id: number): PieceDetail {
  const p = lirePiece(ctx, id)
  const resume = resumer(ctx, 'f.id = ?', id)[0]!
  const corrigee = p.corrigeId === null ? null : lirePiece(ctx, p.corrigeId)
  const nommee = (l: PieceBase | undefined) => (l ? { id: l.id, nom: nomPiece(l) } : null)
  return {
    ...resume,
    texte: p.texte,
    phraseFin: p.phraseFin,
    rabaisType: p.rabaisType,
    rabaisValeur: p.rabaisValeur,
    rabaisLibelle: p.rabaisLibelle,
    arrondi: p.arrondi,
    joindreHeures: p.joindreHeures,
    montrerNc: p.montrerNc,
    baseHeures: p.baseHeures,
    lignes: lireLignes(ctx, id),
    paiements: ctx.base.toutes<Paiement>('SELECT id, piece_id, date, montant, note FROM paiements WHERE piece_id = ? ORDER BY date, id', id),
    avoirs: resumer(ctx, "f.corrige_id = ? AND f.type = 'AV'", id)
      .map((a) => ({ id: a.id, nom: a.nom, totalCents: a.totalCents, statut: a.statut })),
    remplaceePar: nommee(ctx.base.une<PieceBase>("SELECT * FROM pieces WHERE corrige_id = ? AND type <> 'AV'", id)),
    corrige: corrigee && { id: corrigee.id, nom: nomPiece(corrigee), statut: corrigee.statut },
    aActualiser: p.statut === 'brouillon' ? ecarts(ctx, p) : [],
    pdfPresent: p.pdfFichier !== null,
  }
}

// ---------------------------------------------------------------- Heures et acomptes à reprendre

interface HeurePiece extends Omit<Heure, 'id' | 'projetId' | 'plages'> {
  heureId: number | null
  facturee: boolean
  tarifHoraire: number
  tarifDeplacement: number
}

/**
 * Heures du projet pour cette pièce. `facturee` : comptée sur elle.
 * Une DA prend les heures qu'aucune autre DA ni facture finale émise ne compte. Une FF prend tout ce qui n'est pas sur une autre FF :
 * les acomptes sont ensuite déduits à leur montant émis, donc une heure ajoutée après une DA n'est jamais perdue.
 * Une heure déjà comptée sur une pièce émise garde le tarif de cette pièce. Les autres suivent le tarif actuel du projet.
 */
function heuresDuProjet(ctx: Contexte, p: Pick<LignePiece, 'id' | 'corrigeId' | 'projetId' | 'type' | 'baseHeures' | 'etapesChoisies'>): HeurePiece[] {
  if (p.projetId === null) return []
  const autres = p.type === 'FF' ? "f.type = 'FF'" : "(f.type = 'DA' OR (f.type = 'FF' AND f.statut = 'emise'))"
  const choix = p.etapesChoisies === null ? null : new Set(JSON.parse(p.etapesChoisies) as (number | null)[])
  return ctx.base.toutes<HeurePiece & { prise: number }>(`
    SELECT h.id AS heure_id, h.date, h.etape_id, h.description, h.heures_c, h.heures_nc, h.trajet, h.deplacement,
      ${tarifSql('tarif_horaire', 'p.tarif_horaire', 'AND f.id <> ?')} AS tarif_horaire,
      ${tarifSql('tarif_deplacement', 'p.tarif_deplacement', 'AND f.id <> ?')} AS tarif_deplacement,
      EXISTS (SELECT 1 FROM piece_heures ph JOIN pieces f ON f.id = ph.piece_id
        WHERE ph.heure_id = h.id AND ph.facturee = 1 AND f.projet_id = h.projet_id AND ${autres}
          AND f.statut <> 'remplacee' AND f.id <> ? AND f.id <> ?) AS prise
    FROM heures h JOIN projets p ON p.id = h.projet_id WHERE h.projet_id = ? ORDER BY h.date, h.id`, p.id, p.id, p.id, p.corrigeId ?? 0, p.projetId)
    .map(({ prise, ...h }) => ({ ...h, facturee: p.baseHeures && !prise && (choix === null || choix.has(h.etapeId)) }))
}

/** Heures et déplacements qu'une nouvelle demande d'acompte peut compter, par étape (`null` : sans étape). */
export function heuresADemander(ctx: Contexte, projetId: number): { etapeId: number | null; heuresC: number; deplacement: number }[] {
  const libres = heuresDuProjet(ctx, { id: 0, corrigeId: null, projetId, type: 'DA', baseHeures: true, etapesChoisies: null }).filter((h) => h.facturee)
  return [...lireEtapes(ctx, projetId).map((e) => e.id), null].map((etapeId) => {
    const siennes = libres.filter((h) => h.etapeId === etapeId)
    return { etapeId, heuresC: somme(siennes, (h) => h.heuresC), deplacement: somme(siennes, (h) => h.deplacement) }
  })
}

interface Acompte { id: number; nom: string; rang: number; numero: string; montant: number }

/** Acomptes réellement émis, moins leurs avoirs, qu'aucune autre facture finale émise n'a déjà déduits. */
function acomptesADeduire(ctx: Contexte, p: LignePiece): Acompte[] {
  if (p.type !== 'FF' || p.projetId === null) return []
  return ctx.base.toutes<PieceBase & { montant: number }>(`
    SELECT f.*, f.total_cents - ${AVOIR_SQL} AS montant FROM pieces f
    WHERE f.projet_id = ? AND f.type = 'DA' AND f.statut = 'emise' AND NOT EXISTS (
      SELECT 1 FROM lignes l JOIN pieces ff ON ff.id = l.piece_id
      WHERE l.acompte_id = f.id AND ff.statut = 'emise' AND ff.id <> ?)
    ORDER BY CAST(f.numero AS REAL), f.rang`, p.projetId, p.corrigeId ?? 0)
    .filter((a) => a.montant !== 0)
    .map((a) => ({ id: a.id, nom: nomPiece(a), rang: a.rang, numero: a.numero, montant: a.montant }))
}

const somme = <T>(liste: T[], valeur: (x: T) => number) => liste.reduce((s, x) => s + valeur(x), 0)

const LIGNE: Ligne = {
  type: 'ligne', description: '', unite: '', quantite: 0, prix: 0, origine: 'libre',
  etapeId: null, acompteId: null, modifiee: false, quantiteNotee: null, devisId: null,
}

/** Quantité à chaque tarif, le tarif actuel en dernier. Sans rien à compter : zéro au tarif donné, ou aucune ligne. */
function parTarif(heures: HeurePiece[], quoi: 'heuresC' | 'deplacement', tarif: 'tarifHoraire' | 'tarifDeplacement', vide: number | null): [prix: number, quantite: number][] {
  const sommes = new Map<number, number>()
  for (const h of heures) if (h[quoi] > 0) sommes.set(h[tarif], (sommes.get(h[tarif]) ?? 0) + h[quoi])
  return sommes.size || vide === null ? [...sommes] : [[vide, 0]]
}

function lignesDesHeures(ctx: Contexte, p: LignePiece, heures: HeurePiece[]): Ligne[] {
  if (!p.baseHeures || p.projetId === null) return []
  const projet = lireProjet(ctx, p.projetId)
  const { facturation: f } = lireReglages(ctx)
  const choix = p.etapesChoisies === null ? null : (JSON.parse(p.etapesChoisies) as (number | null)[])
  const comptees = heures.filter((h) => h.facturee)
  const etapes = lireEtapes(ctx, p.projetId)
  const blocs: { id: number | null; titre: string | null }[] = etapes
    .map((e, i) => ({ id: e.id, titre: titreEtape(i, e.nom) }))
    .filter((e) => (choix === null ? p.type === 'FF' || comptees.some((h) => h.etapeId === e.id) : choix.includes(e.id)))
  if (comptees.some((h) => h.etapeId === null)) blocs.push({ id: null, titre: etapes.length ? 'Autres travaux' : null })
  return blocs.flatMap(({ id, titre }) => {
    const siennes = comptees.filter((h) => h.etapeId === id)
    const lignes: Ligne[] = []
    if (titre) lignes.push({ ...LIGNE, type: 'titre', origine: 'etape', etapeId: id, description: titre })
    // Une ligne par tarif : d'habitude, il n'y en a qu'un.
    for (const [prix, quantite] of parTarif(siennes, 'heuresC', 'tarifHoraire', projet.tarifHoraire))
      lignes.push({ ...LIGNE, origine: 'heures', etapeId: id, description: f.libelleHeures, unite: f.uniteHeures, quantite, prix, quantiteNotee: quantite })
    for (const [prix, quantite] of parTarif(siennes, 'deplacement', 'tarifDeplacement', null))
      lignes.push({ ...LIGNE, origine: 'deplacement', etapeId: id, description: f.libelleDeplacement, unite: f.uniteDeplacement, quantite, prix, quantiteNotee: quantite })
    return lignes
  })
}

function lignesDesAcomptes(p: LignePiece, acomptes: Acompte[]): Ligne[] {
  return acomptes.map((a) => ({
    ...LIGNE, origine: 'acompte', acompteId: a.id, quantite: 1000, prix: -a.montant,
    description: `Moins: Demande d'acompte n°${a.rang} (DA${a.rang}${a.numero === p.numero ? '' : ` de F${a.numero}`})`,
  }))
}

const automatique = (l: Ligne) => l.origine !== 'libre' && l.origine !== 'acompte'

/**
 * Retrouve chaque ligne automatique d'une fois à l'autre, par son origine et son étape. Avec plusieurs tarifs, une étape a
 * plusieurs lignes : on compare alors aussi la quantité notée et le prix. Une ligne n'est jamais prise deux fois.
 */
function apparier(lignes: Ligne[], cibles: Ligne[]): Map<Ligne, Ligne> {
  const paires = new Map<Ligne, Ligne>()
  const libres = new Set(cibles.filter(automatique))
  const criteres: ((l: Ligne, c: Ligne) => boolean)[] = [
    (l, c) => l.quantiteNotee === c.quantiteNotee && l.prix === c.prix, (l, c) => l.quantiteNotee === c.quantiteNotee, (l, c) => l.prix === c.prix, () => true,
  ]
  for (const convient of criteres)
    for (const l of lignes) {
      if (!automatique(l) || paires.has(l)) continue
      const cible = [...libres].find((c) => c.origine === l.origine && c.etapeId === l.etapeId && convient(l, c))
      if (!cible) continue
      paires.set(l, cible)
      libres.delete(cible)
    }
  return paires
}

/** Remplace les lignes automatiques, garde celles changées ou ajoutées à la main et leur ordre. */
function fusionner(actuelles: Ligne[], auto: Ligne[]): Ligne[] {
  const paires = apparier(actuelles, auto)
  // Ligne du résultat qui tient la place de chaque ligne automatique.
  const placees = new Map<Ligne, Ligne>()
  const resultat: Ligne[] = []
  for (const l of actuelles) {
    if (l.origine === 'acompte') continue
    if (l.origine === 'libre') { resultat.push(l); continue }
    const nouvelle = paires.get(l)
    const gardee = l.modifiee ? { ...l, quantiteNotee: nouvelle?.quantiteNotee ?? (l.type === 'titre' ? null : 0) } : nouvelle
    if (!gardee) continue
    if (nouvelle) placees.set(nouvelle, gardee)
    resultat.push(gardee)
  }
  // Une ligne nouvelle se place après la dernière ligne automatique qui la précède dans l'ordre normal.
  auto.forEach((l, i) => {
    if (placees.has(l)) return
    const avant = new Set(auto.slice(0, i).map((a) => placees.get(a)))
    const position = resultat.findLastIndex((r) => avant.has(r))
    placees.set(l, l)
    resultat.splice(position + 1, 0, l)
  })
  return resultat
}

/** Garde les lignes des devis à facturer, même changées à la main, et ajoute les devis qui manquent. */
function reprendreDevis(ctx: Contexte, p: LignePiece, actuelles: Ligne[]): Ligne[] {
  if (p.type !== 'FF' || p.projetId === null) return actuelles
  const attendus = devisAFacturer(ctx, p.projetId, p)
  const valables = new Set(attendus.map((d) => d.id))
  const resultat = actuelles.filter((l) => l.devisId === null || valables.has(l.devisId))
  for (const d of attendus) {
    if (resultat.some((l) => l.devisId === d.id)) continue
    const fin = resultat.findLastIndex((l) => l.devisId !== null || l.origine === 'libre')
    resultat.splice(fin + 1, 0, ...lignesDuDevis(ctx, d, attendus.length > 1 || fin >= 0))
  }
  return resultat
}

function ecrireHeures(ctx: Contexte, id: number, heures: HeurePiece[], condition = ''): void {
  ctx.base.executer(`DELETE FROM piece_heures WHERE piece_id = ? ${condition}`, id)
  for (const h of heures) ctx.base.inserer('piece_heures', { pieceId: id, ...h })
}

function actualiser(ctx: Contexte, p: LignePiece): void {
  const heures = heuresDuProjet(ctx, p)
  const lignes = [
    ...fusionner(reprendreDevis(ctx, p, lireLignes(ctx, p.id)), lignesDesHeures(ctx, p, heures)),
    ...lignesDesAcomptes(p, acomptesADeduire(ctx, p)),
  ]
  ecrireLignes(ctx, p.id, lignes)
  // La correction d'une pièce reprise d'un ancien fichier garde les heures qu'elle a déjà facturées.
  const reprises = !p.baseHeures && ctx.base.une('SELECT 1 FROM piece_heures WHERE piece_id = ? AND facturee = 1', p.id)
  if (!reprises) ecrireHeures(ctx, p.id, heures)
}

/** Reprend les heures, les devis acceptés et les acomptes actuels dans un brouillon. */
export function actualiserBrouillon(ctx: Contexte, id: number): PieceDetail {
  return ctx.base.transaction(() => {
    actualiser(ctx, lireBrouillon(ctx, id))
    return lirePieceDetail(ctx, id)
  })
}

function ecarts(ctx: Contexte, p: LignePiece): string[] {
  const messages: string[] = []
  if (p.projetId === null || p.type === 'AV') return messages
  const lignes = lireLignes(ctx, p.id)
  if (p.baseHeures) {
    const empreinte = (heures: HeurePiece[]) => heures.filter((h) => h.facturee)
      .map((h) => [h.heureId, h.etapeId, h.heuresC, h.deplacement].join(':')).sort().join('|')
    const actuelles = heuresDuProjet(ctx, p)
    const copie = ctx.base.toutes<HeurePiece>('SELECT * FROM piece_heures WHERE piece_id = ? ORDER BY date, id', p.id)
    if (empreinte(copie) !== empreinte(actuelles)) messages.push('Les heures du projet ont changé depuis la préparation de cette facture.')
    const actuels = new Map(actuelles.map((h) => [h.heureId, h]))
    const autreTarif = copie.some((h) => {
      const a = h.facturee ? actuels.get(h.heureId) : undefined
      return a && ((h.heuresC > 0 && a.tarifHoraire !== h.tarifHoraire) || (h.deplacement > 0 && a.tarifDeplacement !== h.tarifDeplacement))
    })
    const tarifs = new Set(lignesDesHeures(ctx, p, actuelles).map((l) => `${l.origine}:${l.prix}`))
    const tarifChange = autreTarif || lignes.some((l) => !l.modifiee && l.quantite > 0 && (l.origine === 'heures' || l.origine === 'deplacement') && !tarifs.has(`${l.origine}:${l.prix}`))
    if (tarifChange) messages.push('Le tarif du projet a changé.')
  }
  if (p.type === 'FF') {
    const repris = new Set(lignes.flatMap((l) => (l.devisId === null ? [] : [l.devisId])))
    for (const d of devisAFacturer(ctx, p.projetId, p))
      if (!repris.delete(d.id)) messages.push(`${nomDevis(d)}, accepté, n'est pas repris sur cette facture.`)
    if (repris.size) messages.push("Un devis repris sur cette facture n'est plus accepté ou est déjà facturé.")
  }
  const attendus = acomptesADeduire(ctx, p)
  const deduits = new Map(lignes.filter((l) => l.acompteId !== null).map((l) => [l.acompteId, -l.prix]))
  for (const a of attendus) {
    if (deduits.get(a.id) !== a.montant) messages.push(`L'acompte ${a.nom} n'est pas déduit à son montant exact.`)
    deduits.delete(a.id)
  }
  if (deduits.size) messages.push("Un acompte déduit a été remplacé ou n'est plus valable.")
  return messages
}

/** Un acompte déduit qui n'est plus valable, ou plus à ce montant. Un acompte retiré à la main n'en fait pas partie. */
function acomptePerime(ctx: Contexte, p: LignePiece, lignes: Ligne[]): boolean {
  const attendus = new Map(acomptesADeduire(ctx, p).map((a) => [a.id, a.montant]))
  return lignes.some((l) => l.acompteId !== null && attendus.get(l.acompteId) !== -l.prix)
}

/** Heures comptées sur ce brouillon, puis changées ou supprimées. Des heures ajoutées depuis iront simplement sur la suite. */
function heuresPerimees(ctx: Contexte, p: LignePiece): boolean {
  return p.baseHeures && ctx.base.une(`
    SELECT 1 FROM piece_heures ph LEFT JOIN heures h ON h.id = ph.heure_id
    WHERE ph.piece_id = ? AND ph.facturee = 1 AND (h.id IS NULL OR h.projet_id IS NOT ? OR h.heures_c <> ph.heures_c OR h.deplacement <> ph.deplacement)`,
  p.id, p.projetId) !== undefined
}

// ---------------------------------------------------------------- Création

/** Le numéro suit la plus grande facture existante : un brouillon supprimé libère donc le sien. */
export function prochainNumero(ctx: Contexte): number {
  const numeros = ctx.base.toutes<{ numero: string }>('SELECT DISTINCT numero FROM pieces').map((p) => Math.floor(Number(p.numero)))
    .filter(Number.isSafeInteger)
  return Math.max(lireReglages(ctx).facturation.premierNumero, ...numeros.map((n) => n + 1))
}

/** Numéro partagé par les pièces d'un projet, jusqu'à l'émission de sa facture finale. Un nouveau numéro repart ensuite. */
function numeroPourProjet(ctx: Contexte, projetId: number): string {
  const ouvert = ctx.base.une<{ numero: string }>(`
    SELECT f.numero FROM pieces f WHERE f.projet_id = ? AND f.type IN ('DA', 'FF') AND f.statut <> 'remplacee'
      AND NOT EXISTS (SELECT 1 FROM pieces ff WHERE ff.projet_id = f.projet_id AND ff.numero = f.numero AND ff.type = 'FF' AND ff.statut = 'emise')
    ORDER BY f.id DESC`, projetId)
  return ouvert?.numero ?? String(prochainNumero(ctx))
}

function rangSuivant(ctx: Contexte, numero: string, type: PieceBase['type']): number {
  return (ctx.base.une<{ rang: number | null }>('SELECT max(rang) AS rang FROM pieces WHERE numero = ? AND type = ?', numero, type)?.rang ?? 0) + 1
}

export function creerPiece(ctx: Contexte, demande: NouvellePiece): PieceDetail {
  return ctx.base.transaction(() => {
    const { facturation: f } = lireReglages(ctx)
    const projet = demande.projetId === null ? null : lireProjet(ctx, demande.projetId)
    const clientId = projet ? projet.clientId : (demande as { clientId: number }).clientId
    const client = lireClient(ctx, clientId)
    if (projet && demande.type === 'FF') {
      const existante = ctx.base.une<PieceBase>(
        "SELECT * FROM pieces WHERE projet_id = ? AND type = 'FF' AND statut = 'brouillon'", projet.id)
      if (existante) throw new ErreurMetier(`${nomPiece(existante)} est déjà en préparation pour ce projet.`)
    }
    const numero = projet ? numeroPourProjet(ctx, projet.id) : String(prochainNumero(ctx))
    const surHeures = demande.type === 'DA' ? demande.base.sorte === 'heures' : projet !== null && 'inclureHeures' in demande && demande.inclureHeures
    const id = ctx.base.inserer('pieces', {
      numero, type: demande.type, rang: demande.type === 'DA' ? rangSuivant(ctx, numero, 'DA') : 1,
      clientId, projetId: projet?.id ?? null, statut: 'brouillon', delaiJours: client.delaiJours ?? f.delaiJours,
      reference: projet?.reference ?? '', objet: projet ? descriptifProjet(projet) : '', phraseFin: f.phraseFin,
      arrondi: f.arrondi, joindreHeures: surHeures && f.joindreHeures, montrerNc: f.montrerNc, baseHeures: surHeures,
      etapesChoisies: demande.type === 'DA' && demande.base.sorte === 'heures' ? JSON.stringify(demande.base.etapes) : null,
    })
    const prix = projet && demande.type === 'FF' ? devisAFacturer(ctx, projet.id, { id, corrigeId: null }) : []
    if (prix.length) {
      // Un devis arrondi plus finement que d'habitude est facturé à son montant exact.
      const exact = prix.every((d) => arrondir(d.accepteCents!, f.arrondi) === d.accepteCents)
      ctx.base.modifier('pieces', id, {
        texte: `Selon ${prix.map((d) => `devis n° ${d.numero} du ${formaterDate(d.date)}`).join(' et ')}`, ...(exact ? {} : { arrondi: 'aucun' }),
      })
    }
    const libres: Ligne[] = []
    if (demande.type === 'DA' && demande.base.sorte === 'montant')
      libres.push({ ...LIGNE, description: demande.base.description, unite: 'forfait', quantite: 1000, prix: demande.base.montant })
    // Un second décompte après une facture finale ne refacture pas le devis.
    if (projet?.montantPrevu && demande.type === 'FF' && !dejaFacture(ctx, projet.id))
      libres.push({ ...LIGNE, description: 'Travaux selon devis', unite: 'forfait', quantite: 1000, prix: projet.montantPrevu })
    ecrireLignes(ctx, id, libres)
    actualiser(ctx, lireBrouillon(ctx, id))
    noter(ctx, 'piece', id, 'créée', { numero, type: demande.type })
    return lirePieceDetail(ctx, id)
  })
}

const dejaFacture = (ctx: Contexte, projetId: number) =>
  ctx.base.une("SELECT 1 FROM pieces WHERE projet_id = ? AND type = 'FF' AND statut = 'emise'", projetId) !== undefined

/** Facture finale émise qui a déjà déduit cette demande d'acompte. */
export function deduiteSur(ctx: Contexte, id: number): PieceBase | undefined {
  return ctx.base.une<PieceBase>(`
    SELECT f.* FROM lignes l JOIN pieces f ON f.id = l.piece_id WHERE l.acompte_id = ? AND f.statut = 'emise'`, id)
}

function lireEmise(ctx: Contexte, id: number): LignePiece {
  const p = lirePiece(ctx, id)
  if (p.statut !== 'emise') throw new ErreurMetier(`${nomPiece(p)} n'est pas une facture émise.`)
  if (p.type === 'AV') throw new ErreurMetier('Un avoir ne se corrige pas : annulez-le, puis refaites-le.')
  const finale = deduiteSur(ctx, id)
  if (finale) throw new ErreurMetier(`Cet acompte est déjà déduit sur ${nomPiece(finale)}. C'est elle qu'il faut corriger.`)
  return p
}

/** Prépare une nouvelle version. L'ancienne reste valable jusqu'à l'émission de la nouvelle. */
export function corrigerPiece(ctx: Contexte, id: number): PieceDetail {
  return ctx.base.transaction(() => {
    const p = lireEmise(ctx, id)
    const enCours = ctx.base.une<{ id: number }>("SELECT id FROM pieces WHERE corrige_id = ? AND type <> 'AV' AND statut = 'brouillon'", id)
    if (enCours) return lirePieceDetail(ctx, enCours.id)
    if (ctx.base.une("SELECT 1 FROM pieces WHERE corrige_id = ? AND type = 'AV' AND statut <> 'remplacee'", id))
      throw new ErreurMetier(`${nomPiece(p)} a déjà un avoir. Annulez-le avant de créer une version corrigée.`)
    const nouvelle = ctx.base.inserer('pieces', {
      numero: p.numero, type: p.type, rang: p.rang, version: p.version + 1, clientId: p.clientId, projetId: p.projetId,
      statut: 'brouillon', date: null, delaiJours: p.delaiJours, reference: p.reference, objet: p.objet, texte: p.texte, phraseFin: p.phraseFin,
      rabaisType: p.rabaisType, rabaisValeur: p.rabaisValeur, rabaisLibelle: p.rabaisLibelle, arrondi: p.arrondi,
      joindreHeures: p.joindreHeures, montrerNc: p.montrerNc, baseHeures: p.baseHeures, etapesChoisies: p.etapesChoisies, corrigeId: id,
    })
    ecrireLignes(ctx, nouvelle, lireLignes(ctx, id))
    ctx.base.executer(`
      INSERT INTO piece_heures (piece_id, heure_id, facturee, date, etape_id, description, heures_c, heures_nc, trajet, deplacement, tarif_horaire, tarif_deplacement)
      SELECT ?, heure_id, facturee, date, etape_id, description, heures_c, heures_nc, trajet, deplacement, tarif_horaire, tarif_deplacement
      FROM piece_heures WHERE piece_id = ? ORDER BY id`, nouvelle, id)
    noter(ctx, 'piece', nouvelle, 'correction préparée', { corrige: nomPiece(p) })
    return lirePieceDetail(ctx, nouvelle)
  })
}

const resteACrediter = (ctx: Contexte, id: number): number =>
  ctx.base.une<{ reste: number }>(`SELECT f.total_cents - ${AVOIR_SQL} AS reste FROM pieces f WHERE f.id = ?`, id)!.reste

export function creerAvoir(ctx: Contexte, id: number): PieceDetail {
  return ctx.base.transaction(() => {
    const p = lireEmise(ctx, id)
    const reste = resteACrediter(ctx, id)
    if (reste <= 0) throw new ErreurMetier(`${nomPiece(p)} n'a plus rien à créditer.`)
    if (ctx.base.une("SELECT 1 FROM pieces WHERE corrige_id = ? AND statut = 'brouillon'", id))
      throw new ErreurMetier(`Une correction de ${nomPiece(p)} est déjà en préparation.`)
    const avoir = ctx.base.inserer('pieces', {
      numero: p.numero, type: 'AV', rang: rangSuivant(ctx, p.numero, 'AV'), clientId: p.clientId, projetId: p.projetId, statut: 'brouillon',
      delaiJours: 0, reference: p.reference, objet: p.objet, arrondi: 'aucun', corrigeId: id,
    })
    ecrireLignes(ctx, avoir, [{ ...LIGNE, description: `Avoir sur ${nomPiece(p)} du ${formaterDate(p.date)}`, unite: 'forfait', quantite: 1000, prix: reste }])
    return lirePieceDetail(ctx, avoir)
  })
}

export function annulerAvoir(ctx: Contexte, id: number): PieceDetail {
  const p = lirePiece(ctx, id)
  if (p.type !== 'AV' || p.statut !== 'emise') throw new ErreurMetier("Seul un avoir émis peut s'annuler.")
  const finale = deduiteSur(ctx, p.corrigeId!)
  if (finale) throw new ErreurMetier(`${nomPiece(finale)} tient déjà compte de cet avoir. C'est elle qu'il faut corriger.`)
  ctx.base.transaction(() => {
    ctx.base.modifier('pieces', id, { statut: 'remplacee' })
    noter(ctx, 'piece', id, 'avoir annulé')
  })
  return lirePieceDetail(ctx, id)
}

// ---------------------------------------------------------------- Modification

export function enregistrerBrouillon(ctx: Contexte, id: number, saisi: BrouillonSaisi): PieceDetail {
  return ctx.base.transaction(() => {
    const p = lireBrouillon(ctx, id)
    const numero = saisi.numero.trim()
    if (numero !== p.numero) verifierNumero(ctx, p, numero)
    if (saisi.date !== null && !estDate(saisi.date)) throw new ErreurMetier("La date de la facture n'est pas valable.")
    if (!Number.isInteger(saisi.delaiJours) || saisi.delaiJours < 0) throw new ErreurMetier('Le délai de paiement doit être un nombre de jours.')
    if (!Number.isInteger(saisi.rabaisValeur) || saisi.rabaisValeur < 0) throw new ErreurMetier('Le rabais doit être un nombre positif.')
    if (saisi.rabaisType === 'pourcent' && saisi.rabaisValeur > 10000) throw new ErreurMetier('Le rabais ne peut pas dépasser 100 %.')
    ctx.base.modifier('pieces', id, {
      numero, date: saisi.date, delaiJours: saisi.delaiJours, reference: saisi.reference.trim(), objet: saisi.objet.trim(),
      texte: saisi.texte.trim(), phraseFin: saisi.phraseFin.trim(), rabaisType: saisi.rabaisType,
      rabaisValeur: saisi.rabaisType === 'aucun' ? 0 : saisi.rabaisValeur, rabaisLibelle: saisi.rabaisLibelle.trim() || 'Rabais',
      arrondi: saisi.arrondi, joindreHeures: saisi.joindreHeures, montrerNc: saisi.montrerNc,
    })
    const avant = lireLignes(ctx, id)
    const automatiques = apparier(saisi.lignes, avant)
    const devis = new Set(avant.map((l) => l.devisId))
    const acomptes = new Map(avant.filter((l) => l.acompteId !== null).map((l) => [l.acompteId, l]))
    ecrireLignes(ctx, id, saisi.lignes.flatMap((l): Ligne[] => {
      if (!ligneLisible(l)) throw new ErreurMetier('Une quantité ou un prix est illisible.')
      // Le montant d'un acompte vient toujours de la pièce émise ; la ligne peut seulement être retirée.
      if (l.origine === 'acompte') {
        const acompte = acomptes.get(l.acompteId)
        return acompte ? [acompte] : []
      }
      if (l.origine === 'libre') return [{ ...LIGNE, type: l.type, description: l.description, unite: l.unite, quantite: l.quantite, prix: l.prix, devisId: devis.has(l.devisId) ? l.devisId : null }]
      const a = automatiques.get(l)
      if (!a) return []
      const change = a.description !== l.description || a.unite !== l.unite || a.quantite !== l.quantite || a.prix !== l.prix
      return [{ ...a, description: l.description, unite: l.unite, quantite: l.quantite, prix: l.prix, modifiee: a.modifiee || change }]
    }))
    return lirePieceDetail(ctx, id)
  })
}

function verifierNumero(ctx: Contexte, p: LignePiece, numero: string): void {
  if (!/^\d{1,9}(\.\d{1,9})?$/.test(numero)) throw new ErreurMetier('Le numéro doit être un nombre, par exemple 77 ou 39.1.')
  if (p.corrigeId !== null) throw new ErreurMetier('Une correction garde le numéro de la pièce d’origine.')
  const autres = ctx.base.toutes<PieceBase>("SELECT * FROM pieces WHERE numero = ? AND id <> ?", numero, p.id)
  const etrangere = autres.find((a) => p.projetId === null || a.projetId !== p.projetId)
  if (etrangere) throw new ErreurMetier(`Le numéro ${numero} est déjà pris par ${nomPiece(etrangere)}.`)
  const jumelle = autres.find((a) => a.type === p.type && a.rang === p.rang)
  if (jumelle) throw new ErreurMetier(`${nomPiece(jumelle)} existe déjà.`)
}

// ---------------------------------------------------------------- Émission

export function controlerPiece(ctx: Contexte, id: number): Controle {
  const p = lireBrouillon(ctx, id)
  const bloquants: string[] = []
  const avertissements: string[] = []
  const lignes = lireLignes(ctx, id)
  const { total } = calculerTotaux({ ...p, lignes })
  const r = lireReglages(ctx)
  const client = lireClient(ctx, p.clientId)
  const complete = (a: Adresse) => Boolean(a.nom && a.npa && a.localite)

  if (!lignes.some((l) => l.type === 'ligne')) bloquants.push("La facture n'a aucune ligne.")
  if (total > MONTANT_MAX) bloquants.push('Le total de la facture est trop grand. Vérifiez les quantités et les prix.')
  if (!complete(client)) bloquants.push(`L'adresse de ${client.nom} est incomplète (NPA et localité).`)
  if (!complete(r.entreprise)) bloquants.push("L'adresse de l'entreprise est incomplète dans les réglages.")
  if (p.type !== 'AV' && total > 0) {
    const iban = erreurIban(r.banque.iban)
    if (iban) bloquants.push(`${iban} À compléter dans les réglages.`)
    if (!complete(r.banque)) bloquants.push('Le titulaire du compte est incomplet dans les réglages.')
  }
  if (p.type === 'DA') {
    if (total <= 0) bloquants.push("Le montant de l'acompte doit être positif.")
    const finale = ctx.base.une<PieceBase>(
      "SELECT * FROM pieces WHERE projet_id = ? AND numero = ? AND type = 'FF' AND statut = 'emise'", p.projetId, p.numero)
    if (finale) bloquants.push(`${nomPiece(finale)} est déjà émise : elle ne pourrait plus déduire cet acompte.`)
  }
  if (p.type === 'FF') {
    // Émise ainsi, elle déduirait un faux montant, ou bloquerait des heures à leur ancienne valeur.
    if (acomptePerime(ctx, p, lignes)) bloquants.push("Un acompte déduit a changé depuis la préparation de cette facture. Cliquez d'abord sur « Reprendre ».")
    if (heuresPerimees(ctx, p)) bloquants.push("Des heures comptées sur cette facture ont été modifiées ou supprimées depuis. Cliquez d'abord sur « Reprendre ».")
    if (total < 0) avertissements.push('Le total est négatif : la facture partira sans bulletin QR.')
    if (lignes.some((l) => l.devisId !== null && l.type === 'ligne' && /impr[ée]vu/i.test(l.description) && montantLigne(l) > 0))
      avertissements.push("La réserve pour imprévus du devis est facturée. Retirez-la si elle n'a pas servi.")
    if (total === 0) avertissements.push('Le total est à zéro : la facture partira sans bulletin QR.')
    for (const da of ctx.base.toutes<PieceBase>(
      "SELECT * FROM pieces WHERE projet_id = ? AND type = 'DA' AND statut = 'brouillon' AND corrige_id IS NULL", p.projetId))
      avertissements.push(`${nomPiece(da)} est encore en brouillon : elle n'est pas déduite.`)
  }
  if (p.type === 'AV') {
    const reste = resteACrediter(ctx, p.corrigeId!)
    if (total <= 0) bloquants.push("Le montant de l'avoir doit être positif.")
    if (total > reste) bloquants.push("L'avoir dépasse le montant de la facture.")
    const finale = deduiteSur(ctx, p.corrigeId!)
    if (finale) bloquants.push(`Cet acompte est déjà déduit sur ${nomPiece(finale)}. Faites l'avoir sur elle.`)
  }
  if (p.corrigeId !== null && p.type === 'DA') {
    const finale = deduiteSur(ctx, p.corrigeId)
    if (finale) bloquants.push(`L'acompte d'origine est déjà déduit sur ${nomPiece(finale)}.`)
  }
  avertissements.push(...ecarts(ctx, p))
  if (p.date && p.date > ctx.aujourdhui()) avertissements.push(`La facture est datée du ${formaterDate(p.date)}, dans le futur.`)
  if (!client.rue) avertissements.push(`L'adresse de ${client.nom} n'a pas de rue.`)
  return { bloquants: [...new Set(bloquants)], avertissements }
}

function construireDecompte(ctx: Contexte, p: LignePiece): Decompte | null {
  if (!p.joindreHeures || p.projetId === null) return null
  const projet = lireProjet(ctx, p.projetId)
  // Les heures comptées viennent de la copie du brouillon, pour concorder avec les lignes. Les autres sont à jour.
  const comptees = ctx.base.toutes<HeurePiece>('SELECT * FROM piece_heures WHERE piece_id = ? AND facturee = 1', p.id)
  const connues = new Set(comptees.map((h) => h.heureId))
  const autres = heuresDuProjet(ctx, p).filter((h) => !connues.has(h.heureId))
  const heures = [...comptees, ...autres].sort((a, b) => a.date.localeCompare(b.date) || (a.heureId ?? 0) - (b.heureId ?? 0))
  const etapes = lireEtapes(ctx, p.projetId)
  const blocs: { id: number | null; titre: string }[] = etapes.map((e, i) => ({ id: e.id, titre: titreEtape(i, e.nom) }))
  if (heures.some((h) => h.etapeId === null)) blocs.push({ id: null, titre: etapes.length ? 'Autres travaux' : 'Travaux' })
  return {
    chantier: [projet.numero, descriptifProjet(projet)].filter(Boolean).join(' '),
    reference: p.reference,
    tarifHoraire: projet.tarifHoraire,
    tarifDeplacement: projet.tarifDeplacement,
    montrerNc: p.montrerNc,
    etapes: blocs.map(({ id, titre }) => ({
      titre,
      lignes: heures
        // Sans la colonne NC, une ligne qui n'a que des heures NC n'a rien à montrer.
        .filter((h) => h.etapeId === id && (p.montrerNc || h.heuresC > 0 || h.deplacement > 0))
        .map((h) => ({ date: h.date, description: h.description, heuresC: h.heuresC, heuresNc: h.heuresNc, trajet: h.trajet, deplacement: h.deplacement,
          tarifHoraire: h.tarifHoraire, tarifDeplacement: h.tarifDeplacement })),
    })),
  }
}

function construireContenu(ctx: Contexte, p: LignePiece, brouillon: boolean): ContenuPiece {
  const r = lireReglages(ctx)
  const { nom, rue, numeroRue, npa, localite, pays } = lireClient(ctx, p.clientId)
  const lignes = lireLignes(ctx, p.id)
  const date = p.date ?? ctx.aujourdhui()
  const nomComplet = nomPiece(p)
  const precedents = p.type !== 'DA' ? [] : ctx.base.toutes<PieceBase & { total: number }>(`
    SELECT f.*, f.total_cents - ${AVOIR_SQL} AS total FROM pieces f
    WHERE f.projet_id = ? AND f.numero = ? AND f.type = 'DA' AND f.statut = 'emise' AND f.rang < ? ORDER BY f.rang`, p.projetId, p.numero, p.rang)
  const corrigee = p.type === 'AV' ? lirePiece(ctx, p.corrigeId!) : null
  return {
    brouillon,
    nom: nomComplet,
    numero: p.numero,
    type: p.type,
    rang: p.rang,
    version: p.version,
    horsProjet: p.projetId === null,
    emetteur: r.entreprise,
    banque: r.banque,
    destinataire: { nom, rue, numeroRue, npa, localite, pays },
    date,
    delaiJours: p.delaiJours,
    echeance: ajouterJours(date, p.delaiJours),
    reference: p.reference,
    objet: p.objet,
    texte: p.texte,
    phraseFin: p.phraseFin,
    mentionTva: r.facturation.mentionTva,
    lignes: lignes.map((l) => ({
      type: l.type, acompte: l.origine === 'acompte', description: l.description, unite: l.unite,
      quantite: l.quantite, prix: l.prix, total: montantLigne(l),
    })),
    rabaisLibelle: libelleRabais(p),
    totaux: calculerTotaux({ ...p, lignes }),
    acomptesPrecedents: precedents.map((a) => ({ type: typeCourt(a), rang: a.rang, total: a.total })),
    avoirSur: corrigee ? `${nomPiece(corrigee)} du ${formaterDate(corrigee.date)}` : null,
    messageQr: [nomComplet, p.reference || p.objet].filter(Boolean).join(' - '),
    decompte: construireDecompte(ctx, p),
  }
}

/** Aperçu d'un brouillon, avec filigrane, ou PDF conservé d'une pièce émise. */
export async function pdfDePiece(ctx: Contexte, id: number): Promise<Uint8Array> {
  const p = lirePiece(ctx, id)
  if (p.statut === 'brouillon') return genererPdf(construireContenu(ctx, p, true), lireReglages(ctx).logo)
  return readFileSync(cheminPdf(ctx, id))
}

export function cheminPdf(ctx: Contexte, id: number): string {
  const p = lirePiece(ctx, id)
  const chemin = pdfGarde(ctx.dossier, p.pdfFichier)
  if (!chemin) throw new ErreurMetier(`Le PDF de ${nomPiece(p)} est introuvable ou abîmé.`)
  return chemin
}

const TOUS_LIEUX: LieuCopie[] = ['projet', 'comptabilite']

/** Copie le PDF d'une pièce émise dans les dossiers. Ce qui échoue reste en attente. */
export function rangerPiece(ctx: Contexte, id: number, lieux: LieuCopie[] = TOUS_LIEUX): EchecCopie[] {
  const p = lirePiece(ctx, id)
  const projet = p.projetId === null ? null : lireProjet(ctx, p.projetId)
  const echecs = copierDansDossiers(ctx, p, p.date!, lireClient(ctx, p.clientId), projet, readFileSync(cheminPdf(ctx, id)), lieux)
  noterAttente(ctx, 'piece', id, echecs.map((e) => e.lieu))
  return echecs
}

/** Fige la pièce : montant, date, heures et PDF ne changent plus. */
export async function emettrePiece(ctx: Contexte, id: number): Promise<Emission> {
  const p = lireBrouillon(ctx, id)
  const { bloquants } = controlerPiece(ctx, id)
  if (bloquants.length) throw new ErreurMetier(bloquants.join('\n'))
  const contenu = construireContenu(ctx, p, false)
  const fige = JSON.stringify(contenu)
  const pdf = await genererPdf(contenu, lireReglages(ctx).logo)

  const client = lireClient(ctx, p.clientId)
  const projet = p.projetId === null ? null : lireProjet(ctx, p.projetId)
  const sousDossier = join('factures', contenu.date.slice(0, 4))
  // Écrit avant l'émission : une pièce émise a toujours son PDF.
  const relatif = archiver(ctx.dossier, sousDossier, nomFichierArchive(p, client, projet), pdf)
  try {
    figer()
  } catch (e) {
    rmSync(join(ctx.dossier, relatif), { force: true })
    throw e
  }
  const avertissements = rangerPiece(ctx, id).map((e) => e.message).filter(Boolean)
  return { piece: lirePieceDetail(ctx, id), avertissements }

  function figer(): void {
    ctx.base.transaction(() => {
    // La création du PDF prend un instant : rien ne doit avoir changé entre-temps.
    if (JSON.stringify(construireContenu(ctx, lireBrouillon(ctx, id), false)) !== fige)
      throw new ErreurMetier('La facture a changé pendant la création du PDF. Vérifiez-la, puis recommencez.')
    const connues = new Set(
      ctx.base.toutes<{ heureId: number }>('SELECT heure_id FROM piece_heures WHERE piece_id = ? AND facturee = 1', id).map((h) => h.heureId))
    const montrees = heuresDuProjet(ctx, p).filter((h) => !connues.has(h.heureId!)).map((h) => ({ ...h, facturee: false }))
    ecrireHeures(ctx, id, montrees, 'AND facturee = 0')
    if (p.corrigeId !== null && p.type !== 'AV') {
      ctx.base.modifier('pieces', p.corrigeId, { statut: 'remplacee' })
      ctx.base.executer('UPDATE paiements SET piece_id = ? WHERE piece_id = ?', id, p.corrigeId)
    }
    ctx.base.modifier('pieces', id, {
      statut: 'emise', date: contenu.date, echeance: contenu.echeance, totalCents: contenu.totaux.total, contenu: fige,
      emiseLe: new Date().toISOString(), pdfFichier: relatif, pdfSha256: createHash('sha256').update(pdf).digest('hex'),
    })
    // Noté avant de copier : même après une coupure, les copies seront faites.
    noterAttente(ctx, 'piece', id, TOUS_LIEUX)
    noter(ctx, 'piece', id, 'émise', { nom: contenu.nom, total: contenu.totaux.total, date: contenu.date })
    })
  }
}

// ---------------------------------------------------------------- Paiements

export function enregistrerPaiement(ctx: Contexte, saisi: Omit<Paiement, 'id'> & { date: string }): PieceDetail {
  const p = lirePiece(ctx, saisi.pieceId)
  if (p.statut !== 'emise' || p.type === 'AV') throw new ErreurMetier("Un paiement se note sur une facture émise.")
  if (!estDate(saisi.date)) throw new ErreurMetier("La date du paiement n'est pas valable.")
  if (!Number.isSafeInteger(saisi.montant) || saisi.montant === 0) throw new ErreurMetier('Indiquez le montant reçu.')
  ctx.base.transaction(() => {
    const id = ctx.base.inserer('paiements', { pieceId: p.id, date: saisi.date, montant: saisi.montant, note: saisi.note.trim() })
    noter(ctx, 'paiement', id, 'enregistré', { piece: nomPiece(p), montant: saisi.montant, date: saisi.date })
  })
  return lirePieceDetail(ctx, p.id)
}

/** La facture redevient à encaisser en entier. */
export function annulerPaiements(ctx: Contexte, pieceId: number): PieceDetail {
  return ctx.base.transaction(() => {
    for (const { id } of ctx.base.toutes<{ id: number }>('SELECT id FROM paiements WHERE piece_id = ?', pieceId)) supprimerPaiement(ctx, id)
    return lirePieceDetail(ctx, pieceId)
  })
}

export function supprimerPaiement(ctx: Contexte, id: number): PieceDetail {
  const v = ctx.base.une<Paiement>('SELECT id, piece_id, date, montant, note FROM paiements WHERE id = ?', id)
  if (!v) throw new ErreurMetier("Ce paiement n'existe plus.")
  ctx.base.transaction(() => {
    ctx.base.executer('DELETE FROM paiements WHERE id = ?', id)
    noter(ctx, 'paiement', id, 'supprimé', v)
  })
  return lirePieceDetail(ctx, v.pieceId)
}
