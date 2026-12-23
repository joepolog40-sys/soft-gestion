import type { Contexte } from './base'
import { rangerDevis } from './devis'
import { copiesEnAttente, noterAttente, retirerCopies } from './fichiers'
import { rangerPiece } from './pieces'

/**
 * Refait les copies restées en attente : dossier en ligne indisponible, disque débranché, coupure pendant l'émission,
 * projet qui n'avait pas encore de dossier. Retire aussi celles d'un document supprimé. Rend les pannes qui durent.
 */
export function refaireCopies(ctx: Contexte): string[] {
  const pannes = new Set<string>(retirerCopies(ctx))
  for (const { sorte, id, reste } of copiesEnAttente(ctx)) {
    // Un document disparu, par exemple après le retour à une ancienne sauvegarde, n'a plus rien à ranger.
    if (!ctx.base.une(`SELECT 1 FROM ${sorte === 'piece' ? 'pieces' : 'devis'} WHERE id = ? AND statut <> 'brouillon'`, id)) {
      noterAttente(ctx, sorte, id, [])
      continue
    }
    try {
      const echecs = sorte === 'piece' ? rangerPiece(ctx, id, reste) : rangerDevis(ctx, id)
      for (const e of echecs) if (!e.sansDossier) pannes.add(e.message)
    } catch (e) {
      pannes.add((e as Error).message)
    }
  }
  return [...pannes]
}
