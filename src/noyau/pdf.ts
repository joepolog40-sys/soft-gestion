import PDFDocument from 'pdfkit'
import { SwissQRBill } from 'swissqrbill/pdf'
import { formaterCHF, formaterMontant, formaterQuantite, totalLigne } from '../commun/argent'
import { formaterDate, formaterDateCourte } from '../commun/dates'
import { nettoyerIban } from '../commun/iban'
import type { Adresse } from '../commun/types'
import type { ContenuPiece, Decompte } from './contenu'

export type Doc = InstanceType<typeof PDFDocument>

export const NORMAL = 'Helvetica'
export const GRAS = 'Helvetica-Bold'
export const ITALIQUE = 'Helvetica-Oblique'
const GRIS = '#F2F2F2'
const LARGEUR = 595.28
const HAUTEUR = 841.89
export const GAUCHE = 56
export const DROITE = LARGEUR - 56
export const BAS = HAUTEUR - 60
const HAUTEUR_QR = (105 / 25.4) * 72

/**
 * Les polices standard du PDF et la norme QR ne connaissent que les lettres latines.
 * Les autres signes sont remplacés, pour ne jamais imprimer de caractère faux.
 */
export function texteImprimable(texte: string): string {
  return texte
    // Signes invisibles, souvent collés depuis un e-mail ou un site.
    .replace(/[\u200b-\u200f\u2028-\u202e\u2060-\u2064\ufeff\u00ad]/g, (c) => (c === '\u2028' || c === '\u2029' ? '\n' : ''))
    .replace(/\u000b|\u000c/g, '\n')
    .replace(/[\u0000-\u0008\u000e-\u001f\u007f-\u009f]/g, '')
    .replace(/\u2192/g, '->').replace(/\u2190/g, '<-').replace(/\u2264/g, '<=').replace(/\u2265/g, '>=')
    .replace(/[\u202f\u2007\u2009]/g, '\u00a0')
    .replace(/[\u2010\u2011\u2212]/g, '-')
    .replace(/[\u02bc\u2032]/g, '’')
    .replace(/\t/g, ' ')
    .replace(/[\u0141\u0142\u0110\u0111\u0131]/g, (c) => ({ '\u0141': 'L', '\u0142': 'l', '\u0110': 'D', '\u0111': 'd' })[c] ?? 'i')
    .replace(/\r\n?/g, '\n')
    .replace(/[^\n\u0020-\u007e\u00a0-\u00ff\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026\u20ac\u0152\u0153\u0160\u0161\u0178\u017d\u017e]/g, (c) =>
      c.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\u0020-\u007e]/g, '?'))
}

/** Le bulletin QR admet moins de signes encore : guillemets et tirets typographiques sont simplifiés. */
export function texteQr(texte: string, longueur: number): string {
  const net = texteImprimable(texte)
    .replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2022/g, '-').replace(/\u2026/g, '...').replace(/\u0152/g, 'OE').replace(/\u0153/g, 'oe')
    .replace(/\s+/g, ' ').trim()
  return net.length > longueur ? `${net.slice(0, longueur - 3).trimEnd()}...` : net
}

const lignesAdresse = (a: Adresse): string[] =>
  [a.nom, [a.rue, a.numeroRue].filter(Boolean).join(' '), `${a.pays && a.pays !== 'CH' ? `${a.pays}-` : ''}${a.npa} ${a.localite}`]
    .filter((l) => l.trim())

/** Prépare un document A4, le dessine et rend le fichier. */
export function creerPdf(titre: string, auteur: string, dessiner: (doc: Doc) => void): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4', margin: 0, bufferPages: true, autoFirstPage: false,
      info: { Title: texteImprimable(titre), Author: texteImprimable(auteur), Creator: 'Soft Gestion' },
    })
    const morceaux: Buffer[] = []
    doc.on('data', (m: Buffer) => morceaux.push(m))
    doc.on('end', () => resolve(new Uint8Array(Buffer.concat(morceaux))))
    doc.on('error', reject)
    try {
      doc.addPage()
      dessiner(doc)
      doc.end()
    } catch (e) {
      reject(e)
    }
  })
}

