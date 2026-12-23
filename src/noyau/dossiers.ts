// Les dossiers de l'entreprise. Le logiciel y crée ce qui manque et y ajoute des PDF, sans plus :
// rien n'y est jamais écrasé, renommé, déplacé ni supprimé.
import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { nomProjet } from '../commun/pieces'
import type { Client, DossierPropose, Projet, SorteDossier } from '../commun/types'
import type { Contexte } from './base'
import { nomDossier } from './noms'
import { lireReglages } from './reglages'

const PARTICULIERS = '01_Particuliers'
const CECB = '00_CECB'
const COMPTABILITE = '10_Comptabilité'

type Nomme = Pick<Client, 'nom' | 'code'> & { id?: number }
type ProjetNomme = Pick<Projet, 'numero' | 'clientFinal' | 'lieu' | 'objet' | 'type'>

function estDossier(chemin: string): boolean {
  try {
    return statSync(chemin).isDirectory()
  } catch {
    return false
  }
}

function sousDossiers(parent: string): string[] {
  try {
    return readdirSync(parent, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name)
  } catch {
    return []
  }
}

const comparable = (nom: string) => nom.normalize('NFC').toLocaleLowerCase('fr')

/** Les suffixes que portent certains dossiers, comme « _F » ou « 123 F ». */
const SUFFIXES = ['_f', ' f']

/** Dossier déjà là sous ce nom, sans tenir compte des majuscules, avec ou sans suffixe « F ». */
function existant(parent: string, nom: string): string | undefined {
  const voulu = comparable(nom)
  if (!voulu) return undefined
  const noms = sousDossiers(parent)
  const trouve = noms.find((n) => comparable(n) === voulu) ?? noms.find((n) => SUFFIXES.some((s) => comparable(n) === voulu + s))
  return trouve && join(parent, trouve)
}

function propose(parent: string, nom: string, autre?: string): DossierPropose | null {
  const deja = existant(parent, nom) ?? autre
  if (deja) return { chemin: deja, existe: true }
  return nom ? { chemin: join(parent, nom), existe: false } : null
}

const racine = (ctx: Contexte) => lireReglages(ctx).dossiers.racine

/**
 * Dossier d'une entreprise : celui qui contient déjà ses projets techniques, même sous un autre nom,
 * sinon celui qui porte son nom ou son code court.
 */
function dossierEntreprise(ctx: Contexte, base: string, client: Nomme): DossierPropose | null {
  if (client.id) {
    const projets = ctx.base.toutes<{ dossier: string }>(
      "SELECT dossier FROM projets WHERE client_id = ? AND type = 'technique' AND dossier <> '' ORDER BY id DESC", client.id)
    for (const { dossier } of projets) {
      const parent = dirname(resolve(dossier))
      const direct = dirname(parent) === resolve(base) && ![PARTICULIERS, CECB, COMPTABILITE].includes(basename(parent))
      if (direct && estDossier(parent)) return { chemin: join(base, relative(resolve(base), parent)), existe: true }
    }
  }
  // Les dossiers d'entreprise s'appellent « 01_Nom ».
  const voulus = [client.nom, client.code].map((n) => comparable(nomDossier(n))).filter(Boolean)
  const noms = sousDossiers(base).filter((n) => ![PARTICULIERS, CECB, COMPTABILITE].includes(n))
  for (const voulu of voulus) {
    const trouve = noms.find((n) => comparable(n).replace(/^\d+_/, '') === voulu)
    if (trouve) return { chemin: join(base, trouve), existe: true }
  }
  return { chemin: join(base, `01_${nomDossier(client.nom)}`), existe: false }
}

export function proposerDossierClient(ctx: Contexte, client: Nomme, sorte: SorteDossier): DossierPropose | null {
  const base = racine(ctx)
  if (!base || !nomDossier(client.nom)) return null
  return sorte === 'particulier' ? propose(join(base, PARTICULIERS), nomDossier(client.nom)) : dossierEntreprise(ctx, base, client)
}

/**
 * Menuiserie : le dossier du particulier. Certificat : un dossier à son numéro dans 00_CECB.
 * Sinon : un dossier « numéro client - lieu - objet » dans celui de l'entreprise.
 */
