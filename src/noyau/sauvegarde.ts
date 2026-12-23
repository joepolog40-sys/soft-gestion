import { createHash } from 'node:crypto'
import {
  copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync,
} from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { dateLocale } from '../commun/dates'
import { formaterIban } from '../commun/iban'
import type { EtatSauvegarde, ReglageRepris, Sauvegarde } from '../commun/types'
import { Base, ErreurMetier, type Contexte } from './base'
import { DOSSIERS_PDF, pdfGarde } from './fichiers'
import { NOM_BASE } from './index'
import { MIGRATIONS } from './migrations'
import { lireReglages, reglerSauvegarde } from './reglages'

const MOTIF = /^gestion_(\d{4}-\d{2}-\d{2})(?:_(\d{2})(\d{2})(\d{2}))?\.sqlite$/
const JOURS_GARDES = 30

/** Sous-dossier créé dans le dossier choisi. L'essai a le sien : il ne se mélange pas aux vraies sauvegardes. */
const SOUS_DOSSIER = 'Sauvegarde Soft Gestion'
const SOUS_DOSSIER_ESSAI = `${SOUS_DOSSIER} (essai)`

const dossierLocal = (ctx: Contexte) => join(ctx.dossier, 'sauvegardes')
const heure = (d: Date) => d.toTimeString().slice(0, 8).replace(/:/g, '')

/** Copie complète et vérifiée de la base, même pendant qu'elle est utilisée. */
function copier(ctx: Contexte, dossier: string, nom: string): string {
  mkdirSync(dossier, { recursive: true })
  const chemin = join(dossier, nom)
  const provisoire = `${chemin}.tmp`
  rmSync(provisoire, { force: true })
  ctx.base.db.prepare('VACUUM INTO ?').run(provisoire)
  verifier(provisoire)
  renameSync(provisoire, chemin)
  return chemin
}

/** Contrôle une copie, puis y fait d'éventuels ajustements. */
function verifier(chemin: string, ajuster?: (base: Base) => void): void {
  let base: Base | undefined
  try {
    base = new Base(chemin)
    const { integrityCheck } = base.une<{ integrityCheck: string }>('PRAGMA integrity_check')!
    if (integrityCheck !== 'ok') throw new Error(integrityCheck)
    const { n } = base.une<{ n: number }>("SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name IN ('reglages', 'clients', 'pieces')")!
    if (base.version < 1 || n !== 3) throw new ErreurMetier("Ce fichier n'est pas une sauvegarde de Soft Gestion.")
    if (base.version > MIGRATIONS.length) throw new ErreurMetier('Cette sauvegarde vient d’une version plus récente du logiciel. Installez d’abord la dernière version.')
    ajuster?.(base)
    // La copie doit rester un seul fichier, sans journal à côté.
    base.db.exec('PRAGMA journal_mode = DELETE')
  } catch (e) {
    if (e instanceof ErreurMetier) throw e
    throw new ErreurMetier(`Cette sauvegarde est illisible : ${(e as Error).message}`)
  } finally {
    base?.fermer()
  }
}

/** Garde les 30 dernières journées, et la première de chaque mois sans limite. */
function trier(dossier: string): void {
  const noms = readdirSync(dossier).filter((n) => MOTIF.test(n)).sort()
  const premiereDuMois = new Map<string, string>()
  for (const n of noms) {
    const mois = MOTIF.exec(n)![1]!.slice(0, 7)
    if (!premiereDuMois.has(mois)) premiereDuMois.set(mois, n)
  }
  const jours = [...new Set(noms.map((n) => MOTIF.exec(n)![1]!))].slice(-JOURS_GARDES)
  for (const n of noms)
    if (!jours.includes(MOTIF.exec(n)![1]!) && premiereDuMois.get(MOTIF.exec(n)![1]!.slice(0, 7)) !== n) rmSync(join(dossier, n))
}

/** Nom libre à côté de `chemin`, pour y mettre un fichier de côté. */
function nomLibre(chemin: (essai: number) => string): string {
  let n = 0
  while (existsSync(chemin(n))) n++
  return chemin(n)
}

