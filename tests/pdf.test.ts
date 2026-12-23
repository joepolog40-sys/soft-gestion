import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import jsQR from 'jsqr'
import { PNG } from 'pngjs'
import { describe, expect, test } from 'vitest'
import { creerPiece, creerAvoir, cheminPdf, emettrePiece, enregistrerBrouillon, pdfDePiece } from '../src/noyau/pieces'
import { nomPropre } from '../src/noyau/fichiers'
import { texteImprimable, texteQr } from '../src/noyau/pdf'
import { enregistrerReglages } from '../src/noyau/reglages'
import { AUJOURDHUI, IBAN_EXEMPLE, POPPLER, REGLAGES_TEST, client, contexte, dossierTemporaire, emettre, heure, projet, saisie, texte } from './aide'

// Lecture du PDF comme le ferait une app bancaire : la page est dessinée, puis le code est scanné.
function scanner(pdf: Uint8Array): (string[] | null)[] {
  const d = dossierTemporaire()
  writeFileSync(join(d, 'x.pdf'), pdf)
  execFileSync('pdftoppm', ['-r', '150', '-png', join(d, 'x.pdf'), join(d, 'p')])
  return readdirSync(d).filter((n) => n.endsWith('.png')).sort().map((n) => {
    const image = PNG.sync.read(readFileSync(join(d, n)))
    const qr = jsQR(new Uint8ClampedArray(image.data), image.width, image.height)
    return qr ? qr.data.split('\n') : null
  })
}

