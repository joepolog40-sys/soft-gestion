import { createHash } from 'node:crypto'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { formaterQuantite, partPourcent } from '../commun/argent'
import { ajouterJours, estDate, formaterDate } from '../commun/dates'
import { chiffrerDevis, choixRetenus, nomDevis, sectionsDevis, sectionsRetenues, totauxRetenus, type SectionDevis } from '../commun/devis'
import { descriptifProjet, libelleRabais, ligneLisible, MONTANT_MAX, montantLigne, nomPiece, nomProjet } from '../commun/pieces'
import type {
  AcceptationDevis, Controle, DevisAccepte, DevisDetail, DevisResume, DevisSaisi, Ligne, LigneDevis, NouveauDevis, PieceBase, Projet,
} from '../commun/types'
import { ErreurMetier, noter, type Contexte } from './base'
import { lireClient } from './clients'
import type { ContenuDevis, SectionImprimee } from './contenu'
import { dossierEcriture, dossierFactures } from './dossiers'
import { archiver, nomPropre, noterAttente, ranger, SANS_DOSSIER, type EchecCopie, type EmplacementCopie } from './fichiers'
import { genererPdfDevis } from './pdfDevis'
import { creerPiece } from './pieces'
import { enregistrerProjet, lireProjet, lireProjetDetail } from './projets'
import { lireReglages } from './reglages'

export type LigneBase = Omit<DevisDetail, 'nom' | 'clientNom' | 'descriptif' | 'totalCents' | 'aPartirDe' | 'lignes' | 'projetNom' | 'corrige' | 'remplacePar' | 'factureSur'> & {
  totalCents: number | null
  accepteCents: number | null
  contenu: string | null
  pdfFichier: string | null
  pdfSha256: string | null
}

// ---------------------------------------------------------------- Lecture

export function lireBase(ctx: Contexte, id: number): LigneBase {
  const d = ctx.base.une<LigneBase>('SELECT * FROM devis WHERE id = ?', id)
  if (!d) throw new ErreurMetier("Ce devis n'existe plus.")
  return d
}

function lireBrouillon(ctx: Contexte, id: number): LigneBase {
  const d = lireBase(ctx, id)
  if (d.statut !== 'brouillon') throw new ErreurMetier(`${nomDevis(d)} est déjà émis. Pour le changer, créez une nouvelle version.`)
  return d
}

const lireLignes = (ctx: Contexte, id: number): LigneDevis[] =>
  ctx.base.toutes<LigneDevis>('SELECT type, description, unite, quantite, prix, choix, retenu FROM devis_lignes WHERE devis_id = ? ORDER BY position, id', id)

function ecrireLignes(ctx: Contexte, id: number, lignes: LigneDevis[]): void {
  ctx.base.executer('DELETE FROM devis_lignes WHERE devis_id = ?', id)
  lignes.forEach(({ type, description, unite, quantite, prix, choix, retenu }, position) =>
    ctx.base.inserer('devis_lignes', { devisId: id, position, type, description, unite, quantite, prix, choix, retenu }))
}

function resumer(ctx: Contexte, condition: string, ...params: number[]): DevisResume[] {
  return ctx.base.toutes<LigneBase & { clientNom: string }>(`
    SELECT d.*, c.nom AS client_nom FROM devis d JOIN clients c ON c.id = d.client_id WHERE ${condition}
    ORDER BY d.statut <> 'brouillon', d.date DESC, d.id DESC`, ...params)
    .map((d) => {
      const { totaux, variantes } = chiffrerDevis({ ...d, lignes: lireLignes(ctx, d.id) })
      return {
        id: d.id, numero: d.numero, version: d.version, nom: nomDevis(d), clientId: d.clientId, clientNom: d.clientNom, projetId: d.projetId,
        statut: d.statut, date: d.date, valableJusqu: d.valableJusqu, descriptif: descriptifProjet(d),
        totalCents: d.accepteCents ?? d.totalCents ?? totaux.total, aPartirDe: d.statut !== 'accepte' && variantes.length > 1,
        decideLe: d.decideLe, facturation: d.facturation, acomptePourcent: d.acomptePourcent,
      }
    })
}

