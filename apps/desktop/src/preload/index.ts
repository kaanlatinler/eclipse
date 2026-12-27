import { contextBridge, ipcRenderer } from 'electron';
import {
  type EclipseBridge,
  INVITATION_ARRIVED,
  IpcChannel,
  MUTE_PRESSED,
  NOTIFICATION_CLICKED,
} from '../shared/ipc.js';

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
  getDesktopSettings: () => ipcRenderer.invoke(IpcChannel.getDesktopSettings),
  changeDesktopSettings: (change) => ipcRenderer.invoke(IpcChannel.changeDesktopSettings, change),
  setUnread: (count) => ipcRenderer.invoke(IpcChannel.setUnread, count),
  takeInvitation: () => ipcRenderer.invoke(IpcChannel.takeInvitation),
  onInvitation: (callback) => {
    ipcRenderer.on(INVITATION_ARRIVED, () => {
      callback();
    });
  },
  onMutePressed: (callback) => {
    ipcRenderer.on(MUTE_PRESSED, () => {
      callback();
    });
  },
  listScreens: () => ipcRenderer.invoke(IpcChannel.listScreens),
  chooseScreen: (id) => ipcRenderer.invoke(IpcChannel.chooseScreen, id),
  saveFile: (url) => ipcRenderer.invoke(IpcChannel.saveFile, url),
};

contextBridge.exposeInMainWorld('eclipse', bridge);