export function genererPdf(c: ContenuPiece, logo: string): Promise<Uint8Array> {
  return creerPdf(c.nom, c.emetteur.nom, (doc) => {
    const bas = facture(doc, c, logo)
    if (c.decompte) decompte(doc, c.decompte, c)
    const pagesNumerotees = doc.bufferedPageRange().count
    if (c.type !== 'AV' && c.totaux.total > 0) bulletin(doc, c, c.decompte ? HAUTEUR : bas)
    finitions(doc, c, pagesNumerotees)
  })
}

export interface Style { police?: string; taille?: number; largeur?: number; align?: 'left' | 'right' | 'center'; couleur?: string }

export function ecrire(doc: Doc, texte: string, x: number, y: number, s: Style = {}): number {
  doc.font(s.police ?? NORMAL).fontSize(s.taille ?? 10).fillColor(s.couleur ?? 'black')
  const options = { width: s.largeur ?? DROITE - x, align: s.align ?? 'left', lineGap: 1.5 } as const
  const propre = texteImprimable(texte)
  const hauteur = doc.heightOfString(propre || ' ', options)
  if (propre) doc.text(propre, x, y, options)
  return hauteur
}

export function hauteur(doc: Doc, texte: string, s: Style): number {
  return doc.font(s.police ?? NORMAL).fontSize(s.taille ?? 10)
    .heightOfString(texteImprimable(texte) || ' ', { width: s.largeur, lineGap: 1.5 })
}

/** Un nombre trop large pour sa case est réduit au lieu de passer à la ligne. */
function nombre(doc: Doc, texte: string, x: number, y: number, largeur: number, police = NORMAL, taille = 10): void {
  doc.font(police).fontSize(taille)
  const trop = doc.widthOfString(texte) / largeur
  ecrire(doc, texte, x, y, { police, taille: trop > 1 ? taille / (trop * 1.02) : taille, largeur, align: 'right' })
}

export function trait(doc: Doc, y: number, x1 = GAUCHE, x2 = DROITE, epaisseur = 0.8): void {
  doc.moveTo(x1, y).lineTo(x2, y).lineWidth(epaisseur).undash().strokeColor('black').stroke()
}

// ---------------------------------------------------------------- Facture

const TITRES = { DA: "Demande d'acompte", FF: 'Facture', AV: 'Avoir' } as const

export const COL = { pos: GAUCHE, desc: GAUCHE + 30, unite: 318, quantite: 362, prix: 412, total: 472 }

export function enTete(doc: Doc, c: Pick<ContenuPiece, 'emetteur' | 'destinataire' | 'date'>, logo: string): number {
  let y = 42
  if (logo) {
    const image = Buffer.from(logo.slice(logo.indexOf(',') + 1), 'base64')
    doc.image(image, GAUCHE, y, { fit: [170, 92] })
    y += 100
  }
  y += ecrire(doc, lignesAdresse(c.emetteur).join('\n'), GAUCHE, y, { largeur: 230 })
  const contact = [c.emetteur.telephone, c.emetteur.email, c.emetteur.ide].filter(Boolean).join('\n')
  if (contact) y += 3 + ecrire(doc, contact, GAUCHE, y + 3, { largeur: 230, taille: 8.5, couleur: '#444444' })

  let yd = 128
  yd += ecrire(doc, lignesAdresse(c.destinataire).join('\n'), 330, yd, { police: GRAS })
  yd += 16
  yd += ecrire(doc, `${c.emetteur.localite}, le ${formaterDate(c.date)}`, 330, yd)
  return Math.max(y, yd) + 22
}

