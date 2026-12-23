import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { Contexte } from './base'
import { lireBilan } from './bilan'
import { dossierExcel, ecrireExcelBilan } from './excel'
import { ecrireSansEcraser } from './fichiers'
import { genererPdfBilan } from './pdfBilan'
import { lireReglages } from './reglages'

/** Écrit le récapitulatif d'une année en PDF et en Excel, à côté de l'Excel de secours, sans remplacer un ancien. */
export async function exporterBilan(ctx: Contexte, annee: number, dossierParDefaut: string): Promise<{ pdf: string; excel: string }> {
  const reglages = lireReglages(ctx)
  const dossier = join(dossierExcel(ctx, dossierParDefaut), 'Bilans')
  mkdirSync(dossier, { recursive: true })
  const pdf = await genererPdfBilan(lireBilan(ctx, annee), reglages.entreprise.nom, ctx.aujourdhui())
  const nom = `Récapitulatif ${annee} au ${ctx.aujourdhui()}`
  const nomPdf = ecrireSansEcraser(dossier, `${nom}.pdf`, pdf)
  let excel = join(dossier, `${nom}.xlsx`)
  for (let n = 2; existsSync(excel); n++) excel = join(dossier, `${nom} (${n}).xlsx`)
  const provisoire = `${excel}.tmp`
  try {
    await ecrireExcelBilan(ctx, annee, provisoire)
    renameSync(provisoire, excel)
  } catch (e) {
    rmSync(provisoire, { force: true })
    throw e
  }
  return { pdf: join(dossier, nomPdf), excel }
}
