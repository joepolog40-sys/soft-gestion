import { CircleCheck, TriangleAlert } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import type { EtatMiseAJour } from '../../bureau/pont'
import { erreurIban, formaterIban } from '../../commun/iban'
import type { ModeArrondi } from '../../commun/argent'
import type { Adresse, ReglageRepris, Sauvegarde, Reglages as TypeReglages } from '../../commun/types'
import { bureau, ecriture, lecture, useDonnees } from '../api'
import { Bouton, Champ, ChampEntier, ChampMontant, Confirmer, Entete, Texte, useAction } from '../composants'
import { useNavigation } from '../navigation'
import { Reprise } from './Reprise'

export function Reglages() {
  const { donnees: r } = useDonnees(lecture.reglages, [])
  return r ? <Formulaire depart={r} /> : null
}

function ChampsAdresse({ a, nom, aide, onChange }: { a: Adresse; nom: string; aide?: string; onChange: (plus: Partial<Adresse>) => void }) {
  return (
    <>
      <Champ libelle={nom} aide={aide} large><Texte valeur={a.nom} onChange={(v) => onChange({ nom: v })} /></Champ>
      <Champ libelle="Rue"><Texte valeur={a.rue} onChange={(rue) => onChange({ rue })} /></Champ>
      <Champ libelle="Numéro"><Texte valeur={a.numeroRue} onChange={(numeroRue) => onChange({ numeroRue })} /></Champ>
      <Champ libelle="NPA"><Texte valeur={a.npa} onChange={(npa) => onChange({ npa })} /></Champ>
      <Champ libelle="Localité"><Texte valeur={a.localite} onChange={(localite) => onChange({ localite })} /></Champ>
    </>
  )
}

