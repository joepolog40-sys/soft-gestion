import { Plus } from 'lucide-react'
import { useState } from 'react'
import { formaterMontant } from '../../commun/argent'
import { dateLocale } from '../../commun/dates'
import { nomProjet } from '../../commun/pieces'
import type { Client, ClientSaisi, Enregistre, SorteDossier } from '../../commun/types'
import { ecriture, lecture, useDonnees } from '../api'
import { ApercuDossier, Bouton, Champ, ChampEntier, Confirmer, Entete, Modale, TableauDevis, TableauPieces, Texte, useAction } from '../composants'
import { useNavigation } from '../navigation'
import { enumerer, Impossible } from '../retrait'

export const NOUVEAU_CLIENT: ClientSaisi = {
  nom: '', code: '', rue: '', numeroRue: '', npa: '', localite: '', pays: 'CH', email: '', telephone: '', notes: '', delaiJours: null, archive: false,
}

export function Clients() {
  const nav = useNavigation()
  const { donnees: clients } = useDonnees(lecture.clients, [])
  const [recherche, setRecherche] = useState('')
  const [archives, setArchives] = useState(false)
  const [creation, setCreation] = useState(false)
  if (!clients) return null
  const visibles = clients.filter((c) => c.archive === archives && `${c.nom} ${c.code} ${c.localite}`.toLowerCase().includes(recherche.toLowerCase()))
  return (
    <>
      <Entete titre="Clients"><Bouton principal icone={<Plus size={16} />} onClick={() => setCreation(true)}>Nouveau client</Bouton></Entete>
      <div className="filtres">
        <input type="search" placeholder="Chercher un client" aria-label="Chercher un client" value={recherche} onChange={(e) => setRecherche(e.target.value)} />
        <label className="case"><input type="checkbox" checked={archives} onChange={(e) => setArchives(e.target.checked)} />Archivés</label>
      </div>
      <section className="carte">
        {visibles.length === 0 ? <p className="vide">{clients.length ? 'Aucun client ne correspond.' : 'Aucun client. Commencez par créer le premier.'}</p> : (
          <table className="liste cliquable">
            <thead><tr><th>Nom</th><th>Code</th><th>Localité</th><th className="nombre">Projets en cours</th><th className="nombre">Montant ouvert</th></tr></thead>
            <tbody>{visibles.map((c) => (
              <tr key={c.id} tabIndex={0} onClick={() => nav.aller({ ecran: 'client', id: c.id })} onKeyDown={(e) => e.key === 'Enter' && nav.aller({ ecran: 'client', id: c.id })}>
                <td className="fort">{c.nom}</td><td>{c.code}</td><td>{c.npa} {c.localite}</td><td className="nombre">{c.nbProjets || ''}</td><td className="nombre">{c.ouvertCents ? formaterMontant(c.ouvertCents) : ''}</td>
              </tr>))}
            </tbody>
          </table>
        )}
      </section>
      {creation && <FormulaireClient avecDossier depart={NOUVEAU_CLIENT} onFermer={() => setCreation(false)} onFait={(c) => nav.aller({ ecran: 'client', id: c.id }, c.avertissement ? { texte: c.avertissement, erreur: true } : undefined)} />}
    </>
  )
}

/** `avecDossier` : propose de créer le dossier du client. Depuis un projet, c'est le projet qui le crée. */
export function FormulaireClient({ depart, avecDossier, onFermer, onFait }: { depart: ClientSaisi; avecDossier?: boolean; onFermer: () => void; onFait: (c: Enregistre<Client>) => void }) {
  const nav = useNavigation()
  const { donnees: r } = useDonnees(lecture.reglages, [])
  const [sorte, setSorte] = useState<SorteDossier | ''>('particulier')
  const [c, setC] = useState(depart)
  const [invalide, setInvalide] = useState(false)
  const { enCours, lancer } = useAction()
  const mettre = <K extends keyof ClientSaisi>(cle: K) => (v: ClientSaisi[K]) => setC((x) => ({ ...x, [cle]: v }))
  const creerDossier = avecDossier && r?.dossiers.racine ? sorte || null : null
  const { donnees: dossier } = useDonnees(async () => (creerDossier ? lecture.dossierClient(c.nom, c.code, creerDossier) : null), [c.nom, c.code, creerDossier])
  const enregistrer = () => lancer(async () => {
    const enregistre = await ecriture.enregistrerClient({ ...c, creerDossier })
    if (enregistre.avertissement) nav.annoncer(enregistre.avertissement, true)
    onFait(enregistre)
  })
  return (
    <Modale titre={depart.id ? 'Modifier le client' : 'Nouveau client'} onFermer={onFermer} actions={<>
      <Bouton onClick={onFermer}>Annuler</Bouton>
      <Bouton principal disabled={enCours || invalide || !c.nom.trim()} onClick={() => void enregistrer()}>Enregistrer</Bouton>
    </>}>
      <form className="grille" onSubmit={(e) => { e.preventDefault(); if (!invalide && c.nom.trim()) void enregistrer() }}>
        <Champ libelle="Nom de l'entreprise ou de la personne" large><Texte autoFocus valeur={c.nom} onChange={mettre('nom')} /></Champ>
        <Champ libelle="Rue"><Texte valeur={c.rue} onChange={mettre('rue')} /></Champ>
        <Champ libelle="Numéro"><Texte valeur={c.numeroRue} onChange={mettre('numeroRue')} /></Champ>
        <Champ libelle="NPA"><Texte valeur={c.npa} onChange={mettre('npa')} /></Champ>
        <Champ libelle="Localité"><Texte valeur={c.localite} onChange={mettre('localite')} /></Champ>
        <Champ libelle="Pays"><select value={c.pays} onChange={(e) => mettre('pays')(e.target.value)}>
          {Object.entries({ CH: 'Suisse', LI: 'Liechtenstein', FR: 'France', DE: 'Allemagne', IT: 'Italie', AT: 'Autriche' }).map(([code, nom]) => <option key={code} value={code}>{nom}</option>)}
        </select></Champ>
        <Champ libelle="E-mail pour les factures"><Texte type="email" valeur={c.email} onChange={mettre('email')} /></Champ>
        <Champ libelle="Téléphone"><Texte valeur={c.telephone} onChange={mettre('telephone')} /></Champ>
        <Champ libelle="Code court" aide="Utilisé dans le nom des fichiers PDF"><Texte valeur={c.code} onChange={mettre('code')} /></Champ>
        <Champ libelle="Délai de paiement" aide="Vide : celui des réglages"><ChampEntier valeur={c.delaiJours} vide={null} onChange={mettre('delaiJours')} onInvalide={setInvalide} /></Champ>
        <Champ libelle="Notes" large><textarea rows={3} value={c.notes} onChange={(e) => mettre('notes')(e.target.value)} /></Champ>
        {avecDossier && r?.dossiers.racine && (
          <div className="champ large">
            <label><span className="libelle">Dossier du client</span>
              <select value={sorte} onChange={(e) => setSorte(e.target.value as SorteDossier | '')}>
                <option value="particulier">Créer pour un particulier</option>
                <option value="entreprise">Créer pour une entreprise</option>
                <option value="">Ne pas créer maintenant</option>
              </select></label>
            <ApercuDossier dossier={dossier} />
          </div>
        )}
        <button type="submit" hidden />
      </form>
    </Modale>
  )
}

