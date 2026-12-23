import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { typeCourt } from '../commun/pieces'
import type { Client, PieceBase, Projet } from '../commun/types'
import type { Contexte } from './base'
import { dossierComptabilite, dossierFactures } from './dossiers'
import { nomPropre } from './noms'

export { nomPropre }

const suffixeVersion = (p: PieceBase) => (p.version > 1 ? `_v${p.version}` : '')
const joindre = (...morceaux: string[]) => morceaux.map((m) => nomPropre(m)).filter(Boolean).join('_')

/** « F75_CODE_DA1_12345_Client final.pdf », la forme déjà utilisée dans la comptabilité. */
export function nomFichierArchive(p: PieceBase, client: Client, projet: Projet | null): string {
  const base = projet
    ? joindre(`F${p.numero}`, client.code || client.nom, typeCourt(p), projet.numero, projet.clientFinal)
    : joindre(`F${p.numero}`, client.code || client.nom, p.type === 'FF' ? '' : typeCourt(p), p.objet)
  return `${base}${suffixeVersion(p)}.pdf`
}

/** Écrit sans jamais remplacer un fichier existant. Rend le nom retenu. */
export function ecrireSansEcraser(dossier: string, nom: string, contenu: Uint8Array): string {
  mkdirSync(dossier, { recursive: true })
  const base = nom.replace(/\.pdf$/, '')
  for (let n = 1; ; n++) {
    const essai = n === 1 ? nom : `${base} (${n}).pdf`
    try {
      writeFileSync(join(dossier, essai), contenu, { flag: 'wx' })
      return essai
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
    }
  }
}

/** Range une copie avec le projet ou le client, et dans la comptabilité. Un échec est signalé, il ne bloque pas la facture. */
export function copierDansDossiers(
  ctx: Contexte, p: PieceBase, date: string, client: Client, projet: Projet | null, pdf: Uint8Array,
): string[] {
  const avertissements: string[] = []
  const comptabilite = dossierComptabilite(ctx)
  const avec = dossierFactures(ctx, client, projet)
  const copies: [quoi: string, racine: string, sous: string, nom: string][] = []
  if (avec) copies.push([avec.quoi, avec.racine, `F${p.numero}`, `${typeCourt(p)}_F${p.numero}${suffixeVersion(p)}.pdf`])
  if (comptabilite) copies.push(['la comptabilité', comptabilite, date.slice(0, 4), nomFichierArchive(p, client, projet)])
  for (const [quoi, racine, sous, nom] of copies) {
    try {
      if (!existsSync(racine)) throw new Error('dossier introuvable')
      ecrireSansEcraser(join(racine, sous), nom, pdf)
    } catch (e) {
      avertissements.push(`La copie dans ${quoi} n'a pas pu être faite (${racine}) : ${(e as Error).message}.`)
    }
  }
  return avertissements
}
