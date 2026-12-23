import { ArrowDown, ArrowUp, FolderOpen, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { formaterCHF, formaterMontant, formaterQuantite, partPourcent, totalLigne } from '../../commun/argent'
import { dateLocale, formaterDate } from '../../commun/dates'
import { nomProjet } from '../../commun/pieces'
import type { Enregistre, NouvellePiece, ProjetDetail, ProjetSaisi, TypeProjet } from '../../commun/types'
import { bureau, ecriture, lecture, useDonnees } from '../api'
import { ApercuDossier, Bouton, Champ, ChampMontant, ChampQuantite, Choix, Confirmer, Entete, Modale, TableauDevis, TableauPieces, Texte, TYPES_PROJET, useAction } from '../composants'
import { useNavigation } from '../navigation'
import { enumerer, Impossible } from '../retrait'
import { FormulaireClient } from './Clients'
import { SaisieHeure } from './SaisieHeure'
import { TableauHeures } from './TableauHeures'

export function Projets() {
  const nav = useNavigation()
  const { donnees: projets } = useDonnees(lecture.projets, [])
  const [recherche, setRecherche] = useState('')
  const [archives, setArchives] = useState(false)
  const [creation, setCreation] = useState(false)
  if (!projets) return null
  const visibles = projets.filter((p) => p.archive === archives && `${nomProjet(p)} ${p.clientNom} ${p.reference}`.toLowerCase().includes(recherche.toLowerCase()))
  return (
    <>
      <Entete titre="Projets"><Bouton principal icone={<Plus size={16} />} onClick={() => setCreation(true)}>Nouveau projet</Bouton></Entete>
      <div className="filtres">
        <input type="search" placeholder="Numéro, client, lieu…" aria-label="Chercher un projet" value={recherche} onChange={(e) => setRecherche(e.target.value)} />
        <label className="case"><input type="checkbox" checked={archives} onChange={(e) => setArchives(e.target.checked)} />Archivés</label>
      </div>
      <section className="carte">
        {visibles.length === 0 ? <p className="vide">{projets.length ? 'Aucun projet ne correspond.' : 'Aucun projet. Créez le premier pour noter des heures.'}</p> : (
          <table className="liste cliquable">
            <thead><tr><th>Projet</th><th>Client facturé</th><th>Dernières heures</th><th className="nombre">Heures comptées</th><th className="nombre">Reste à facturer</th></tr></thead>
            <tbody>{visibles.map((p) => (
              <tr key={p.id} tabIndex={0} onClick={() => nav.aller({ ecran: 'projet', id: p.id })} onKeyDown={(e) => e.key === 'Enter' && nav.aller({ ecran: 'projet', id: p.id })}>
                <td className="fort coupe">{nomProjet(p)}</td><td>{p.clientNom}</td><td>{formaterDate(p.derniereHeure)}</td>
                <td className="nombre">{p.heuresC ? formaterQuantite(p.heuresC) : ''}</td><td className="nombre">{p.aFacturerCents ? formaterMontant(p.aFacturerCents) : ''}</td>
              </tr>))}
            </tbody>
          </table>
        )}
      </section>
      {creation && <FormulaireProjet onFermer={() => setCreation(false)} onFait={(p) => nav.aller({ ecran: 'projet', id: p.id }, p.avertissement ? { texte: p.avertissement, erreur: true } : undefined)} />}
    </>
  )
}

function FormulaireProjet({ projet, onFermer, onFait }: { projet?: ProjetDetail; onFermer: () => void; onFait: (p: Enregistre<ProjetDetail>) => void }) {
  const { donnees: clients } = useDonnees(lecture.clients, [])
  const { donnees: r } = useDonnees(lecture.reglages, [])
  if (!clients || !r) return null
  const depart: ProjetSaisi = projet ?? {
    clientId: 0, numero: '', clientFinal: '', lieu: '', objet: '', reference: '', type: 'technique', mode: 'heures',
    tarifHoraire: r.facturation.tarifHoraire, tarifDeplacement: r.facturation.tarifDeplacement, montantPrevu: null,
    dossier: '', notes: '', archive: false, creerDossier: true, etapes: r.etapes.map((nom) => ({ nom })),
  }
  return <CorpsProjet depart={depart} aUneRacine={Boolean(r.dossiers.racine)} clients={clients} aDesPieces={Boolean(projet?.pieces.length || projet?.devis.length)} aDesDevis={Boolean(projet?.devis.some((d) => d.statut === 'accepte'))} onFermer={onFermer} onFait={onFait} />
}

function CorpsProjet({ depart, aUneRacine, clients, aDesPieces, aDesDevis, onFermer, onFait }: {
  depart: ProjetSaisi; aUneRacine: boolean; clients: { id: number; nom: string; localite: string; archive: boolean }[]; aDesPieces: boolean; aDesDevis: boolean; onFermer: () => void; onFait: (p: Enregistre<ProjetDetail>) => void
}) {
  const nav = useNavigation()
  const [p, setP] = useState(depart)
  const [invalides, setInvalides] = useState<Record<string, boolean>>({})
  const [nouveauClient, setNouveauClient] = useState(false)
  const { enCours, lancer } = useAction()
  const mettre = <K extends keyof ProjetSaisi>(cle: K) => (v: ProjetSaisi[K]) => setP((x) => ({ ...x, [cle]: v }))
  const invalide = (cle: string) => (v: boolean) => setInvalides((x) => ({ ...x, [cle]: v }))
  const deplacer = (i: number, sens: -1 | 1) => setP((x) => {
    const etapes = [...x.etapes]
    const [e] = etapes.splice(i, 1)
    etapes.splice(i + sens, 0, e!)
    return { ...x, etapes }
  })
  const bloque = enCours || Object.values(invalides).some(Boolean) || !p.clientId || !nomProjet(p)
  const automatique = aUneRacine && !p.dossier
  const { donnees: dossier } = useDonnees(async () => (automatique && p.creerDossier ? lecture.dossierProjet(p) : null),
    [automatique, p.creerDossier, p.clientId, p.type, p.numero, p.clientFinal, p.lieu, p.objet])
  const enregistrer = () => lancer(async () => {
    const enregistre = await ecriture.enregistrerProjet(p)
    if (enregistre.avertissement) nav.annoncer(enregistre.avertissement, true)
    onFait(enregistre)
  })
  return (
    <Modale large titre={depart.id ? 'Modifier le projet' : 'Nouveau projet'} onFermer={onFermer} actions={<>
      <Bouton onClick={onFermer}>Annuler</Bouton><Bouton principal disabled={bloque} onClick={() => void enregistrer()}>Enregistrer</Bouton>
    </>}>
      <form className="grille" onSubmit={(e) => { e.preventDefault(); if (!bloque) void enregistrer() }}>
        <Champ libelle="Client facturé" aide={aDesPieces ? 'Ne change plus : le projet a un devis ou des factures' : <button type="button" className="lien" onClick={() => setNouveauClient(true)}>Nouveau client</button>}>
          {aDesPieces ? <input type="text" disabled value={clients.find((c) => c.id === p.clientId)?.nom ?? ''} />
            : <Choix autoFocus={!depart.id} options={clients.filter((c) => !c.archive).map((c) => ({ valeur: c.id, nom: c.nom, detail: c.localite }))} valeur={p.clientId} onChange={mettre('clientId')} placeholder="Choisir un client" />}
        </Champ>
        <Champ libelle="Type de travail">
          <select value={p.type} onChange={(e) => { const type = e.target.value as TypeProjet; setP((x) => ({ ...x, type, ...(depart.id ? {} : { mode: type === 'technique' ? 'heures' : 'forfait' }) })) }}>
            {Object.entries(TYPES_PROJET).map(([v, n]) => <option key={v} value={v}>{n}</option>)}
          </select>
        </Champ>
        <Champ libelle="Numéro de projet"><Texte valeur={p.numero} onChange={mettre('numero')} /></Champ>
        <Champ libelle="Client final" aide="Le chantier, s'il diffère du client facturé"><Texte valeur={p.clientFinal} onChange={mettre('clientFinal')} /></Champ>
        <Champ libelle="Lieu"><Texte valeur={p.lieu} onChange={mettre('lieu')} /></Champ>
        <Champ libelle="Objet"><Texte valeur={p.objet} onChange={mettre('objet')} placeholder="Cuisine, portes, escalier…" /></Champ>
        <Champ libelle="Référence comptable du client" large><Texte valeur={p.reference} onChange={mettre('reference')} /></Champ>
        <Champ libelle="Facturation">
          <select value={p.mode} onChange={(e) => mettre('mode')(e.target.value as ProjetSaisi['mode'])}><option value="heures">Selon les heures</option><option value="forfait">Au forfait ou selon devis</option></select>
        </Champ>
        <Champ libelle={aDesDevis ? 'Autre montant convenu' : 'Montant convenu'} aide={aDesDevis ? 'En plus des devis acceptés' : 'Pour un accord sans devis dans le logiciel'}><ChampMontant valeur={p.montantPrevu} vide={null} onChange={mettre('montantPrevu')} onInvalide={invalide('montant')} /></Champ>
        <Champ libelle="Tarif horaire (CHF)" aide={depart.id ? "Un nouveau tarif vaut pour ce qui n'est pas encore facturé. Factures et acomptes émis gardent l'ancien" : undefined}><ChampMontant valeur={p.tarifHoraire} onChange={mettre('tarifHoraire')} onInvalide={invalide('horaire')} /></Champ>
        <Champ libelle="Tarif par déplacement (CHF)"><ChampMontant valeur={p.tarifDeplacement} onChange={mettre('tarifDeplacement')} onInvalide={invalide('deplacement')} /></Champ>
        <Champ libelle="Dossier du projet" large
          aide={aUneRacine ? 'Les PDF des factures y sont rangés automatiquement' : 'Choisissez le dossier des clients dans les réglages pour le créer automatiquement'}>
          <div className="avec-bouton"><Texte valeur={p.dossier} onChange={mettre('dossier')} /><Bouton onClick={() => void lancer(async () => { const d = await bureau.choisirDossier(p.dossier); if (d) mettre('dossier')(d) })}>Choisir…</Bouton></div>
        </Champ>
        {automatique && (
          <div className="champ large">
            <label className="case"><input type="checkbox" checked={p.creerDossier ?? false} onChange={(e) => mettre('creerDossier')(e.target.checked)} />Créer le dossier automatiquement</label>
            {p.creerDossier && <ApercuDossier dossier={dossier} />}
          </div>
        )}
        <fieldset className="champ large">
          <legend className="libelle">Étapes</legend>
          {p.etapes.map((e, i) => (
            <div key={e.id ?? `n${i}`} className="ligne-etape">
              <span>{i + 1}.</span>
              <input type="text" aria-label={`Étape ${i + 1}`} value={e.nom} onChange={(x) => setP((y) => ({ ...y, etapes: y.etapes.map((z, j) => (j === i ? { ...z, nom: x.target.value } : z)) }))} />
              <Bouton discret aria-label="Monter" disabled={i === 0} icone={<ArrowUp size={15} />} onClick={() => deplacer(i, -1)} />
              <Bouton discret aria-label="Descendre" disabled={i === p.etapes.length - 1} icone={<ArrowDown size={15} />} onClick={() => deplacer(i, 1)} />
              <Bouton discret aria-label="Supprimer l'étape" icone={<Trash2 size={15} />} onClick={() => setP((x) => ({ ...x, etapes: x.etapes.filter((_, j) => j !== i) }))} />
            </div>
          ))}
          <button type="button" className="lien" onClick={() => setP((x) => ({ ...x, etapes: [...x.etapes, { nom: '' }] }))}>Ajouter une étape</button>
        </fieldset>
        <Champ libelle="Notes" large><textarea rows={3} value={p.notes} onChange={(e) => mettre('notes')(e.target.value)} /></Champ>
        <button type="submit" hidden />
      </form>
      {nouveauClient && <FormulaireClient depart={{ nom: '', code: '', rue: '', numeroRue: '', npa: '', localite: '', pays: 'CH', email: '', telephone: '', notes: '', delaiJours: null, archive: false }}
        onFermer={() => setNouveauClient(false)} onFait={(c) => { mettre('clientId')(c.id); setNouveauClient(false) }} />}
    </Modale>
  )
}

export function FicheProjet({ id }: { id: number }) {
  const nav = useNavigation()
  const { donnees: p, erreur } = useDonnees(() => lecture.projet(id), [id])
  const { donnees: heures } = useDonnees(() => lecture.heures({ projetId: id }), [id])
  const { donnees: projets } = useDonnees(lecture.projets, [])
  const [ouvert, setOuvert] = useState<'modifier' | 'supprimer' | 'acompte' | 'finale' | null>(null)
  const { enCours, lancer } = useAction()
  if (erreur) return <p className="vide">{erreur}</p>
  if (!p || !heures || !projets) return null
  const creer = (n: NouvellePiece) => lancer(async () => { const f = await ecriture.creerPiece(n); setOuvert(null); nav.aller({ ecran: 'piece', id: f.id }) })
  const retenu = enumerer([[p.pieces.length, 'facture ou acompte', 'factures ou acomptes'], [p.devis.filter((d) => d.statut === 'accepte').length, 'devis accepté', 'devis acceptés']])
  const somme = heures.reduce((s, h) => s + h.heuresC + h.heuresNc, 0)
  const finale = () => {
    const enPreparation = p.pieces.find((x) => x.type === 'FF' && x.statut === 'brouillon')
    if (enPreparation) nav.aller({ ecran: 'piece', id: enPreparation.id })
    else if (p.mode === 'forfait' && p.heuresC > 0) setOuvert('finale')
    else void creer({ type: 'FF', projetId: id, inclureHeures: p.mode === 'heures' })
  }
  return (
    <>
      <Entete retour="Retour" titre={nomProjet(p)} sous={<><button type="button" className="lien" onClick={() => nav.aller({ ecran: 'client', id: p.clientId })}>{p.clientNom}</button>{p.reference && `  ·  ${p.reference}`}{'  ·  '}{TYPES_PROJET[p.type]}</>}>
        {p.dossier && <Bouton icone={<FolderOpen size={16} />} onClick={() => void lancer(async () => bureau.ouvrirDossier(await ecriture.trouverDossier(id)))}>Ouvrir le dossier</Bouton>}
        <Bouton discret onClick={() => setOuvert('supprimer')}>Supprimer</Bouton>
        <Bouton onClick={() => void lancer(async () => { await ecriture.enregistrerProjet({ ...p, archive: !p.archive }); nav.annoncer(p.archive ? 'Projet réactivé.' : 'Projet archivé.') })}>{p.archive ? 'Réactiver' : 'Archiver'}</Bouton>
        <Bouton onClick={() => setOuvert('modifier')}>Modifier</Bouton>
      </Entete>
      {p.notes && <p className="notes">{p.notes}</p>}
      <div className="deux">
        <section className="carte">
          <h2>Avancement</h2>
          <table className="liste">
            <thead><tr><th>Étape</th><th className="nombre">Comptées</th><th className="nombre">Non comptées</th><th className="nombre">Déplac.</th><th className="nombre">Valeur</th></tr></thead>
            <tbody>{p.etapes.map((e, i) => (
              <tr key={e.id}><td>{i + 1}. {e.nom}</td><td className="nombre">{e.heuresC ? formaterQuantite(e.heuresC) : ''}</td><td className="nombre attenue">{e.heuresNc ? formaterQuantite(e.heuresNc) : ''}</td>
                <td className="nombre">{e.deplacement ? formaterQuantite(e.deplacement) : ''}</td><td className="nombre">{formaterMontant(e.valeurCents)}</td></tr>))}
            </tbody>
            <tfoot><tr><th>Total</th><td className="nombre">{formaterQuantite(p.heuresC)}</td><td className="nombre">{p.heuresNc ? formaterQuantite(p.heuresNc) : ''}</td><td className="nombre" colSpan={2}>Tarif {formaterMontant(p.tarifHoraire)} / h</td></tr></tfoot>
          </table>
        </section>
        <section className="carte">
          <h2>Facturation</h2>
          <div className="reste"><span>{p.aFacturerCents < 0 ? 'Acomptes en trop' : 'Reste à facturer aujourd’hui'}</span><strong>{formaterCHF(Math.abs(p.aFacturerCents))}</strong>
            {p.convenuCents !== null && <small>Prix convenu : {formaterCHF(p.convenuCents)}</small>}</div>
          <TableauPieces pieces={p.pieces} aujourdhui={dateLocale(new Date())} sansProjet vide="Aucune facture pour l'instant." />
          <div className="boutons">
            <Bouton disabled={enCours} onClick={() => setOuvert('acompte')}>Demande d'acompte</Bouton>
            <Bouton principal disabled={enCours} onClick={finale}>Facture finale</Bouton>
          </div>
        </section>
      </div>
      <section className="carte">
        <h2>Devis</h2>
        <TableauDevis devis={p.devis} aujourdhui={dateLocale(new Date())} sansProjet vide="Aucun devis pour ce projet." />
        {!p.archive && <div className="boutons"><Bouton disabled={enCours} onClick={() => void lancer(async () => { const d = await ecriture.creerDevis({ projetId: id }); nav.aller({ ecran: 'devis', id: d.id }) })}>{p.devis.length ? 'Devis complémentaire' : 'Nouveau devis'}</Bouton></div>}
      </section>
      <section className="carte">
        <h2>Heures du projet</h2>
        {!p.archive && <SaisieHeure projets={projets} projetFixe={id} />}
        <TableauHeures heures={heures} projets={projets} par="etape" projetFixe={id} vide="Aucune heure notée sur ce projet." />
      </section>
      {ouvert === 'modifier' && <FormulaireProjet projet={p} onFermer={() => setOuvert(null)} onFait={() => setOuvert(null)} />}
      {ouvert === 'supprimer' && retenu && <Impossible titre="Ce projet a encore des documents" onFermer={() => setOuvert(null)}
        raison={`${nomProjet(p)} a ${retenu}. Ouvrez-les pour les supprimer d'abord${p.devis.some((d) => d.statut === 'accepte') ? ", et annulez la réponse du client sur le devis accepté" : ''}. Pour cacher ce projet sans rien perdre, cliquez plutôt sur « Archiver ».`} />}
      {ouvert === 'supprimer' && !retenu && <Confirmer titre="Supprimer ce projet ?" texte={<p>{nomProjet(p)} sera supprimé définitivement{heures.length > 0 && <>, avec ses <strong>{formaterQuantite(somme)} h notées</strong> ({heures.length} ligne{heures.length > 1 && 's'})</>}. Son dossier reste en place.</p>} bouton="Supprimer" danger onNon={() => setOuvert(null)}
        onOui={async () => { await ecriture.supprimerProjet(id); nav.quitterSupprime('Projet supprimé.') }} />}
      {ouvert === 'finale' && (
        <Modale titre="Facture finale" onFermer={() => setOuvert(null)} actions={<>
          <Bouton onClick={() => void creer({ type: 'FF', projetId: id, inclureHeures: true })}>Ajouter les heures</Bouton>
          <Bouton principal onClick={() => void creer({ type: 'FF', projetId: id, inclureHeures: false })}>Forfait seulement</Bouton>
        </>}><p>Ce projet est au forfait et compte {formaterQuantite(p.heuresC)} h notées. Faut-il les facturer en plus du forfait ?</p></Modale>
      )}
      {ouvert === 'acompte' && <NouvelAcompte projet={p} enCours={enCours} creer={(n) => void creer(n)} onFermer={() => setOuvert(null)} />}
    </>
  )
}

function NouvelAcompte({ projet: p, enCours, creer, onFermer }: { projet: ProjetDetail; enCours: boolean; creer: (n: NouvellePiece) => void; onFermer: () => void }) {
  const { donnees: restantes } = useDonnees(() => lecture.heuresADemander(p.id), [p.id])
  if (!restantes) return null
  const etapes = restantes.map((r) => {
    const i = p.etapes.findIndex((e) => e.id === r.etapeId)
    return {
      id: r.etapeId, nom: i < 0 ? 'Sans étape' : `${i + 1}. ${p.etapes[i]!.nom}`, c: r.heuresC,
      montant: totalLigne(r.heuresC, p.tarifHoraire) + totalLigne(r.deplacement, p.tarifDeplacement),
    }
  }).filter((e) => e.id !== null || e.montant > 0)
  return <CorpsAcompte p={p} etapes={etapes} enCours={enCours} creer={creer} onFermer={onFermer} />
}

function CorpsAcompte({ p, etapes, enCours, creer, onFermer }: {
  p: ProjetDetail; etapes: { id: number | null; nom: string; c: number; montant: number }[]; enCours: boolean; creer: (n: NouvellePiece) => void; onFermer: () => void
}) {
  const [sorte, setSorte] = useState<'heures' | 'montant'>(p.mode === 'heures' ? 'heures' : 'montant')
  const [choisies, setChoisies] = useState(() => new Set(etapes.filter((e) => e.montant > 0).map((e) => e.id)))
  const [pourcent, setPourcent] = useState((p.devis.find((d) => d.statut === 'accepte' && d.acomptePourcent > 0)?.acomptePourcent ?? 3000) * 10)
  const [enPourcent, setEnPourcent] = useState(p.convenuCents !== null)
  const [libre, setLibre] = useState(0)
  const [invalide, setInvalide] = useState(false)
  const montant = enPourcent && p.convenuCents !== null ? partPourcent(p.convenuCents, pourcent / 10) : libre
  const total = sorte === 'montant' ? montant : etapes.filter((e) => choisies.has(e.id)).reduce((s, e) => s + e.montant, 0)
  const valider = () => creer({
    type: 'DA', projetId: p.id,
    base: sorte === 'heures' ? { sorte, etapes: [...choisies] }
      : { sorte, montant, description: enPourcent && p.convenuCents !== null ? `Acompte de ${formaterQuantite(pourcent)} % selon devis` : 'Acompte' },
  })
  return (
    <Modale titre="Demande d'acompte" onFermer={onFermer} actions={<>
      <Bouton onClick={onFermer}>Annuler</Bouton><Bouton principal disabled={enCours || total <= 0 || (sorte === 'montant' && invalide)} onClick={valider}>Préparer l'acompte</Bouton>
    </>}>
      <div className="onglets" role="radiogroup" aria-label="Calcul de l'acompte">
        <button type="button" role="radio" aria-checked={sorte === 'heures'} onClick={() => setSorte('heures')}>Selon les heures</button>
        <button type="button" role="radio" aria-checked={sorte === 'montant'} onClick={() => setSorte('montant')}>Montant ou pourcentage</button>
      </div>
      {sorte === 'heures' ? (
        <>
          <p className="aide">Heures pas encore demandées, par étape :</p>
          <ul className="coches">{etapes.map((e) => (
            <li key={String(e.id)}><label className="case">
              <input type="checkbox" disabled={e.montant === 0} checked={choisies.has(e.id)} onChange={(x) => setChoisies((s) => { const n = new Set(s); if (x.target.checked) n.add(e.id); else n.delete(e.id); return n })} />
              <span>{e.nom}</span><span className="attenue">{formaterQuantite(e.c)} h</span><span className="nombre">{formaterMontant(e.montant)}</span>
            </label></li>))}
          </ul>
        </>
      ) : (
        <div className="grille">
          {p.convenuCents !== null && <Champ libelle="Calcul"><select value={enPourcent ? 'p' : 'm'} onChange={(e) => { setEnPourcent(e.target.value === 'p'); setInvalide(false) }}><option value="p">% du prix convenu de {formaterCHF(p.convenuCents)}</option><option value="m">Montant libre</option></select></Champ>}
          {enPourcent && p.convenuCents !== null
            ? <Champ key="p" libelle="Pourcentage"><ChampQuantite valeur={pourcent} onChange={setPourcent} onInvalide={setInvalide} /></Champ>
            : <Champ key="m" libelle="Montant (CHF)"><ChampMontant valeur={libre} vide={0} onChange={setLibre} onInvalide={setInvalide} /></Champ>}
        </div>
      )}
      <p className="total-modale">Acompte : <strong>{formaterCHF(total)}</strong></p>
      <p className="aide">Tout reste modifiable sur la page suivante.</p>
    </Modale>
  )
}
