// Les dossiers de l'entreprise. Le logiciel y crée ce qui manque et y ajoute des PDF, sans plus :
// rien n'y est jamais écrasé, renommé, déplacé ni supprimé.
import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { descriptifProjet, nomProjet } from '../commun/pieces'
import type { Client, DossierPropose, Projet, Reglages, SorteDossier } from '../commun/types'
import type { Contexte } from './base'
import { nomDossier } from './noms'
import { enregistrerReglages, lireReglages } from './reglages'

const PARTICULIERS = '01_Particuliers'
const CECB = '00_CECB'
const COMPTABILITE = '10_Comptabilité'

type Nomme = Pick<Client, 'nom' | 'code'> & { id?: number }
type ProjetNomme = Pick<Projet, 'numero' | 'clientFinal' | 'lieu' | 'objet' | 'type'> & { id?: number }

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

const sansAccent = (nom: string) => nom.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('fr')

/** Seulement les lettres et les chiffres : « 01_Atelier-Nord » et « Atelier Nord » se valent. */
const serre = (nom: string) => sansAccent(nom).replace(/[^a-z0-9]/g, '')

/** Nom d'entreprise sans sa forme juridique, souvent oubliée dans le nom du dossier. */
const serreEntreprise = (nom: string) => serre(nom.trim().replace(/[\s_,-]+(s\.?a\.?|s\.?[àa]\.?r\.?l\.?|snc|ag|gmbh)$/i, ''))

/** Le seul qui convient, ou rien : dans le doute, aucun n'est choisi. */
const seul = (noms: string[]): string | undefined => (noms.length === 1 ? noms[0] : undefined)

/** Vrai si `chemin` est `parent` ou s'y trouve. */
export function dansDossier(parent: string, chemin: string): boolean {
  if (!parent || !chemin) return false
  const r = relative(resolve(parent), resolve(chemin))
  return !/^\.\.([\\/]|$)/.test(r) && !isAbsolute(r)
}

/** Les suffixes que portent certains dossiers, comme « _F » ou « 123 F ». */
const SUFFIXES = ['_f', ' f']

/** Dossier déjà là sous ce nom, sans tenir compte des majuscules, des espaces ni des tirets, avec ou sans suffixe « F ». */
function existant(parent: string, nom: string): string | undefined {
  const voulu = comparable(nom)
  if (!voulu) return undefined
  const noms = sousDossiers(parent)
  const trouve = noms.find((n) => comparable(n) === voulu) ?? noms.find((n) => SUFFIXES.some((s) => comparable(n) === voulu + s))
    ?? (serre(nom).length < 4 ? undefined : seul(noms.filter((n) => serre(n) === serre(nom) || serre(n.replace(/[_ ]f$/i, '')) === serre(nom))))
  return trouve && join(parent, trouve)
}

function propose(parent: string, nom: string): DossierPropose | null {
  const deja = existant(parent, nom)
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
  const court = serreEntreprise(client.nom)
  const proche = court.length < 4 ? undefined : seul(noms.filter((n) => serreEntreprise(n.replace(/^\d+_/, '')) === court))
  if (proche) return { chemin: join(base, proche), existe: true }
  return { chemin: join(base, `01_${nomDossier(client.nom)}`), existe: false }
}

const mots = (texte: string) => new Set(sansAccent(texte).split(/[^a-z0-9]+/).filter((m) => m.length > 2 && !/^\d+$/.test(m)))
const chiffres = (texte: string) => [...texte].sort().join('')

