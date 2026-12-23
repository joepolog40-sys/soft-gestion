import { Pencil, Trash2 } from 'lucide-react'
import { Fragment, useState } from 'react'
import { formaterQuantite } from '../../commun/argent'
import { formaterDate } from '../../commun/dates'
import type { HeureDetail, ProjetResume } from '../../commun/types'
import { ecriture } from '../api'
import { Bouton, Confirmer } from '../composants'
import { SaisieHeure, titreJour } from './SaisieHeure'

export type Regroupement = 'jour' | 'projet' | 'client' | 'etape'

export const totalHeures = (l: HeureDetail[]) => ({
  c: l.reduce((s, h) => s + h.heuresC, 0),
  nc: l.reduce((s, h) => s + h.heuresNc, 0),
  dep: l.reduce((s, h) => s + h.deplacement, 0),
})

const q = (n: number) => (n ? formaterQuantite(n) : '')

export function TableauHeures({ heures, projets, par, projetFixe, vide }: {
  heures: HeureDetail[]; projets: ProjetResume[]; par: Regroupement; projetFixe?: number; vide: string
}) {
  const [modifiee, setModifiee] = useState<number | null>(null)
  const [aSupprimer, setASupprimer] = useState<HeureDetail | null>(null)
  if (!heures.length) return <p className="vide">{vide}</p>

  const groupes = new Map<string, HeureDetail[]>()
  for (const h of heures) {
    const cle = par === 'jour' ? h.date : par === 'projet' ? (h.projetNom ?? 'Interne, sans client') : par === 'client' ? (h.clientNom ?? 'Interne, sans client') : (h.etapeNom ?? 'Sans étape')
    groupes.set(cle, [...(groupes.get(cle) ?? []), h])
  }
  const cles = [...groupes.keys()]
  if (par !== 'etape') cles.sort((a, b) => a.localeCompare(b, 'fr'))
  const avecProjet = par !== 'projet' && projetFixe === undefined
  const colonnes = 7 + (par !== 'jour' ? 1 : 0) + (avecProjet ? 1 : 0)
  return (
    <>
      <table className="liste heures">
        <thead><tr>
          {par !== 'jour' && <th>Date</th>}{avecProjet && <th>Projet</th>}<th>{par === 'etape' ? 'Commentaire' : 'Étape et commentaire'}</th>
          <th className="nombre">Comptées</th><th className="nombre">Non comptées</th><th>Trajet</th><th className="nombre">Déplac.</th><th>Facturé sur</th><th aria-label="Actions" />
        </tr></thead>
        {cles.map((cle) => {
          const lignes = groupes.get(cle)!
          const t = totalHeures(lignes)
          return (
            <tbody key={cle}>
              <tr className="groupe">
                <th colSpan={1 + (par !== 'jour' ? 1 : 0) + (avecProjet ? 1 : 0)} scope="rowgroup">{par === 'jour' ? titreJour(cle) : cle}</th>
                <td className="nombre">{formaterQuantite(t.c)}</td><td className="nombre">{q(t.nc)}</td><td /><td className="nombre">{q(t.dep)}</td><td colSpan={2} />
              </tr>
              {lignes.map((h) => (
                <Fragment key={h.id}>
                  {modifiee === h.id ? (
                    <tr className="edition"><td colSpan={colonnes}>
                      <SaisieHeure heure={h} projets={projets} {...(projetFixe === undefined ? {} : { projetFixe })} onFini={() => setModifiee(null)} />
                    </td></tr>
                  ) : (
                    <tr onDoubleClick={() => setModifiee(h.id)}>
                      {par !== 'jour' && <td>{formaterDate(h.date)}</td>}
                      {avecProjet && <td className="fort coupe">{h.projetNom ?? 'Interne'}{h.clientNom && <small>{h.clientNom}</small>}</td>}
                      <td>{h.etapeNom && par !== 'etape' && <span className="etape">{h.etapeNom}</span>}{h.description}{h.plages && <small>{h.plages}</small>}</td>
                      <td className="nombre">{q(h.heuresC)}</td><td className="nombre attenue">{q(h.heuresNc)}</td><td className="attenue">{h.trajet}</td><td className="nombre">{q(h.deplacement)}</td>
                      <td className="attenue">{h.surPieces}</td>
                      <td className="outils">
                        <Bouton discret aria-label="Modifier" title="Modifier" icone={<Pencil size={15} />} onClick={() => setModifiee(h.id)} />
                        <Bouton discret aria-label="Supprimer" title={h.verrouillee ? `Déjà facturées sur ${h.surPieces}. Remettez d'abord la facture finale en brouillon.` : 'Supprimer'} disabled={h.verrouillee} icone={<Trash2 size={15} />} onClick={() => setASupprimer(h)} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          )
        })}
      </table>
      {aSupprimer && <Confirmer titre="Supprimer cette ligne ?" bouton="Supprimer" danger onNon={() => setASupprimer(null)}
        texte={<p>{formaterDate(aSupprimer.date)}, {aSupprimer.projetNom ?? 'interne'} : {formaterQuantite(aSupprimer.heuresC + aSupprimer.heuresNc)} h. {aSupprimer.surPieces && `Ces heures sont sur ${aSupprimer.surPieces}, qui ne changera pas. La facture finale en tiendra compte.`}</p>}
        onOui={async () => { await ecriture.supprimerHeure(aSupprimer.id); setASupprimer(null) }} />}
    </>
  )
}
