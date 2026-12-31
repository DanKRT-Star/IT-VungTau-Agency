import {
  MessageCircle as IconMessageCircle,
  TicketCheck as IconTicketCheck,
  Trash2 as IconTrash2,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import type { z } from 'zod'
import { Reveal } from '../components/Animation/Reveal'
import { CustomerInfoCard } from '../components/Customer/CustomerInfoCard'
import { CustomerPortalAccountCard } from '../components/Customer/CustomerPortalAccountCard'
import { CustomerProjectsSection } from '../components/Customer/CustomerProjectsSection'
import { CustomerStatsCards } from '../components/Customer/CustomerStatsCards'
import { CancelItemModal } from '../components/Project/CancelItemModal'
import { RenewItemModal } from '../components/Project/RenewItemModal'
import { UndoCancelItemModal } from '../components/Project/UndoCancelItemModal'
import { TicketCreateModal } from '../components/Ticket/TicketCreateModal'
import { customerDetailSchema } from '../schemas/forms'
import { usePermissions } from '../hooks/usePermissions'
import { useTicketConfig } from '../hooks/useTicketConfig'
import { useMobileCreateAction } from '../hooks/useMobileCreateAction'
import { useAuthStore } from '../stores/useAuthStore'
import { useCustomerStore } from '../stores/useCustomerStore'
import { useProjectStore } from '../stores/useProjectStore'
import { buildSupportStaffIds } from '../utils/supportStaff'
import { getProjectPermissions } from '../utils/projectPermissions'
import type { Project, ProjectServiceItem } from '../types/project'

type CustomerDetailValues = z.infer<typeof customerDetailSchema>

const getProjectProfit = (project: Project): number => {
  const fin = project.financials
  if (!fin) return 0
  if (typeof fin.estimatedProfit === 'number') return fin.estimatedProfit

  const revenueExVat = fin.serviceSellingExVat ?? 0
  const costExVat = (fin.serviceCostTotal ?? 0) + (project.websiteDevCost ?? 0)
  const discountExVat = fin.discountExVat ?? 0
  return revenueExVat - costExVat - discountExVat
}

export function CustomerDetailPage() {
  const { id: customerId } = useParams<{ id: string }>()
  const navigate = useNavigate()

  const currentUser = useAuthStore((s) => s.user)
  const {
    canManageCustomers: canEdit,
    canDeleteCustomers: canDelete,
    canViewAllCustomers: canAssignSupport,
    canManageCustomerAccounts,
    canCreateTickets,
    canViewProjects,
  } = usePermissions()

  const {
    customers,
    fetchCustomerById,
    updateCustomer,
    deleteCustomer,
    grantPortalAccount,
    resetPortalPassword,
    updatePortalAccountStatus,
    clearError: clearCustomerError,
    loading: customerLoading,
    error: customerError,
  } = useCustomerStore()
  const { projects, fetchProjects, undoCancelServiceItem, error: projectError } =
    useProjectStore()
  const { requireServiceTicket } = useTicketConfig()

  const [isEditingInfo, setIsEditingInfo] = useState(false)
  const [showCreateTicket, setShowCreateTicket] = useState(false)

  useMobileCreateAction(
    canCreateTickets ? 'Tạo ticket hộ khách' : null,
    canCreateTickets ? () => setShowCreateTicket(true) : null
  )
  const [modalTarget, setModalTarget] = useState<{
    type: 'renew' | 'cancel' | 'undo-cancel'
    projectId: string
    item: ProjectServiceItem
  } | null>(null)

  useEffect(() => {
    if (customerId) fetchCustomerById(customerId)
  }, [customerId, fetchCustomerById])

  useEffect(() => {
    if (canViewProjects) fetchProjects()
  }, [canViewProjects, fetchProjects])

  const customer = useMemo(
    () => customers.find((c) => c._id === customerId) || null,
    [customers, customerId]
  )

  const customerProjects = useMemo(() => {
    if (!customerId) return []
    return projects.filter((p) => {
      const pid =
        typeof p.customerId === 'object' && p.customerId !== null ? p.customerId._id : p.customerId
      return String(pid) === String(customerId)
    })
  }, [projects, customerId])

  const { totalRevenue, totalProfit } = useMemo(() => {
    let revenue = 0
    let profit = 0
    for (const p of customerProjects) {
      if (p.status === 'CANCELLED' || p.status === 'DRAFT') continue
      revenue += p.financials?.grandTotal ?? 0
      profit += getProjectProfit(p)
    }
    return { totalRevenue: revenue, totalProfit: profit }
  }, [customerProjects])

  const error = customerError || projectError

  const saveCustomerInfo = async (values: CustomerDetailValues) => {
    if (!customer) return
    const lockPortalEmail = Boolean(customer.username) && !canManageCustomerAccounts
    await updateCustomer(customer._id, {
      customerType: values.customerType,
      fullName: values.fullName,
      phone: values.phone,
      ...(lockPortalEmail ? {} : { email: values.email }),
      address: values.address.trim(),
      cccd: values.cccd,
      taxCode: values.taxCode,
      representativeName: values.representativeName,
      representativePhone: values.representativePhone,
      ...(canAssignSupport && values.pmId && values.salesId
        ? { supportStaffIds: buildSupportStaffIds(values.pmId, values.salesId) }
        : {}),
    })
    if (!useCustomerStore.getState().error) setIsEditingInfo(false)
  }

  const handleDeleteCustomer = async () => {
    if (!customer) return
    if (!window.confirm(`Bạn có chắc chắn muốn xóa khách hàng "${customer.fullName}"?`)) return
    await deleteCustomer(customer._id)
    if (!useCustomerStore.getState().error) navigate('/customers')
  }

  const handleUndoCancel = async (projectId: string, item: ProjectServiceItem) => {
    if (!item._id) return
    if (requireServiceTicket) {
      setModalTarget({ type: 'undo-cancel', projectId, item })
      return
    }
    if (window.confirm(`Bỏ yêu cầu hủy gói "${item.packageName}"?`)) {
      await undoCancelServiceItem(projectId, item._id)
    }
  }

  if (!customer && customerLoading) {
    return (
      <div className="space-y-5" role="status" aria-label="Đang tải thông tin khách hàng">
        <div className="shimmer h-36 rounded-2xl" />
        <div className="shimmer h-56 rounded-2xl" />
      </div>
    )
  }

  if (!customer) {
    return (
      <div className="surface p-8 text-center">
        <p className="text-sm text-fg-soft">
          {customerError || 'Không tìm thấy thông tin khách hàng.'}
        </p>
        <button
          type="button"
          onClick={() => navigate('/customers')}
          className="mt-3 text-xs font-semibold text-success hover:underline"
        >
          ← Quay lại danh sách Khách hàng
        </button>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => navigate('/customers')}
          className="inline-flex items-center text-xs font-medium text-fg-muted transition-colors hover:text-fg"
        >
          ← Quay lại danh sách Khách hàng
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => navigate(`/chat?customerId=${customer._id}`)}
            className="gap-1.5 btn btn-ghost"
            title="Nhắn tin nhóm với khách hàng"
          >
            <IconMessageCircle className="size-4 shrink-0" aria-hidden />
            <span className="max-sm:sr-only">Nhắn tin nhóm</span>
          </button>
          {canCreateTickets && (
            <button
              type="button"
              onClick={() => setShowCreateTicket(true)}
              className="hidden gap-1.5 btn btn-soft md:inline-flex"
              title="Tạo ticket hộ khách"
            >
              <IconTicketCheck className="size-4 shrink-0" aria-hidden />
              <span className="max-sm:sr-only">Tạo ticket hộ</span>
            </button>
          )}
          {canDelete && (
            <button type="button" onClick={handleDeleteCustomer} className="gap-1.5 btn btn-danger" title={'Xóa khách hàng'}>
              <IconTrash2 className="size-4 shrink-0" aria-hidden />
              <span className="max-sm:sr-only">Xóa khách hàng</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div role="alert" className="alert-error">
          {error}
        </div>
      )}

      <Reveal>
        <CustomerInfoCard
          customer={customer}
          projectCount={customerProjects.length}
          isEditing={isEditingInfo}
          loading={customerLoading}
          onStartEdit={canEdit ? () => setIsEditingInfo(true) : undefined}
          onCancelEdit={() => setIsEditingInfo(false)}
          onSave={saveCustomerInfo}
        />
      </Reveal>

      <Reveal>
        <CustomerPortalAccountCard
          customer={customer}
          canManage={canManageCustomerAccounts}
          loading={customerLoading}
          error={customerError}
          onClearError={clearCustomerError}
          onGrant={async (username, password) =>
            Boolean(await grantPortalAccount(customer._id, { username, password }))
          }
          onResetPassword={(newPassword) =>
            resetPortalPassword(customer._id, { newPassword })
          }
          onToggleStatus={(portalEnabled) =>
            updatePortalAccountStatus(customer._id, portalEnabled)
          }
        />
      </Reveal>

      <Reveal>
        <CustomerStatsCards
          totalRevenue={totalRevenue}
          totalProfit={totalProfit}
          projectCount={customerProjects.length}
        />
      </Reveal>

      <CustomerProjectsSection
        projects={customerProjects}
        canEditProject={(project) => getProjectPermissions(project, currentUser).canEdit}
        onRenewItem={(projectId, item) =>
          setModalTarget({ type: 'renew', projectId, item })
        }
        onCancelItem={(projectId, item) =>
          setModalTarget({ type: 'cancel', projectId, item })
        }
        onUndoCancelItem={handleUndoCancel}
      />

      {modalTarget?.type === 'renew' && (
        <RenewItemModal
          key={modalTarget.item._id}
          projectId={modalTarget.projectId}
          item={modalTarget.item}
          onClose={() => setModalTarget(null)}
        />
      )}
      {modalTarget?.type === 'cancel' && (
        <CancelItemModal
          key={modalTarget.item._id}
          projectId={modalTarget.projectId}
          item={modalTarget.item}
          onClose={() => setModalTarget(null)}
        />
      )}
      {modalTarget?.type === 'undo-cancel' && (
        <UndoCancelItemModal
          key={modalTarget.item._id}
          projectId={modalTarget.projectId}
          item={modalTarget.item}
          onClose={() => setModalTarget(null)}
        />
      )}
      {showCreateTicket && (
        <TicketCreateModal
          defaultCustomerId={customer._id}
          onClose={() => setShowCreateTicket(false)}
          onCreated={(ticketId) => navigate(`/tickets/${ticketId}`)}
        />
      )}
    </div>
  )
}
