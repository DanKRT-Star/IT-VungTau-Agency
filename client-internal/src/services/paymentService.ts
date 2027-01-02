import api from './axios'
import type { PaginatedResponse } from '../types/pagination'

export type PaymentTransactionStatus = 'MATCHED' | 'MISMATCH' | 'UNMATCHED' | 'ALREADY_PAID'

export interface BankConfigInfo {
  bankName: string
  bankBin?: string
  accountNo: string
  accountName: string
}

export interface PaymentAvailability {
  autoQrConfigured: boolean
  autoQrEnabled: boolean
  monthKey: string
  monthlyUsed: number
  monthlyLimit: number
  remaining: number
  disabledReason: string
  dynamicBank: BankConfigInfo | null
  staticBank: BankConfigInfo
}

export interface PaymentTransaction {
  _id: string
  provider: 'SEPAY'
  providerTxId: string
  vnMonthKey: string
  transferType: 'in' | 'out'
  transferAmount: number
  gateway: string
  accountNumber: string
  subAccount: string
  referenceCode: string
  content: string
  extractedCode: string
  transactionDate: string | null
  status: PaymentTransactionStatus
  note: string
  invoiceId: string | null
  invoiceNumber: string
  resolvedBy: { _id: string; displayName: string } | null
  resolvedAt: string | null
  resolveNote: string
  createdAt: string
}

export interface PaymentTransactionQuery {
  page?: number
  pageSize?: number
  status?: string
  monthKey?: string
}

export const paymentService = {
  fetchStatus: async (): Promise<PaymentAvailability> => {
    const res = await api.get('/payments/status')
    return res.data.data
  },

  fetchTransactionsPage: async (
    params: PaymentTransactionQuery
  ): Promise<PaginatedResponse<PaymentTransaction>> => {
    const res = await api.get('/payments/transactions', { params })
    return {
      data: res.data.data || [],
      pagination: res.data.pagination,
    }
  },

  resolveTransaction: async (
    id: string,
    note: string
  ): Promise<{
    _id: string
    resolvedAt: string
    resolveNote: string
    resolvedBy: { _id: string; displayName: string }
  }> => {
    const res = await api.patch(`/payments/transactions/${id}/resolve`, { note })
    return res.data.data
  },
}
