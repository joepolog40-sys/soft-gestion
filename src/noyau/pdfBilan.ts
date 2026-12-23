import { formaterMontant, formaterQuantite } from '../commun/argent'
import { formaterDate } from '../commun/dates'
import { NOMS_CATEGORIES } from '../commun/depenses'
import type { Bilan } from '../commun/types'
import { BAS, creerPdf, DROITE, ecrire, GAUCHE, GRAS, hauteur, ITALIQUE, trait } from './pdf'

const LARGEUR_MONTANT = 90

/** Récapitulatif d'une année, à remettre à la personne qui fait la déclaration. */
export function genererPdfBilan(b: Bilan, entreprise: string, jour: string): Promise<Uint8Array> {
  const titre = `Récapitulatif ${b.annee}`
  return creerPdf(titre, entreprise, (doc) => {
    let y = 50
    const place = (besoin: number) => {
      if (y + besoin <= BAS) return
      doc.addPage()
      y = 50
    }
    const texte = (t: string, style: Parameters<typeof ecrire>[4] = {}) => {
      place(hauteur(doc, t, { ...style, largeur: DROITE - GAUCHE }))
      y += ecrire(doc, t, GAUCHE, y, style) + 3
    }
    const ligne = (libelle: string, cents: number, gras = false) => {
      const largeur = DROITE - GAUCHE - LARGEUR_MONTANT - 10
      const style = gras ? { police: GRAS } : {}
      const h = hauteur(doc, libelle, { ...style, largeur })
      place(h + 3)
      ecrire(doc, libelle, GAUCHE, y, { ...style, largeur })
      ecrire(doc, formaterMontant(cents), DROITE - LARGEUR_MONTANT, y, { ...style, largeur: LARGEUR_MONTANT, align: 'right' })
      y += h + 3
    }
    const partie = (t: string) => {
      place(70)
      y += 12
      y += ecrire(doc, t, GAUCHE, y, { police: GRAS, taille: 12 }) + 3
      trait(doc, y, GAUCHE, DROITE, 0.5)
      y += 6
    }

    texte(entreprise, { police: GRAS })
    texte(titre, { police: GRAS, taille: 16 })
    texte(`${b.provisoire ? 'Chiffres provisoires, année en cours. ' : ''}Établi le ${formaterDate(jour)}, en CHF, sur les montants facturés.`)

    partie('Résultat')
    ligne('Facturé (acomptes compris, avoirs déduits)', b.factureCents)
    ligne('Dépenses, sans les immobilisations', -(b.depensesCents - b.immobilisationsCents))
    ligne('Résultat avant inventaires et amortissements', b.resultatCents, true)
    y += 6
    ligne('Encaissé dans l’année, pour information', b.encaisseCents)
    ligne("Demandes d'acompte émises dans l'année", b.acomptesCents)

    partie('Dépenses par catégorie')
    for (const c of b.categories) ligne(NOMS_CATEGORIES[c.categorie], c.montantCents)
    ligne('Total des dépenses', b.depensesCents, true)

    partie(`État au 31.12.${b.annee}`)
    ligne('Factures pas encore payées', b.ouvertes.reduce((s, p) => s + p.resteCents, 0))
    ligne(`Travaux en cours, pas facturés (${b.saisi.travauxCents === null ? 'estimés à partir des heures' : 'saisis à la main'})`, b.travauxCents)
    ligne("Acomptes facturés, pas encore déduits d'une facture finale", b.acomptesOuvertsCents)
    if (b.saisi.stockCents === null) texte('Stock : pas saisi.')
    else ligne('Stock', b.saisi.stockCents)
    ligne('Dettes envers les fournisseurs', b.dettes.reduce((s, d) => s + d.montant, 0))
    if (b.saisi.partPrivee !== null) texte(`Part privée du véhicule : ${formaterQuantite(b.saisi.partPrivee * 10)} %.`)

    if (b.ouvertes.length) {
      partie('Détail des factures pas encore payées')
      for (const p of b.ouvertes) ligne(`${p.nom}, ${formaterDate(p.date)}, ${p.clientNom}`, p.resteCents)
    }
    if (b.travaux.length && b.saisi.travauxCents === null) {
      partie('Détail des travaux en cours')
      for (const t of b.travaux) ligne(`${t.nom} (${t.clientNom})`, t.montantCents)
    }
    if (b.dettes.length) {
      partie('Détail des dettes envers les fournisseurs')
      for (const d of b.dettes) ligne([formaterDate(d.date), d.fournisseur || NOMS_CATEGORIES[d.categorie], d.description].filter(Boolean).join(', '), d.montant)
    }
    if (b.saisi.remarques || b.alertes.length) {
      partie('Remarques')
      if (b.saisi.remarques) texte(b.saisi.remarques)
      for (const a of b.alertes) texte(a)
    }
    y += 14
    texte('Chiffres préparés par le logiciel à partir de ses données. Ils ne remplacent pas l’avis de la personne qui fait la déclaration.',
      { police: ITALIQUE, taille: 8.5 })
  })
}