/** Cadre de référence en trois cases, comme sur les pièces actuelles, avec le numéro en plus. */
function cadre(doc: Doc, c: ContenuPiece, y: number): number {
  const s: Style = { police: GRAS }
  const cases = [
    { texte: c.version > 1 ? `${c.nom.replace(/ \(version.*/, '')}\nversion ${c.version}` : c.nom, largeur: 92 },
    { texte: c.reference, largeur: 150 },
    { texte: c.objet, largeur: DROITE - GAUCHE - 242 },
  ].filter((k, i) => i === 0 || k.texte)
  const occupe = cases.slice(0, -1).reduce((t, k) => t + k.largeur, 0)
  cases[cases.length - 1]!.largeur = DROITE - GAUCHE - occupe
  const h = Math.max(...cases.map((k) => hauteur(doc, k.texte, { ...s, largeur: k.largeur - 12 }))) + 10
  let x = GAUCHE
  for (const k of cases) {
    doc.rect(x, y, k.largeur, h).lineWidth(0.8).strokeColor('black').stroke()
    ecrire(doc, k.texte, x + 6, y + 6, { ...s, largeur: k.largeur - 12 })
    x += k.largeur
  }
  return y + h
}

function enTeteTableau(doc: Doc, y: number): number {
  doc.rect(GAUCHE, y, DROITE - GAUCHE, 19).fill(GRIS)
  const g: Style = { police: GRAS }
  ecrire(doc, 'Pos.', COL.pos + 4, y + 5, g)
  ecrire(doc, 'Description', COL.desc, y + 5, g)
  ecrire(doc, 'Unité', COL.unite, y + 5, g)
  nombre(doc, 'Quantité', COL.quantite, y + 5, 46, GRAS)
  nombre(doc, 'Prix', COL.prix, y + 5, 54, GRAS)
  nombre(doc, 'Total', COL.total, y + 5, DROITE - COL.total - 4, GRAS)
  return y + 24
}

interface LigneImprimee { type: 'titre' | 'ligne'; description: string; unite: string; quantite: number; prix: number; total: number }

/** Le tableau des prestations, qui continue seul sur une nouvelle page. Commun aux factures et aux devis. */
export class Tableau {
  y: number
  private position = 0
  private section: { total: number; lignes: number } | null = null

  constructor(private readonly doc: Doc, y: number) {
    this.y = enTeteTableau(doc, y)
  }

  place(besoin: number): void {
    if (this.y + besoin <= BAS) return
    this.doc.addPage()
    this.y = enTeteTableau(this.doc, 50)
  }

  montant(libelle: string, valeur: number, police = NORMAL): void {
    const s: Style = { police, largeur: COL.total - COL.desc - 8 }
    const h = hauteur(this.doc, libelle, s) + 4
    this.place(h)
    ecrire(this.doc, libelle, COL.desc, this.y, s)
    nombre(this.doc, formaterMontant(valeur), COL.total, this.y, DROITE - COL.total - 4, police)
    this.y += h
  }

  private finSection(): void {
    if (this.section && this.section.lignes > 1) this.montant('Sous-total', this.section.total, ITALIQUE)
    if (this.section) this.y += 4
    this.section = null
  }

  lignes(lignes: LigneImprimee[]): void {
    const { doc } = this
    for (const [i, l] of lignes.entries()) {
      if (l.type === 'titre') {
        this.finSection()
        const s: Style = { police: GRAS, largeur: DROITE - COL.desc }
        const h = hauteur(doc, l.description, s) + 5
        // Un titre ne reste jamais seul en bas de page.
        this.place(h + (lignes[i + 1]?.type === 'ligne' ? 20 : 0))
        ecrire(doc, String(++this.position), COL.pos + 4, this.y, s)
        ecrire(doc, l.description, COL.desc, this.y, s)
        this.y += h
        this.section = { total: 0, lignes: 0 }
        continue
      }
      const s: Style = { largeur: COL.unite - COL.desc - 8 }
      const h = hauteur(doc, l.description, s) + 4
      this.place(h)
      if (!this.section) ecrire(doc, String(++this.position), COL.pos + 4, this.y)
      ecrire(doc, l.description, COL.desc, this.y, s)
      ecrire(doc, l.unite, COL.unite, this.y, { largeur: COL.quantite - COL.unite, taille: l.unite.length > 7 ? 8.5 : 10 })
      nombre(doc, formaterQuantite(l.quantite), COL.quantite, this.y, 46)
      nombre(doc, formaterMontant(l.prix), COL.prix, this.y, 54)
      nombre(doc, formaterMontant(l.total), COL.total, this.y, DROITE - COL.total - 4)
      this.y += h
      if (this.section) {
        this.section.total += l.total
        this.section.lignes++
      }
    }
    this.finSection()
  }

