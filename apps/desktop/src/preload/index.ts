import { contextBridge, ipcRenderer } from 'electron';
import { type EclipseBridge, IpcChannel, NOTIFICATION_CLICKED } from '../shared/ipc.js';

const bridge: EclipseBridge = {
  getAppInfo: () => ipcRenderer.invoke(IpcChannel.getAppInfo),
  signIn: (credentials) => ipcRenderer.invoke(IpcChannel.signIn, credentials),
  signOut: () => ipcRenderer.invoke(IpcChannel.signOut),
  getAccessToken: (options = { renew: false }) =>
    ipcRenderer.invoke(IpcChannel.getAccessToken, options),
  getIdleSeconds: () => ipcRenderer.invoke(IpcChannel.getIdleSeconds),
  showNotification: (notification) => ipcRenderer.invoke(IpcChannel.showNotification, notification),
  onNotificationClick: (callback) => {
    // Without the event, which would hand the page more than the ID.
    ipcRenderer.on(NOTIFICATION_CLICKED, (_event, id: string) => {
      callback(id);
    });
  },
  listScreens: () => ipcRenderer.invoke(IpcChannel.listScreens),
  chooseScreen: (id) => ipcRenderer.invoke(IpcChannel.chooseScreen, id),
  saveFile: (url) => ipcRenderer.invoke(IpcChannel.saveFile, url),
};

contextBridge.exposeInMainWorld('eclipse', bridge);
