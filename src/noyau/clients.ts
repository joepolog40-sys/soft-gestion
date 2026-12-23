import type { Client, ClientResume, ClientSaisi, Enregistre } from '../commun/types'
import { ErreurMetier, noter, type Contexte } from './base'
import { creerDossierClient } from './dossiers'
import { SOLDE_SQL } from './soldes'

const COLONNES = `c.id, c.nom, c.code, c.rue, c.numero_rue, c.npa, c.localite, c.pays, c.email, c.telephone,
  c.notes, c.delai_jours, c.archive`

export function listerClients(ctx: Contexte): ClientResume[] {
  return ctx.base.toutes<ClientResume>(`
    SELECT ${COLONNES},
      (SELECT count(*) FROM projets p WHERE p.client_id = c.id AND p.archive = 0) AS nb_projets,
      (SELECT coalesce(sum(max(${SOLDE_SQL}, 0)), 0) FROM pieces f
        WHERE f.client_id = c.id AND f.statut = 'emise' AND f.type <> 'AV') AS ouvert_cents
    FROM clients c ORDER BY c.archive, c.nom COLLATE NOCASE`)
}

export function lireClient(ctx: Contexte, id: number): Client {
  const c = ctx.base.une<Client>(`SELECT ${COLONNES} FROM clients c WHERE c.id = ?`, id)
  if (!c) throw new ErreurMetier("Ce client n'existe plus.")
  return c
}

export function enregistrerClient(ctx: Contexte, saisi: ClientSaisi): Enregistre<Client> {
  const nom = saisi.nom.trim()
  if (!nom) throw new ErreurMetier('Donnez un nom au client.')
  if (saisi.delaiJours !== null && (!Number.isInteger(saisi.delaiJours) || saisi.delaiJours < 0))
    throw new ErreurMetier('Le délai de paiement doit être un nombre de jours.')
  const valeurs = {
    nom,
    code: saisi.code.trim(),
    rue: saisi.rue.trim(),
    numeroRue: saisi.numeroRue.trim(),
    npa: saisi.npa.trim(),
    localite: saisi.localite.trim(),
    pays: saisi.pays.trim().toUpperCase() || 'CH',
    email: saisi.email.trim(),
    telephone: saisi.telephone.trim(),
    notes: saisi.notes.trim(),
    delaiJours: saisi.delaiJours,
    archive: saisi.archive,
  }
  if (saisi.id) {
    ctx.base.modifier('clients', saisi.id, valeurs)
    return lireClient(ctx, saisi.id)
  }
  const client = lireClient(ctx, ctx.base.inserer('clients', valeurs))
  // Le dossier vient après : s'il ne peut pas être créé, le client reste enregistré.
  const avertissement = saisi.creerDossier ? creerDossierClient(ctx, client, saisi.creerDossier) : undefined
  return avertissement ? { ...client, avertissement } : client
}

export function supprimerClient(ctx: Contexte, id: number): void {
  const { nom } = lireClient(ctx, id)
  const lie = ctx.base.une(
    'SELECT 1 FROM projets WHERE client_id = ? UNION ALL SELECT 1 FROM pieces WHERE client_id = ? UNION ALL SELECT 1 FROM devis WHERE client_id = ?', id, id, id,
  )
  if (lie) throw new ErreurMetier('Ce client a des projets, des devis ou des factures. Archivez-le pour le cacher sans rien perdre.')
  ctx.base.executer('DELETE FROM clients WHERE id = ?', id)
  noter(ctx, 'client', id, 'supprimé', { nom })
}
