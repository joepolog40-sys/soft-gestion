export const nettoyerIban = (iban: string) => iban.replace(/\s/g, '').toUpperCase()

export const formaterIban = (iban: string) => nettoyerIban(iban).replace(/(.{4})(?=.)/g, '$1 ')

/** Rend le problème trouvé, ou `null` si l'IBAN convient au bulletin QR. */
export function erreurIban(iban: string): string | null {
  const net = nettoyerIban(iban)
  if (!net) return "L'IBAN manque."
  if (!/^(CH|LI)\d{2}[A-Z0-9]{17}$/.test(net)) return "L'IBAN doit commencer par CH ou LI et compter 21 caractères."
  const chiffres = (net.slice(4) + net.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55))
  let reste = 0
  for (const c of chiffres) reste = (reste * 10 + Number(c)) % 97
  if (reste !== 1) return "L'IBAN contient une faute de frappe."
  const institut = Number(net.slice(4, 9))
  if (institut >= 30000 && institut <= 31999)
    return "C'est un QR-IBAN. Il faut l'IBAN ordinaire du compte."
  return null
}
