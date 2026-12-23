import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useMemo, useState } from 'react'
import { formaterQuantite } from '../../commun/argent'
import { ajouterJours, dateLocale, formaterDate, lundiDe, semaineIso } from '../../commun/dates'
import { nomProjet } from '../../commun/pieces'
import type { FiltreHeures } from '../../commun/types'
import { lecture, useDonnees } from '../api'
import { Bouton, Choix, Entete } from '../composants'
import { SaisieHeure } from './SaisieHeure'
import { TableauHeures, totalHeures, type Regroupement } from './TableauHeures'

type Periode = 'semaine' | 'mois' | 'annee'

function bornes(periode: Periode, date: string): { du: string; au: string; titre: string } {
  if (periode === 'semaine') {
    const du = lundiDe(date)
    const au = ajouterJours(du, 6)
    return { du, au, titre: `Semaine ${semaineIso(date).semaine}, du ${formaterDate(du).slice(0, 5)} au ${formaterDate(au)}` }
  }
  const annee = date.slice(0, 4)
  if (periode === 'annee') return { du: `${annee}-01-01`, au: `${annee}-12-31`, titre: `Année ${annee}` }
  const du = `${date.slice(0, 7)}-01`
  const au = ajouterJours(`${ajouterJours(du, 31).slice(0, 7)}-01`, -1)
  return { du, au, titre: new Date(`${du}T12:00:00`).toLocaleDateString('fr-CH', { month: 'long', year: 'numeric' }).replace(/^./, (c) => c.toUpperCase()) }
}

export function Heures() {
  const jour = dateLocale(new Date())
  const [periode, setPeriode] = useState<Periode>('semaine')
  const [date, setDate] = useState(jour)
  const [par, setPar] = useState<Regroupement>('jour')
  const [filtre, setFiltre] = useState('')
  const { du, au, titre } = bornes(periode, date)
  const { donnees: projets } = useDonnees(lecture.projets, [])
  const { donnees: clients } = useDonnees(lecture.clients, [])
  const requete = useMemo((): FiltreHeures => {
    const [sorte, id] = filtre.split(':')
    return { du, au, ...(sorte === 'p' ? { projetId: Number(id) } : sorte === 'c' ? { clientId: Number(id) } : sorte === 'i' ? { internes: true } : {}) }
  }, [du, au, filtre])
  const { donnees: heures } = useDonnees(() => lecture.heures(requete), [requete])

  if (!projets || !clients) return null
  const options = [
    { valeur: '', nom: 'Tous les projets et clients' },
    ...clients.map((c) => ({ valeur: `c:${c.id}`, nom: c.nom, detail: 'client' })),
    ...projets.map((p) => ({ valeur: `p:${p.id}`, nom: nomProjet(p), detail: 'projet' })),
    { valeur: 'i:', nom: 'Interne, sans client' },
  ]
  const t = totalHeures(heures ?? [])
  return (
    <>
      <Entete titre="Heures" />
      <section className="carte"><SaisieHeure projets={projets} /></section>
      <div className="filtres">
        <div className="periode">
          <Bouton discret aria-label="Période précédente" icone={<ChevronLeft size={18} />} onClick={() => setDate(ajouterJours(du, -1))} />
          <strong>{titre}</strong>
          <Bouton discret aria-label="Période suivante" icone={<ChevronRight size={18} />} onClick={() => setDate(ajouterJours(au, 1))} />
          {(jour < du || jour > au) && <Bouton onClick={() => setDate(jour)}>Aujourd'hui</Bouton>}
        </div>
        <select aria-label="Période" value={periode} onChange={(e) => setPeriode(e.target.value as Periode)}>
          <option value="semaine">Semaine</option><option value="mois">Mois</option><option value="annee">Année</option>
        </select>
        <select aria-label="Regrouper" value={par} onChange={(e) => setPar(e.target.value as Regroupement)}>
          <option value="jour">Par jour</option><option value="projet">Par projet</option><option value="client">Par client</option>
        </select>
        <div className="filtre-large"><Choix aria-label="Filtrer" options={options} valeur={filtre} onChange={setFiltre} /></div>
        <p className="total"><strong>{formaterQuantite(t.c)} h</strong> comptées{t.nc > 0 && <>, {formaterQuantite(t.nc)} h non comptées</>}</p>
      </div>
      <section className="carte">{heures && <TableauHeures heures={heures} projets={projets} par={par} vide="Aucune heure notée sur cette période." />}</section>
    </>
  )
}