function Formulaire({ depart }: { depart: TypeReglages }) {
  const nav = useNavigation()
  const [r, setR] = useState(depart)
  const [change, setChange] = useState(false)
  const [invalides, setInvalides] = useState<Record<string, boolean>>({})
  const { enCours, lancer } = useAction()
  const { donnees: essai } = useDonnees(bureau.essai, [])
  const { donnees: problemes } = useDonnees(lecture.problemesDossiers, [])
  const mettre = <K extends keyof TypeReglages>(cle: K, plus: Partial<TypeReglages[K]>) => {
    setChange(true)
    setR((x) => ({ ...x, [cle]: typeof x[cle] === 'object' && !Array.isArray(x[cle]) ? { ...(x[cle] as object), ...(plus as object) } : plus }))
  }
  const invalide = (cle: string) => (v: boolean) => setInvalides((x) => ({ ...x, [cle]: v }))
  const f = r.facturation
  const iban = r.banque.iban ? erreurIban(r.banque.iban) : null
  const enregistrer = () => lancer(async () => {
    // Le dossier de sauvegarde se choisit à part, plus haut.
    const { sauvegarde } = (await lecture.reglages()).dossiers
    setR(await ecriture.enregistrerReglages({ ...r, dossiers: { ...r.dossiers, sauvegarde }, banque: { ...r.banque, iban: iban ? r.banque.iban : formaterIban(r.banque.iban) } }))
    setChange(false)
    nav.annoncer('Réglages enregistrés.')
  })
  const dossier = (cle: keyof TypeReglages['dossiers'], libelle: string, aide: ReactNode) => (
    <Champ libelle={libelle} aide={aide} large>
      <div className="avec-bouton">
        <Texte valeur={r.dossiers[cle]} disabled={Boolean(essai)} onChange={(v) => mettre('dossiers', { [cle]: v })} />
        <Bouton disabled={Boolean(essai)} onClick={() => void lancer(async () => { const d = await bureau.choisirDossier(r.dossiers[cle]); if (d) mettre('dossiers', { [cle]: d }) })}>Choisir…</Bouton>
      </div>
    </Champ>
  )
  return (
    <>
      <Entete titre="Réglages">
        <Bouton principal disabled={!change || enCours || Object.values(invalides).some(Boolean)} onClick={() => void enregistrer()}>{change ? 'Enregistrer' : 'Enregistré'}</Bouton>
      </Entete>
      {essai && <FinEssai essai={essai} />}
      <Sauvegardes essai={Boolean(essai)} />
      <section className="carte"><h2>Entreprise</h2>
        <div className="grille">
          <ChampsAdresse a={r.entreprise} nom="Nom" onChange={(p) => mettre('entreprise', p)} />
          <Champ libelle="Téléphone" aide="Facultatif, imprimé sur les factures"><Texte valeur={r.entreprise.telephone} onChange={(telephone) => mettre('entreprise', { telephone })} /></Champ>
          <Champ libelle="E-mail" aide="Facultatif, imprimé sur les factures"><Texte valeur={r.entreprise.email} onChange={(email) => mettre('entreprise', { email })} /></Champ>
          <Champ libelle="Numéro IDE" aide="Facultatif, imprimé sur les factures"><Texte valeur={r.entreprise.ide} onChange={(ide) => mettre('entreprise', { ide })} /></Champ>
          <div className="champ"><span className="libelle">Logo</span>
            <div className="logo">{r.logo ? <img src={r.logo} alt="Logo actuel" /> : <span className="aide">Aucun logo</span>}
              <Bouton onClick={() => void lancer(async () => { const l = await bureau.choisirLogo(); if (l) mettre('logo', l) })}>Choisir…</Bouton>
              {r.logo && <Bouton discret onClick={() => mettre('logo', '')}>Retirer</Bouton>}</div></div>
        </div>
      </section>
      <section className="carte"><h2>Compte bancaire pour le bulletin QR</h2>
        <div className="grille">
          <Champ libelle="IBAN" erreur={iban} aide={r.banque.iban ? 'IBAN valable' : 'IBAN ordinaire du compte'} large><Texte valeur={r.banque.iban} onChange={(v) => mettre('banque', { iban: v })} /></Champ>
          <ChampsAdresse a={r.banque} nom="Titulaire du compte" aide="Exactement comme à la banque, avec les deux noms si le compte en a deux" onChange={(p) => mettre('banque', p)} />
          <div className="champ large"><button type="button" className="lien" onClick={() => { const { nom: _, ...adresse } = r.entreprise; mettre('banque', { rue: adresse.rue, numeroRue: adresse.numeroRue, npa: adresse.npa, localite: adresse.localite }) }}>Reprendre l'adresse de l'entreprise</button></div>
        </div>
      </section>
      <section className="carte"><h2>Facturation</h2>
        <div className="grille">
          <Champ libelle="Tarif horaire (CHF)" aide="Pour les nouveaux projets"><ChampMontant valeur={f.tarifHoraire} onChange={(tarifHoraire) => mettre('facturation', { tarifHoraire })} onInvalide={invalide('horaire')} /></Champ>
          <Champ libelle="Tarif par déplacement (CHF)" aide="Pour les nouveaux projets"><ChampMontant valeur={f.tarifDeplacement} onChange={(tarifDeplacement) => mettre('facturation', { tarifDeplacement })} onInvalide={invalide('deplacement')} /></Champ>
          <Champ libelle="Délai de paiement (jours)"><ChampEntier valeur={f.delaiJours} onChange={(delaiJours) => mettre('facturation', { delaiJours })} onInvalide={invalide('delai')} /></Champ>
          <Champ libelle="Premier numéro de facture" aide="La suite continue ensuite toute seule"><ChampEntier valeur={f.premierNumero} onChange={(premierNumero) => mettre('facturation', { premierNumero })} onInvalide={invalide('numero')} /></Champ>
          <Champ libelle="Texte de la ligne d'heures"><Texte valeur={f.libelleHeures} onChange={(libelleHeures) => mettre('facturation', { libelleHeures })} /></Champ>
          <Champ libelle="Unité des heures"><Texte valeur={f.uniteHeures} onChange={(uniteHeures) => mettre('facturation', { uniteHeures })} /></Champ>
          <Champ libelle="Texte de la ligne de déplacement"><Texte valeur={f.libelleDeplacement} onChange={(libelleDeplacement) => mettre('facturation', { libelleDeplacement })} /></Champ>
          <Champ libelle="Unité des déplacements"><Texte valeur={f.uniteDeplacement} onChange={(uniteDeplacement) => mettre('facturation', { uniteDeplacement })} /></Champ>
          <Champ libelle="Arrondi habituel"><select value={f.arrondi} onChange={(e) => mettre('facturation', { arrondi: e.target.value as ModeArrondi })}><option value="aucun">Sans arrondi</option><option value="5ct">À 5 centimes</option><option value="1fr">Au franc</option></select></Champ>
          <Champ libelle="Mention TVA"><Texte valeur={f.mentionTva} onChange={(mentionTva) => mettre('facturation', { mentionTva })} /></Champ>
          <Champ libelle="Phrase de fin" large><Texte valeur={f.phraseFin} onChange={(phraseFin) => mettre('facturation', { phraseFin })} /></Champ>
          <Champ libelle="Étapes des nouveaux projets" aide="Une par ligne" large><textarea rows={4} value={r.etapes.join('\n')} onChange={(e) => mettre('etapes', e.target.value.split('\n'))} /></Champ>
        </div>
        <div className="cases">
          <label className="case"><input type="checkbox" checked={f.joindreHeures} onChange={(e) => mettre('facturation', { joindreHeures: e.target.checked })} />Joindre le décompte d'heures aux factures à l'heure</label>
          <label className="case"><input type="checkbox" checked={f.montrerNc} onChange={(e) => mettre('facturation', { montrerNc: e.target.checked })} />Y montrer les heures non comptées</label>
        </div>
      </section>
      <section className="carte"><h2>Devis</h2>
        <div className="grille">
          <Champ libelle="Validité (jours)" aide="Vide : aucune durée indiquée"><ChampEntier valeur={r.devis.validiteJours} vide={null} onChange={(validiteJours) => mettre('devis', { validiteJours })} onInvalide={invalide('validite')} /></Champ>
          <Champ libelle="Acompte à la commande (%)" aide="0 : aucun acompte indiqué"><ChampMontant valeur={r.devis.acomptePourcent} vide={0} onChange={(acomptePourcent) => mettre('devis', { acomptePourcent })} onInvalide={invalide('acompte')} /></Champ>
          <Champ libelle="Texte avant le tableau" large><textarea rows={2} value={r.devis.texte} onChange={(e) => mettre('devis', { texte: e.target.value })} /></Champ>
          <Champ libelle="Conditions habituelles" aide="Facultatif" large><textarea rows={3} value={r.devis.conditions} onChange={(e) => mettre('devis', { conditions: e.target.value })} /></Champ>
          <Champ libelle="Texte de fin" aide="Suivi du nom de l'entreprise" large><textarea rows={3} value={r.devis.phraseFin} onChange={(e) => mettre('devis', { phraseFin: e.target.value })} /></Champ>
        </div>
        <div className="cases"><label className="case"><input type="checkbox" checked={r.devis.signature} onChange={(e) => mettre('devis', { signature: e.target.checked })} />Place pour « Bon pour accord », date et signature</label></div>
      </section>
      <section className="carte"><h2>Dossiers</h2>
        {problemes?.map((m) => <p key={m} className="etat rate" role="alert"><TriangleAlert size={16} /><span>{m}</span></p>)}
        {essai && <p>Pendant l'essai, ces dossiers sont fixés dans « test ». Vous choisirez les vrais après l'essai.</p>}
        <div className="grille">
          {dossier('racine', 'Dossier des clients et projets', 'Les dossiers des nouveaux clients et projets y sont créés. Si vous le changez, les projets sont reliés à leurs dossiers du nouveau. Vide : aucun')}
          <Champ libelle="Sous-dossiers d'un nouveau projet" aide="Un par ligne" large><textarea rows={4} value={r.sousDossiers.join('\n')} onChange={(e) => mettre('sousDossiers', e.target.value.split('\n'))} /></Champ>
          {dossier('comptabilite', 'Dossier de comptabilité', 'Une copie de chaque facture y va, par année. Vide : 10_Comptabilité du dossier des clients, s’il existe')}
          {dossier('excel', 'Excel de secours', 'Vide : Documents, dossier Soft Gestion')}
        </div>
      </section>
      <Reprise />
      <MiseAJour />
    </>
  )
}

