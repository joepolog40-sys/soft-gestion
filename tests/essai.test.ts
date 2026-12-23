import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, onTestFinished, test } from 'vitest'
import type { Contexte } from '../src/noyau/base'
import { listerClients } from '../src/noyau/clients'
import { creerDevis, emettreDevis, enregistrerDevis } from '../src/noyau/devis'
import { choisirMode, enEssai, ouvrirEssai } from '../src/noyau/essai'
import { ecrireExcelSecours } from '../src/noyau/excel'
import { ouvrir } from '../src/noyau/index'
import { creerPiece } from '../src/noyau/pieces'
import { dossiersEssai, enregistrerReglages, lireReglages } from '../src/noyau/reglages'
import { sauvegarderJour } from '../src/noyau/sauvegarde'
import { AUJOURDHUI, REGLAGES_TEST, client, dossierTemporaire, emettre, heure, projet } from './aide'

const jour = () => AUJOURDHUI

function fermerApres(ctx: Contexte): Contexte {
  onTestFinished(() => { if (ctx.base.db.isOpen) ctx.base.fermer() })
  return ctx
}

const tout = (dossier: string) => readdirSync(dossier, { recursive: true }).map(String).sort()

test('le logiciel démarre en essai, et le choix est retenu', () => {
  const d = join(dossierTemporaire(), 'logiciel')
  expect(enEssai(d)).toBe(true)
  choisirMode(d, false)
  expect(enEssai(d)).toBe(false)
  choisirMode(d, true)
  expect(enEssai(d)).toBe(true)
  expect(readdirSync(d)).toEqual(['mode.json'])
  writeFileSync(join(d, 'mode.json'), 'abîmé')
  expect(enEssai(d)).toBe(true)
})

test('un essai n’écrit que dans son dossier, même pour un projet repris avec son vrai dossier', async () => {
  const base = dossierTemporaire()
  const [vraies, vrais, essai] = [join(base, 'donnees'), join(base, 'vrais dossiers'), join(base, 'Bureau', 'test')]
  const reel = join(vrais, '01_INV', 'Ancien projet')
  mkdirSync(join(reel, '01_Offres'), { recursive: true })
  mkdirSync(join(vrais, '10_Comptabilité'))

  // Les vraies données : un projet déjà rangé dans un vrai dossier.
  const vrai = fermerApres(ouvrir(vraies, jour))
  const dossiers = { racine: vrais, comptabilite: join(vrais, '10_Comptabilité'), excel: vrais, sauvegarde: vrais }
  enregistrerReglages(vrai, { ...REGLAGES_TEST, dossiers })
  const p = projet(vrai, client(vrai).id, { dossier: reel })
  heure(vrai, { projetId: p.id, heuresC: 2000 })
  vrai.base.fermer()
  const avant = tout(vrais)

  const ctx = fermerApres(ouvrirEssai(essai, vraies, jour))
  expect(lireReglages(ctx).dossiers).toEqual(dossiersEssai(essai))
  const f = await emettre(ctx, creerPiece(ctx, { projetId: p.id, type: 'FF', inclureHeures: true }).id)
  const d = creerDevis(ctx, { projetId: p.id })
  enregistrerDevis(ctx, d.id, { ...d, lignes: [{ type: 'ligne', description: 'Meuble', unite: 'pc', quantite: 1000, prix: 100000, choix: 'compris', retenu: false }] })
  await emettreDevis(ctx, d.id)
  client(ctx, { nom: 'Client d’essai', creerDossier: 'entreprise' })
  await ecrireExcelSecours(ctx, vrais)
  expect(sauvegarderJour(ctx)).toEqual([])
  enregistrerReglages(ctx, lireReglages(ctx))

  expect(tout(vrais)).toEqual(avant)
  const crees = tout(essai).filter((c) => /\.(pdf|xlsx)$/.test(c))
  expect(crees.filter((c) => c.endsWith('.xlsx'))).toHaveLength(1)
  // Trois exemplaires de la facture : les données, le projet et la comptabilité.
  expect(crees.filter((c) => c.includes(`F${f.numero}`))).toHaveLength(3)
  // Le devis : les données et le projet.
  expect(crees.filter((c) => c.endsWith('.pdf') && !c.includes(`F${f.numero}`))).toHaveLength(2)
  expect(existsSync(join(essai, 'Dossiers', '01_Client d’essai'))).toBe(true)
  ctx.base.fermer()

  // Après l'essai, les vraies données et leurs réglages sont intacts.
  const apres = fermerApres(ouvrir(vraies, jour))
  expect(apres.base.une<{ n: number }>('SELECT count(*) AS n FROM pieces')!.n).toBe(0)
  expect(listerClients(apres)).toHaveLength(1)
  expect(lireReglages(apres).dossiers).toEqual(dossiers)
  apres.base.fermer()

  // Un essai rouvert continue là où il en était.
  const suite = fermerApres(ouvrirEssai(essai, vraies, jour))
  expect(listerClients(suite)).toHaveLength(2)
})