/** Dossier d'un projet technique libellé autrement, reconnu à son numéro. */
function parNumero(ctx: Contexte, base: string, entreprise: string, p: ProjetNomme): string | undefined {
  const numero = comparable(nomDossier(p.numero))
  if (numero.length < 4) return undefined
  const porte = (n: string) => comparable(n).startsWith(numero) && /^($|[ _]|-(?!\d))/.test(n.slice(numero.length))
  const siens = sousDossiers(entreprise).filter(porte)
  if (siens.length) return siens.length === 1 ? join(entreprise, siens[0]!) : undefined

  // Deux chiffres inversés dans le nom du dossier, mais le même libellé : c'est lui, sauf si un autre projet le revendique.
  const libelle = serre(descriptifProjet(p))
  const inverse = libelle.length < 6 || !/^\d+$/.test(numero) ? undefined : seul(sousDossiers(entreprise).filter((n) => {
    const m = /^(\d+)[ _-]+(.+?)(?:[_ ]f)?$/i.exec(n)
    return m !== null && m[1] !== numero && chiffres(m[1]!) === chiffres(numero) && serre(m[2]!) === libelle
      && !ctx.base.une('SELECT 1 FROM projets WHERE id <> ? AND (numero = ? OR dossier = ?)', p.id ?? 0, m[1], join(entreprise, n))
  }))
  if (inverse) return join(entreprise, inverse)

  // Rangé sous un autre nom d'entreprise : il faut alors aussi un mot du libellé en commun.
  const voulus = mots(descriptifProjet(p))
  return seul(sousDossiers(base).filter((n) => ![PARTICULIERS, CECB, COMPTABILITE].includes(n) && join(base, n) !== entreprise)
    .flatMap((e) => sousDossiers(join(base, e)).filter((n) => porte(n) && [...mots(n)].some((m) => voulus.has(m))).map((n) => join(base, e, n))))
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
  const deja = existant(entreprise.chemin, nom) ?? parNumero(ctx, base, entreprise.chemin, p)
  return deja ? { chemin: deja, existe: true } : { chemin: join(entreprise.chemin, nom), existe: false }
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
 * Un dossier inconnu, renommé ou déplacé est cherché dans la racine, sans rien créer.
 */
export function dossierEcriture(ctx: Contexte, client: Client, projet: Projet): string {
  if (ctx.essai && projet.dossier && !dansDossier(ctx.essai, projet.dossier)) return creerDossierProjet(ctx, client, projet).chemin ?? ''
  if (projet.dossier && estDossier(projet.dossier)) return projet.dossier
  return retrouver(ctx, client, projet) ?? projet.dossier
}

/** Dossier déjà là pour ce projet dans la racine. Le projet le retient. */
function retrouver(ctx: Contexte, client: Client, projet: Projet): string | undefined {
  const d = proposerDossierProjet(ctx, client, projet)
  if (!d?.existe) return undefined
  ctx.base.modifier('projets', projet.id, { dossier: d.chemin })
  return d.chemin
}

/**
 * Relie chaque projet à son dossier dans la racine : ceux qui n'en ont pas, dont le dossier a disparu, ou qui sont encore
 * dans l'ancienne racine. Rien n'est créé ni déplacé. Un projet introuvable garde son ancien chemin.
 */
export function relierDossiers(ctx: Contexte, ancienne = ''): void {
  const base = racine(ctx)
  if (!base || !estDossier(base)) return
  for (const p of ctx.base.toutes<Projet>('SELECT * FROM projets ORDER BY id')) {
    if (ctx.essai && p.dossier && !dansDossier(ctx.essai, p.dossier)) continue
    const aGarder = estDossier(p.dossier) && (dansDossier(base, p.dossier) || !dansDossier(ancienne, p.dossier))
    if (!aGarder) retrouver(ctx, ctx.base.une<Client>('SELECT * FROM clients WHERE id = ?', p.clientId)!, p)
  }
}

/**
 * Enregistre les réglages. Quand la racine change, la comptabilité et l'Excel de secours qui étaient dans l'ancienne
 * suivent, et les projets sont reliés à leurs dossiers dans la nouvelle : l'ancienne devient une archive.
 */
export function changerReglages(ctx: Contexte, r: Reglages): Reglages {
  const avant = lireReglages(ctx).dossiers
  const dossiers = { ...r.dossiers }
  const change = dossiers.racine !== '' && avant.racine !== '' && resolve(dossiers.racine) !== resolve(avant.racine)
  if (change && !ctx.essai) for (const cle of ['comptabilite', 'excel'] as const) {
    if (!dansDossier(avant.racine, dossiers[cle]) || dansDossier(dossiers.racine, dossiers[cle])) continue
    const suivant = join(dossiers.racine, relative(resolve(avant.racine), resolve(dossiers[cle])))
    dossiers[cle] = estDossier(suivant) ? suivant : ''
  }
  const enregistres = enregistrerReglages(ctx, { ...r, dossiers })
  relierDossiers(ctx, avant.racine)
  return enregistres
}

/** Ce qui empêcherait de ranger un fichier au bon endroit. */
export function problemesDossiers(ctx: Contexte): string[] {
  const { racine: base, comptabilite, excel } = lireReglages(ctx).dossiers
  const messages: string[] = []
  if (excel && !ctx.essai && !estDossier(excel)) messages.push(`Le dossier de l'Excel de secours est introuvable : ${excel}`)
  if (comptabilite && !estDossier(comptabilite)) messages.push(`Le dossier de comptabilité est introuvable : ${comptabilite}`)
  if (!base) return messages
  if (!estDossier(base)) return [`Le dossier des clients et projets est introuvable : ${base}`, ...messages]
  if (!dossierComptabilite(ctx)) messages.push(`Aucun dossier « ${COMPTABILITE} » dans le dossier des clients : les factures n'y sont pas copiées.`)
  const actifs = ctx.base.toutes<Projet>('SELECT * FROM projets WHERE archive = 0 ORDER BY id').filter((p) => !(ctx.essai && p.dossier))
  const sans = actifs.filter((p) => !estDossier(p.dossier)).map(nomProjet)
  if (sans.length) messages.push(`Projets en cours sans dossier : ${sans.join(', ')}. Leurs factures ne sont pas rangées avec le projet.`)
  const ailleurs = actifs.filter((p) => estDossier(p.dossier) && !dansDossier(base, p.dossier)).map(nomProjet)
  if (ailleurs.length) messages.push(`Projets en cours dont le dossier est ailleurs que dans le dossier des clients : ${ailleurs.join(', ')}.`)
  return messages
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
