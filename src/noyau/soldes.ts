// Une seule définition du solde, reprise par toutes les listes. `f` désigne la pièce.

export const PAYE_SQL = '(SELECT coalesce(sum(v.montant), 0) FROM paiements v WHERE v.piece_id = f.id)'

export const AVOIR_SQL = `(SELECT coalesce(sum(a.total_cents), 0) FROM pieces a
  WHERE a.corrige_id = f.id AND a.type = 'AV' AND a.statut = 'emise')`

export const SOLDE_SQL = `(f.total_cents - ${PAYE_SQL} - ${AVOIR_SQL})`
