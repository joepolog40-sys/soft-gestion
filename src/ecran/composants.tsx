import { X } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { formaterMontant, formaterQuantite, lireMontant, lireQuantite } from '../commun/argent'
import { formaterDate } from '../commun/dates'
import type { DossierPropose, DevisResume, PieceResume, TypeProjet } from '../commun/types'
import { messageErreur } from './api'
import { useNavigation } from './navigation'

export function Bouton({ principal, danger, discret, icone, children, className = '', ...reste }: ButtonHTMLAttributes<HTMLButtonElement> & {
  principal?: boolean; danger?: boolean; discret?: boolean; icone?: ReactNode
}) {
  const sorte = principal ? 'principal' : danger ? 'danger' : discret ? 'discret' : ''
  return <button type="button" className={`bouton ${sorte} ${className}`} {...reste}>{icone}{children}</button>
}

/** Lance une action, montre son erreur éventuelle et empêche le double clic. */
export function useAction() {
  const { annoncer } = useNavigation()
  const [enCours, setEnCours] = useState(false)
  const occupe = useRef(false)
  const lancer = async (action: () => Promise<unknown>) => {
    if (occupe.current) return
    occupe.current = true
    setEnCours(true)
    try { await action() } catch (e) { annoncer(messageErreur(e), true) } finally {
      occupe.current = false
      setEnCours(false)
    }
  }
  return { enCours, lancer }
}

export function Champ({ libelle, aide, erreur, large, children }: { libelle: string; aide?: ReactNode; erreur?: string | null | undefined; large?: boolean; children: ReactNode }) {
  return (
    <div className={`champ ${large ? 'large' : ''}`}>
      <label><span className="libelle">{libelle}</span>{children}</label>
      {erreur ? <span className="erreur">{erreur}</span> : aide ? <span className="aide">{aide}</span> : null}
    </div>
  )
}

export function Texte({ valeur, onChange, ...reste }: { valeur: string; onChange: (v: string) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  return <input type="text" value={valeur} onChange={(e) => onChange(e.target.value)} {...reste} />
}

interface NombreProps<N> {
  valeur: N
  onChange: (v: N) => void
  /** Appelé avec `true` tant que le texte tapé est illisible. */
  onInvalide?: (invalide: boolean) => void
  vide?: N
  className?: string
  placeholder?: string
  'aria-label'?: string
  disabled?: boolean
}

function champNombre(lire: (t: string) => number | null, formater: (n: number) => string) {
  return function ChampNombre<N extends number | null>({ valeur, onChange, onInvalide, vide, className = '', ...reste }: NombreProps<N>) {
    const [texte, setTexte] = useState(valeur === null ? '' : formater(valeur))
    const [invalide, setInvalide] = useState(false)
    const derniere = useRef<number | null>(valeur)
    // La valeur change de l'extérieur : le texte suit. Pendant la frappe, il reste tel quel.
    useEffect(() => {
      if (derniere.current === valeur) return
      derniere.current = valeur
      setTexte(valeur === null ? '' : formater(valeur))
      setInvalide(false)
    }, [valeur])
    const changer = (t: string) => {
      setTexte(t)
      const n = t.trim() === '' && vide !== undefined ? vide : lire(t)
      const mauvais = n === null && !(t.trim() === '' && vide === null)
      if (mauvais !== invalide) { setInvalide(mauvais); onInvalide?.(mauvais) }
      if (!mauvais) { derniere.current = n; onChange(n as N) }
    }
    return (
      <input type="text" inputMode="decimal" className={`nombre ${invalide ? 'invalide' : ''} ${className}`} value={texte} aria-invalid={invalide}
        onChange={(e) => changer(e.target.value)} onFocus={(e) => e.target.select()}
        onBlur={() => { if (!invalide && derniere.current !== null) setTexte(formater(derniere.current)) }} {...reste} />
    )
  }
}

export const ChampMontant = champNombre(lireMontant, formaterMontant)
export const ChampQuantite = champNombre(lireQuantite, formaterQuantite)
export const ChampEntier = champNombre((t) => (/^\d{1,6}$/.test(t.trim()) ? Number(t) : null), String)

export interface Option<V> { valeur: V; nom: string; detail?: string }

const sansAccent = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/** Liste avec recherche : on tape quelques lettres, puis Entrée. */
export function Choix<V extends string | number | null>({ options, valeur, onChange, placeholder, id, 'aria-label': etiquette, autoFocus }: {
  options: Option<V>[]; valeur: V | undefined; onChange: (v: V) => void; placeholder?: string; id?: string; 'aria-label'?: string; autoFocus?: boolean
}) {
  const [ouvert, setOuvert] = useState(false)
  const [texte, setTexte] = useState('')
  const [index, setIndex] = useState(0)
  const liste = useRef<HTMLUListElement>(null)
  const idListe = useId()
  const choisie = options.find((o) => o.valeur === valeur)
  const visibles = useMemo(() => {
    const mots = sansAccent(texte).split(/\s+/).filter(Boolean)
    return options.filter((o) => mots.every((m) => sansAccent(`${o.nom} ${o.detail ?? ''}`).includes(m)))
  }, [options, texte])
  useEffect(() => { liste.current?.children[index]?.scrollIntoView({ block: 'nearest' }) }, [index, ouvert])
  const ouvrir = () => { setOuvert(true); setTexte(''); setIndex(Math.max(0, options.findIndex((o) => o.valeur === valeur))) }
  const choisir = (o: Option<V> | undefined) => { if (o) onChange(o.valeur); setOuvert(false) }
  return (
    <div className="choix">
      <input id={id} type="text" role="combobox" aria-label={etiquette} aria-expanded={ouvert} aria-controls={idListe} autoFocus={autoFocus} autoComplete="off"
        value={ouvert ? texte : (choisie?.nom ?? '')} placeholder={ouvert && choisie ? choisie.nom : placeholder}
        onFocus={ouvrir} onClick={() => !ouvert && ouvrir()} onBlur={() => setOuvert(false)}
        onChange={(e) => { setOuvert(true); setTexte(e.target.value); setIndex(0) }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            if (!ouvert) ouvrir()
            else setIndex((i) => Math.min(Math.max(i + (e.key === 'ArrowDown' ? 1 : -1), 0), visibles.length - 1))
          } else if (e.key === 'Enter' && ouvert) { e.preventDefault(); choisir(visibles[index]) }
          else if (e.key === 'Escape' && ouvert) { e.stopPropagation(); setOuvert(false) }
          else if (e.key === 'Tab' && ouvert && texte) choisir(visibles[index])
        }} />
      {ouvert && (
        <ul id={idListe} role="listbox" ref={liste}>
          {visibles.map((o, i) => (
            <li key={String(o.valeur)} role="option" aria-selected={i === index} className={i === index ? 'actif' : ''}
              onMouseDown={(e) => { e.preventDefault(); choisir(o) }} onMouseMove={() => setIndex(i)}>
              <span>{o.nom}</span>{o.detail && <small>{o.detail}</small>}
            </li>
          ))}
          {!visibles.length && <li className="rien">Aucun résultat</li>}
        </ul>
      )}
    </div>
  )
}