export function listerDevis(ctx: Contexte, filtre: { projetId?: number; clientId?: number } = {}): DevisResume[] {
  if (filtre.projetId !== undefined) return resumer(ctx, 'd.projet_id = ?', filtre.projetId)
  if (filtre.clientId !== undefined) return resumer(ctx, 'd.client_id = ?', filtre.clientId)
  return resumer(ctx, '1 = 1')
}

export function lireDevisDetail(ctx: Contexte, id: number): DevisDetail {
  const d = lireBase(ctx, id)
  const suivante = ctx.base.une<LigneBase>('SELECT * FROM devis WHERE corrige_id = ? ORDER BY id DESC', id)
  const precedente = d.corrigeId === null ? null : lireBase(ctx, d.corrigeId)
  const facture = factureDuDevis(ctx, id)
  return {
    ...resumer(ctx, 'd.id = ?', id)[0]!,
    validiteJours: d.validiteJours, clientFinal: d.clientFinal, lieu: d.lieu, objet: d.objet, reference: d.reference, type: d.type,
    texte: d.texte, conditions: d.conditions, phraseFin: d.phraseFin, signature: d.signature,
    rabaisType: d.rabaisType, rabaisValeur: d.rabaisValeur, rabaisLibelle: d.rabaisLibelle, arrondi: d.arrondi, corrigeId: d.corrigeId,
    lignes: lireLignes(ctx, id),
    projetNom: d.projetId === null ? null : nomProjet(lireProjet(ctx, d.projetId)),
    corrige: precedente && { id: precedente.id, nom: nomDevis(precedente), statut: precedente.statut },
    remplacePar: suivante ? { id: suivante.id, nom: nomDevis(suivante), statut: suivante.statut } : null,
    factureSur: facture ? { id: facture.id, nom: nomPiece(facture) } : null,
  }
}

export const factureDuDevis = (ctx: Contexte, id: number): PieceBase | undefined =>
  ctx.base.une<PieceBase>("SELECT f.* FROM lignes l JOIN pieces f ON f.id = l.piece_id WHERE l.devis_id = ? AND f.statut = 'emise'", id)

// ---------------------------------------------------------------- Création et modification

/** « 26-03 » : l'année, puis un compteur, comme sur ses devis. Un brouillon supprimé libère son numéro. */
export function prochainNumeroDevis(ctx: Contexte): string {
  const annee = ctx.aujourdhui().slice(2, 4)
  const rangs = ctx.base.toutes<{ numero: string }>('SELECT DISTINCT numero FROM devis WHERE numero LIKE ?', `${annee}-%`)
    .map((d) => (/^\d\d-(\d{1,5})$/.exec(d.numero)?.[1] ?? '0'))
  return `${annee}-${String(Math.max(0, ...rangs.map(Number)) + 1).padStart(2, '0')}`
}

const LIGNE: LigneDevis = { type: 'ligne', description: '', unite: '', quantite: 1000, prix: 0, choix: 'compris', retenu: false }

export function creerDevis(ctx: Contexte, demande: NouveauDevis): DevisDetail {
  return ctx.base.transaction(() => {
    const { devis: r, facturation } = lireReglages(ctx)
    const projet = demande.projetId === null ? null : lireProjet(ctx, demande.projetId)
    const client = lireClient(ctx, projet ? projet.clientId : (demande as { clientId: number }).clientId)
    const id = ctx.base.inserer('devis', {
      numero: prochainNumeroDevis(ctx), clientId: client.id, projetId: projet?.id ?? null, statut: 'brouillon', validiteJours: r.validiteJours,
      clientFinal: projet?.clientFinal ?? '', lieu: projet?.lieu ?? '', objet: projet?.objet ?? '', reference: projet?.reference ?? '',
      type: projet?.type ?? 'menuiserie', texte: r.texte, conditions: r.conditions, phraseFin: r.phraseFin,
      acomptePourcent: r.acomptePourcent, signature: r.signature, arrondi: facturation.arrondi,
    })
    ecrireLignes(ctx, id, [LIGNE])
    noter(ctx, 'devis', id, 'créé')
    return lireDevisDetail(ctx, id)
  })
}

