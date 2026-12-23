import { createHash } from 'node:crypto'
import {
  closeSync, existsSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, rmdirSync, statSync, unlinkSync, writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { typeCourt } from '../commun/pieces'
import type { Client, PieceBase, Projet } from '../commun/types'
import type { Contexte } from './base'
import { dansDossier, dossierComptabilite, dossierFactures } from './dossiers'
import { nomPropre } from './noms'
import { lireReglages } from './reglages'

export { nomPropre }

const suffixeVersion = (p: PieceBase) => (p.version > 1 ? `_v${p.version}` : '')
/** « F77 » : le dossier d'une facture dans celui du projet. */
const dossierNumero = (p: PieceBase) => nomPropre(`F${p.numero}`)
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

/** Dossiers des données où sont gardés les originaux. */
export const DOSSIERS_PDF = ['factures', 'devis']

/**
 * Chemin complet d'un original, ou `null` s'il manque. Le chemin vient de la base, donc parfois d'une sauvegarde rechargée :
 * seul un vrai PDF rangé dans les données est rendu, car Windows ouvre ensuite ce fichier.
 */
export function pdfGarde(donnees: string, relatif: string | null): string | null {
  if (!relatif || !/\.pdf$/i.test(relatif) || relatif.includes(':')) return null
  const chemin = join(donnees, ...relatif.split(/[\\/]/))
  if (!DOSSIERS_PDF.some((d) => dansDossier(join(donnees, d), chemin))) return null
  try {
    if (!lstatSync(chemin).isFile()) return null
    const debut = Buffer.alloc(4)
    const fichier = openSync(chemin, 'r')
    try {
      readSync(fichier, debut, 0, 4, 0)
    } finally {
      closeSync(fichier)
    }
    return debut.toString('latin1') === '%PDF' ? chemin : null
  } catch {
    return null
  }
}

/**
 * Garde l'original d'un PDF émis dans les données, sous son nom exact. Si ce nom est pris, par exemple par le PDF d'avant un
 * retour en brouillon, il va dans un sous-dossier : le fichier joint à un e-mail ne s'appelle jamais « … (2).pdf ».
 */
export function archiver(donnees: string, sousDossier: string, nom: string, contenu: Uint8Array): string {
  for (let n = 1; ; n++) {
    const sous = n === 1 ? sousDossier : join(sousDossier, String(n))
    if (!existsSync(join(donnees, sous, nom))) return join(sous, ecrireSansEcraser(join(donnees, sous), nom, contenu))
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
  if (!dansDossier(racine, join(dossier, nom))) throw new Error('emplacement hors du dossier prévu')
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
  if (avec) copies.push(['projet', avec.quoi, avec.racine, dossierNumero(p), `${typeCourt(p)}_${dossierNumero(p)}${suffixeVersion(p)}.pdf`])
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

// ---------------------------------------------------------------- Copies à retirer

/** Dossier où une copie a pu être rangée. */
export interface EmplacementCopie { racine: string; sous: string }

/** Copies d'un document remis en brouillon ou supprimé, reconnues à leur contenu exact. `original` : le PDF gardé dans les données. */
interface CopieARetirer { nom: string; sha256: string; original: string; dossiers: EmplacementCopie[] }

const A_RETIRER = 'copiesARetirer'

function copiesARetirer(ctx: Contexte): CopieARetirer[] {
  const lue = ctx.base.une<{ valeur: string }>('SELECT valeur FROM reglages WHERE cle = ?', A_RETIRER)
  return lue ? (JSON.parse(lue.valeur) as CopieARetirer[]) : []
}

function garderARetirer(ctx: Contexte, liste: CopieARetirer[]): void {
  if (!liste.length) ctx.base.executer('DELETE FROM reglages WHERE cle = ?', A_RETIRER)
  else ctx.base.executer('INSERT INTO reglages (cle, valeur) VALUES (?, ?) ON CONFLICT (cle) DO UPDATE SET valeur = excluded.valeur', A_RETIRER, JSON.stringify(liste))
}

/** Document émis par ce logiciel. Le PDF d'un ancien document repris n'est pas de lui : l'original du menuisier ne se retire jamais. */
type DocumentEmis = { contenu: string | null; pdfFichier: string | null; pdfSha256: string | null }
export const pdfDuLogiciel = (d: DocumentEmis) => d.contenu !== null && d.pdfFichier !== null && d.pdfSha256 !== null

/** À noter dans la transaction du retrait : même après une coupure, les copies seront retirées. */
export function noterRetrait(ctx: Contexte, nom: string, d: DocumentEmis, dossiers: EmplacementCopie[]): void {
  if (!pdfDuLogiciel(d) || !dossiers.length) return
  garderARetirer(ctx, [...copiesARetirer(ctx), { nom, sha256: d.pdfSha256!, original: d.pdfFichier!, dossiers }])
}

/** Où `copierDansDossiers` range les copies de cette pièce. */
export function dossiersPiece(ctx: Contexte, p: PieceBase, date: string, client: Client, projet: Projet | null): EmplacementCopie[] {
  const avec = dossierFactures(ctx, client, projet)
  const comptabilite = dossierComptabilite(ctx)
  return [
    ...(avec ? [{ racine: avec.racine, sous: dossierNumero(p) }] : []),
    ...(comptabilite ? [{ racine: comptabilite, sous: date.slice(0, 4) }] : []),
  ]
}

const empreinte = (chemin: string) => createHash('sha256').update(readFileSync(chemin)).digest('hex')

/** Dans le dossier principal ou la comptabilité d'aujourd'hui. Un ancien dossier, quitté depuis, n'est plus jamais modifié. */
function enService(ctx: Contexte, dossier: string): boolean {
  return [lireReglages(ctx).dossiers.racine, dossierComptabilite(ctx)].some((actuel) => actuel !== '' && dansDossier(actuel, dossier))
}

/**
 * Retire les copies faites par le logiciel, reconnues à leur contenu exact, tant que l'original est intact dans les données : rien
 * ne se perd. Un autre fichier, même du même nom, n'est jamais touché. Rend ce qui n'a pas pu être retiré.
 */
export function retirerCopies(ctx: Contexte): string[] {
  const liste = copiesARetirer(ctx)
  if (!liste.length) return []
  const messages: string[] = []
  const reste: CopieARetirer[] = []
  for (const c of liste) {
    // Émis de nouveau à l'identique : ces copies sont les siennes.
    if (ctx.base.une("SELECT 1 FROM pieces WHERE pdf_sha256 = ? UNION ALL SELECT 1 FROM devis WHERE pdf_sha256 = ?", c.sha256, c.sha256)) continue
    const original = pdfGarde(ctx.dossier, c.original)
    if (!original || empreinte(original) !== c.sha256) {
      messages.push(`L'original de ${c.nom} manque dans les données du logiciel : ses copies restent dans les dossiers.`)
      continue
    }
    const taille = statSync(original).size
    const dossiers = c.dossiers.filter(({ racine, sous }) => {
      const dossier = join(racine, sous)
      if (!dansDossier(racine, dossier)) return false
      if (!enService(ctx, racine)) {
        if (existsSync(dossier)) messages.push(`Le PDF de ${c.nom} reste dans ${dossier}, un dossier que le logiciel n'utilise plus.`)
        return false
      }
      try {
        let retires = 0
        if (!existsSync(racine)) throw new Error('dossier introuvable')
        if (!existsSync(dossier)) return false
        for (const nom of readdirSync(dossier)) {
          const chemin = join(dossier, nom)
          if (!/\.pdf$/i.test(nom)) continue
          const infos = statSync(chemin)
          // La taille d'abord : un fichier resté en ligne n'est pas téléchargé pour rien.
          if (infos.isFile() && infos.size === taille && empreinte(chemin) === c.sha256) { unlinkSync(chemin); retires++ }
        }
        // Le dossier « F77 » d'une facture qui n'existe plus s'en va avec sa dernière copie.
        if (retires && /^F\d/.test(sous) && !readdirSync(dossier).length) rmdirSync(dossier)
        return false
      } catch (e) {
        messages.push(`Le PDF de ${c.nom} n'a pas pu être retiré (${dossier}) : ${(e as Error).message}. S'il est ouvert, fermez-le. Le logiciel réessaiera.`)
        return true
      }
    })
    if (dossiers.length) reste.push({ ...c, dossiers })
  }
  ctx.base.transaction(() => garderARetirer(ctx, reste))
  return messages
}