export function Modale({ titre, onFermer, children, actions, large }: { titre: string; onFermer: () => void; children: ReactNode; actions?: ReactNode; large?: boolean }) {
  const dialogue = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialogue.current?.showModal() }, [])
  return (
    <dialog ref={dialogue} className={large ? 'large' : ''} aria-label={titre} onCancel={(e) => { e.preventDefault(); onFermer() }}>
      <header><h2>{titre}</h2><Bouton discret aria-label="Fermer" icone={<X size={18} />} onClick={onFermer} /></header>
      <div className="corps">{children}</div>
      {actions && <footer>{actions}</footer>}
    </dialog>
  )
}

export function Confirmer({ titre, texte, bouton, danger, onOui, onNon }: { titre: string; texte: ReactNode; bouton: string; danger?: boolean; onOui: () => Promise<unknown>; onNon: () => void }) {
  const { enCours, lancer } = useAction()
  return (
    <Modale titre={titre} onFermer={onNon} actions={<>
      <Bouton onClick={onNon}>Annuler</Bouton>
      <Bouton principal={!danger} danger={danger ?? false} disabled={enCours} onClick={() => void lancer(onOui)}>{bouton}</Bouton>
    </>}>{texte}</Modale>
  )
}

export function Entete({ titre, sous, retour, children }: { titre: ReactNode; sous?: ReactNode; retour?: string; children?: ReactNode }) {
  const nav = useNavigation()
  return (
    <header className="entete">
      <div>
        {retour && <button type="button" className="lien retour" onClick={nav.retour}>‹ {retour}</button>}
        <h1>{titre}</h1>
        {sous && <p className="sous">{sous}</p>}
      </div>
      <div className="actions">{children}</div>
    </header>
  )
}

export function Etat({ piece, aujourdhui }: { piece: PieceResume; aujourdhui: string }) {
  const [nom, couleur] = etatPiece(piece, aujourdhui)
  return <span className={`badge ${couleur}`}>{nom}</span>
}