/** Reste d'un essai commencé avec une ancienne version : on peut seulement le terminer. */
function FinEssai({ essai }: { essai: string }) {
  const [demande, setDemande] = useState(false)
  const { lancer } = useAction()
  return (
    <section className="carte"><h2>Mode essai</h2>
      <p>Vous travaillez encore sur l'essai commencé avec une ancienne version. Tout ce que vous créez va dans le dossier « test » du Bureau, rien dans les vrais dossiers. Une fois l'essai terminé, ce mode disparaît.</p>
      <div className="boutons gauche">
        <Bouton onClick={() => void lancer(() => bureau.ouvrirDossier(essai))}>Ouvrir le dossier « test »</Bouton>
        <Bouton onClick={() => setDemande(true)}>Terminer l'essai…</Bouton>
      </div>
      {demande && <Confirmer titre="Terminer l'essai ?" bouton="Terminer l'essai" onNon={() => setDemande(false)} onOui={() => bureau.terminerEssai()}
        texte={<p>Le logiciel redémarre sur les vraies données. Ce que vous avez noté pendant l'essai n'y sera pas : cela reste dans le dossier « test » du Bureau. C'est définitif, on ne peut pas revenir à l'essai.</p>} />}
    </section>
  )
}

const PHASES: Record<EtatMiseAJour['phase'], (version: string | null) => string> = {
  inactif: () => 'Les mises à jour ne sont actives que dans le logiciel installé.',
  ajour: () => 'Aucune nouvelle version.',
  telechargement: (v) => `La version ${v} se télécharge.`,
  prete: (v) => `La version ${v} est prête : le bouton est dans le menu, à gauche.`,
  installation: (v) => `Installation de la version ${v}…`,
  echec: () => 'La recherche n’a pas abouti. Vérifiez la connexion Internet et réessayez plus tard.',
}