export function FicheClient({ id }: { id: number }) {
  const nav = useNavigation()
  const { donnees: c, erreur } = useDonnees(() => lecture.client(id), [id])
  const { donnees: projets } = useDonnees(lecture.projets, [])
  const { donnees: pieces } = useDonnees(() => lecture.pieces({ clientId: id }), [id])
  const { donnees: devis } = useDonnees(() => lecture.listeDevis({ clientId: id }), [id])
  const [ouvert, setOuvert] = useState<'modifier' | 'supprimer' | null>(null)
  const { lancer } = useAction()
  if (erreur) return <p className="vide">{erreur}</p>
  if (!c || !projets || !pieces || !devis) return null
  const siens = projets.filter((p) => p.clientId === id)
  const lie = enumerer([[siens.length, 'projet', 'projets'], [devis.length, 'devis', 'devis'], [pieces.length, 'facture', 'factures']])
  return (
    <>
      <Entete retour="Retour" titre={c.nom} sous={[[c.rue, c.numeroRue].filter(Boolean).join(' '), [c.npa, c.localite].filter(Boolean).join(' '), c.telephone, c.email].filter(Boolean).join('  ·  ')}>
        <Bouton discret onClick={() => setOuvert('supprimer')}>Supprimer</Bouton>
        <Bouton onClick={() => void lancer(async () => { await ecriture.enregistrerClient({ ...c, archive: !c.archive }); nav.annoncer(c.archive ? 'Client réactivé.' : 'Client archivé.') })}>{c.archive ? 'Réactiver' : 'Archiver'}</Bouton>
        <Bouton onClick={() => setOuvert('modifier')}>Modifier</Bouton>
      </Entete>
      {c.notes && <p className="notes">{c.notes}</p>}
      <section className="carte"><h2>Projets</h2>
        {siens.length === 0 ? <p className="vide">Aucun projet pour ce client.</p> : (
          <table className="liste cliquable"><tbody>{siens.map((p) => (
            <tr key={p.id} tabIndex={0} onClick={() => nav.aller({ ecran: 'projet', id: p.id })} onKeyDown={(e) => e.key === 'Enter' && nav.aller({ ecran: 'projet', id: p.id })}>
              <td className="fort">{nomProjet(p)}</td><td>{p.archive ? 'Archivé' : ''}</td><td className="nombre">{p.aFacturerCents > 0 ? `${formaterMontant(p.aFacturerCents)} à facturer` : ''}</td>
            </tr>))}</tbody></table>
        )}
      </section>
      <section className="carte"><h2>Devis</h2><TableauDevis devis={devis} aujourdhui={dateLocale(new Date())} vide="Aucun devis pour ce client." />
        <div className="boutons"><Bouton onClick={() => void lancer(async () => { const d = await ecriture.creerDevis({ projetId: null, clientId: id }); nav.aller({ ecran: 'devis', id: d.id }) })}>Nouveau devis</Bouton></div>
      </section>
      <section className="carte"><h2>Factures</h2><TableauPieces pieces={pieces} aujourdhui={dateLocale(new Date())} vide="Aucune facture pour ce client." /></section>
      {ouvert === 'modifier' && <FormulaireClient depart={c} onFermer={() => setOuvert(null)} onFait={() => setOuvert(null)} />}
      {ouvert === 'supprimer' && lie && <Impossible titre="Ce client a encore des données" onFermer={() => setOuvert(null)}
        raison={`${c.nom} a ${lie}. Supprimez-les d'abord. Pour cacher ce client sans rien perdre, cliquez plutôt sur « Archiver ».`} />}
      {ouvert === 'supprimer' && !lie && <Confirmer titre="Supprimer ce client ?" texte={<p>{c.nom} sera supprimé définitivement.</p>} bouton="Supprimer" danger onNon={() => setOuvert(null)}
        onOui={async () => { await ecriture.supprimerClient(id); nav.quitterSupprime('Client supprimé.') }} />}
    </>
  )
}
