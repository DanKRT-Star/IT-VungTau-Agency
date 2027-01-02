import type { StoreApi, UseBoundStore } from 'zustand'
import { useMobileComposerStore } from './useMobileComposerStore'
import { useMobileSearchStore } from './useMobileSearchStore'

type AnyStore = UseBoundStore<StoreApi<unknown>>

const LEGACY_STORAGE_KEYS = ['portal-auth-storage']

export const purgeLegacyPortalStorage = () => {
  try {
    LEGACY_STORAGE_KEYS.forEach((key) => window.localStorage.removeItem(key))
  } catch {
    /* localStorage không khả dụng */
  }
}

const getStores = (): AnyStore[] => [useMobileComposerStore, useMobileSearchStore]

// Reset toàn bộ store UI/trạng thái phụ của portal (KHÔNG gồm usePortalAuthStore).
// Đọc danh sách store bên trong hàm (lazy) để tránh lỗi TDZ khi import vòng.
export const resetAllPortalStores = () => {
  getStores().forEach((store) => {
    store.setState(store.getInitialState(), true)
  })
  purgeLegacyPortalStorage()
}
