// Mode essai : le logiciel travaille sur une copie de ses données, dans un dossier à part.
// Tout ce qui est créé reste dans ce dossier, et les vraies données ne changent pas.
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Base, type Contexte } from './base'
import { NOM_BASE, ouvrir } from './index'
import { dossiersEssai } from './reglages'

const FICHIER_MODE = 'mode.json'

/** Un logiciel jamais réglé sur le vrai travail démarre en essai : c'est le choix sans risque. */
export function enEssai(dossierLogiciel: string): boolean {
  try {
    return (JSON.parse(readFileSync(join(dossierLogiciel, FICHIER_MODE), 'utf8')) as { essai?: boolean }).essai !== false
  } catch {
    return true
  }
}

export function choisirMode(dossierLogiciel: string, essai: boolean): void {
  mkdirSync(dossierLogiciel, { recursive: true })
  // D'un seul coup : une coupure ici ne doit pas laisser un fichier vide, qui ramènerait à l'essai.
  const provisoire = join(dossierLogiciel, `${FICHIER_MODE}.tmp`)
  writeFileSync(provisoire, JSON.stringify({ essai }), { flush: true })
  renameSync(provisoire, join(dossierLogiciel, FICHIER_MODE))
}

/** Au premier essai, part d'une copie des vraies données s'il y en a. Ensuite, reprend l'essai en cours. */
export function ouvrirEssai(essai: string, vraies: string, aujourdhui?: () => string): Contexte {
  const donnees = join(essai, 'Données')
  const cible = join(donnees, NOM_BASE)
  if (!existsSync(cible) && existsSync(join(vraies, NOM_BASE))) {
    mkdirSync(donnees, { recursive: true })
    const provisoire = `${cible}.copie`
    rmSync(provisoire, { force: true })
    const base = new Base(join(vraies, NOM_BASE))
    try {
      base.db.prepare('VACUUM INTO ?').run(provisoire)
    } finally {
      base.fermer()
    }
    for (const pdf of ['factures', 'devis'])
      if (existsSync(join(vraies, pdf))) cpSync(join(vraies, pdf), join(donnees, pdf), { recursive: true, force: false })
    // La base vient en dernier : une copie interrompue est refaite au démarrage suivant.
    renameSync(provisoire, cible)
  }
  const { racine, comptabilite } = dossiersEssai(essai)
  for (const dossier of [racine, comptabilite]) mkdirSync(dossier, { recursive: true })
  return ouvrir(donnees, aujourdhui, essai)
}