function MiseAJour() {
  const { donnees: versions } = useDonnees(bureau.versions, [])
  const [copie, setCopie] = useState(false)
  const [etat, setEtat] = useState<EtatMiseAJour | null>(null)
  const { enCours, lancer } = useAction()
  useEffect(() => window.pont.surEtatMiseAJour((e) => setEtat((x) => (x ? e : x))), [])
  return (
    <section className="carte"><h2>Mises à jour</h2>
      <p>Le logiciel cherche les nouvelles versions tout seul. Rien ne s'installe sans votre accord.</p>
      <div className="boutons gauche">
        <Bouton disabled={enCours} onClick={() => void lancer(async () => setEtat(await bureau.chercherMiseAJour()))}>Chercher une mise à jour</Bouton>
        <Bouton disabled={enCours} onClick={() => void lancer(async () => { await bureau.copierVersions(); setCopie(true) })}>{copie ? 'Versions copiées' : 'Copier les versions'}</Bouton>
        {etat && <span role="status">{PHASES[etat.phase](etat.version)}</span>}
      </div>
      <p className="aide">{versions}</p>
    </section>
  )
}

const quand = (iso: string) => (iso.length === 10
  ? new Date(`${iso}T12:00`).toLocaleDateString('fr-CH', { dateStyle: 'long' })
  : new Date(iso).toLocaleString('fr-CH', { dateStyle: 'long', timeStyle: 'short' }))

