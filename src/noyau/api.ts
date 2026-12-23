import type {
  AcceptationDevis, BilanSaisi, BrouillonSaisi, ClientSaisi, DepenseSaisie, DevisSaisi, FiltreHeures, HeureSaisie, NouveauDevis, NouvellePiece, Paiement, ProjetSaisi, Reglages,
  SorteDossier,
} from '../commun/types'
import { lireAccueil } from './accueil'
import type { Contexte } from './base'
import { anneesBilan, enregistrerBilan, lireBilan } from './bilan'
import { enregistrerClient, lireClient, listerClients, supprimerClient } from './clients'
import {
  accepterDevis, controlerDevis, corrigerDevis, creerDevis, dupliquerDevis, emettreDevis, enregistrerDevis, lireDevisDetail, listerDevis,
  pdfDeDevis, refuserDevis, rouvrirDevis, supprimerDevis,
} from './devis'
import { enregistrerDepense, listerDepenses, supprimerDepense } from './depenses'
import { refaireCopies } from './copies'
import { changerReglages, problemesDossiers, proposerDossierClient, proposerDossierProjet, relierDossiers } from './dossiers'
import { enregistrerHeure, listerHeures, supprimerHeure } from './heures'
import {
  actualiserBrouillon, annulerAvoir, controlerPiece, corrigerPiece, creerAvoir, creerPiece, emettrePiece, enregistrerBrouillon,
  enregistrerPaiement, heuresADemander, lirePieceDetail, listerPieces, pdfDePiece, prochainNumero, supprimerBrouillon, supprimerPaiement,
} from './pieces'
import { enregistrerProjet, lireProjetDetail, listerProjets, supprimerProjet } from './projets'
import { lireReglages } from './reglages'
import { reprendre } from './reprise'
import { listerSauvegardes } from './sauvegarde'

/** Tout ce que les écrans peuvent demander. `lecture` ne change rien aux données, `ecriture` oui. */
export function creerApi(ctx: Contexte) {
  return {
    lecture: {
      accueil: () => lireAccueil(ctx),
      clients: () => listerClients(ctx),
      client: (id: number) => lireClient(ctx, id),
      projets: () => listerProjets(ctx),
      projet: (id: number) => lireProjetDetail(ctx, id),
      dossierClient: (nom: string, code: string, sorte: SorteDossier) => proposerDossierClient(ctx, { nom, code }, sorte),
      dossierProjet: (p: ProjetSaisi) => (p.clientId ? proposerDossierProjet(ctx, lireClient(ctx, p.clientId), p) : null),
      problemesDossiers: () => problemesDossiers(ctx),
      heures: (filtre: FiltreHeures) => listerHeures(ctx, filtre),
      heuresADemander: (projetId: number) => heuresADemander(ctx, projetId),
      pieces: (filtre: { projetId?: number; clientId?: number } = {}) => listerPieces(ctx, filtre),
      piece: (id: number) => lirePieceDetail(ctx, id),
      controle: (id: number) => controlerPiece(ctx, id),
      pdf: (id: number) => pdfDePiece(ctx, id),
      listeDevis: (filtre: { projetId?: number; clientId?: number } = {}) => listerDevis(ctx, filtre),
      devis: (id: number) => lireDevisDetail(ctx, id),
      controleDevis: (id: number) => controlerDevis(ctx, id),
      pdfDevis: (id: number) => pdfDeDevis(ctx, id),
      depenses: () => listerDepenses(ctx),
      bilan: (annee: number) => lireBilan(ctx, annee),
      anneesBilan: () => anneesBilan(ctx),
      reglages: () => lireReglages(ctx),
      prochainNumero: () => prochainNumero(ctx),
      sauvegardes: () => listerSauvegardes(ctx),
    },
    ecriture: {
      enregistrerClient: (c: ClientSaisi) => enregistrerClient(ctx, c),
      supprimerClient: (id: number) => supprimerClient(ctx, id),
      enregistrerProjet: (p: ProjetSaisi) => {
        const enregistre = enregistrerProjet(ctx, p)
        // Un projet qui reçoit son dossier y retrouve ses PDF déjà émis.
        refaireCopies(ctx)
        return enregistre
      },
      supprimerProjet: (id: number) => supprimerProjet(ctx, id),
      enregistrerHeure: (h: HeureSaisie) => enregistrerHeure(ctx, h),
      supprimerHeure: (id: number) => supprimerHeure(ctx, id),
      creerPiece: (n: NouvellePiece) => creerPiece(ctx, n),
      enregistrerBrouillon: (id: number, b: BrouillonSaisi) => enregistrerBrouillon(ctx, id, b),
      actualiserBrouillon: (id: number) => actualiserBrouillon(ctx, id),
      supprimerBrouillon: (id: number) => supprimerBrouillon(ctx, id),
      emettrePiece: (id: number) => emettrePiece(ctx, id),
      corrigerPiece: (id: number) => corrigerPiece(ctx, id),
      creerAvoir: (id: number) => creerAvoir(ctx, id),
      annulerAvoir: (id: number) => annulerAvoir(ctx, id),
      enregistrerPaiement: (p: Omit<Paiement, 'id'> & { date: string }) => enregistrerPaiement(ctx, p),
      supprimerPaiement: (id: number) => supprimerPaiement(ctx, id),
      creerDevis: (n: NouveauDevis) => creerDevis(ctx, n),
      enregistrerDevis: (id: number, d: DevisSaisi) => enregistrerDevis(ctx, id, d),
      supprimerDevis: (id: number) => supprimerDevis(ctx, id),
      dupliquerDevis: (id: number, clientId: number) => dupliquerDevis(ctx, id, clientId),
      emettreDevis: (id: number) => emettreDevis(ctx, id),
      corrigerDevis: (id: number) => corrigerDevis(ctx, id),
      accepterDevis: (id: number, a: AcceptationDevis) => accepterDevis(ctx, id, a),
      refuserDevis: (id: number, date: string) => refuserDevis(ctx, id, date),
      rouvrirDevis: (id: number) => rouvrirDevis(ctx, id),
      reprendre: (texte: string) => {
        const bilan = reprendre(ctx, texte)
        relierDossiers(ctx)
        return bilan
      },
      enregistrerDepense: (d: DepenseSaisie) => enregistrerDepense(ctx, d),
      supprimerDepense: (id: number) => supprimerDepense(ctx, id),
      enregistrerBilan: (annee: number, b: BilanSaisi) => enregistrerBilan(ctx, annee, b),
      enregistrerReglages: (r: Reglages) => {
        const enregistres = changerReglages(ctx, r)
        refaireCopies(ctx)
        return enregistres
      },
      /** Dossier du projet, cherché à nouveau s'il a été renommé ou déplacé. */
      trouverDossier: (id: number) => {
        relierDossiers(ctx)
        return lireProjetDetail(ctx, id).dossier
      },
    },
  }
}

export type ApiNoyau = ReturnType<typeof creerApi>
