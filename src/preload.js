import '@smartspectra/node-sdk/preload';
import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('bioKeyApi', {
  hasApiKey: () => ipcRenderer.invoke('hyb:has-api-key'),
  getApiKeyStatus: () => ipcRenderer.invoke('hyb:get-api-key-status'),
  saveApiKey: (key) => ipcRenderer.invoke('hyb:save-api-key', key),
  clearApiKey: () => ipcRenderer.invoke('hyb:clear-api-key'),
  openPortal: () => ipcRenderer.invoke('hyb:open-presage-portal'),
});
