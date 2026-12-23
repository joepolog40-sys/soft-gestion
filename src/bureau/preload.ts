import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { EtatMiseAJour, EtatSecours, Pont } from './pont'

const pont: Pont = {
  appeler: (groupe, nom, args) => ipcRenderer.invoke('api', groupe, nom, args),
  surEtatSecours: (action) => {
    const ecouter = (_: IpcRendererEvent, etat: EtatSecours) => action(etat)
    ipcRenderer.on('etat-secours', ecouter)
    return () => ipcRenderer.off('etat-secours', ecouter)
  },
  surEtatMiseAJour: (action) => {
    const ecouter = (_: IpcRendererEvent, etat: EtatMiseAJour) => action(etat)
    ipcRenderer.on('etat-mise-a-jour', ecouter)
    return () => ipcRenderer.off('etat-mise-a-jour', ecouter)
  },
  surFermeture: (action) => {
    const ecouter = () => void action().finally(() => ipcRenderer.send('pret-a-fermer'))
    ipcRenderer.on('fermeture', ecouter)
    return () => ipcRenderer.off('fermeture', ecouter)
  },
}

contextBridge.exposeInMainWorld('pont', pont)
