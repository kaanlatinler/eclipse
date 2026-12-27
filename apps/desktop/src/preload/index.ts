import { contextBridge, ipcRenderer } from 'electron';
import { type EclipseBridge, IpcChannel } from '../shared/ipc.js';

const bridge: EclipseBridge = {
  getAppInfo: () => ipcRenderer.invoke(IpcChannel.getAppInfo),
  signIn: (credentials) => ipcRenderer.invoke(IpcChannel.signIn, credentials),
  signOut: () => ipcRenderer.invoke(IpcChannel.signOut),
  getAccessToken: (options = { renew: false }) =>
    ipcRenderer.invoke(IpcChannel.getAccessToken, options),
  saveFile: (url) => ipcRenderer.invoke(IpcChannel.saveFile, url),
};

contextBridge.exposeInMainWorld('eclipse', bridge);
