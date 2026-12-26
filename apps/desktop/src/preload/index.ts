import { contextBridge, ipcRenderer } from 'electron';
import { type AppInfo, type EclipseBridge, IpcChannel } from '../shared/ipc.js';

const bridge: EclipseBridge = {
  getAppInfo: () => ipcRenderer.invoke(IpcChannel.getAppInfo) as Promise<AppInfo>,
};

contextBridge.exposeInMainWorld('eclipse', bridge);
