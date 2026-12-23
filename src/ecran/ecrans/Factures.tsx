import { Plus } from 'lucide-react'
import { useState } from 'react'
import { formaterCHF } from '../../commun/argent'
import { dateLocale } from '../../commun/dates'
import { nomProjet } from '../../commun/pieces'
import type { PieceResume } from '../../commun/types'
import { ecriture, lecture, useDonnees } from '../api'
import { Bouton, Champ, Choix, Entete, Modale, TableauPieces, useAction } from '../composants'
import { useNavigation } from '../navigation'

const FILTRES = {
  toutes: { nom: 'Toutes', garde: () => true },
  brouillons: { nom: 'Brouillons', garde: (p) => p.statut === 'brouillon' },
  ouvertes: { nom: 'À encaisser', garde: (p) => p.soldeCents > 0 },
  retard: { nom: 'En retard', garde: (p, jour) => p.soldeCents > 0 && p.echeance !== null && p.echeance < jour },
  payees: { nom: 'Payées', garde: (p) => p.statut === 'emise' && p.type !== 'AV' && p.soldeCents <= 0 },
} satisfies Record<string, { nom: string; garde: (p: PieceResume, jour: string) => boolean }>

export function Factures() {
  const { donnees: pieces } = useDonnees(() => lecture.pieces(), [])
  const [filtre, setFiltre] = useState<keyof typeof FILTRES>('toutes')
  const [annee, setAnnee] = useState('')
  const [recherche, setRecherche] = useState('')
  const [creation, setCreation] = useState(false)
  if (!pieces) return null
  const jour = dateLocale(new Date())
  const annees = [...new Set(pieces.flatMap((p) => (p.date ? [p.date.slice(0, 4)] : [])))].sort().reverse()
  const garde: (p: PieceResume, jour: string) => boolean = FILTRES[filtre].garde
  const visibles = pieces.filter((p) => garde(p, jour) && (!annee || !p.date || p.date.startsWith(annee))
    && `${p.nom} ${p.clientNom} ${p.projetNom ?? ''} ${p.objet} ${p.reference}`.toLowerCase().includes(recherche.toLowerCase()))
  const facture = visibles.filter((p) => p.statut === 'emise').reduce((s, p) => s + (p.type === 'AV' ? -p.totalCents : p.totalCents), 0)
  const reste = visibles.reduce((s, p) => s + Math.max(p.soldeCents, 0), 0)
  return (
    <>
      <Entete titre="Factures"><Bouton principal icone={<Plus size={16} />} onClick={() => setCreation(true)}>Nouvelle facture</Bouton></Entete>
      <div className="filtres">
        <div className="onglets" role="radiogroup" aria-label="État">
          {(Object.keys(FILTRES) as (keyof typeof FILTRES)[]).map((f) => <button key={f} type="button" role="radio" aria-checked={filtre === f} onClick={() => setFiltre(f)}>{FILTRES[f].nom}</button>)}
        </div>
        <select aria-label="Année" value={annee} onChange={(e) => setAnnee(e.target.value)}><option value="">Toutes les années</option>{annees.map((a) => <option key={a}>{a}</option>)}</select>
        <input type="search" placeholder="Numéro, client, projet…" aria-label="Chercher une facture" value={recherche} onChange={(e) => setRecherche(e.target.value)} />
        <p className="total">Facturé <strong>{formaterCHF(facture)}</strong>, reste <strong>{formaterCHF(reste)}</strong></p>
      </div>
      <section className="carte"><TableauPieces pieces={visibles} aujourdhui={jour} vide={pieces.length ? 'Aucune facture ne correspond.' : 'Aucune facture pour l’instant.'} /></section>
      {creation && <NouvelleFacture onFermer={() => setCreation(false)} />}
    </>
  )
}

function NouvelleFacture({ onFermer }: { onFermer: () => void }) {
  const nav = useNavigation()
  const { donnees: projets } = useDonnees(lecture.projets, [])
  const { donnees: clients } = useDonnees(lecture.clients, [])
  const { enCours, lancer } = useAction()
  if (!projets || !clients) return null
  return (
    <Modale titre="Nouvelle facture" onFermer={onFermer}>
      <Champ libelle="Pour un projet" aide="Vous choisirez ensuite acompte ou facture finale">
        <Choix options={projets.filter((p) => !p.archive).map((p) => ({ valeur: p.id, nom: nomProjet(p), detail: p.clientNom }))} valeur={undefined} placeholder="Choisir un projet" onChange={(id) => nav.aller({ ecran: 'projet', id })} />
      </Champ>
      <p className="ou">ou</p>
      <Champ libelle="Facture simple, sans projet" aide="Certificats, petits travaux, fournitures…">
        <Choix options={clients.filter((c) => !c.archive).map((c) => ({ valeur: c.id, nom: c.nom, detail: c.localite }))} valeur={undefined} placeholder="Choisir un client"
          onChange={(clientId) => { if (!enCours) void lancer(async () => { const f = await ecriture.creerPiece({ type: 'FF', projetId: null, clientId }); nav.aller({ ecran: 'piece', id: f.id }) }) }} />
      </Champ>
    </Modale>
  )
}