describe.skipIf(!POPPLER)('PDF', () => {
  test('facture, décompte et bulletin QR dans un seul fichier, avec le bon contenu', async () => {
    const ctx = contexte()
    const p = projet(ctx, client(ctx).id)
    heure(ctx, { projetId: p.id, etapeId: p.etapes[0]!.id, heuresC: 12250, heuresNc: 1500, deplacement: 750, trajet: 'Lausanne-Bulle', description: 'Plans de l’îlot' })
    const f = await emettre(ctx, creerPiece(ctx, { type: 'DA', projetId: p.id, base: { sorte: 'heures', etapes: [p.etapes[0]!.id] } }).id)
    const pdf = readFileSync(cheminPdf(ctx, f.id))
    const pages = texte(pdf)
    expect(pages).toHaveLength(3)
    expect(pages[0]).toMatch(/F40 DA1[\s\S]*INV - A - 12345 - AC[\s\S]*Total DA1\s+1.255,00.CHF[\s\S]*Payable à 30 jours, jusqu'au 22\.01\.2027/)
    expect(pages[1]).toMatch(/Plans de l’îlot\s+12,25\s+1,5\s+Lausanne-Bulle\s+0,75/)
    const [un, deux, qr] = scanner(pdf)
    expect([un, deux]).toEqual([null, null])
    expect(qr).toEqual([
      'SPC', '0200', '1', IBAN_EXEMPLE.replace(/ /g, ''),
      'S', 'Alex Exemple et Sam Modèle', 'Rue du Rabot', '7', '1000', 'Lausanne', 'CH',
      '', '', '', '', '', '', '', '1255.00', 'CHF',
      'S', 'Menuiserie Inventée SA', 'Chemin des Copeaux', '12b', '1700', 'Fribourg', 'CH',
      'NON', '', 'F40 DA1 - INV - A - 12345 - AC', 'EPD',
    ])
  })

  test('sans décompte, facture et bulletin tiennent sur une page ; longue, elle continue proprement', async () => {
    const ctx = contexte()
    const c = client(ctx)
    const ligne = { type: 'ligne' as const, description: 'Porte', unite: 'pc', quantite: 1000, prix: 10000, origine: 'libre' as const, etapeId: null, acompteId: null, modifiee: false, quantiteNotee: null, devisId: null }
    const faire = async (n: number) => {
      const f = creerPiece(ctx, { type: 'FF', projetId: null, clientId: c.id })
      enregistrerBrouillon(ctx, f.id, saisie(f, { objet: 'Portes', lignes: Array.from({ length: n }, (_, i) => ({ ...ligne, description: `Porte ${i + 1}` })) }))
      await emettre(ctx, f.id)
      return readFileSync(cheminPdf(ctx, f.id))
    }
    const courte = await faire(3)
    expect(texte(courte)).toHaveLength(1)
    expect(scanner(courte)[0]![29]).toBe('F40 - Portes')
    const longue = await faire(80)
    const pages = texte(longue)
    for (let i = 1; i <= 80; i++) expect(pages.join('\n')).toMatch(new RegExp(`Porte ${i}\\s`))
    expect(pages.join('\n')).toMatch(/Total à payer\s+8.000,00.CHF/)
    expect(scanner(longue).filter(Boolean)).toHaveLength(1)
  })

  test('ni brouillon ni avoir n’ont de bulletin payable', async () => {
    const ctx = contexte()
    const p = projet(ctx, client(ctx).id)
    heure(ctx, { projetId: p.id, heuresC: 5000 })
    const b = creerPiece(ctx, { type: 'FF', projetId: p.id, inclureHeures: true })
    const apercu = await pdfDePiece(ctx, b.id)
    expect(texte(apercu).join()).toMatch(/Le bulletin QR apparaîtra ici/)
    expect(scanner(apercu).every((q) => q === null)).toBe(true)
    const f = await emettre(ctx, b.id)
    const a = await emettre(ctx, creerAvoir(ctx, f.id).id)
    const avoir = await pdfDePiece(ctx, a.id)
    expect(texte(avoir)[0]).toMatch(/Avoir sur F40 FF du 23\.12\.2026[\s\S]*Montant en votre faveur\s+500,00.CHF/)
    expect(scanner(avoir)).toEqual([null])
  })

  test('la colonne NC se cache, avec les lignes qui n’ont que des NC', async () => {
    const ctx = contexte()
    const p = projet(ctx, client(ctx).id)
    heure(ctx, { projetId: p.id, heuresC: 5000, heuresNc: 250, description: 'Visible' })
    heure(ctx, { projetId: p.id, heuresNc: 750, description: 'Cachée' })
    const f = creerPiece(ctx, { type: 'FF', projetId: p.id, inclureHeures: true })
    expect(texte(await pdfDePiece(ctx, f.id))[1]).toMatch(/NC[\s\S]*Cachée/)
    enregistrerBrouillon(ctx, f.id, saisie(f, { montrerNc: false }))
    const page = texte(await pdfDePiece(ctx, f.id))[1]!
    expect(page).toMatch(/Visible/)
    expect(page).not.toMatch(/NC|Cachée/)
  })
})

test('les caractères spéciaux restent lisibles et admis par la norme QR', () => {
  expect(texteImprimable('Łukasz – « bois » ’ œuvre → 日')).toBe('Lukasz – « bois » ’ œuvre -> ?')
  // Signes invisibles collés depuis un e-mail.
  expect(texteImprimable('A\u200bB\u00adC\ufeff\u0007 1\u202f000 ≤ 2\u2028fin')).toBe('ABC 1\u00a0000 <= 2\nfin')
  expect(texteQr('L’œuvre – 1\n2…', 140)).toBe("L'oeuvre - 1 2...")
  expect(texteQr('a'.repeat(200), 140)).toHaveLength(140)
  expect(nomPropre('A/B: "C"? . ')).toBe('A-B- -C--')
})

test('copies rangées dans le projet et la comptabilité, sans jamais écraser', async () => {
  const ctx = contexte()
  const racine = dossierTemporaire()
  const compta = join(racine, '10_Comptabilité')
  const dossier = join(racine, '12345 projet')
  mkdirSync(compta)
  mkdirSync(join(dossier, 'F40'), { recursive: true })
  writeFileSync(join(dossier, 'F40', 'DA1_F40.pdf'), 'ancien')
  enregistrerReglages(ctx, { ...REGLAGES_TEST, dossiers: { ...REGLAGES_TEST.dossiers, comptabilite: compta } })
  const p = projet(ctx, client(ctx).id, { dossier })
  heure(ctx, { projetId: p.id, heuresC: 5000 })
  const da = creerPiece(ctx, { type: 'DA', projetId: p.id, base: { sorte: 'heures', etapes: [null] } })
  expect((await emettrePiece(ctx, da.id)).avertissements).toEqual([])
  expect(readFileSync(join(dossier, 'F40', 'DA1_F40.pdf'), 'utf8')).toBe('ancien')
  expect(existsSync(join(dossier, 'F40', 'DA1_F40 (2).pdf'))).toBe(true)
  expect(readdirSync(join(compta, AUJOURDHUI.slice(0, 4)))).toEqual(['F40_INV_DA1_12345_Famille Dupont-Test.pdf'])

  // Un dossier introuvable n'empêche pas la facture de partir.
  enregistrerReglages(ctx, { ...REGLAGES_TEST, dossiers: { ...REGLAGES_TEST.dossiers, comptabilite: join(racine, 'absent') } })
  const ff = creerPiece(ctx, { type: 'FF', projetId: p.id, inclureHeures: true })
  const { piece, avertissements } = await emettrePiece(ctx, ff.id)
  expect(piece.statut).toBe('emise')
  expect(avertissements.join()).toMatch(/comptabilité/)
})