/**
 * Copie les PDF qui manquent, et rien d'autre. Un PDF différent sous le même nom est mis de côté, jamais perdu.
 * `complet` compare le contenu, sinon la taille suffit : un PDF émis ne change jamais.
 */
function copierPdf(source: string, cible: string, complet = false): void {
  if (!existsSync(source)) return
  for (const e of readdirSync(source, { recursive: true, withFileTypes: true })) {
    if (!e.isFile() || !/\.pdf$/i.test(e.name)) continue
    const de = join(e.parentPath, e.name)
    const vers = join(cible, relative(source, de))
    if (existsSync(vers)) {
      if (statSync(vers).size === statSync(de).size && (!complet || readFileSync(vers).equals(readFileSync(de)))) continue
      renameSync(vers, nomLibre((n) => vers.replace(/(\.[^.]*)?$/, ` (ancien${n ? ` ${n + 1}` : ''})$1`)))
    }
    mkdirSync(dirname(vers), { recursive: true })
    copyFileSync(de, `${vers}.tmp`)
    renameSync(`${vers}.tmp`, vers)
  }
}

// ---------------------------------------------------------------- Dossier choisi

/** Gardé à côté de la base et non dedans : il décrit cet ordinateur, pas les données. */
interface Suivi extends EtatSauvegarde {
  /** Empreinte du dernier fichier écrit. Un autre fichier du même nom vient d'ailleurs. */
  empreinte?: string
}

const cheminSuivi = (ctx: Contexte) => join(ctx.dossier, 'etat-sauvegarde.json')
const empreinteDe = (chemin: string) => createHash('sha256').update(readFileSync(chemin)).digest('hex')

function lireSuivi(ctx: Contexte): Suivi {
  const dossier = lireReglages(ctx).dossiers.sauvegarde
  try {
    const lu = JSON.parse(readFileSync(cheminSuivi(ctx), 'utf8')) as Suivi
    if (lu.dossier === dossier) return lu
  } catch { /* pas encore de suivi */ }
  return { dossier, reussie: null, echec: null }
}

export function etatSauvegarde(ctx: Contexte): EtatSauvegarde {
  const { dossier, reussie, echec } = lireSuivi(ctx)
  return { dossier, reussie, echec }
}

function sauvegarderDansDossier(ctx: Contexte, nom: string): string | null {
  const suivi = lireSuivi(ctx)
  if (!suivi.dossier) return null
  try {
    if (!existsSync(suivi.dossier)) throw new Error(`le dossier ${suivi.dossier} est introuvable`)
    const cible = join(suivi.dossier, ctx.essai ? SOUS_DOSSIER_ESSAI : SOUS_DOSSIER)
    // Les PDF d'abord : une base sauvegardée a toujours les siens.
    for (const pdf of DOSSIERS_PDF) copierPdf(join(ctx.dossier, pdf), join(cible, pdf))
    const chemin = join(cible, nom)
    // La sauvegarde du jour d'un autre ordinateur, ou d'avant une restauration, n'est jamais remplacée.
    if (existsSync(chemin) && empreinteDe(chemin) !== suivi.empreinte) {
      const base = statSync(chemin).mtime
      renameSync(chemin, nomLibre((n) => chemin.replace(/\.sqlite$/, `_${heure(new Date(base.getTime() + n * 1000))}.sqlite`)))
    }
    copier(ctx, cible, nom)
    trier(cible)
    suivi.empreinte = empreinteDe(chemin)
    suivi.reussie = new Date().toISOString()
    suivi.echec = null
    return null
  } catch (e) {
    suivi.echec = { quand: new Date().toISOString(), message: (e as Error).message }
    return `La sauvegarde dans le dossier choisi a échoué : ${(e as Error).message}`
  } finally {
    writeFileSync(cheminSuivi(ctx), JSON.stringify(suivi))
  }
}

/** Choisit le dossier où tout est aussi sauvegardé. Vide : aucun. */
export function choisirDossierSauvegarde(ctx: Contexte, choisi: string): void {
  // Choisir le sous-dossier créé par le logiciel revient à choisir celui qui le contient.
  const dossier = [SOUS_DOSSIER, SOUS_DOSSIER_ESSAI].includes(basename(choisi)) ? dirname(choisi) : choisi
  if (dossier && `${resolve(dossier)}${sep}`.startsWith(`${resolve(ctx.dossier)}${sep}`))
    throw new ErreurMetier('Ce dossier contient déjà les données du logiciel. Choisissez-en un autre, par exemple dans kDrive.')
  reglerSauvegarde(ctx.base, dossier, Boolean(ctx.essai))
}