  trait(): void {
    trait(this.doc, this.y + 2)
    this.y += 9
  }

  traitFinal(): void {
    trait(this.doc, this.y + 1)
    this.y += 8
  }

  /** Montant final, souligné deux fois. Rend la hauteur atteinte. */
  total(libelle: string, valeur: number): number {
    const s: Style = { police: GRAS, taille: 11, largeur: COL.prix - COL.desc - 28 }
    const h = hauteur(this.doc, libelle, s)
    ecrire(this.doc, libelle, COL.desc, this.y, s)
    nombre(this.doc, formaterCHF(valeur), COL.prix - 20, this.y, DROITE - COL.prix + 16, GRAS, 11)
    this.y += Math.max(17, h + 2)
    trait(this.doc, this.y)
    trait(this.doc, this.y + 2.5)
    this.y += 9
    return this.y
  }
}

/** Dessine la facture et rend la hauteur atteinte sur sa dernière page. */
function facture(doc: Doc, c: ContenuPiece, logo: string): number {
  let y = enTete(doc, c, logo)

  const titre = c.type === 'DA' ? `${TITRES.DA} n° ${c.rang}` : c.type === 'FF' && c.totaux.acomptes !== 0 ? 'Facture finale' : TITRES[c.type]
  if (c.horsProjet) {
    y += ecrire(doc, `Concerne: ${titre.toUpperCase()} N° ${c.numero}${c.version > 1 ? ` (version ${c.version})` : ''}`, GAUCHE, y, { police: GRAS })
    if (c.objet) y += 2 + ecrire(doc, c.objet, GAUCHE, y + 2, { police: GRAS })
    if (c.reference) y += 2 + ecrire(doc, `Référence: ${c.reference}`, GAUCHE, y + 2)
  } else {
    y += ecrire(doc, titre, GAUCHE, y, { police: GRAS, taille: 13 }) + 5
    y = cadre(doc, c, y)
  }
  y += 12
  if (c.avoirSur) y += ecrire(doc, `Avoir sur ${c.avoirSur}`, GAUCHE, y) + 8
  if (c.texte) y += ecrire(doc, c.texte, GAUCHE, y) + 10

  const tableau = new Tableau(doc, y)
  tableau.lignes(c.lignes.filter((l) => !l.acompte))

  const acomptes = c.lignes.filter((l) => l.acompte)
  const t = c.totaux
  const intermediaire = acomptes.length > 0 || t.rabais !== 0 || t.arrondi !== 0
  // Les totaux restent ensemble, sur la même page.
  tableau.place(((intermediaire ? 1 : 0) + (t.rabais ? 2 : 0) + acomptes.length + (t.arrondi ? 1 : 0)) * 17 + 90)
  tableau.trait()
  if (intermediaire) tableau.montant(c.type === 'FF' && !c.horsProjet ? 'Total des prestations réalisées' : 'Total des prestations', t.sousTotal, GRAS)
  if (t.rabais) {
    tableau.montant(c.rabaisLibelle, t.rabais)
    if (acomptes.length) tableau.montant('Total après rabais', t.travaux, GRAS)
  }
  for (const l of acomptes) tableau.montant(l.description, l.total)
  if (t.arrondi) tableau.montant('Arrondi', t.arrondi)
  if (intermediaire) tableau.traitFinal()

  const libelle = c.type === 'DA' ? `Total DA${c.rang}` : c.type === 'AV' ? 'Montant en votre faveur' : acomptes.length ? 'Solde net à payer (FF)' : 'Total à payer'
  y = tableau.total(libelle, t.total)
  if (c.mentionTva) y += ecrire(doc, c.mentionTva, COL.desc, y, { police: ITALIQUE, taille: 8.5 }) + 4

  const fin = (besoin: number) => {
    if (y + besoin <= BAS) return
    doc.addPage()
    y = 50
  }
  if (c.acomptesPrecedents.length) {
    fin(c.acomptesPrecedents.length * 15 + 30)
    y += 6
    const info = (texte: string, valeur: number) => {
      ecrire(doc, texte, COL.desc, y, { taille: 9, largeur: COL.total - COL.desc - 8 })
      nombre(doc, formaterMontant(valeur), COL.total, y, DROITE - COL.total - 4, NORMAL, 9)
      y += 14
    }
    for (const a of c.acomptesPrecedents) info(`Pour information: Acompte n°${a.rang} (${a.type}) déjà facturé`, a.total)
    info(`Cumul total facturé à ce jour (${[...c.acomptesPrecedents.map((a) => a.type), `DA${c.rang}`].join(' + ')})`,
      c.acomptesPrecedents.reduce((s, a) => s + a.total, 0) + t.total)
  }
  fin(46)
  y += 10
  if (c.type !== 'AV' && t.total > 0) {
    const delai = c.delaiJours === 0 ? 'Payable à réception' : `Payable à ${c.delaiJours} jours, jusqu'au ${formaterDate(c.echeance)}`
    y += ecrire(doc, delai, GAUCHE, y) + 6
  }
  if (c.phraseFin) y += ecrire(doc, c.phraseFin, GAUCHE, y)
  return y
}

