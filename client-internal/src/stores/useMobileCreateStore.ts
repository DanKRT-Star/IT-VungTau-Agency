import { create } from 'zustand'

export interface MobileCreateAction {
  label: string
  onTrigger: () => void
}

interface MobileCreateState {
  action: MobileCreateAction | null
  setAction: (action: MobileCreateAction | null) => void
}

export const useMobileCreateStore = create<MobileCreateState>((set) => ({
  action: null,
  setAction: (action) => set({ action }),
}))