// ---------------------------------------------------------------- Sauvegarder

/** Sauvegarde du jour, refaite à chaque appel. Rend les problèmes rencontrés, sans interrompre le travail. */
export function sauvegarderJour(ctx: Contexte): string[] {
  const nom = `gestion_${ctx.aujourdhui()}.sqlite`
  const problemes: string[] = []
  try {
    copier(ctx, dossierLocal(ctx), nom)
    trier(dossierLocal(ctx))
  } catch (e) {
    problemes.push(`La sauvegarde du jour a échoué : ${(e as Error).message}`)
  }
  const externe = sauvegarderDansDossier(ctx, nom)
  if (externe) problemes.push(externe)
  return problemes
}

/** Copie de sécurité avant une mise à jour de la base ou une restauration. */
export function sauvegarderAvant(ctx: Contexte): void {
  copier(ctx, dossierLocal(ctx), `gestion_${ctx.aujourdhui()}_${heure(new Date())}.sqlite`)
}

// ---------------------------------------------------------------- Recharger

/** Le jour vient du nom : un dossier en ligne change parfois la date du fichier en le téléchargeant. */
export function decrireSauvegarde(chemin: string, lieu: Sauvegarde['lieu']): Sauvegarde {
  const { mtime } = statSync(chemin)
  const m = MOTIF.exec(basename(chemin))
  const date = !m || (!m[2] && dateLocale(mtime) === m[1]) ? mtime.toISOString()
    : m[2] ? new Date(`${m[1]}T${m[2]}:${m[3]}:${m[4]}`).toISOString() : m[1]!
  return { chemin, date, lieu, essai: basename(dirname(chemin)) === SOUS_DOSSIER_ESSAI }
}

function lister(dossier: string, lieu: Sauvegarde['lieu']): Sauvegarde[] {
  try {
    return readdirSync(dossier).filter((n) => MOTIF.test(n)).sort().reverse().map((n) => decrireSauvegarde(join(dossier, n), lieu))
      .sort((a, b) => b.date.localeCompare(a.date))
  } catch {
    return []
  }
}

/** Celles de l'ordinateur et du dossier choisi. Un essai peut aussi reprendre une vraie sauvegarde. */
export function listerSauvegardes(ctx: Contexte): Sauvegarde[] {
  const { sauvegarde } = lireReglages(ctx).dossiers
  const dossiers = !sauvegarde ? [] : ctx.essai ? [SOUS_DOSSIER_ESSAI, SOUS_DOSSIER] : [SOUS_DOSSIER]
  return [...lister(dossierLocal(ctx), 'ordinateur'), ...dossiers.flatMap((d) => lister(join(sauvegarde, d), 'dossier'))]
}

/** Une base du logiciel n'a que des tables et des index. Un déclencheur ou une vue changerait les données à l'insu de l'utilisateur. */
function refuserAutomatismes(base: Base): void {
  if (base.une("SELECT 1 FROM sqlite_master WHERE type NOT IN ('table', 'index')"))
    throw new ErreurMetier("Cette sauvegarde contient des éléments que le logiciel n'a pas créés. Elle n'est pas rechargée.")
}

/** Refuse un chemin qui ne peut pas être une sauvegarde. */
function controlerChemin(ctx: Contexte, chemin: string): { origine: string; locale: boolean } {
  const origine = dirname(resolve(chemin))
  const locale = origine === resolve(dossierLocal(ctx))
  if (!locale && origine === resolve(ctx.dossier)) throw new ErreurMetier("Ce fichier n'est pas une sauvegarde.")
  if (!existsSync(chemin)) throw new ErreurMetier('Cette sauvegarde est introuvable.')
  return { origine, locale }
}

