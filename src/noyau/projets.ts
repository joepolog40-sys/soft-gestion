import { nomProjet } from '../commun/pieces'
import { totalLigne } from '../commun/argent'
import type { Enregistre, Etape, Projet, ProjetDetail, ProjetResume, ProjetSaisi } from '../commun/types'
import { ErreurMetier, noter, type Contexte } from './base'
import { lireClient } from './clients'
import { listerDevis } from './devis'
import { creerDossierProjet } from './dossiers'
import { listerPieces } from './pieces'
import { AVOIR_SQL } from './soldes'

const COLONNES = `p.id, p.client_id, p.numero, p.client_final, p.lieu, p.objet, p.reference, p.type, p.mode,
  p.tarif_horaire, p.tarif_deplacement, p.montant_prevu, p.dossier, p.notes, p.archive`

/** Travail du projet qui n'est sur aucune facture finale émise. */
const PAS_FACTUREE = `NOT EXISTS (
  SELECT 1 FROM piece_heures ph JOIN pieces f ON f.id = ph.piece_id
  WHERE ph.heure_id = h.id AND ph.facturee = 1 AND f.type = 'FF' AND f.statut = 'emise' AND f.projet_id = h.projet_id)`

/** Acomptes émis que la prochaine facture finale déduira. */
const ACOMPTES = `(SELECT coalesce(sum(f.total_cents - ${AVOIR_SQL}), 0) FROM pieces f
  WHERE f.projet_id = p.id AND f.type = 'DA' AND f.statut = 'emise' AND NOT EXISTS (
    SELECT 1 FROM lignes l JOIN pieces ff ON ff.id = l.piece_id WHERE l.acompte_id = f.id AND ff.statut = 'emise'))`

/** Devis acceptés au forfait. */
const DEVIS = `(SELECT sum(d.accepte_cents) FROM devis d WHERE d.projet_id = p.id AND d.statut = 'accepte' AND d.facturation = 'forfait')`
const DEVIS_FACTURES = `(SELECT coalesce(sum(d.accepte_cents), 0) FROM devis d
  WHERE d.projet_id = p.id AND d.statut = 'accepte' AND d.facturation = 'forfait' AND EXISTS (
    SELECT 1 FROM lignes l JOIN pieces f ON f.id = l.piece_id WHERE l.devis_id = d.id AND f.statut = 'emise'))`

type LigneResume = Omit<ProjetResume, 'aFacturerCents' | 'convenuCents'> & {
  cNonFacture: number; deplacementNonFacture: number; acomptes: number; dejaFacture: number; devisCents: number | null; devisFactures: number
}

function resumes(ctx: Contexte, condition: string, ...params: number[]): ProjetResume[] {
  return ctx.base.toutes<LigneResume>(`
    SELECT ${COLONNES}, c.nom AS client_nom,
      coalesce(sum(h.heures_c), 0) AS heures_c,
      coalesce(sum(h.heures_nc), 0) AS heures_nc,
      coalesce(sum(h.heures_c) FILTER (WHERE ${PAS_FACTUREE}), 0) AS c_non_facture,
      coalesce(sum(h.deplacement) FILTER (WHERE ${PAS_FACTUREE}), 0) AS deplacement_non_facture,
      ${ACOMPTES} AS acomptes, ${DEVIS} AS devis_cents, ${DEVIS_FACTURES} AS devis_factures,
      EXISTS (SELECT 1 FROM pieces f WHERE f.projet_id = p.id AND f.type = 'FF' AND f.statut = 'emise') AS deja_facture,
      max(h.date) AS derniere_heure
    FROM projets p JOIN clients c ON c.id = p.client_id LEFT JOIN heures h ON h.projet_id = p.id
    WHERE ${condition}
    GROUP BY p.id
    ORDER BY p.archive, coalesce(max(h.date), '') DESC, p.id DESC`, ...params)
    .map(({ cNonFacture, deplacementNonFacture, acomptes, dejaFacture, devisCents, devisFactures, ...p }) => {
      const heures = p.mode === 'heures'
        ? totalLigne(cNonFacture, p.tarifHoraire) + totalLigne(deplacementNonFacture, p.tarifDeplacement) : 0
      const prix = (dejaFacture ? 0 : (p.montantPrevu ?? 0)) + (devisCents ?? 0) - devisFactures
      const convenuCents = devisCents === null ? p.montantPrevu : devisCents + (p.montantPrevu ?? 0)
      return { ...p, convenuCents, aFacturerCents: heures + prix - acomptes }
    })
}

export const listerProjets = (ctx: Contexte): ProjetResume[] => resumes(ctx, '1 = 1')

export function lireProjet(ctx: Contexte, id: number): Projet {
  const p = ctx.base.une<Projet>(`SELECT ${COLONNES} FROM projets p WHERE p.id = ?`, id)
  if (!p) throw new ErreurMetier("Ce projet n'existe plus.")
  return p
}

export function lireEtapes(ctx: Contexte, projetId: number): Etape[] {
  return ctx.base.toutes<Etape>('SELECT id, nom FROM etapes WHERE projet_id = ? ORDER BY position, id', projetId)
}