function copier(ctx: Contexte, d: LigneBase, plus: Partial<LigneBase>): DevisDetail {
  const id = ctx.base.inserer('devis', {
    numero: d.numero, version: d.version, clientId: d.clientId, projetId: d.projetId, statut: 'brouillon', validiteJours: d.validiteJours,
    clientFinal: d.clientFinal, lieu: d.lieu, objet: d.objet, reference: d.reference, type: d.type, texte: d.texte, conditions: d.conditions,
    phraseFin: d.phraseFin, acomptePourcent: d.acomptePourcent, signature: d.signature, rabaisType: d.rabaisType, rabaisValeur: d.rabaisValeur,
    rabaisLibelle: d.rabaisLibelle, arrondi: d.arrondi, ...plus,
  })
  ecrireLignes(ctx, id, lireLignes(ctx, d.id).map((l) => ({ ...l, retenu: false })))
  return lireDevisDetail(ctx, id)
}

/** Repart d'un ancien devis. Pour un autre client, le chantier et la référence sont à remplir. */
export function dupliquerDevis(ctx: Contexte, id: number, clientId: number): DevisDetail {
  return ctx.base.transaction(() => {
    const d = lireBase(ctx, id)
    lireClient(ctx, clientId)
    const copie = copier(ctx, d, {
      numero: prochainNumeroDevis(ctx), version: 1, clientId, projetId: null, ...(clientId === d.clientId ? {} : { clientFinal: '', lieu: '', reference: '' }),
    })
    noter(ctx, 'devis', copie.id, 'copié', { depuis: nomDevis(d) })
    return copie
  })
}

/** Prépare une nouvelle version. L'ancienne reste valable jusqu'à l'émission de la nouvelle. */
export function corrigerDevis(ctx: Contexte, id: number): DevisDetail {
  return ctx.base.transaction(() => {
    const d = lireBase(ctx, id)
    if (d.statut === 'accepte') throw new ErreurMetier(`${nomDevis(d)} est accepté. Annulez d'abord l'acceptation, ou faites un devis complémentaire depuis le projet.`)
    if (d.statut !== 'emis' && d.statut !== 'refuse') throw new ErreurMetier(`${nomDevis(d)} ne peut pas avoir de nouvelle version.`)
    const enCours = nouvelleVersionEnCours(ctx, id)
    if (enCours) return lireDevisDetail(ctx, enCours.id)
    const nouvelle = copier(ctx, d, { version: d.version + 1, corrigeId: id })
    noter(ctx, 'devis', nouvelle.id, 'nouvelle version préparée', { corrige: nomDevis(d) })
    return nouvelle
  })
}

const nouvelleVersionEnCours = (ctx: Contexte, id: number): LigneBase | undefined =>
  ctx.base.une<LigneBase>("SELECT * FROM devis WHERE corrige_id = ? AND statut = 'brouillon'", id)

