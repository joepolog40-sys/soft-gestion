import { Copy, Pencil, Trash2 } from 'lucide-react'
import { useId, useRef, useState, type FormEvent } from 'react'
import { formaterCHF, formaterMontant } from '../../commun/argent'
import { dateLocale, estDate, formaterDate } from '../../commun/dates'
import { CATEGORIES, NOMS_CATEGORIES, type Categorie } from '../../commun/depenses'
import type { Depense, Justificatif } from '../../commun/types'
import { ecriture, lecture, useDonnees } from '../api'
import { Bouton, Champ, ChampMontant, Choix, Confirmer, Entete, Modale, Texte, useAction } from '../composants'

const CHOIX = CATEGORIES.map(([valeur, nom]) => ({ valeur: valeur as Categorie, nom }))

/** Ajouter, modifier (`depense.id`) ou reprendre une dépense qui revient (`depense` sans `id`). */
function Saisie({ depense, fournisseurs, onFini }: { depense?: Partial<Depense> | undefined; fournisseurs: string[]; onFini?: () => void }) {
  const [date, setDate] = useState(depense?.date ?? dateLocale(new Date()))
  const [montant, setMontant] = useState<number | null>(depense?.montant ?? null)
  const [categorie, setCategorie] = useState<Categorie | undefined>(depense?.categorie)
  const [fournisseur, setFournisseur] = useState(depense?.fournisseur ?? '')
  const [description, setDescription] = useState(depense?.description ?? '')
  const [justificatif, setJustificatif] = useState<Justificatif>(depense?.justificatif ?? 'ticket')
  const [numero, setNumero] = useState(depense?.numero ?? '')
  const [payee, setPayee] = useState(depense?.payeLe !== null)
  // `null` : payée le jour même de la dépense.
  const [payeLe, setPayeLe] = useState(depense?.payeLe && depense.payeLe !== depense.date ? depense.payeLe : null)
  const [invalide, setInvalide] = useState(false)
  const [n, setN] = useState(0)
  const liste = useId()
  const champDate = useRef<HTMLInputElement>(null)
  const { enCours, lancer } = useAction()
  const manque = !estDate(date) || !montant || !categorie || invalide || (payee && payeLe !== null && !estDate(payeLe))

  const valider = (e: FormEvent) => {
    e.preventDefault()
    if (manque) return
    void lancer(async () => {
      await ecriture.enregistrerDepense({
        ...(depense?.id ? { id: depense.id } : {}), date, montant, categorie, fournisseur, description, justificatif, numero,
        payeLe: payee ? (payeLe ?? date) : null,
      })
      if (onFini) return onFini()
      setMontant(null); setCategorie(undefined); setFournisseur(''); setDescription(''); setNumero(''); setPayee(true); setPayeLe(null); setN(n + 1)
      champDate.current?.focus()
    })
  }

  return (
    <form className="saisie" onSubmit={valider} aria-label={depense?.id ? 'Modifier la dépense' : 'Ajouter une dépense'}>
      <Champ libelle="Date"><input ref={champDate} type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Champ>
      <Champ libelle="Montant (CHF)"><ChampMontant key={n} valeur={montant} vide={null} onChange={setMontant} onInvalide={setInvalide} /></Champ>
      <Champ libelle="Catégorie"><Choix options={CHOIX} valeur={categorie} onChange={setCategorie} placeholder="Choisir" /></Champ>
      <Champ libelle="Fournisseur"><Texte valeur={fournisseur} onChange={setFournisseur} list={liste} /></Champ>
      <datalist id={liste}>{fournisseurs.map((f) => <option key={f} value={f} />)}</datalist>
      <Champ libelle="Description"><Texte valeur={description} onChange={setDescription} spellCheck /></Champ>
      <Champ libelle="Pièce">
        <select value={justificatif} onChange={(e) => setJustificatif(e.target.value as Justificatif)}>
          <option value="ticket">Ticket</option><option value="facture">Facture</option><option value="">Aucune</option>
        </select>
      </Champ>
      <Champ libelle="Numéro" aide="Vide : le suivant"><Texte valeur={numero} onChange={setNumero} /></Champ>
      <label className="case paye"><input type="checkbox" checked={payee} onChange={(e) => setPayee(e.target.checked)} />Payée</label>
      {payee && <Champ libelle="Payée le"><input type="date" value={payeLe ?? date} onChange={(e) => setPayeLe(e.target.value === date ? null : e.target.value)} /></Champ>}
      <div className="valider">
        <Bouton type="submit" principal disabled={manque || enCours}>{depense?.id ? 'Enregistrer' : 'Ajouter'}</Bouton>
      </div>
    </form>
  )
}