export function etatPiece(p: PieceResume, aujourdhui: string): [nom: string, couleur: string] {
  if (p.statut === 'brouillon') return ['Brouillon', 'gris']
  if (p.statut === 'remplacee') return [p.type === 'AV' ? 'Annulé' : 'Remplacée', 'gris']
  if (p.type === 'AV') return ['Avoir', 'bleu']
  if (p.soldeCents <= 0) return [p.totalCents > 0 && p.avoirCents >= p.totalCents ? 'Créditée' : 'Payée', 'vert']
  if (p.echeance && p.echeance < aujourdhui) return ['En retard', 'rouge']
  return p.payeCents > 0 ? ['Payée en partie', 'orange'] : ['À encaisser', 'orange']
}

export function TableauPieces({ pieces, aujourdhui, sansProjet, vide }: { pieces: PieceResume[]; aujourdhui: string; sansProjet?: boolean; vide: string }) {
  const nav = useNavigation()
  if (!pieces.length) return <p className="vide">{vide}</p>
  return (
    <table className="liste cliquable">
      <thead><tr><th>Facture</th><th>État</th>{!sansProjet && <th>Client</th>}{!sansProjet && <th>Projet ou objet</th>}<th>Date</th><th>Échéance</th><th className="nombre">Total</th><th className="nombre">Reste</th></tr></thead>
      <tbody>
        {pieces.map((p) => (
          <tr key={p.id} tabIndex={0} onClick={() => nav.aller({ ecran: 'piece', id: p.id })} onKeyDown={(e) => e.key === 'Enter' && nav.aller({ ecran: 'piece', id: p.id })}>
            <td className="fort">{p.nom}</td>
            <td><Etat piece={p} aujourdhui={aujourdhui} /></td>
            {!sansProjet && <td>{p.clientNom}</td>}
            {!sansProjet && <td className="coupe">{p.projetNom ?? p.objet}</td>}
            <td>{formaterDate(p.date)}</td>
            <td>{p.type === 'AV' ? '' : formaterDate(p.echeance)}</td>
            <td className="nombre">{formaterMontant(p.type === 'AV' ? -p.totalCents : p.totalCents)}</td>
            <td className="nombre">{p.soldeCents > 0 ? formaterMontant(p.soldeCents) : ''}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** « Nouveau dossier » ou « Dossier déjà là », avec son chemin. */
export function ApercuDossier({ dossier }: { dossier: DossierPropose | null | undefined }) {
  if (!dossier) return null
  return <span className="aide chemin">{dossier.existe ? 'Dossier déjà là, repris tel quel : ' : 'Nouveau dossier : '}{dossier.chemin}</span>
}

export const TYPES_PROJET: Record<TypeProjet, string> = { technique: 'Technique et dessin', menuiserie: 'Menuiserie', cecb: 'Certificat énergétique', autre: 'Autre' }

export function EtatDevis({ devis: d, aujourdhui }: { devis: DevisResume; aujourdhui: string }) {
  const echu = d.statut === 'emis' && d.valableJusqu !== null && d.valableJusqu < aujourdhui
  const [nom, couleur] = echu ? ['Échu sans réponse', 'rouge'] : ({
    brouillon: ['Brouillon', 'gris'], emis: ['En attente', 'orange'], accepte: ['Accepté', 'vert'], refuse: ['Refusé', 'gris'], remplace: ['Remplacé', 'gris'],
  } as const)[d.statut]
  return <span className={`badge ${couleur}`}>{nom}</span>
}

export function TableauDevis({ devis, aujourdhui, sansProjet, vide }: { devis: DevisResume[]; aujourdhui: string; sansProjet?: boolean; vide: string }) {
  const nav = useNavigation()
  if (!devis.length) return <p className="vide">{vide}</p>
  return (
    <table className="liste cliquable">
      <thead><tr><th>Devis</th><th>État</th>{!sansProjet && <th>Client</th>}<th>Objet</th><th>Date</th><th>Valable jusqu'au</th><th className="nombre">Total</th></tr></thead>
      <tbody>
        {devis.map((d) => (
          <tr key={d.id} tabIndex={0} onClick={() => nav.aller({ ecran: 'devis', id: d.id })} onKeyDown={(e) => e.key === 'Enter' && nav.aller({ ecran: 'devis', id: d.id })}>
            <td className="fort">{d.nom}</td>
            <td><EtatDevis devis={d} aujourdhui={aujourdhui} /></td>
            {!sansProjet && <td>{d.clientNom}</td>}
            <td className="coupe">{d.descriptif}</td>
            <td>{formaterDate(d.date)}</td>
            <td>{d.statut === 'emis' ? formaterDate(d.valableJusqu) : ''}</td>
            <td className="nombre">{d.aPartirDe && 'dès '}{formaterMontant(d.totalCents)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
