import { ajouterJours, lundiDe } from '../commun/dates'
import type { Accueil } from '../commun/types'
import type { Contexte } from './base'
import { listerDevis } from './devis'
import { listerPieces } from './pieces'
import { listerProjets } from './projets'

export function lireAccueil(ctx: Contexte): Accueil {
  const jour = ctx.aujourdhui()
  const annee = `${jour.slice(0, 4)}-%`
  const lundi = lundiDe(jour)
  const pieces = listerPieces(ctx)
  const nombre = (sql: string, ...params: string[]) => ctx.base.une<{ n: number }>(sql, ...params)!.n
  return {
    brouillons: pieces.filter((p) => p.statut === 'brouillon'),
    ouvertes: pieces.filter((p) => p.soldeCents > 0).sort((a, b) => (a.echeance ?? '').localeCompare(b.echeance ?? '')),
    aFacturer: listerProjets(ctx).filter((p) => !p.archive && p.aFacturerCents > 0).sort((a, b) => b.aFacturerCents - a.aFacturerCents),
    devis: listerDevis(ctx).filter((d) => d.statut === 'brouillon' || d.statut === 'emis'),
    factureAnnee: nombre(`SELECT coalesce(sum(CASE type WHEN 'AV' THEN -total_cents ELSE total_cents END), 0) AS n
      FROM pieces WHERE statut = 'emise' AND date LIKE ?`, annee),
    encaisseAnnee: nombre('SELECT coalesce(sum(montant), 0) AS n FROM paiements WHERE date LIKE ?', annee),
    heuresSemaine: ctx.base.une(`SELECT coalesce(sum(heures_c), 0) AS heures_c, coalesce(sum(heures_nc), 0) AS heures_nc
      FROM heures WHERE date BETWEEN ? AND ?`, lundi, ajouterJours(lundi, 6))!,
  }
}
