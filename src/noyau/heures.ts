import { estDate } from '../commun/dates'
import { nomPiece, nomProjet } from '../commun/pieces'
import type { FiltreHeures, Heure, HeureDetail, HeureSaisie, PieceBase, Projet } from '../commun/types'
import { ErreurMetier, noter, type Contexte } from './base'
import { lireEtapes, lireProjet } from './projets'

const COLONNES = `h.id, h.date, h.projet_id, h.etape_id, h.description, h.plages, h.heures_c, h.heures_nc, h.trajet, h.deplacement`

type LigneJointe = Heure & Pick<Projet, 'numero' | 'clientFinal' | 'lieu' | 'objet'> &
  Pick<HeureDetail, 'clientId' | 'clientNom' | 'etapeNom'>

export function listerHeures(ctx: Contexte, filtre: FiltreHeures): HeureDetail[] {
  const conditions = ['1 = 1']
  const params: (string | number)[] = []
  const ajouter = (sql: string, valeur: string | number | undefined) => {
    if (valeur === undefined) return
    conditions.push(sql)
    params.push(valeur)
  }
  ajouter('h.date >= ?', filtre.du)
  ajouter('h.date <= ?', filtre.au)
  ajouter('h.projet_id = ?', filtre.projetId)
  ajouter('p.client_id = ?', filtre.clientId)
  if (filtre.internes) conditions.push('h.projet_id IS NULL')

  const pieces = new Map<number, Pick<PieceBase, 'numero' | 'type' | 'rang' | 'version' | 'projetId'>[]>()
  for (const p of ctx.base.toutes<PieceBase & { heureId: number }>(`
    SELECT ph.heure_id, f.numero, f.type, f.rang, f.version, f.projet_id
    FROM piece_heures ph JOIN pieces f ON f.id = ph.piece_id JOIN heures h ON h.id = ph.heure_id
      LEFT JOIN projets p ON p.id = h.projet_id
    WHERE ph.facturee = 1 AND f.statut = 'emise' AND ${conditions.join(' AND ')}
    ORDER BY f.type, f.rang`, ...params))
    pieces.set(p.heureId, [...(pieces.get(p.heureId) ?? []), p])

  return ctx.base.toutes<LigneJointe>(`
    SELECT ${COLONNES}, p.numero, p.client_final, p.lieu, p.objet, p.client_id, c.nom AS client_nom, e.nom AS etape_nom
    FROM heures h LEFT JOIN projets p ON p.id = h.projet_id LEFT JOIN clients c ON c.id = p.client_id
      LEFT JOIN etapes e ON e.id = h.etape_id
    WHERE ${conditions.join(' AND ')} ORDER BY h.date, h.id`, ...params)
    .map(({ numero, clientFinal, lieu, objet, ...h }) => ({
      ...h,
      projetNom: h.projetId === null ? null : nomProjet({ numero, clientFinal, lieu, objet }),
      surPieces: pieces.get(h.id)?.map(nomPiece).join(', ') ?? null,
      verrouillee: pieces.get(h.id)?.some((p) => p.type === 'FF') ?? false,
    }))
}

function lireHeure(ctx: Contexte, id: number): Heure {
  const h = ctx.base.une<Heure>(`SELECT ${COLONNES} FROM heures h WHERE h.id = ?`, id)
  if (!h) throw new ErreurMetier("Cette ligne d'heures n'existe plus.")
  return h
}

/** Facture finale émise qui compte ces heures. */
function factureFinale(ctx: Contexte, heureId: number): string | null {
  const p = ctx.base.une<PieceBase>(`
    SELECT f.numero, f.type, f.rang, f.version, f.projet_id FROM piece_heures ph JOIN pieces f ON f.id = ph.piece_id
    WHERE ph.heure_id = ? AND ph.facturee = 1 AND f.type = 'FF' AND f.statut = 'emise'`, heureId)
  return p ? nomPiece(p) : null
}

export function enregistrerHeure(ctx: Contexte, saisie: HeureSaisie): Heure {
  if (!estDate(saisie.date)) throw new ErreurMetier("La date n'est pas valable.")
  for (const n of [saisie.heuresC, saisie.heuresNc, saisie.deplacement])
    if (!Number.isInteger(n) || n < 0) throw new ErreurMetier('Les heures et les déplacements doivent être des nombres positifs.')
  if (saisie.heuresC + saisie.heuresNc > 24_000) throw new ErreurMetier('Une journée ne peut pas dépasser 24 heures.')
  if (saisie.heuresC === 0 && saisie.heuresNc === 0 && saisie.deplacement === 0 && !saisie.trajet.trim())
    throw new ErreurMetier('Indiquez des heures ou un déplacement.')
  if (saisie.projetId !== null) {
    lireProjet(ctx, saisie.projetId)
    if (saisie.etapeId !== null && !lireEtapes(ctx, saisie.projetId).some((e) => e.id === saisie.etapeId))
      throw new ErreurMetier("Cette étape n'appartient pas au projet.")
  }
  const valeurs = {
    date: saisie.date,
    projetId: saisie.projetId,
    etapeId: saisie.projetId === null ? null : saisie.etapeId,
    description: saisie.description.trim(),
    plages: saisie.plages.trim(),
    heuresC: saisie.heuresC,
    heuresNc: saisie.heuresNc,
    trajet: saisie.trajet.trim(),
    deplacement: saisie.deplacement,
  }
  if (saisie.id) {
    const avant = lireHeure(ctx, saisie.id)
    const change = avant.projetId !== valeurs.projetId || avant.heuresC !== valeurs.heuresC || avant.deplacement !== valeurs.deplacement
    const facture = change ? factureFinale(ctx, saisie.id) : null
    if (facture)
      throw new ErreurMetier(`Ces heures sont déjà facturées sur ${facture}. Ajoutez une nouvelle ligne, ou remettez d'abord la facture en brouillon.`)
    ctx.base.modifier('heures', saisie.id, valeurs)
    return lireHeure(ctx, saisie.id)
  }
  return lireHeure(ctx, ctx.base.inserer('heures', valeurs))
}

export function supprimerHeure(ctx: Contexte, id: number): void {
  const h = lireHeure(ctx, id)
  const facture = factureFinale(ctx, id)
  if (facture) throw new ErreurMetier(`Ces heures sont déjà facturées sur ${facture}. Remettez d'abord la facture en brouillon pour les supprimer.`)
  ctx.base.executer('DELETE FROM heures WHERE id = ?', id)
  noter(ctx, 'heure', id, 'supprimée', h)
}
