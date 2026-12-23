import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { dateLocale } from '../commun/dates'
import { Base, type Contexte } from './base'
import { MIGRATIONS } from './migrations'
import { sauvegarderAvant } from './sauvegarde'

export const NOM_BASE = 'gestion.sqlite'

export function ouvrir(dossier: string, aujourdhui: () => string = () => dateLocale(new Date()), essai?: string): Contexte {
  mkdirSync(dossier, { recursive: true })
  const chemin = join(dossier, NOM_BASE)
  const existante = existsSync(chemin)
  const base = new Base(chemin)
  const ctx: Contexte = { base, dossier, aujourdhui, ...(essai ? { essai } : {}) }
  try {
    // Avant de changer la structure des données, une copie de l'ancienne est gardée.
    if (existante && base.version > 0 && base.version < MIGRATIONS.length) sauvegarderAvant(ctx)
    base.migrer()
  } catch (e) {
    base.fermer()
    throw e
  }
  return ctx
}