export function lireProjetDetail(ctx: Contexte, id: number): ProjetDetail {
  const resume = resumes(ctx, 'p.id = ?', id)[0]
  if (!resume) throw new ErreurMetier("Ce projet n'existe plus.")
  return {
    ...resume,
    etapes: ctx.base.toutes(`
      SELECT e.id, e.nom, coalesce(sum(h.heures_c), 0) AS heures_c, coalesce(sum(h.heures_nc), 0) AS heures_nc,
        coalesce(sum(h.deplacement), 0) AS deplacement
      FROM etapes e LEFT JOIN heures h ON h.etape_id = e.id
      WHERE e.projet_id = ? GROUP BY e.id ORDER BY e.position, e.id`, id),
    pieces: listerPieces(ctx, { projetId: id }),
    devis: listerDevis(ctx, { projetId: id }),
  }
}

export function enregistrerProjet(ctx: Contexte, saisi: ProjetSaisi): Enregistre<ProjetDetail> {
  const valeurs = {
    clientId: saisi.clientId,
    numero: saisi.numero.trim(),
    clientFinal: saisi.clientFinal.trim(),
    lieu: saisi.lieu.trim(),
    objet: saisi.objet.trim(),
    reference: saisi.reference.trim(),
    type: saisi.type,
    mode: saisi.mode,
    tarifHoraire: saisi.tarifHoraire,
    tarifDeplacement: saisi.tarifDeplacement,
    montantPrevu: saisi.montantPrevu,
    dossier: saisi.dossier.trim(),
    notes: saisi.notes.trim(),
    archive: saisi.archive,
  }
  if (!nomProjet(valeurs)) throw new ErreurMetier('Donnez au moins un numéro, un client final ou un objet au projet.')
  if (!saisi.clientId) throw new ErreurMetier('Choisissez le client à facturer.')
  if (saisi.tarifHoraire < 0 || saisi.tarifDeplacement < 0) throw new ErreurMetier('Un tarif ne peut pas être négatif.')
  const enregistre = ctx.base.transaction(() => {
    let id = saisi.id
    if (id) {
      const avant = lireProjet(ctx, id)
      if (avant.clientId !== saisi.clientId && ctx.base.une('SELECT 1 FROM pieces WHERE projet_id = ?', id))
        throw new ErreurMetier('Ce projet a déjà des factures : son client ne peut plus changer.')
      if (avant.clientId !== saisi.clientId && ctx.base.une('SELECT 1 FROM devis WHERE projet_id = ?', id))
        throw new ErreurMetier('Ce projet a déjà un devis : son client ne peut plus changer.')
      ctx.base.modifier('projets', id, valeurs)
    } else id = ctx.base.inserer('projets', valeurs)
    enregistrerEtapes(ctx, id, saisi.etapes)
    return lireProjetDetail(ctx, id)
  })
  if (!saisi.creerDossier || enregistre.dossier) return enregistre
  // Le dossier vient après : s'il ne peut pas être créé, le projet reste enregistré.
  const { chemin, avertissement } = creerDossierProjet(ctx, lireClient(ctx, enregistre.clientId), enregistre)
  if (chemin) ctx.base.modifier('projets', enregistre.id, { dossier: chemin })
  return { ...lireProjetDetail(ctx, enregistre.id), ...(avertissement ? { avertissement } : {}) }
}

function enregistrerEtapes(ctx: Contexte, projetId: number, etapes: ProjetSaisi['etapes']): void {
  const voulues = etapes.map((e) => ({ id: e.id, nom: e.nom.trim() })).filter((e) => e.nom)
  const gardees = new Set(voulues.map((e) => e.id))
  for (const e of lireEtapes(ctx, projetId)) {
    if (gardees.has(e.id)) continue
    if (ctx.base.une('SELECT 1 FROM heures WHERE etape_id = ?', e.id))
      throw new ErreurMetier(`L'étape « ${e.nom} » contient des heures. Déplacez-les avant de la supprimer.`)
    ctx.base.executer('DELETE FROM etapes WHERE id = ?', e.id)
  }
  voulues.forEach((e, position) => {
    if (e.id) ctx.base.executer('UPDATE etapes SET nom = ?, position = ? WHERE id = ? AND projet_id = ?', e.nom, position, e.id, projetId)
    else ctx.base.inserer('etapes', { projetId, position, nom: e.nom })
  })
}

export function supprimerProjet(ctx: Contexte, id: number): void {
  const p = lireProjet(ctx, id)
  if (ctx.base.une('SELECT 1 FROM heures WHERE projet_id = ? UNION ALL SELECT 1 FROM pieces WHERE projet_id = ?', id, id))
    throw new ErreurMetier('Ce projet a des heures ou des factures. Archivez-le pour le cacher sans rien perdre.')
  if (ctx.base.une("SELECT 1 FROM devis WHERE projet_id = ? AND statut = 'accepte'", id))
    throw new ErreurMetier("Ce projet a un devis accepté. Annulez d'abord l'acceptation, ou archivez le projet.")
  ctx.base.transaction(() => {
    ctx.base.executer('UPDATE devis SET projet_id = NULL WHERE projet_id = ?', id)
    ctx.base.executer('DELETE FROM projets WHERE id = ?', id)
    noter(ctx, 'projet', id, 'supprimé', { nom: nomProjet(p) })
  })
}
