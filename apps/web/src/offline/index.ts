/**
 * Entry of the offline-tours lane into the web app.
 *
 * The app shell needs two things from here: call `startOffline()` once on
 * launch, and render `<OfflineApp />` wherever the saved-tour library should
 * appear. Everything else is for screens that read a saved tour themselves:
 * `openTour` and `readPackJson` return the active pack and its documents from
 * device storage, `packAssetUrl` gives URLs the service worker answers from
 * the pack (map and terrain tiles), `subscribe` reports changes.
 */
export {
  cancelDownload,
  checkTour,
  dropTransfer,
  loadCatalog,
  loadLibrary,
  openTour,
  packAssetUrl,
  readDeviceState,
  readPackJson,
  removeAllTours,
  removeTour,
  saveRequestFor,
  saveBuiltTour,
  saveTour,
  startOffline,
  subscribe,
} from './client.ts';
export type { CatalogTour, DeviceState, LibraryRow, SaveRequest } from './client.ts';
export { PACK_PATHS, readBulletin, readMapDescriptor } from './pack-documents.ts';
export type { MapDescriptor, PackBulletin } from './pack-documents.ts';
export { OfflineApp } from './ui/OfflineApp.tsx';