export function enregistrerDevis(ctx: Contexte, id: number, saisi: DevisSaisi): DevisDetail {
  return ctx.base.transaction(() => {
    const d = lireBrouillon(ctx, id)
    const numero = saisi.numero.trim()
    if (numero !== d.numero) {
      if (!numero || numero.length > 20) throw new ErreurMetier('Le numéro du devis doit compter de 1 à 20 signes.')
      if (d.corrigeId !== null) throw new ErreurMetier("Une nouvelle version garde le numéro du devis d'origine.")
      if (ctx.base.une('SELECT 1 FROM devis WHERE numero = ? AND id <> ?', numero, id)) throw new ErreurMetier(`Le devis ${numero} existe déjà.`)
    }
    if (saisi.date !== null && !estDate(saisi.date)) throw new ErreurMetier("La date du devis n'est pas valable.")
    if (saisi.validiteJours !== null && (!Number.isInteger(saisi.validiteJours) || saisi.validiteJours < 0))
      throw new ErreurMetier('La validité doit être un nombre de jours.')
    if (!Number.isInteger(saisi.acomptePourcent) || saisi.acomptePourcent < 0 || saisi.acomptePourcent > 10000)
      throw new ErreurMetier("L'acompte à la commande doit être entre 0 et 100 %.")
    if (!Number.isInteger(saisi.rabaisValeur) || saisi.rabaisValeur < 0) throw new ErreurMetier('Le rabais doit être un nombre positif.')
    if (saisi.rabaisType === 'pourcent' && saisi.rabaisValeur > 10000) throw new ErreurMetier('Le rabais ne peut pas dépasser 100 %.')
    if (saisi.lignes.some((l) => !ligneLisible(l))) throw new ErreurMetier('Une quantité ou un prix est illisible.')
    ctx.base.modifier('devis', id, {
      numero, date: saisi.date, validiteJours: saisi.validiteJours, clientFinal: saisi.clientFinal.trim(), lieu: saisi.lieu.trim(),
      objet: saisi.objet.trim(), reference: saisi.reference.trim(), type: saisi.type, texte: saisi.texte.trim(), conditions: saisi.conditions.trim(),
      phraseFin: saisi.phraseFin.trim(), acomptePourcent: saisi.acomptePourcent, signature: saisi.signature, rabaisType: saisi.rabaisType,
      rabaisValeur: saisi.rabaisType === 'aucun' ? 0 : saisi.rabaisValeur, rabaisLibelle: saisi.rabaisLibelle.trim() || 'Rabais', arrondi: saisi.arrondi,
    })
    ecrireLignes(ctx, id, saisi.lignes.map((l) => (l.type === 'titre'
      ? { ...LIGNE, type: 'titre', description: l.description, quantite: 0, choix: l.choix }
      : { ...LIGNE, description: l.description, unite: l.unite, quantite: l.quantite, prix: l.prix })))
    return lireDevisDetail(ctx, id)
  })
}

// ---------------------------------------------------------------- Émission

export function controlerDevis(ctx: Contexte, id: number): Controle {
  const d = lireBrouillon(ctx, id)
  const bloquants: string[] = []
  const avertissements: string[] = []
  const lignes = lireLignes(ctx, id)
  const sections = sectionsDevis(lignes)
  const { totaux, variantes, options } = chiffrerDevis({ ...d, lignes })
  const client = lireClient(ctx, d.clientId)
  const { entreprise } = lireReglages(ctx)

  if (!client.npa || !client.localite) bloquants.push(`L'adresse de ${client.nom} est incomplète (NPA et localité).`)
  if (!entreprise.nom || !entreprise.npa || !entreprise.localite) bloquants.push("L'adresse de l'entreprise est incomplète dans les réglages.")
  if (!lignes.some((l) => l.type === 'ligne')) bloquants.push("Le devis n'a aucune ligne.")
  else if (totaux.total <= 0) bloquants.push('Le total du devis doit être positif.')
  else if (totaux.total > MONTANT_MAX) bloquants.push('Le total du devis est trop grand. Vérifiez les quantités et les prix.')
  for (const s of sections) if (s.choix !== 'compris' && !s.lignes.length) bloquants.push(`« ${s.nom} » n'a aucune ligne.`)
  if (d.corrigeId !== null) {
    const ancien = lireBase(ctx, d.corrigeId)
    if (ancien.statut === 'accepte') bloquants.push(`${nomDevis(ancien)} a été accepté entre-temps.`)
  }

  if (variantes.length === 1) avertissements.push("Il n'y a qu'une variante : le client n'a pas de choix à faire.")
  for (const o of options) if (o.lignes.length && o.montant === 0) avertissements.push(`« ${o.nom} » est à zéro.`)
  const vides = lignes.filter((l) => l.type === 'ligne' && !l.description.trim()).length
  if (vides) avertissements.push(vides === 1 ? "Une ligne n'a pas de description." : `${vides} lignes n'ont pas de description.`)
  const gratuites = lignes.filter((l) => l.type === 'ligne' && l.description.trim() && montantLigne(l) === 0)
  for (const l of gratuites) avertissements.push(`« ${l.description.split('\n')[0]} » est à zéro.`)
  if (!descriptifProjet(d)) avertissements.push("Le devis n'a pas d'objet.")
  if (d.date && d.date > ctx.aujourdhui()) avertissements.push(`Le devis est daté du ${formaterDate(d.date)}, dans le futur.`)
  if (d.validiteJours !== null && ajouterJours(d.date ?? ctx.aujourdhui(), d.validiteJours) < ctx.aujourdhui()) avertissements.push('La validité du devis est déjà passée.')
  if (!client.rue) avertissements.push(`L'adresse de ${client.nom} n'a pas de rue.`)
  return { bloquants, avertissements }
}

