// État des modules : retards, failles connues et support d'Electron. Ne change rien. À lancer après `npm ci`.
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const { dependencies, devDependencies } = JSON.parse(readFileSync('package.json', 'utf8'))
// Rangés avec les outils dans package.json, mais livrés avec le logiciel.
const LIVRES = new Set([...Object.keys(dependencies), 'electron', 'react', 'react-dom', 'lucide-react'])
/** Electron ne soutient que ses trois dernières versions majeures. */
const SOUTENUES = 3

/** `npm outdated` et `npm audit` finissent en erreur dès qu'ils trouvent quelque chose : seule compte la réponse. */
function npm(...args) {
  const { stdout } = spawnSync(process.execPath, [process.env.npm_execpath, ...args, '--json'], { encoding: 'utf8', maxBuffer: 1e8 })
  const reponse = JSON.parse(stdout || '{}')
  if (reponse.error) throw new Error(`npm ${args[0]} : ${reponse.error.summary || reponse.error.code}`)
  return reponse
}
const nombres = (v) => v.split('-')[0].split('.').map(Number)
const plusRecente = (a, b) => {
  const [x, y] = [nombres(a), nombres(b)]
  const i = x.findIndex((n, j) => n !== y[j])
  return i >= 0 && x[i] > y[i]
}
const jour = (iso) => new Date(iso).toLocaleDateString('fr-CH')
const lignes = (liste, vide) => console.log(liste.length ? liste.map((l) => `- ${l}`).join('\n') : vide)

if (!process.env.npm_execpath) throw new Error('À lancer avec « npm run etat ».')

console.log('## Electron')
const sorties = npm('view', 'electron', 'time')
const actuelle = JSON.parse(readFileSync('node_modules/electron/package.json', 'utf8')).version
const majeure = nombres(actuelle)[0]
const stables = Object.keys(sorties).filter((v) => /^\d+\.\d+\.\d+$/.test(v))
const derniere = Math.max(...stables.map((v) => nombres(v)[0]))
const reste = SOUTENUES - 1 - (derniere - majeure)
console.log(`Version ${actuelle}. Dernière version majeure : ${derniere}, sortie le ${jour(sorties[`${derniere}.0.0`])}.`)
console.log(reste < 0 ? `PLUS SOUTENUE depuis la sortie de la version ${majeure + SOUTENUES}.`
  : reste === 0 ? `DERNIÈRE PÉRIODE DE SUPPORT : elle finit à la sortie de la version ${majeure + SOUTENUES}.`
    : `Soutenue jusqu'à la sortie de la version ${majeure + SOUTENUES}.`)

console.log('\n## Retards')
lignes(Object.entries(npm('outdated')).filter(([, m]) => m.current && plusRecente(m.latest, m.current))
  .map(([nom, m]) => `${nom} : ${m.current} → ${m.latest}${LIVRES.has(nom) ? ' (livré)' : ''}`), 'Aucun.')

console.log('\n## Failles connues')
const failles = npm('audit').vulnerabilities
// Sans les outils, npm ne garde que les modules de `dependencies` et ce qu'ils utilisent.
const livrees = npm('audit', '--omit=dev').vulnerabilities
lignes(Object.values(failles).map((f) => {
  const causes = f.via.filter((v) => typeof v === 'object').map((v) => v.url)
  const livre = f.name in livrees || LIVRES.has(f.name)
  return `${f.name} : ${f.severity}, ${livre ? 'LIVRÉ avec le logiciel' : 'outil de fabrication'}${causes.length ? `\n  ${causes.slice(0, 3).join('\n  ')}` : ''}${causes.length > 3 ? `\n  et ${causes.length - 3} autres` : ''}`
}), 'Aucune.')