// ---------------------------------------------------------------- Décompte d'heures

const VERT = '#E2EFD9'
const BLEU = '#EAF0F8'
const BLEU_TITRE = '#D5E0EF'

function decompte(doc: Doc, d: Decompte, c: ContenuPiece): void {
  doc.addPage()
  let y = 44
  const info = (libelle: string, valeur: string) => {
    if (!valeur) return
    ecrire(doc, libelle, GAUCHE, y, { police: GRAS, taille: 9.5 })
    y += ecrire(doc, valeur, GAUCHE + 85, y, { taille: 9.5 }) + 3
  }
  info('Chantier n°', d.chantier)
  info('Réf. compta', d.reference)
  info('Etat au', formaterDate(c.date))
  y += 8

  const nc = d.montrerNc
  const duree = (milli: number) => (milli ? formaterQuantite(milli) : '')
  const total = (lignes: Decompte['etapes'][number]['lignes']) => ({
    c: lignes.reduce((s, l) => s + l.heuresC, 0),
    nc: lignes.reduce((s, l) => s + l.heuresNc, 0),
    dep: lignes.reduce((s, l) => s + l.deplacement, 0),
    // Chaque heure à son tarif, arrondi une seule fois.
    heures: totalLigne(lignes.reduce((s, l) => s + l.heuresC * l.tarifHoraire, 0), 1),
    deplacements: totalLigne(lignes.reduce((s, l) => s + l.deplacement * l.tarifDeplacement, 0), 1),
  })

  // Résumé par étape
  const R = { c: 290, nc: 340, montant: 390, dep: 468 }
  const rang = (textes: [string, string, string, string, string], y0: number, police: string, fond?: string) => {
    if (fond) doc.rect(GAUCHE, y0, DROITE - GAUCHE, 16).fill(fond)
    doc.rect(R.c, y0, 46, 16).fill(VERT)
    ecrire(doc, textes[0], GAUCHE + 4, y0 + 4, { police, taille: 9, largeur: R.c - GAUCHE - 8 })
    nombre(doc, textes[1], R.c, y0 + 4, 42, police, 9)
    if (nc) nombre(doc, textes[2], R.nc, y0 + 4, 42, police, 9)
    nombre(doc, textes[3], R.montant, y0 + 4, 70, police, 9)
    nombre(doc, textes[4], R.dep, y0 + 4, DROITE - R.dep - 4, police, 9)
    return y0 + 16
  }
  y = rang(['Etape', 'Hr C', 'Hr NC', 'Heures CHF', 'Déplac. CHF'], y, GRAS, BLEU_TITRE)
  const sommes = d.etapes.map((e) => ({ titre: e.titre, ...total(e.lignes) }))
  for (const s of sommes)
    y = rang([s.titre, duree(s.c), duree(s.nc), formaterMontant(s.heures), formaterMontant(s.deplacements)], y, NORMAL)
  trait(doc, y)
  // Somme des lignes affichées, pour que le résumé tombe toujours juste.
  y = rang([
    'Total général', duree(sommes.reduce((t, s) => t + s.c, 0)), duree(sommes.reduce((t, s) => t + s.nc, 0)),
    formaterMontant(sommes.reduce((t, s) => t + s.heures, 0)),
    formaterMontant(sommes.reduce((t, s) => t + s.deplacements, 0)),
  ], y, GRAS)
  y += 6
  const toutes = d.etapes.flatMap((e) => e.lignes)
  const tarifs = (prix: number[], actuel: number) => [...new Set(prix.length ? prix : [actuel])].map(formaterMontant).join(' / ')
  const horaires = tarifs(toutes.filter((l) => l.heuresC > 0).map((l) => l.tarifHoraire), d.tarifHoraire)
  const deplacements = tarifs(toutes.filter((l) => l.deplacement > 0).map((l) => l.tarifDeplacement), d.tarifDeplacement)
  ecrire(doc, `Tarif horaire: ${horaires} CHF/h     Tarif déplacement: ${deplacements} CHF`, GAUCHE + 4, y, { taille: 9 })
  y += 24
  y += ecrire(doc, 'Récapitulation heures de travail', GAUCHE, y, { police: GRAS, taille: 12 }) + 8

  // Détail par étape
  const T = { date: GAUCHE + 4, texte: GAUCHE + 54, c: nc ? 318 : 360, nc: 360, trajet: 408, dep: DROITE - 34 }
  const largeurTexte = T.c - T.texte - 8
  const titres = (titre: string) => {
    ecrire(doc, titre, GAUCHE, y, { police: GRAS, taille: 9.5 })
    y += 15
    doc.rect(GAUCHE, y, DROITE - GAUCHE, 15).fill(BLEU_TITRE)
    const g: Style = { police: GRAS, taille: 8.5 }
    ecrire(doc, 'Date', T.date, y + 4, g)
    ecrire(doc, 'Commentaires', T.texte, y + 4, g)
    nombre(doc, 'Hrs C', T.c, y + 4, 36, GRAS, 8.5)
    if (nc) nombre(doc, 'Hrs NC', T.nc, y + 4, 36, GRAS, 8.5)
    ecrire(doc, 'Déplacement', T.trajet, y + 4, g)
    y += 15
  }
  for (const [i, e] of d.etapes.entries()) {
    if (!e.lignes.length) continue
    if (y + 70 > BAS) { doc.addPage(); y = 50 }
    titres(e.titre)
    e.lignes.forEach((l, n) => {
      const texte: Style = { taille: 8.5, largeur: largeurTexte }
      const trajet: Style = { taille: 8.5, largeur: T.dep - T.trajet - 4 }
      const h = Math.max(hauteur(doc, l.description, texte), hauteur(doc, l.trajet, trajet)) + 5
      if (y + h > BAS) {
        doc.addPage()
        y = 50
        titres(`${e.titre} (suite)`)
      }
      if (n % 2) doc.rect(GAUCHE, y, DROITE - GAUCHE, h).fill(BLEU)
      ecrire(doc, formaterDateCourte(l.date), T.date, y + 3, { taille: 8.5 })
      ecrire(doc, l.description, T.texte, y + 3, texte)
      nombre(doc, duree(l.heuresC), T.c, y + 3, 36, NORMAL, 8.5)
      if (nc) nombre(doc, duree(l.heuresNc), T.nc, y + 3, 36, NORMAL, 8.5)
      ecrire(doc, l.trajet, T.trajet, y + 3, trajet)
      nombre(doc, duree(l.deplacement), T.dep, y + 3, 30, NORMAL, 8.5)
      y += h
    })
    const s = sommes[i]!
    trait(doc, y, GAUCHE, DROITE, 0.5)
    ecrire(doc, 'Total', T.texte, y + 4, { police: GRAS, taille: 8.5 })
    nombre(doc, formaterQuantite(s.c), T.c, y + 4, 36, GRAS, 8.5)
    if (nc) nombre(doc, formaterQuantite(s.nc), T.nc, y + 4, 36, GRAS, 8.5)
    nombre(doc, formaterQuantite(s.dep), T.dep, y + 4, 30, GRAS, 8.5)
    y += 26
  }
}