export function proposerDossierProjet(ctx: Contexte, client: Client, p: ProjetNomme): DossierPropose | null {
  const base = racine(ctx)
  if (!base) return null
  if (p.type === 'menuiserie') return proposerDossierClient(ctx, client, 'particulier')
  const nom = nomDossier(nomProjet(p))
  if (!nom) return null
  if (p.type === 'cecb') return propose(join(base, CECB), nomDossier(p.numero) || nom)
  if (p.type === 'autre') {
    const particulier = existant(join(base, PARTICULIERS), nomDossier(client.nom))
    if (particulier) return { chemin: particulier, existe: true }
  }
  const entreprise = dossierEntreprise(ctx, base, client)
  if (!entreprise) return null
  // Un seul dossier commence par ce numéro : c'est celui du projet, même s'il est libellé autrement.
  const numero = comparable(nomDossier(p.numero))
  const memeNumero = numero.length < 4 ? [] : sousDossiers(entreprise.chemin)
    .filter((n) => comparable(n) === numero || [' ', '_'].some((s) => comparable(n).startsWith(numero + s)))
  return propose(entreprise.chemin, nom, memeNumero.length === 1 ? join(entreprise.chemin, memeNumero[0]!) : undefined)
}

/** La racine n'est jamais créée : absente, c'est un disque débranché ou un réglage à corriger. */
function creer(base: string, chemin: string): void {
  if (!estDossier(base)) throw new Error(`le dossier racine est introuvable (${base})`)
  mkdirSync(chemin, { recursive: true })
}

const echec = (e: unknown) => `Le dossier n'a pas pu être créé : ${(e as Error).message}.`

/** Rend un avertissement en cas d'échec. */
export function creerDossierClient(ctx: Contexte, client: Client, sorte: SorteDossier): string | undefined {
  try {
    const d = proposerDossierClient(ctx, client, sorte)
    if (d && !d.existe) creer(racine(ctx), d.chemin)
    return undefined
  } catch (e) {
    return echec(e)
  }
}

export function creerDossierProjet(ctx: Contexte, client: Client, p: ProjetNomme): { chemin?: string; avertissement?: string } {
  try {
    const d = proposerDossierProjet(ctx, client, p)
    if (!d) return {}
    if (!d.existe) {
      creer(racine(ctx), d.chemin)
      // Un dossier repris reste tel quel : les sous-dossiers ne vont que dans un dossier neuf.
      // Les particuliers et les certificats n'ont pas de sous-dossiers réguliers.
      const enEntreprise = p.type !== 'cecb' && basename(dirname(d.chemin)) !== PARTICULIERS
      if (enEntreprise) for (const sous of lireReglages(ctx).sousDossiers) mkdirSync(join(d.chemin, sous), { recursive: true })
    }
    return { chemin: d.chemin }
  } catch (e) {
    return { avertissement: echec(e) }
  }
}

/**
 * Dossier où écrire les fichiers d'un projet. Pendant un essai, un projet repris garde le chemin de son vrai
 * dossier : ses fichiers vont alors dans un dossier du même genre, à l'intérieur de celui de l'essai.
 */
export function dossierEcriture(ctx: Contexte, client: Client, projet: Projet): string {
  if (!ctx.essai || !projet.dossier) return projet.dossier
  const chemin = relative(resolve(ctx.essai), resolve(projet.dossier))
  if (chemin && !chemin.startsWith('..') && !isAbsolute(chemin)) return projet.dossier
  return creerDossierProjet(ctx, client, projet).chemin ?? ''
}

/**
 * Où vont les factures, hors comptabilité : le dossier du projet. Celles des certificats vont dans 00_CECB.
 * Une facture sans projet va chez le particulier, ou dans 00_CECB pour un client de certificats.
 */
export function dossierFactures(ctx: Contexte, client: Client, projet: Projet | null): { quoi: string; racine: string } | null {
  const base = racine(ctx)
  const cecb = base ? join(base, CECB) : ''
  if (projet) {
    if (projet.type === 'cecb' && cecb && estDossier(cecb)) return { quoi: 'le dossier des certificats', racine: cecb }
    const dossier = dossierEcriture(ctx, client, projet)
    return dossier ? { quoi: 'le dossier du projet', racine: dossier } : null
  }
  if (!base) return null
  const particulier = existant(join(base, PARTICULIERS), nomDossier(client.nom))
  if (particulier) return { quoi: 'le dossier du client', racine: particulier }
  const certificats = ctx.base.une("SELECT 1 FROM projets WHERE client_id = ? AND type = 'cecb'", client.id)
  return certificats && existsSync(cecb) ? { quoi: 'le dossier des certificats', racine: cecb } : null
}

/** Celui des réglages, sinon « 10_Comptabilité » s'il est dans le dossier racine. */
export function dossierComptabilite(ctx: Contexte): string {
  const { comptabilite, racine: base } = lireReglages(ctx).dossiers
  if (comptabilite || !base) return comptabilite
  return existant(base, COMPTABILITE) ?? ''
}