function Sauvegardes({ essai }: { essai: boolean }) {
  const nav = useNavigation()
  const [relire, setRelire] = useState(0)
  const { donnees: etat } = useDonnees(bureau.etatSauvegarde, [relire])
  const { donnees: liste } = useDonnees(lecture.sauvegardes, [relire])
  const [choisie, setChoisie] = useState<(Sauvegarde & { reglages: ReglageRepris[] }) | null>(null)
  const { enCours, lancer } = useAction()
  const agir = (action: () => Promise<unknown>) => void lancer(async () => { await action(); setRelire((n) => n + 1) })
  const choisir = (s: () => Promise<Sauvegarde | null>) => void lancer(async () => {
    const sauvegarde = await s()
    if (sauvegarde) setChoisie({ ...sauvegarde, reglages: await lecture.apercuSauvegarde(sauvegarde.chemin) })
  })
  const groupe = (lieu: Sauvegarde['lieu'], titre: string) => {
    const s = liste?.filter((x) => x.lieu === lieu) ?? []
    return s.length > 0 && <optgroup label={titre}>{s.map((x) => <option key={x.chemin} value={x.chemin}>{quand(x.date)}{x.essai && !essai ? ' (essai)' : ''}{essai && lieu === 'dossier' && !x.essai ? ' (vrai travail)' : ''}</option>)}</optgroup>
  }
  if (!etat) return null
  return (
    <section className="carte"><h2>Sauvegardes</h2>
      <p>Toutes les données et les PDF sont sauvegardés dans le dossier que vous choisissez, à l'ouverture et à la fermeture du logiciel.</p>
      {etat.dossier ? (
        <div className="sauvegarde">
          <div><span className="libelle">Dossier de sauvegarde</span><strong>{etat.dossier}</strong></div>
          {etat.echec
            ? <p className="etat rate" role="alert"><TriangleAlert size={16} /><span>Échec le {quand(etat.echec.quand)} : {etat.echec.message}. {etat.reussie ? `Dernière sauvegarde réussie le ${quand(etat.reussie)}.` : 'Aucune sauvegarde réussie dans ce dossier.'}</span></p>
            : <p className="etat reussi"><CircleCheck size={16} /><span>{etat.reussie ? `Dernière sauvegarde réussie le ${quand(etat.reussie)}.` : 'Pas encore de sauvegarde.'}</span></p>}
        </div>
      ) : <p className="etat rate"><TriangleAlert size={16} /><span>Aucun dossier choisi : les sauvegardes restent sur cet ordinateur, sans les PDF. Choisissez un dossier en ligne, comme kDrive, ou un disque externe.</span></p>}
      <div className="boutons gauche">
        <Bouton principal={!etat.dossier} disabled={enCours} onClick={() => agir(async () => {
          const e = await bureau.choisirDossierSauvegarde()
          if (e && !e.echec) nav.annoncer('Dossier choisi, première sauvegarde faite.')
        })}>{etat.dossier ? 'Changer de dossier…' : 'Choisir un dossier…'}</Bouton>
        <Bouton disabled={enCours} onClick={() => agir(async () => {
          const problemes = await bureau.sauvegarder()
          nav.annoncer(problemes.length ? problemes.join(' ') : 'Sauvegarde faite.', problemes.length > 0)
        })}>Sauvegarder maintenant</Bouton>
        {etat.dossier && <Bouton discret disabled={enCours} onClick={() => agir(bureau.arreterSauvegarde)}>Ne plus utiliser ce dossier</Bouton>}
      </div>
      <h3>Recharger une sauvegarde</h3>
      <div className="boutons gauche">
        <select aria-label="Sauvegarde à recharger" value="" disabled={enCours} onChange={(e) => { const { value } = e.target; choisir(async () => liste?.find((s) => s.chemin === value) ?? null) }}>
          <option value="">Choisir une date…</option>{groupe('dossier', 'Dossier de sauvegarde')}{groupe('ordinateur', 'Cet ordinateur')}
        </select>
        <Bouton disabled={enCours} onClick={() => choisir(bureau.choisirSauvegarde)}>Chercher un fichier…</Bouton>
      </div>
      <p className="aide">Sur un nouvel ordinateur : « Chercher un fichier… », puis le fichier le plus récent du dossier « Sauvegarde Soft Gestion ».</p>
      {choisie && <Confirmer titre="Recharger cette sauvegarde ?" bouton="Recharger" danger onNon={() => setChoisie(null)} onOui={() => bureau.restaurer(choisie.chemin)}
        texte={<>
          <p>Les données du logiciel redeviennent celles du <strong>{quand(choisie.date)}</strong>. L'état actuel est d'abord sauvegardé sur cet ordinateur, puis le logiciel redémarre.</p>
          {choisie.reglages.length > 0 && <dl className="repris">{choisie.reglages.map((r) => (
            <div key={r.nom}><dt>{r.nom}</dt><dd>{r.valeur || 'Aucun'}{r.actuel && r.actuel !== r.valeur && <span className="erreur">Change. Aujourd'hui : {r.actuel}</span>}</dd></div>
          ))}</dl>}
          {choisie.essai && !essai && <p className="erreur">Cette sauvegarde vient d'un essai, pas du vrai travail.</p>}
          {essai && !choisie.essai && <p>Vous êtes en mode essai : elle remplace seulement les données de l'essai. Pour reprendre le vrai travail, terminez d'abord l'essai.</p>}
        </>} />}
    </section>
  )
}