const imprimer = (s: SectionDevis): SectionImprimee => ({
  titre: s.nom, montant: s.montant,
  lignes: s.lignes.map((l) => ({ description: l.description, unite: l.unite, quantite: l.quantite, prix: l.prix, total: montantLigne(l) })),
})

function construireContenu(ctx: Contexte, d: LigneBase, brouillon: boolean): ContenuDevis {
  const r = lireReglages(ctx)
  const client = lireClient(ctx, d.clientId)
  const { nom, rue, numeroRue, npa, localite, pays } = client
  const lignes = lireLignes(ctx, d.id)
  const { totaux, variantes, options } = chiffrerDevis({ ...d, lignes })
  const date = d.date ?? ctx.aujourdhui()
  return {
    brouillon, nom: nomDevis(d), numero: d.numero, version: d.version, emetteur: r.entreprise,
    destinataire: { nom, rue, numeroRue, npa, localite, pays }, date, validiteJours: d.validiteJours,
    valableJusqu: d.validiteJours === null ? null : ajouterJours(date, d.validiteJours),
    concerne: descriptifProjet(d), reference: d.reference, texte: d.texte,
    compris: sectionsDevis(lignes).filter((s) => s.choix === 'compris').map(imprimer),
    variantes: variantes.map((v) => ({ ...imprimer(v.section), totaux: v.totaux })),
    options: options.map(imprimer),
    rabaisLibelle: libelleRabais(d), totaux, mentionTva: r.facturation.mentionTva,
    acomptePourcent: d.acomptePourcent, acompteCents: variantes.length ? null : partPourcent(totaux.total, d.acomptePourcent),
    delaiJours: client.delaiJours ?? r.facturation.delaiJours, conditions: d.conditions, phraseFin: d.phraseFin, signature: d.signature,
  }
}

/** Aperçu d'un brouillon, avec filigrane, ou PDF conservé d'un devis émis. */
export async function pdfDeDevis(ctx: Contexte, id: number): Promise<Uint8Array> {
  const d = lireBase(ctx, id)
  if (d.statut === 'brouillon') return genererPdfDevis(construireContenu(ctx, d, true), lireReglages(ctx).logo)
  return readFileSync(cheminPdfDevis(ctx, id))
}

export function cheminPdfDevis(ctx: Contexte, id: number): string {
  const d = lireBase(ctx, id)
  const chemin = d.pdfFichier && join(ctx.dossier, d.pdfFichier)
  if (!chemin || !existsSync(chemin)) throw new ErreurMetier(`Le PDF de ${nomDevis(d)} est introuvable.`)
  return chemin
}

function nomFichierDevis(ctx: Contexte, d: LigneBase): string {
  const client = lireClient(ctx, d.clientId)
  const morceaux = ['Devis', d.numero, client.code || client.nom, d.objet || d.clientFinal].map((m) => nomPropre(m)).filter(Boolean)
  return `${morceaux.join('_')}${d.version > 1 ? `_v${d.version}` : ''}.pdf`
}

/** Les projets d'entreprise ont un dossier « 01_Offres ». Chez un particulier, les devis vont dans « Devis ». */
function sousDossierDevis(type: Projet['type'], racine: string): string {
  return type === 'technique' || existsSync(join(racine, '01_Offres')) ? '01_Offres' : 'Devis'
}

