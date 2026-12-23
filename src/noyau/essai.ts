// Mode essai des anciennes versions : le logiciel travaillait sur une copie de ses données, dans un dossier à part.
// On ne peut plus y entrer. Un essai déjà commencé continue, à part des vraies données, jusqu'à ce qu'on le termine.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Contexte } from './base'
import { NOM_BASE, ouvrir } from './index'
import { dossiersEssai } from './reglages'

const FICHIER_MODE = 'mode.json'
const DONNEES = 'Données'

/** Vrai si un essai est en cours dans ce dossier. */
export function essaiEnCours(dossierLogiciel: string, essai: string): boolean {
  if (!existsSync(join(essai, DONNEES, NOM_BASE))) return false
  const mode = join(dossierLogiciel, FICHIER_MODE)
  // Les anciennes versions démarraient en essai sans rien noter.
  if (!existsSync(mode)) return true
  try {
    return (JSON.parse(readFileSync(mode, 'utf8')) as { essai?: boolean }).essai !== false
  } catch {
    // Illisible : les vraies données passent d'abord, s'il y en a.
    return !existsSync(join(dossierLogiciel, 'donnees', NOM_BASE))
  }
}

/** Dès lors, le logiciel ouvre les vraies données. Le dossier de l'essai reste en place. */
export function quitterEssai(dossierLogiciel: string): void {
  mkdirSync(dossierLogiciel, { recursive: true })
  // D'un seul coup : une coupure ici ne doit pas laisser un fichier illisible.
  const provisoire = join(dossierLogiciel, `${FICHIER_MODE}.tmp`)
  writeFileSync(provisoire, JSON.stringify({ essai: false }), { flush: true })
  renameSync(provisoire, join(dossierLogiciel, FICHIER_MODE))
}

export function ouvrirEssai(essai: string, aujourdhui?: () => string): Contexte {
  const { racine, comptabilite } = dossiersEssai(essai)
  for (const dossier of [racine, comptabilite]) mkdirSync(dossier, { recursive: true })
  return ouvrir(join(essai, DONNEES), aujourdhui, essai)
}
