import { create } from 'zustand'

export interface MobileComposerConfig {
  conversationId: string
  sending: boolean
  placeholder?: string
  onSend: (text: string) => Promise<boolean>
  onBack?: () => void
}

interface MobileComposerState {
  composer: MobileComposerConfig | null
  setComposer: (composer: MobileComposerConfig | null) => void
  clearIfMatch: (conversationId: string) => void
}

export const useMobileComposerStore = create<MobileComposerState>((set) => ({
  composer: null,
  setComposer: (composer) => set({ composer }),
  clearIfMatch: (conversationId) =>
    set((state) => (state.composer?.conversationId === conversationId ? { composer: null } : state)),
}))