/** Range une copie avec le projet, sinon chez le client s'il a déjà un dossier. Un échec est signalé, il ne bloque pas le devis. */
export function rangerDevis(ctx: Contexte, id: number): EchecCopie[] {
  const d = lireBase(ctx, id)
  const projet = d.projetId === null ? null : lireProjet(ctx, d.projetId)
  const client = lireClient(ctx, d.clientId)
  const racine = projet ? dossierEcriture(ctx, client, projet) : dossierFactures(ctx, client, null)?.racine
  const echecs: EchecCopie[] = []
  if (!racine) {
    if (projet) echecs.push({ lieu: 'projet', message: lireReglages(ctx).dossiers.racine ? SANS_DOSSIER : '', sansDossier: true })
  } else try {
    ranger(racine, sousDossierDevis(projet?.type ?? d.type, racine), nomFichierDevis(ctx, d), readFileSync(cheminPdfDevis(ctx, id)))
  } catch (e) {
    echecs.push({ lieu: 'projet', message: `La copie du devis n'a pas pu être rangée (${racine}) : ${(e as Error).message}. Le logiciel réessaiera.` })
  }
  noterAttente(ctx, 'devis', id, echecs.map((e) => e.lieu))
  return echecs
}

/** Où une copie de ce devis a pu être rangée : chez le client avant l'accord, puis avec le projet. */
export function dossiersDevis(ctx: Contexte, d: LigneBase): EmplacementCopie[] {
  const client = lireClient(ctx, d.clientId)
  const racines = [d.projetId === null ? null : dossierEcriture(ctx, client, lireProjet(ctx, d.projetId)), dossierFactures(ctx, client, null)?.racine]
  return [...new Set(racines)].flatMap((racine) => (racine ? ['01_Offres', 'Devis'].map((sous) => ({ racine, sous })) : []))
}

/** Fige le devis : montants, date et PDF ne changent plus. */
export async function emettreDevis(ctx: Contexte, id: number): Promise<{ devis: DevisDetail; avertissements: string[] }> {
  const d = lireBrouillon(ctx, id)
  const { bloquants } = controlerDevis(ctx, id)
  if (bloquants.length) throw new ErreurMetier(bloquants.join('\n'))
  const contenu = construireContenu(ctx, d, false)
  const fige = JSON.stringify(contenu)
  const pdf = await genererPdfDevis(contenu, lireReglages(ctx).logo)
  const sousDossier = join('devis', contenu.date.slice(0, 4))
  // Écrit avant l'émission : un devis émis a toujours son PDF.
  const relatif = archiver(ctx.dossier, sousDossier, nomFichierDevis(ctx, d), pdf)
  try {
    ctx.base.transaction(() => {
      // La création du PDF prend un instant : rien ne doit avoir changé entre-temps.
      if (JSON.stringify(construireContenu(ctx, lireBrouillon(ctx, id), false)) !== fige || controlerDevis(ctx, id).bloquants.length)
        throw new ErreurMetier('Le devis a changé pendant la création du PDF. Vérifiez-le, puis recommencez.')
      if (d.corrigeId !== null) ctx.base.modifier('devis', d.corrigeId, { statut: 'remplace' })
      ctx.base.modifier('devis', id, {
        statut: 'emis', date: contenu.date, valableJusqu: contenu.valableJusqu, totalCents: contenu.totaux.total, contenu: fige,
        emisLe: new Date().toISOString(), pdfFichier: relatif, pdfSha256: createHash('sha256').update(pdf).digest('hex'),
      })
      // Noté avant de copier : même après une coupure, la copie sera faite.
      noterAttente(ctx, 'devis', id, ['projet'])
      noter(ctx, 'devis', id, 'émis', { nom: contenu.nom, total: contenu.totaux.total, date: contenu.date })
    })
  } catch (e) {
    rmSync(join(ctx.dossier, relatif), { force: true })
    throw e
  }
  return { devis: lireDevisDetail(ctx, id), avertissements: rangerDevis(ctx, id).map((e) => e.message).filter(Boolean) }
}

// ---------------------------------------------------------------- Réponse du client

function lireEmis(ctx: Contexte, id: number): LigneBase {
  const d = lireBase(ctx, id)
  if (d.statut !== 'emis') throw new ErreurMetier(`${nomDevis(d)} n'attend pas de réponse.`)
  return d
}

