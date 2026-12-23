import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { typeCourt } from '../commun/pieces'
import type { Client, PieceBase, Projet } from '../commun/types'
import type { Contexte } from './base'
import { dossierComptabilite, dossierFactures } from './dossiers'
import { nomPropre } from './noms'
import { lireReglages } from './reglages'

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

// ---------------------------------------------------------------- Copies dans les dossiers de l'entreprise

export type LieuCopie = 'projet' | 'comptabilite'

/** Copie qui n'a pas pu être faite : dossier en ligne indisponible, disque débranché ou coupure. Elle est refaite plus tard. */
export interface CopieEnAttente { sorte: 'piece' | 'devis'; id: number; reste: LieuCopie[] }

const ATTENTE = 'copiesEnAttente'

export function copiesEnAttente(ctx: Contexte): CopieEnAttente[] {
  const lue = ctx.base.une<{ valeur: string }>('SELECT valeur FROM reglages WHERE cle = ?', ATTENTE)
  return lue ? (JSON.parse(lue.valeur) as CopieEnAttente[]) : []
}

/** Retient ce qui reste à copier pour ce document. Rien : il est rangé. */
export function noterAttente(ctx: Contexte, sorte: CopieEnAttente['sorte'], id: number, reste: LieuCopie[]): void {
  const autres = copiesEnAttente(ctx).filter((c) => c.sorte !== sorte || c.id !== id)
  const liste = reste.length ? [...autres, { sorte, id, reste }] : autres
  if (!liste.length) ctx.base.executer('DELETE FROM reglages WHERE cle = ?', ATTENTE)
  else ctx.base.executer('INSERT INTO reglages (cle, valeur) VALUES (?, ?) ON CONFLICT (cle) DO UPDATE SET valeur = excluded.valeur', ATTENTE, JSON.stringify(liste))
}

/** Écrit une copie, sauf si elle est déjà là. Un autre fichier du même nom n'est jamais remplacé. */
export function ranger(racine: string, sous: string, nom: string, contenu: Uint8Array): void {
  if (!existsSync(racine)) throw new Error('dossier introuvable')
  const dossier = join(racine, sous)
  const base = nom.replace(/\.pdf$/, '')
  for (let n = 1; ; n++) {
    const chemin = join(dossier, n === 1 ? nom : `${base} (${n}).pdf`)
    if (!existsSync(chemin)) break
    if (statSync(chemin).size === contenu.length && readFileSync(chemin).equals(contenu)) return
  }
  ecrireSansEcraser(dossier, nom, contenu)
}

export const SANS_DOSSIER = "Ce projet n'a pas de dossier : le PDF n'est pas rangé avec lui. Pour le créer, ouvrez le projet, « Modifier », puis « Créer le dossier automatiquement »."

/**
 * Ce qui n'a pas pu être rangé, et pourquoi. `sansDossier` : le dossier n'est pas encore choisi, ce n'est pas une panne.
 * Le message est vide quand il n'y a rien à dire tout de suite.
 */
export interface EchecCopie { lieu: LieuCopie; message: string; sansDossier?: boolean }

/** Range une copie avec le projet ou le client, et dans la comptabilité. Un échec est signalé, il ne bloque pas la facture. */
export function copierDansDossiers(
  ctx: Contexte, p: PieceBase, date: string, client: Client, projet: Projet | null, pdf: Uint8Array, lieux: LieuCopie[],
): EchecCopie[] {
  const echecs: EchecCopie[] = []
  const comptabilite = dossierComptabilite(ctx)
  const avec = dossierFactures(ctx, client, projet)
  const copies: [lieu: LieuCopie, quoi: string, racine: string, sous: string, nom: string][] = []
  if (avec) copies.push(['projet', avec.quoi, avec.racine, `F${p.numero}`, `${typeCourt(p)}_F${p.numero}${suffixeVersion(p)}.pdf`])
  else if (projet && lieux.includes('projet')) echecs.push({ lieu: 'projet', message: lireReglages(ctx).dossiers.racine ? SANS_DOSSIER : '', sansDossier: true })
  if (comptabilite) copies.push(['comptabilite', 'la comptabilité', comptabilite, date.slice(0, 4), nomFichierArchive(p, client, projet)])
  else if (lieux.includes('comptabilite')) echecs.push({ lieu: 'comptabilite', message: '', sansDossier: true })
  for (const [lieu, quoi, racine, sous, nom] of copies) {
    if (!lieux.includes(lieu)) continue
    try {
      ranger(racine, sous, nom, pdf)
    } catch (e) {
      echecs.push({ lieu, message: `La copie dans ${quoi} n'a pas pu être faite (${racine}) : ${(e as Error).message}. Le logiciel réessaiera.` })
    }
  }
  return echecs
}
