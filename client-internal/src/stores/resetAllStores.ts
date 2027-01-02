import type { StoreApi, UseBoundStore } from 'zustand'
import { useTicketConfigStore } from '../hooks/useTicketConfig'
import { useAuditLogStore } from './useAuditLogStore'
import { useBoardStore } from './useBoardStore'
import { useCardStore } from './useCardStore'
import { useCustomerStore } from './useCustomerStore'
import { useInvoiceStore } from './useInvoiceStore'
import { useMobileComposerStore } from './useMobileComposerStore'
import { useMobileCreateStore } from './useMobileCreateStore'
import { useMobileSearchStore } from './useMobileSearchStore'
import { useProjectStore } from './useProjectStore'
import { useServiceStore } from './useServiceStore'
import { useStaffStore } from './useStaffStore'
import { useStatsStore } from './useStatsStore'
import { useTargetStore } from './useTargetStore'
import { useTicketStore } from './useTicketStore'
import { useVendorStore } from './useVendorStore'
import { useWorkspaceStore } from './useWorkspaceStore'

type AnyStore = UseBoundStore<StoreApi<unknown>>

const resetSingleStore = (store: AnyStore) => {
  const state = store.getState()
  if (
    state &&
    typeof state === 'object' &&
    'reset' in state &&
    typeof (state as { reset?: unknown }).reset === 'function'
  ) {
    ;(state as { reset: () => void }).reset()
    return
  }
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

// Đưa mọi store dữ liệu & trạng thái UI toàn cục về trạng thái ban đầu (KHÔNG gồm useAuthStore).
// Gọi khi đăng xuất / phiên hết hạn để tài khoản sau không thấy dữ liệu cũ và hủy các bộ đếm request.
// Lưu ý: đọc danh sách store bên trong hàm (lazy) để tránh lỗi TDZ do import vòng với axios -> useAuthStore.
const getStores = (): AnyStore[] => [
  useAuditLogStore,
  useBoardStore,
  useCardStore,
  useCustomerStore,
  useInvoiceStore,
  useMobileComposerStore,
  useMobileCreateStore,
  useMobileSearchStore,
  useProjectStore,
  useServiceStore,
  useStaffStore,
  useStatsStore,
  useTargetStore,
  useTicketConfigStore,
  useTicketStore,
  useVendorStore,
  useWorkspaceStore,
]

export const resetAllStores = () => {
  getStores().forEach((store) => resetSingleStore(store))
  purgeLegacyStorage()
}