/** Tarif horaire du devis, s'il est le même partout. Sinon celui des réglages. */
function tarifHoraire(ctx: Contexte, sections: SectionDevis[]): number {
  const { uniteHeures, tarifHoraire: habituel } = lireReglages(ctx).facturation
  const tarifs = new Set(sections.flatMap((s) => s.lignes).filter((l) => l.unite.trim() === uniteHeures && l.prix > 0).map((l) => l.prix))
  return tarifs.size === 1 ? [...tarifs][0]! : habituel
}

function creerProjetDuDevis(ctx: Contexte, d: LigneBase, sections: SectionDevis[], mode: Projet['mode']): number {
  const { facturation, etapes } = lireReglages(ctx)
  return enregistrerProjet(ctx, {
    clientId: d.clientId, numero: '', clientFinal: d.clientFinal, lieu: d.lieu, objet: descriptifProjet(d) ? d.objet : nomDevis(d), reference: d.reference,
    type: d.type, mode, tarifHoraire: tarifHoraire(ctx, sections), tarifDeplacement: facturation.tarifDeplacement, montantPrevu: null,
    dossier: '', notes: '', archive: false, etapes: etapes.map((nom) => ({ nom })),
  }).id
}

export function accepterDevis(ctx: Contexte, id: number, a: AcceptationDevis): DevisAccepte {
  const { projetId, nouveau, acompteId } = ctx.base.transaction(() => {
    const d = lireEmis(ctx, id)
    if (!estDate(a.date)) throw new ErreurMetier("La date de l'accord n'est pas valable.")
    const enCours = nouvelleVersionEnCours(ctx, id)
    if (enCours) throw new ErreurMetier(`${nomDevis(enCours)} est en préparation. Émettez-la ou supprimez-la avant.`)
    const lignes = lireLignes(ctx, id)
    const retenues = new Set(a.retenues)
    if ([...retenues].some((i) => lignes[i]?.type !== 'titre' || lignes[i].choix === 'compris')) throw new ErreurMetier('Un choix ne correspond pas à ce devis.')
    const variantes = lignes.filter((l, i) => l.choix === 'variante' && retenues.has(i)).length
    if (lignes.some((l) => l.choix === 'variante') && variantes !== 1) throw new ErreurMetier('Choisissez la variante acceptée par le client.')

    const sections = sectionsRetenues(lignes, retenues)
    const total = totauxRetenus({ ...d, lignes }, retenues).total
    const voulu = d.projetId ?? a.projetId
    if (voulu !== null && lireProjet(ctx, voulu).clientId !== d.clientId) throw new ErreurMetier("Ce projet est d'un autre client.")
    const projet = voulu ?? creerProjetDuDevis(ctx, d, sections, a.facturation)
    ecrireLignes(ctx, id, lignes.map((l, i) => ({ ...l, retenu: retenues.has(i) })))
    ctx.base.modifier('devis', id, { statut: 'accepte', projetId: projet, decideLe: a.date, accepteCents: total, facturation: a.facturation })
    noter(ctx, 'devis', id, 'accepté', { nom: nomDevis(d), total, date: a.date, facturation: a.facturation })
    const acompte = a.preparerAcompte && d.acomptePourcent > 0
      ? creerPiece(ctx, { type: 'DA', projetId: projet, base: {
        sorte: 'montant', montant: partPourcent(total, d.acomptePourcent),
        description: `Acompte de ${formaterQuantite(d.acomptePourcent * 10)} % selon devis n° ${d.numero}`,
      } }) : null
    return { projetId: projet, nouveau: voulu === null, acompteId: acompte?.id ?? null }
  })
  const avertissements: string[] = []
  if (nouveau) {
    const { avertissement } = enregistrerProjet(ctx, { ...lireProjetDetail(ctx, projetId), creerDossier: true })
    if (avertissement) avertissements.push(avertissement)
  }
  // Si le dossier du projet n'a pas pu être créé, c'est déjà dit.
  avertissements.push(...rangerDevis(ctx, id).filter((e) => !e.sansDossier || !avertissements.length).map((e) => e.message).filter(Boolean))
  return { devis: lireDevisDetail(ctx, id), projetId, acompteId, avertissements }
}