// ---------------------------------------------------------------- Bulletin QR et finitions

function bulletin(doc: Doc, c: ContenuPiece, occupe: number): void {
  if (occupe > HAUTEUR - HAUTEUR_QR - 12) doc.addPage()
  const y = HAUTEUR - HAUTEUR_QR
  if (c.brouillon) {
    // Un brouillon ne doit pas pouvoir être payé.
    doc.rect(0, y, LARGEUR, HAUTEUR_QR).lineWidth(0.75).dash(3, { space: 3 }).strokeColor('#888888').stroke().undash()
    ecrire(doc, "Le bulletin QR apparaîtra ici quand la facture sera émise.", 0, y + HAUTEUR_QR / 2, { largeur: LARGEUR, align: 'center', couleur: '#777777' })
    return
  }
  const partie = (a: Adresse) => ({
    name: texteQr(a.nom, 70),
    address: texteQr(a.rue, 70),
    ...(a.numeroRue ? { buildingNumber: texteQr(a.numeroRue, 16) } : {}),
    zip: texteQr(a.npa, 16),
    city: texteQr(a.localite, 35),
    country: a.pays || 'CH',
  })
  const qr = new SwissQRBill({
    currency: 'CHF',
    amount: c.totaux.total / 100,
    creditor: { account: nettoyerIban(c.banque.iban), ...partie(c.banque) },
    debtor: partie(c.destinataire),
    message: texteQr(c.messageQr, 140),
  }, { language: 'FR', fontName: 'Helvetica' })
  doc.x = 0
  doc.y = 0
  doc.undash().fillColor('black').strokeColor('black')
  qr.attachTo(doc, 0, y)
  doc.undash()
}

export function finitions(doc: Doc, c: Pick<ContenuPiece, 'nom' | 'brouillon'>, pagesNumerotees: number): void {
  const { count } = doc.bufferedPageRange()
  for (let i = 0; i < count; i++) {
    doc.switchToPage(i)
    if (pagesNumerotees > 1 && i < pagesNumerotees)
      ecrire(doc, `${c.nom}  -  page ${i + 1}/${pagesNumerotees}`, GAUCHE, 22, { taille: 8, align: 'right', couleur: '#666666' })
    if (c.brouillon) {
      doc.save().rotate(-50, { origin: [LARGEUR / 2, HAUTEUR / 2] }).fillOpacity(0.09)
      ecrire(doc, 'BROUILLON', 0, HAUTEUR / 2 - 50, { police: GRAS, taille: 90, largeur: LARGEUR, align: 'center' })
      doc.fillOpacity(1).restore()
    }
  }
}
