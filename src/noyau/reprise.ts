// Reprise de données existantes : lit un fichier préparé à l'avance et ajoute ce qui manque.
// Le format est décrit dans docs/technique.md. Ce module n'écrit que dans la base et dans le dossier des données.
import { createHash } from 'node:crypto'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { ajouterJours, estDate } from '../commun/dates'
import { chiffrerDevis } from '../commun/devis'
import { erreurIban } from '../commun/iban'
import { calculerTotaux, nomPiece } from '../commun/pieces'
import type { Client, LigneDevis, ModeFacturation, Projet, Reglages, TypeProjet } from '../commun/types'
import type { ModeArrondi } from '../commun/argent'
import { ErreurMetier, noter, type Contexte } from './base'
import { ecrireSansEcraser, nomPropre } from './fichiers'
import { noterConditions } from './projets'
import { enregistrerReglages, lireReglages } from './reglages'

export const FORMAT_REPRISE = 'soft-gestion-reprise'
export const VERSION_REPRISE = 1

interface Repris {
  /** Identifiant stable et unique : le retrouver évite les doublons. */
  cle: string
  /** Fichier d'origine, pour mémoire. */
  source: string
}

export interface FichierReprise {
  format: typeof FORMAT_REPRISE
  version: typeof VERSION_REPRISE
  /** Ne remplissent que ce qui est encore vide. */
  reglages?: {
    entreprise?: Partial<Reglages['entreprise']>
    banque?: Partial<Reglages['banque']>
    logo?: string
    tarifHoraire?: number
    tarifDeplacement?: number
  }
  clients: (Repris & { nom: string } & Partial<Omit<Client, 'id' | 'nom'>>)[]
  projets: (Repris & {
    client: string
    type: TypeProjet
    mode: ModeFacturation
    tarifHoraire: number
    tarifDeplacement: number
    etapes: string[]
  } & Partial<Pick<Projet, 'numero' | 'clientFinal' | 'lieu' | 'objet' | 'reference' | 'notes' | 'archive'>>)[]
  heures: (Repris & {
    date: string
    projet: string | null
    /** Position de l'étape dans le projet, à partir de 0. */
    etape: number | null
    description: string
    heuresC: number
    heuresNc: number
    trajet?: string
    deplacement?: number
  })[]
  devis: (Repris & {
    client: string
    projet: string | null
    numero: string
    date: string
    statut: 'emis' | 'accepte' | 'refuse'
    facturation?: ModeFacturation
    type: TypeProjet
    objet: string
    texte?: string
    arrondi: ModeArrondi
    totalCents: number
    lignes: Pick<LigneDevis, 'type' | 'description' | 'unite' | 'quantite' | 'prix' | 'choix'>[]
    pdf?: string
  })[]
  /** Les demandes d'acompte viennent avant la facture finale qui les déduit. */
  pieces: (Repris & {
    client: string
    projet: string | null
    numero: string
    type: 'DA' | 'FF'
    rang: number
    date: string
    delaiJours: number
    reference?: string
    objet?: string
    texte?: string
    arrondi: ModeArrondi
    totalCents: number
    /** `acompte` : clé de la demande d'acompte déduite par cette ligne. */
    lignes: { type: 'titre' | 'ligne'; description: string; unite: string; quantite: number; prix: number; acompte?: string }[]
    /** Clés des heures comptées sur cette pièce. */
    heures: string[]
    /** PDF d'origine, en base64. */
    pdf?: string
  })[]
  paiements: (Repris & { piece: string; date: string | null; montant: number; note: string })[]
}

export interface BilanReprise {
  ajoutes: { clients: number; projets: number; heures: number; devis: number; pieces: number; paiements: number }
  /** Déjà présents, laissés tels quels. */
  presents: number
}

type Table = keyof BilanReprise['ajoutes']