export function refuserDevis(ctx: Contexte, id: number, date: string): DevisDetail {
  return ctx.base.transaction(() => {
    const d = lireEmis(ctx, id)
    if (!estDate(date)) throw new ErreurMetier("La date de la réponse n'est pas valable.")
    ctx.base.modifier('devis', id, { statut: 'refuse', decideLe: date })
    noter(ctx, 'devis', id, 'refusé', { nom: nomDevis(d), date })
    return lireDevisDetail(ctx, id)
  })
}

/** Remet un devis accepté ou refusé en attente. Le projet déjà créé reste, et reprendra le devis s'il est accepté de nouveau. */
export function rouvrirDevis(ctx: Contexte, id: number): DevisDetail {
  return ctx.base.transaction(() => {
    const d = lireBase(ctx, id)
    if (d.statut !== 'accepte' && d.statut !== 'refuse') throw new ErreurMetier(`${nomDevis(d)} n'a pas encore de réponse.`)
    const facture = factureDuDevis(ctx, id)
    if (facture) throw new ErreurMetier(`${nomDevis(d)} est déjà facturé sur ${nomPiece(facture)}.`)
    ctx.base.executer('UPDATE devis_lignes SET retenu = 0 WHERE devis_id = ?', id)
    ctx.base.modifier('devis', id, { statut: 'emis', decideLe: null, accepteCents: null, facturation: null })
    noter(ctx, 'devis', id, 'réponse annulée', { nom: nomDevis(d), avant: d.statut })
    return lireDevisDetail(ctx, id)
  })
}

// ---------------------------------------------------------------- Reprise sur la facture finale

/** Devis acceptés au forfait qu'aucune facture finale émise ne reprend, sauf la pièce donnée et celle qu'elle corrige. */
export function devisAFacturer(ctx: Contexte, projetId: number, sauf: { id: number; corrigeId: number | null }): LigneBase[] {
  return ctx.base.toutes<LigneBase>(`
    SELECT d.* FROM devis d WHERE d.projet_id = ? AND d.statut = 'accepte' AND d.facturation = 'forfait' AND NOT EXISTS (
      SELECT 1 FROM lignes l JOIN pieces f ON f.id = l.piece_id WHERE l.devis_id = d.id AND f.statut = 'emise' AND f.id <> ? AND f.id <> ?)
    ORDER BY d.decide_le, d.id`, projetId, sauf.id, sauf.corrigeId ?? 0)
}

/** Lignes du devis telles qu'acceptées. Rabais et arrondi sont des lignes : la somme vaut exactement le montant accepté. */
export function lignesDuDevis(ctx: Contexte, d: LigneBase, avecTitre: boolean): Ligne[] {
  const lignes = lireLignes(ctx, d.id)
  const retenues = choixRetenus(lignes)
  const sections = sectionsRetenues(lignes, retenues)
  const { rabais, arrondi } = totauxRetenus({ ...d, lignes }, retenues)
  const base: Ligne = {
    type: 'ligne', description: '', unite: '', quantite: 0, prix: 0, origine: 'libre', etapeId: null, acompteId: null,
    modifiee: false, quantiteNotee: null, devisId: d.id,
  }
  const titre = (description: string): Ligne => ({ ...base, type: 'titre', description })
  const montant = (description: string, prix: number): Ligne => ({ ...base, description, unite: 'forfait', quantite: 1000, prix })
  const resultat = sections.flatMap((s) => [
    ...(s.index === null ? [] : [titre(s.nom)]),
    ...s.lignes.map((l) => ({ ...base, description: l.description, unite: l.unite, quantite: l.quantite, prix: l.prix })),
  ])
  if (avecTitre && resultat[0]?.type !== 'titre') resultat.unshift(titre([`Devis n° ${d.numero}`, d.objet].filter(Boolean).join(' - ')))
  if (rabais || arrondi) {
    // Sous un titre à part, pour ne pas fausser le sous-total de la dernière section.
    if (resultat.some((l) => l.type === 'titre')) resultat.push(titre(`${rabais ? 'Rabais' : 'Arrondi'} selon devis n° ${d.numero}`))
    if (rabais) resultat.push(montant(libelleRabais(d), rabais))
    if (arrondi) resultat.push(montant('Arrondi', arrondi))
  }
  return resultat
}