/** Compte bancaire et dossiers qu'une sauvegarde remettrait en place, à relire avant de la recharger. Rien n'est changé. */
export function apercuSauvegarde(ctx: Contexte, chemin: string): ReglageRepris[] {
  const { origine } = controlerChemin(ctx, chemin)
  const copie = join(ctx.dossier, `${NOM_BASE}.apercu`)
  const reglages: ReglageRepris[] = []
  try {
    copyFileSync(chemin, copie)
    verifier(copie, (base) => {
      refuserAutomatismes(base)
      const [ici, la] = [lireReglages(ctx), lireReglages({ ...ctx, base })]
      const sauvegarde = ici.dossiers.sauvegarde || dossierDorigine(base, origine) || la.dossiers.sauvegarde
      const ajouter = (nom: string, valeur: string, actuel: string) => { if (valeur || actuel) reglages.push({ nom, valeur, actuel }) }
      ajouter('IBAN', formaterIban(la.banque.iban), formaterIban(ici.banque.iban))
      ajouter('Titulaire du compte', la.banque.nom, ici.banque.nom)
      ajouter('Clients et projets', la.dossiers.racine, ici.dossiers.racine)
      ajouter('Comptabilité', la.dossiers.comptabilite, ici.dossiers.comptabilite)
      ajouter('Excel de secours', la.dossiers.excel, ici.dossiers.excel)
      ajouter('Sauvegarde', sauvegarde, ici.dossiers.sauvegarde)
    })
  } finally {
    for (const suffixe of ['', '-wal', '-shm']) rmSync(copie + suffixe, { force: true })
  }
  return reglages
}

/**
 * Remplace les données par une sauvegarde, avec ses PDF s'ils sont à côté. Le logiciel doit redémarrer ensuite :
 * la base est fermée. Rend le nombre de PDF introuvables.
 */
export function restaurer(ctx: Contexte, chemin: string): number {
  const { origine, locale } = controlerChemin(ctx, chemin)
  const cible = join(ctx.dossier, NOM_BASE)
  const provisoire = `${cible}.restauration`
  let manquants = 0
  try {
    // La source n'est que lue. La copie de sécurité trie les anciennes : la nôtre est prise avant.
    copyFileSync(chemin, provisoire)
    verifier(provisoire, (base) => {
      refuserAutomatismes(base)
      // Une ancienne structure est mise à jour ici, sur la copie : en cas de problème, les données actuelles restent.
      base.migrer()
      // Revenir en arrière n'arrête pas la sauvegarde : le dossier choisi sur cet ordinateur reste.
      const ici = lireReglages(ctx).dossiers.sauvegarde || dossierDorigine(base, origine)
      if (ici) reglerSauvegarde(base, ici, Boolean(ctx.essai))
    })
    if (!locale) for (const pdf of DOSSIERS_PDF) copierPdf(join(origine, pdf), join(ctx.dossier, pdf), true)
    verifier(provisoire, (base) => { manquants = pdfManquants(base, ctx.dossier) })
    sauvegarderAvant(ctx)
  } catch (e) {
    rmSync(provisoire, { force: true })
    throw e
  }
  ctx.base.fermer()
  // La sauvegarde du jour déjà dans le dossier choisi sera mise de côté, pas remplacée par l'ancien état.
  rmSync(cheminSuivi(ctx), { force: true })
  for (const suffixe of ['-wal', '-shm']) rmSync(cible + suffixe, { force: true })
  renameSync(provisoire, cible)
  return manquants
}

/** Sur un nouvel ordinateur, la sauvegarde continue dans le dossier d'où elle vient, si l'ancien n'existe pas ici. */
function dossierDorigine(base: Base, origine: string): string {
  if (basename(origine) !== SOUS_DOSSIER) return ''
  const lue = base.une<{ valeur: string }>("SELECT valeur FROM reglages WHERE cle = 'dossiers'")
  const ancien = lue && (JSON.parse(lue.valeur) as { sauvegarde?: string }).sauvegarde
  return ancien && existsSync(ancien) ? '' : dirname(origine)
}

function pdfManquants(base: Base, dossier: string): number {
  return ['pieces', 'devis'].flatMap((table) => base.toutes<{ pdfFichier: string }>(`SELECT pdf_fichier FROM ${table} WHERE pdf_fichier <> ''`))
    .filter((p) => !pdfGarde(dossier, p.pdfFichier)).length
}