function lireFichier(texte: string): FichierReprise {
  let lu: Partial<FichierReprise> | null
  try {
    lu = JSON.parse(texte) as Partial<FichierReprise> | null
  } catch {
    throw new ErreurMetier("Ce fichier est illisible ou incomplet. Téléchargez-le à nouveau.")
  }
  if (lu?.format !== FORMAT_REPRISE) throw new ErreurMetier("Ce fichier n'est pas un fichier de données pour ce logiciel.")
  if (lu.version !== VERSION_REPRISE) throw new ErreurMetier("Ce fichier vient d'une autre version du logiciel. Installez la dernière version.")
  for (const liste of ['clients', 'projets', 'heures', 'devis', 'pieces', 'paiements'] as const)
    if (!Array.isArray(lu[liste])) throw new ErreurMetier(`Ce fichier est incomplet : « ${liste} » manque.`)
  return lu as FichierReprise
}

const entier = (n: number) => Number.isSafeInteger(n)

/**
 * Ajoute les données du fichier. Ce qui a déjà été repris est reconnu à sa clé et laissé tel quel, même modifié depuis.
 * Tout passe, ou rien : au premier problème, la base et le dossier restent comme avant.
 */
export function reprendre(ctx: Contexte, texte: string): BilanReprise {
  const f = lireFichier(texte)
  const ajoutes: BilanReprise['ajoutes'] = { clients: 0, projets: 0, heures: 0, devis: 0, pieces: 0, paiements: 0 }
  let presents = 0
  const ecrits: string[] = []

  const chercher = (table: Table, cle: string) => ctx.base.une<{ id: number }>(`SELECT id FROM ${table} WHERE cle_import = ?`, cle)?.id
  const trouver = (table: Table, cle: string, pour: string): number => {
    const id = chercher(table, cle)
    if (id === undefined) throw new ErreurMetier(`Fichier incohérent : « ${cle} » est introuvable (${pour}).`)
    return id
  }
  const verifier = (condition: boolean, cle: string, quoi: string) => {
    if (!condition) throw new ErreurMetier(`Fichier incohérent : ${quoi} (${cle}).`)
  }
  function ajouter<T extends Repris>(table: Table, liste: T[], action: (x: T) => number | null): void {
    for (const x of liste) {
      verifier(Boolean(x.cle), x.source, 'une clé manque')
      if (chercher(table, x.cle) !== undefined) { presents++; continue }
      if (action(x) !== null) ajoutes[table]++
    }
  }
  const garderPdf = (sorte: 'factures' | 'devis', annee: string, nom: string, base64: string | undefined) => {
    if (!base64) return {}
    const pdf = Buffer.from(base64, 'base64')
    verifier(pdf.subarray(0, 4).toString() === '%PDF', nom, "un PDF n'est pas valable")
    const sous = join(sorte, annee)
    const relatif = join(sous, ecrireSansEcraser(join(ctx.dossier, sous), `${nomPropre(nom)}.pdf`, pdf))
    ecrits.push(join(ctx.dossier, relatif))
    return { pdfFichier: relatif, pdfSha256: createHash('sha256').update(pdf).digest('hex') }
  }

  try {
    ctx.base.transaction(() => {
      if (f.reglages) completerReglages(ctx, f.reglages)

      ajouter('clients', f.clients, (c) => ctx.base.inserer('clients', {
        nom: c.nom, code: c.code ?? '', rue: c.rue ?? '', numeroRue: c.numeroRue ?? '', npa: c.npa ?? '', localite: c.localite ?? '',
        pays: c.pays ?? 'CH', email: c.email ?? '', telephone: c.telephone ?? '', notes: c.notes ?? '', delaiJours: c.delaiJours ?? null,
        archive: c.archive ?? false, source: c.source, cleImport: c.cle,
      }))

      ajouter('projets', f.projets, (p) => {
        const id = ctx.base.inserer('projets', {
          clientId: trouver('clients', p.client, p.cle), numero: p.numero ?? '', clientFinal: p.clientFinal ?? '', lieu: p.lieu ?? '',
          objet: p.objet ?? '', reference: p.reference ?? '', type: p.type, mode: p.mode, tarifHoraire: p.tarifHoraire,
          tarifDeplacement: p.tarifDeplacement, notes: p.notes ?? '', archive: p.archive ?? false, source: p.source, cleImport: p.cle,
        })
        noterConditions(ctx, id, '')
        p.etapes.forEach((nom, position) => ctx.base.inserer('etapes', { projetId: id, position, nom }))
        return id
      })

      ajouter('heures', f.heures, (h) => {
        verifier(estDate(h.date), h.cle, "la date d'une heure n'est pas valable")
        const projetId = h.projet === null ? null : trouver('projets', h.projet, h.cle)
        const etape = projetId === null || h.etape === null ? null
          : ctx.base.une<{ id: number }>('SELECT id FROM etapes WHERE projet_id = ? AND position = ?', projetId, h.etape)
        verifier(etape !== undefined, h.cle, "l'étape n'existe pas")
        return ctx.base.inserer('heures', {
          date: h.date, projetId, etapeId: etape?.id ?? null, description: h.description, heuresC: h.heuresC, heuresNc: h.heuresNc,
          trajet: h.trajet ?? '', deplacement: h.deplacement ?? 0, source: h.source, cleImport: h.cle,
        })
      })

      ajouter('devis', f.devis, (d) => {
        verifier(estDate(d.date), d.cle, "la date d'un devis n'est pas valable")
        const { totaux } = chiffrerDevis({ lignes: d.lignes.map((l) => ({ ...l, retenu: false })), rabaisType: 'aucun', rabaisValeur: 0, arrondi: d.arrondi })
        verifier(totaux.total === d.totalCents, d.cle, 'le total du devis ne correspond pas à ses lignes')
        const id = ctx.base.inserer('devis', {
          numero: d.numero, clientId: trouver('clients', d.client, d.cle), projetId: d.projet === null ? null : trouver('projets', d.projet, d.cle),
          statut: d.statut, date: d.date, objet: d.objet, type: d.type, texte: d.texte ?? '', arrondi: d.arrondi, totalCents: d.totalCents,
          emisLe: new Date().toISOString(), accepteCents: d.statut === 'accepte' ? d.totalCents : null,
          facturation: d.statut === 'accepte' ? (d.facturation ?? 'heures') : null, source: d.source, cleImport: d.cle,
          ...garderPdf('devis', d.date.slice(0, 4), `Devis_${d.numero}_${d.objet}`, d.pdf),
        })
        d.lignes.forEach((l, position) => ctx.base.inserer('devis_lignes', {
          devisId: id, position, type: l.type, description: l.description, unite: l.unite, quantite: l.quantite, prix: l.prix, choix: l.choix,
        }))
        return id
      })

      ajouter('pieces', f.pieces, (p) => {
        verifier(estDate(p.date), p.cle, "la date d'une facture n'est pas valable")
        // Le numéro sert de nom de dossier et fixe le suivant. Les anciennes factures ont aussi la forme « 2025-01 ».
        verifier(/^\d{1,9}([.-]\d{1,9})?$/.test(p.numero) && entier(p.rang) && p.rang > 0, p.cle, "le numéro d'une facture n'est pas valable")
        verifier(p.lignes.every((l) => entier(l.quantite) && entier(l.prix)), p.cle, 'une ligne de facture est illisible')
        const { total } = calculerTotaux({
          lignes: p.lignes.map((l) => ({ ...l, origine: l.acompte ? 'acompte' : 'libre' })), rabaisType: 'aucun', rabaisValeur: 0, arrondi: p.arrondi,
        })
        verifier(total === p.totalCents, p.cle, 'le total de la facture ne correspond pas à ses lignes')
        const clientId = trouver('clients', p.client, p.cle)
        const projetId = p.projet === null ? null : trouver('projets', p.projet, p.cle)
        const nom = nomPiece({ numero: p.numero, type: p.type, rang: p.rang, version: 1, projetId })
        const id = ctx.base.inserer('pieces', {
          numero: p.numero, type: p.type, rang: p.rang, clientId, projetId, statut: 'emise', date: p.date, delaiJours: p.delaiJours,
          echeance: ajouterJours(p.date, p.delaiJours), reference: p.reference ?? '', objet: p.objet ?? '', texte: p.texte ?? '',
          arrondi: p.arrondi, joindreHeures: p.heures.length > 0, totalCents: p.totalCents, emiseLe: new Date().toISOString(),
          source: p.source, cleImport: p.cle, ...garderPdf('factures', p.date.slice(0, 4), `${nom}_${p.objet ?? ''}`, p.pdf),
        })
        p.lignes.forEach((l, position) => ctx.base.inserer('lignes', {
          pieceId: id, position, type: l.type, description: l.description, unite: l.unite, quantite: l.quantite, prix: l.prix,
          origine: l.acompte ? 'acompte' : 'libre', acompteId: l.acompte ? trouver('pieces', l.acompte, p.cle) : null,
        }))
        for (const cle of p.heures) ctx.base.executer(`
          INSERT INTO piece_heures (piece_id, heure_id, facturee, date, etape_id, description, heures_c, heures_nc, trajet, deplacement, tarif_horaire, tarif_deplacement)
          SELECT ?, h.id, 1, date, etape_id, description, heures_c, heures_nc, trajet, deplacement,
            coalesce(p.tarif_horaire, 0), coalesce(p.tarif_deplacement, 0)
          FROM heures h LEFT JOIN projets p ON p.id = h.projet_id WHERE h.id = ?`,
        id, trouver('heures', cle, p.cle))
        return id
      })

      ajouter('paiements', f.paiements, (v) => {
        verifier(v.date === null || estDate(v.date), v.cle, "la date d'un paiement n'est pas valable")
        const pieceId = trouver('pieces', v.piece, v.cle)
        // Facture remise en brouillon depuis : le paiement se note après sa nouvelle émission.
        if (ctx.base.une("SELECT 1 FROM pieces WHERE id = ? AND statut <> 'emise'", pieceId)) return null
        return ctx.base.inserer('paiements', {
          pieceId, date: v.date, montant: v.montant, note: v.note, source: v.source, cleImport: v.cle,
        })
      })
      noter(ctx, 'reprise', 0, 'données reprises', { ajoutes, presents })
    })
  } catch (e) {
    for (const chemin of ecrits) rmSync(chemin, { force: true })
    throw e
  }
  return { ajoutes, presents }
}

function completerReglages(ctx: Contexte, plus: NonNullable<FichierReprise['reglages']>): void {
  const r = lireReglages(ctx)
  const completer = <T extends object>(actuel: T, ajout: Partial<T> | undefined): T => {
    const vides = Object.entries(ajout ?? {}).filter(([cle]) => !actuel[cle as keyof T])
    return { ...actuel, ...Object.fromEntries(vides) }
  }
  // Un titulaire ne se mélange jamais avec l'IBAN d'un autre compte.
  const banque = r.banque.iban || r.banque.nom ? r.banque : completer(r.banque, plus.banque)
  if (banque.iban && erreurIban(banque.iban)) throw new ErreurMetier("Fichier incohérent : l'IBAN n'est pas valable.")
  enregistrerReglages(ctx, {
    ...r, entreprise: completer(r.entreprise, plus.entreprise), banque, logo: r.logo || (plus.logo ?? ''),
    facturation: {
      ...r.facturation,
      tarifHoraire: r.facturation.tarifHoraire || (plus.tarifHoraire ?? 0),
      tarifDeplacement: r.facturation.tarifDeplacement || (plus.tarifDeplacement ?? 0),
    },
  })
}
