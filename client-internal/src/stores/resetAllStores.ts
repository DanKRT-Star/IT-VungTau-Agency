import type { StoreApi, UseBoundStore } from 'zustand'
import { useAuditLogStore } from './useAuditLogStore'
import { useBoardStore } from './useBoardStore'
import { useCardStore } from './useCardStore'
import { useCustomerStore } from './useCustomerStore'
import { useInvoiceStore } from './useInvoiceStore'
import { useProjectStore } from './useProjectStore'
import { useServiceStore } from './useServiceStore'
import { useStaffStore } from './useStaffStore'
import { useStatsStore } from './useStatsStore'
import { useTargetStore } from './useTargetStore'
import { useTicketStore } from './useTicketStore'
import { useVendorStore } from './useVendorStore'
import { useWorkspaceStore } from './useWorkspaceStore'

type AnyStore = UseBoundStore<StoreApi<unknown>>

const resetSingleStore = <T>(store: UseBoundStore<StoreApi<T>>) => {
  store.setState(store.getInitialState(), true)
}

// Khóa localStorage cũ của các store từng dùng persist (chứa CCCD, MST, giá vốn)
const LEGACY_STORAGE_KEYS = ['customer-storage', 'vendor-storage', 'service-storage']

export const purgeLegacyStorage = () => {
  try {
    LEGACY_STORAGE_KEYS.forEach((key) => window.localStorage.removeItem(key))
  } catch {
    /* localStorage không khả dụng: bỏ qua */
  }
}

// Đưa mọi store dữ liệu về trạng thái ban đầu (KHÔNG gồm useAuthStore).
// Gọi khi đăng xuất để tài khoản sau không thấy dữ liệu của tài khoản trước.
// Cần zustand >= 4.5 (getInitialState).
const stores: AnyStore[] = [
  useAuditLogStore,
  useBoardStore,
  useCardStore,
  useCustomerStore,
  useInvoiceStore,
  useProjectStore,
  useServiceStore,
  useStaffStore,
  useStatsStore,
  useTargetStore,
  useTicketStore,
  useVendorStore,
  useWorkspaceStore,
]

export const resetAllStores = () => {
  stores.forEach((store) => resetSingleStore(store))
  purgeLegacyStorage()
}