export function Depenses() {
  const { donnees: depenses } = useDonnees(lecture.depenses, [])
  const [annee, setAnnee] = useState(String(new Date().getFullYear()))
  const [categorie, setCategorie] = useState('')
  const [recherche, setRecherche] = useState('')
  const [ouverte, setOuverte] = useState<Partial<Depense> | null>(null)
  const [aSupprimer, setASupprimer] = useState<Depense | null>(null)
  if (!depenses) return null
  const annees = [...new Set([String(new Date().getFullYear()), ...depenses.map((d) => d.date.slice(0, 4))])].sort().reverse()
  const fournisseurs = [...new Set(depenses.map((d) => d.fournisseur).filter(Boolean))].sort()
  const visibles = depenses.filter((d) => (!annee || d.date.startsWith(annee)) && (!categorie || d.categorie === categorie)
    && `${d.numero} ${d.fournisseur} ${d.description} ${NOMS_CATEGORIES[d.categorie]}`.toLowerCase().includes(recherche.toLowerCase()))
  const total = visibles.reduce((s, d) => s + d.montant, 0)
  return (
    <>
      <Entete titre="Dépenses" />
      <section className="carte"><Saisie fournisseurs={fournisseurs} /></section>
      <div className="filtres">
        <select aria-label="Année" value={annee} onChange={(e) => setAnnee(e.target.value)}><option value="">Toutes les années</option>{annees.map((a) => <option key={a}>{a}</option>)}</select>
        <select aria-label="Catégorie affichée" value={categorie} onChange={(e) => setCategorie(e.target.value)}><option value="">Toutes les catégories</option>{CHOIX.map((c) => <option key={c.valeur} value={c.valeur}>{c.nom}</option>)}</select>
        <input type="search" placeholder="Fournisseur, description…" aria-label="Chercher une dépense" value={recherche} onChange={(e) => setRecherche(e.target.value)} />
        <p className="total">Total <strong>{formaterCHF(total)}</strong></p>
      </div>
      <section className="carte">
        {!visibles.length ? <p className="vide">{depenses.length ? 'Aucune dépense ne correspond.' : 'Aucune dépense pour l’instant.'}</p> : (
          <table className="liste">
            <thead><tr><th>Date</th><th>N°</th><th>Catégorie</th><th>Fournisseur</th><th>Description</th><th>Paiement</th><th className="nombre">Montant</th><th /></tr></thead>
            <tbody>{visibles.map((d) => (
              <tr key={d.id}>
                <td>{formaterDate(d.date)}</td><td>{d.numero}</td><td>{NOMS_CATEGORIES[d.categorie]}</td><td>{d.fournisseur}</td><td className="coupe">{d.description}</td>
                <td>{d.payeLe === null ? <span className="badge orange">À payer</span> : d.payeLe === d.date ? 'Payée' : formaterDate(d.payeLe)}</td>
                <td className="nombre">{formaterMontant(d.montant)}</td>
                <td className="outils">
                  <Bouton discret aria-label="Modifier" title="Modifier" icone={<Pencil size={15} />} onClick={() => setOuverte(d)} />
                  <Bouton discret aria-label="Reprendre pour aujourd’hui" title="Reprendre pour aujourd’hui" icone={<Copy size={15} />}
                    onClick={() => setOuverte({ montant: d.montant, categorie: d.categorie, fournisseur: d.fournisseur, description: d.description, justificatif: d.justificatif })} />
                  <Bouton discret aria-label="Supprimer" title="Supprimer" icone={<Trash2 size={15} />} onClick={() => setASupprimer(d)} />
                </td>
              </tr>))}
            </tbody>
          </table>
        )}
      </section>
      {ouverte && <Modale titre={ouverte.id ? 'Modifier la dépense' : 'Reprendre une dépense'} large onFermer={() => setOuverte(null)}>
        <Saisie depense={ouverte} fournisseurs={fournisseurs} onFini={() => setOuverte(null)} />
      </Modale>}
      {aSupprimer && <Confirmer titre="Supprimer la dépense ?" bouton="Supprimer" danger onNon={() => setASupprimer(null)}
        texte={`${formaterDate(aSupprimer.date)}, ${aSupprimer.fournisseur || NOMS_CATEGORIES[aSupprimer.categorie]}, ${formaterCHF(aSupprimer.montant)}`}
        onOui={async () => { await ecriture.supprimerDepense(aSupprimer.id); setASupprimer(null) }} />}
    </>
  )
}
