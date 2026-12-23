import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { formaterQuantite } from '../../commun/argent'
import { ajouterJours, dateLocale, estDate, formaterDate, joursEntre } from '../../commun/dates'
import { estPlage, lireDuree } from '../../commun/duree'
import { nomProjet } from '../../commun/pieces'
import type { HeureDetail, HeureSaisie, ProjetResume } from '../../commun/types'
import { ecriture, lecture, useDonnees } from '../api'
import { Bouton, Champ, ChampQuantite, Choix, Texte, useAction } from '../composants'

function avertissementDate(date: string): string | null {
  const jour = dateLocale(new Date())
  if (!estDate(date)) return 'Date incomplète'
  if (date > jour) return 'Cette date est dans le futur'
  if (joursEntre(date, jour) > 60) return `Il y a ${joursEntre(date, jour)} jours : est-ce voulu ?`
  return null
}

/** Formulaire unique des heures : pour ajouter, et pour modifier une ligne existante. */
export function SaisieHeure({ heure, projetFixe, projets, dateDepart, onFini }: {
  heure?: HeureDetail; projetFixe?: number; projets: ProjetResume[]; dateDepart?: string; onFini?: () => void
}) {
  const [date, setDate] = useState(heure?.date ?? dateDepart ?? dateLocale(new Date()))
  const [projetId, setProjetId] = useState<number | null | undefined>(heure ? heure.projetId : projetFixe)
  const [etapeId, setEtapeId] = useState<number | null>(heure?.etapeId ?? null)
  const [compte, setCompte] = useState(heure?.heuresC ? heure.plages || formaterQuantite(heure.heuresC) : '')
  const [nonCompte, setNonCompte] = useState(heure?.heuresNc ? formaterQuantite(heure.heuresNc) : '')
  const [description, setDescription] = useState(heure?.description ?? '')
  const [trajet, setTrajet] = useState(heure?.trajet ?? '')
  const [deplacement, setDeplacement] = useState(heure?.deplacement ?? 0)
  const [invalide, setInvalide] = useState(false)
  const champHeures = useRef<HTMLInputElement>(null)
  const { enCours, lancer } = useAction()
  const { donnees: projet } = useDonnees(async () => (projetId ? lecture.projet(projetId) : null), [projetId ?? null])

  const options = useMemo(() => [
    ...projets.filter((p) => !p.archive || p.id === heure?.projetId).map((p) => ({ valeur: p.id as number | null, nom: nomProjet(p), detail: p.clientNom })),
    { valeur: null, nom: 'Interne, sans client', detail: 'comptabilité, rendez-vous…' },
  ], [projets, heure])

  // Un nouveau projet choisi reprend l'étape de sa dernière saisie.
  const dernierProjet = useRef(heure?.projetId)
  useEffect(() => {
    if (!projet || dernierProjet.current === projet.id) return
    dernierProjet.current = projet.id
    void lecture.heures({ projetId: projet.id }).then((l) => setEtapeId(l.at(-1)?.etapeId ?? projet.etapes[0]?.id ?? null))
  }, [projet])

  const heuresC = lireDuree(compte)
  const heuresNc = lireDuree(nonCompte)
  const manque = projetId === undefined || heuresC === null || heuresNc === null || invalide || !estDate(date)
    || (!heuresC && !heuresNc && !deplacement && !trajet.trim())

  const valider = (e: FormEvent) => {
    e.preventDefault()
    if (manque) return
    void lancer(async () => {
      const saisie: HeureSaisie = {
        ...(heure ? { id: heure.id } : {}), date, projetId: projetId ?? null, etapeId: projetId ? etapeId : null, description,
        plages: estPlage(compte) ? compte.trim() : '', heuresC: heuresC ?? 0, heuresNc: heuresNc ?? 0, trajet, deplacement,
      }
      await ecriture.enregistrerHeure(saisie)
      if (heure) return onFini?.()
      setCompte(''); setNonCompte(''); setDescription(''); setTrajet(''); setDeplacement(0)
      champHeures.current?.focus()
    })
  }

  return (
    <form className="saisie" onSubmit={valider} onKeyDown={(e) => e.key === 'Escape' && onFini?.()} aria-label={heure ? 'Modifier les heures' : 'Ajouter des heures'}>
      <Champ libelle="Date" erreur={avertissementDate(date)}>
        <div className="date">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          {!heure && <button type="button" className="lien" tabIndex={-1} onClick={() => setDate(ajouterJours(estDate(date) ? date : dateLocale(new Date()), 1))}>+1 jour</button>}
        </div>
      </Champ>
      {projetFixe === undefined && <Champ libelle="Projet"><Choix options={options} valeur={projetId} onChange={setProjetId} placeholder="Choisir un projet" /></Champ>}
      {projetId !== null && (
        <Champ libelle="Étape">
          <select value={etapeId ?? ''} disabled={!projet} onChange={(e) => setEtapeId(e.target.value ? Number(e.target.value) : null)}>
            {projet?.etapes.map((x, i) => <option key={x.id} value={x.id}>{i + 1}. {x.nom}</option>)}
            <option value="">Sans étape</option>
          </select>
        </Champ>
      )}
      <Champ libelle="Heures comptées" erreur={heuresC === null ? 'Par exemple 3,5 ou 6-7/930-12' : null} aide={heuresC && estPlage(compte) ? `= ${formaterQuantite(heuresC)} h` : 'ou 6-7/930-12'}>
        <input ref={champHeures} type="text" value={compte} onChange={(e) => setCompte(e.target.value)} className={heuresC === null ? 'invalide' : ''} />
      </Champ>
      <Champ libelle="Non comptées" erreur={heuresNc === null ? 'Illisible' : null} aide={heuresNc && estPlage(nonCompte) ? `= ${formaterQuantite(heuresNc)} h` : 'Notées seulement'}>
        <input type="text" value={nonCompte} onChange={(e) => setNonCompte(e.target.value)} className={heuresNc === null ? 'invalide' : ''} />
      </Champ>
      <Champ libelle="Commentaire"><Texte valeur={description} onChange={setDescription} spellCheck /></Champ>
      {projetId !== null && <>
        <Champ libelle="Trajet" aide="Pour information"><Texte valeur={trajet} onChange={setTrajet} placeholder="Départ - Arrivée" /></Champ>
        <Champ libelle="Déplacements" aide="Forfaits à facturer"><ChampQuantite valeur={deplacement} vide={0} onChange={setDeplacement} onInvalide={setInvalide} /></Champ>
      </>}
      <div className="valider">
        <Bouton type="submit" principal disabled={manque || enCours}>{heure ? 'Enregistrer' : 'Ajouter'}</Bouton>
        {heure && <Bouton onClick={onFini}>Annuler</Bouton>}
      </div>
      {heure?.verrouillee && <p className="note">Déjà facturé sur {heure.surPieces} : le nombre d'heures ne change plus, le reste oui.</p>}
      {heure && !heure.verrouillee && heure.surPieces && <p className="note">Déjà compté sur {heure.surPieces}, qui ne changera pas. La différence ira sur la facture finale.</p>}
    </form>
  )
}

export const titreJour = (date: string) =>
  `${new Date(`${date}T12:00:00`).toLocaleDateString('fr-CH', { weekday: 'long' }).replace(/^./, (c) => c.toUpperCase())} ${formaterDate(date)}`
