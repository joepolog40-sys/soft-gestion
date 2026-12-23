import { Clock, Plus } from 'lucide-react'
import { formaterCHF, formaterQuantite } from '../../commun/argent'
import { dateLocale } from '../../commun/dates'
import { erreurIban } from '../../commun/iban'
import { nomProjet } from '../../commun/pieces'
import { bureau, lecture, useDonnees } from '../api'
import { Bouton, Entete, TableauDevis, TableauPieces } from '../composants'
import { useNavigation } from '../navigation'

export function Accueil() {
  const nav = useNavigation()
  const { donnees: a } = useDonnees(lecture.accueil, [])
  const { donnees: r } = useDonnees(lecture.reglages, [])
  const { donnees: clients } = useDonnees(lecture.clients, [])
  const { donnees: essai } = useDonnees(bureau.essai, [])
  if (!a || !r || !clients || essai === undefined) return null
  const jour = dateLocale(new Date())
  const enRetard = a.ouvertes.filter((p) => p.echeance && p.echeance < jour)
  const somme = (l: { soldeCents: number }[]) => l.reduce((s, p) => s + p.soldeCents, 0)

  const manque = [
    { fait: Boolean(r.entreprise.nom && r.entreprise.npa), texte: "Nom et adresse de l'entreprise" },
    { fait: !erreurIban(r.banque.iban) && Boolean(r.banque.nom), texte: 'Compte bancaire, pour le bulletin QR' },
    { fait: r.facturation.tarifHoraire > 0, texte: 'Tarif horaire et tarif de déplacement' },
    ...(essai ? [] : [{ fait: Boolean(r.dossiers.sauvegarde), texte: 'Dossier de sauvegarde, par exemple dans kDrive' }]),
  ]
  return (
    <>
      <Entete titre="Accueil">
        <Bouton icone={<Clock size={16} />} principal onClick={() => nav.aller({ ecran: 'heures' })}>Noter des heures</Bouton>
      </Entete>
      {manque.some((m) => !m.fait) && (
        <section className="carte depart">
          <h2>Pour commencer</h2>
          <ul>{manque.map((m) => <li key={m.texte} className={m.fait ? 'fait' : ''}>{m.texte}</li>)}</ul>
          <Bouton onClick={() => nav.aller({ ecran: 'reglages' })}>Compléter les réglages</Bouton>
        </section>
      )}
      <div className="chiffres">
        <div><span>À encaisser</span><strong>{formaterCHF(somme(a.ouvertes))}</strong><small>{enRetard.length ? <b className="rouge">{formaterCHF(somme(enRetard))} en retard</b> : `${a.ouvertes.length} facture${a.ouvertes.length > 1 ? 's' : ''}`}</small></div>
        <div><span>Heures cette semaine</span><strong>{formaterQuantite(a.heuresSemaine.heuresC)} h</strong><small>{a.heuresSemaine.heuresNc > 0 ? `et ${formaterQuantite(a.heuresSemaine.heuresNc)} h non comptées` : 'heures comptées'}</small></div>
        <div><span>Facturé en {jour.slice(0, 4)}</span><strong>{formaterCHF(a.factureAnnee)}</strong><small>avoirs déduits</small></div>
        <div><span>Encaissé en {jour.slice(0, 4)}</span><strong>{formaterCHF(a.encaisseAnnee)}</strong><small>paiements reçus</small></div>
      </div>
      {a.brouillons.length > 0 && <section className="carte"><h2>Brouillons à terminer</h2><TableauPieces pieces={a.brouillons} aujourdhui={jour} vide="" /></section>}
      {a.devis.length > 0 && <section className="carte"><h2>Devis à suivre</h2><TableauDevis devis={a.devis} aujourdhui={jour} vide="" /></section>}
      <section className="carte"><h2>À encaisser</h2><TableauPieces pieces={a.ouvertes} aujourdhui={jour} vide="Aucune facture ouverte." /></section>
      <section className="carte">
        <h2>Travaux à facturer</h2>
        {a.aFacturer.length === 0 ? <p className="vide">{clients.length ? 'Tout est facturé.' : 'Créez un client et un projet pour commencer.'}</p> : (
          <table className="liste cliquable">
            <thead><tr><th>Projet</th><th>Client</th><th className="nombre">Heures comptées</th><th className="nombre">Reste à facturer</th></tr></thead>
            <tbody>{a.aFacturer.map((p) => (
              <tr key={p.id} tabIndex={0} onClick={() => nav.aller({ ecran: 'projet', id: p.id })} onKeyDown={(e) => e.key === 'Enter' && nav.aller({ ecran: 'projet', id: p.id })}>
                <td className="fort coupe">{nomProjet(p)}</td><td>{p.clientNom}</td><td className="nombre">{formaterQuantite(p.heuresC)}</td><td className="nombre">{formaterCHF(p.aFacturerCents)}</td>
              </tr>))}
            </tbody>
          </table>
        )}
        {clients.length === 0 && <Bouton icone={<Plus size={16} />} onClick={() => nav.aller({ ecran: 'clients' })}>Créer un client</Bouton>}
      </section>
    </>
  )
}
