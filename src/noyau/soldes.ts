// Une seule définition du solde, reprise par toutes les listes. `f` désigne la pièce.

export const PAYE_SQL = '(SELECT coalesce(sum(v.montant), 0) FROM paiements v WHERE v.piece_id = f.id)'

export const AVOIR_SQL = `(SELECT coalesce(sum(a.total_cents), 0) FROM pieces a
  WHERE a.corrige_id = f.id AND a.type = 'AV' AND a.statut = 'emise')`

/**
 * Tarif d'une heure `h` : celui de la pièce émise qui la compte déjà, sinon `defaut`. Une hausse ne renchérit donc jamais
 * un travail déjà demandé en acompte. `condition` restreint les pièces `f` regardées.
 */
export const tarifSql = (colonne: 'tarif_horaire' | 'tarif_deplacement', defaut: string, condition = ''): string => `coalesce((
  SELECT ph.${colonne} FROM piece_heures ph JOIN pieces f ON f.id = ph.piece_id
  WHERE ph.heure_id = h.id AND ph.facturee = 1 AND f.statut = 'emise' AND f.projet_id = h.projet_id ${condition}
  ORDER BY f.id DESC LIMIT 1), ${defaut})`

export const SOLDE_SQL = `(f.total_cents - ${PAYE_SQL} - ${AVOIR_SQL})`
