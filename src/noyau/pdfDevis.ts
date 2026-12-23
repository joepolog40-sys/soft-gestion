import { formaterCHF, formaterQuantite } from '../commun/argent'
import { formaterDate } from '../commun/dates'
import type { Totaux } from '../commun/pieces'
import type { ContenuDevis, SectionImprimee } from './contenu'
import { BAS, COL, creerPdf, DROITE, ecrire, enTete, finitions, GAUCHE, GRAS, hauteur, ITALIQUE, Tableau, trait, type Doc } from './pdf'

export function genererPdfDevis(c: ContenuDevis, logo: string): Promise<Uint8Array> {
  return creerPdf(c.nom, c.emetteur.nom, (doc) => {
    devis(doc, c, logo)
    finitions(doc, c, doc.bufferedPageRange().count)
  })
}

const lignesDe = (s: SectionImprimee) => [
  ...(s.titre ? [{ type: 'titre' as const, description: s.titre, unite: '', quantite: 0, prix: 0, total: 0 }] : []),
  ...s.lignes.map((l) => ({ ...l, type: 'ligne' as const })),
]

function devis(doc: Doc, c: ContenuDevis, logo: string): void {
  let y = enTete(doc, c, logo)
  y += ecrire(doc, `Devis n° ${c.numero}${c.version > 1 ? ` (version ${c.version})` : ''}`, GAUCHE, y, { police: GRAS, taille: 13 }) + 4
  if (c.concerne) y += ecrire(doc, `Concerne : ${c.concerne}`, GAUCHE, y, { police: GRAS }) + 2
  if (c.reference) y += ecrire(doc, `Référence : ${c.reference}`, GAUCHE, y) + 2
  y += 10
  if (c.texte) y += ecrire(doc, c.texte, GAUCHE, y) + 10

  const t = new Tableau(doc, y)
  const sousTitre = (texte: string, suite: number) => {
    t.place(suite + 24)
    t.y += 6
    t.y += ecrire(doc, texte, COL.desc, t.y, { police: GRAS, taille: 11 }) + 5
  }
  const bloc = (libelle: string, x: Totaux, details: [string, number][]) => {
    const etapes: [string, number][] = [...details]
    if (!details.length && (x.rabais || x.arrondi)) etapes.push(['Total des prestations', x.sousTotal])
    if (x.rabais) etapes.push([c.rabaisLibelle, x.rabais])
    if (x.arrondi) etapes.push(['Arrondi', x.arrondi])
    t.place(etapes.length * 17 + 60)
    t.trait()
    for (const [nom, valeur] of etapes) t.montant(nom, valeur)
    if (etapes.length) t.traitFinal()
    t.total(libelle, x.total)
  }

  t.lignes(c.compris.flatMap(lignesDe))
  const communes = c.compris.reduce((s, x) => s + x.montant, 0)
  if (c.variantes.length) {
    sousTitre(c.variantes.length > 1 ? 'Variantes, une seule à choisir' : 'Variante', 40)
    for (const v of c.variantes) {
      t.lignes(lignesDe(v))
      bloc(`Total avec ${v.titre}`, v.totaux, c.compris.some((s) => s.lignes.length) ? [['Positions communes', communes], [v.titre, v.montant]] : [])
      t.y += 8
    }
  } else bloc('Total du devis', c.totaux, [])
  if (c.mentionTva) t.y += ecrire(doc, c.mentionTva, COL.desc, t.y, { police: ITALIQUE, taille: 8.5 }) + 6

  if (c.options.length) {
    sousTitre('En option, non compris dans le total', 40)
    t.lignes(c.options.flatMap(lignesDe))
    if (c.rabaisLibelle && c.totaux.rabais && /%$/.test(c.rabaisLibelle))
      t.y += ecrire(doc, `Le rabais s'applique aussi aux options choisies.`, COL.desc, t.y, { taille: 8.5 }) + 4
  }

  y = t.y + 10
  const place = (besoin: number) => {
    if (y + besoin <= BAS) return
    doc.addPage()
    y = 50
  }
  /** Des textes qui vont ensemble restent sur la même page. */
  const groupe = (textes: string[], apres: number) => {
    const presents = textes.filter(Boolean)
    const h = presents.reduce((t, texte) => t + hauteur(doc, texte, { largeur: DROITE - GAUCHE }) + 3, 0)
    if (!h) return
    place(Math.min(h, BAS - 50))
    for (const texte of presents) y += ecrire(doc, texte, GAUCHE, y) + 3
    y += apres
  }
  const montant = c.acompteCents === null ? '' : `, soit ${formaterCHF(c.acompteCents)}`
  const solde = c.acomptePourcent === 10000 ? '' : c.delaiJours ? ` Solde payable à ${c.delaiJours} jours.` : ' Solde payable à réception de la facture.'
  groupe([
    c.valableJusqu ? `Devis valable ${c.validiteJours} jours, jusqu'au ${formaterDate(c.valableJusqu)}.` : '',
    c.acomptePourcent ? `Acompte de ${formaterQuantite(c.acomptePourcent * 10)} % à la commande${montant}.${solde}` : '',
    c.conditions,
  ], 8)
  if (c.phraseFin) groupe([c.phraseFin, c.emetteur.nom], 6)
  if (c.signature) {
    const choix = (quoi: string, sections: SectionImprimee[]) => `${quoi} : ${sections.map((x) => `[  ] ${x.titre}`).join('     ')}`
    const aChoisir = [
      ...(c.variantes.length > 1 ? [choix('Variante choisie', c.variantes)] : []),
      ...(c.options.length ? [choix('Options choisies', c.options)] : []),
    ]
    place(78 + aChoisir.reduce((h, texte) => h + hauteur(doc, texte, { largeur: DROITE - GAUCHE }) + 3, 0))
    y += 10
    y += ecrire(doc, 'Bon pour accord', GAUCHE, y, { police: GRAS }) + 5
    for (const texte of aChoisir) y += ecrire(doc, texte, GAUCHE, y) + 3
    y += 28
    trait(doc, y, GAUCHE, GAUCHE + 210, 0.5)
    trait(doc, y, GAUCHE + 250, DROITE, 0.5)
    ecrire(doc, 'Lieu et date', GAUCHE, y + 4, { taille: 8.5 })
    ecrire(doc, 'Signature', GAUCHE + 250, y + 4, { taille: 8.5 })
  }
}
