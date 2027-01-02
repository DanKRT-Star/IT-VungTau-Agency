import { Trash2 } from 'lucide-react'
import type { ServiceCatalog, ServicePackage } from '../../../types/service'
import type { TicketType } from '../../../types/ticket'
import type { Vendor } from '../../../types/vendor'
import { formatVND } from '../../../utils/format'
import { buildPreviewDomainName, periodLabel, resolveVendor } from '../../../utils/projectDraft'
import { PackagePicker } from '../../Project/draft/PackagePicker'
import type { CatalogItemDraft, CatalogPackageOption } from './types'

interface Props {
  type: Extract<TicketType, 'PROJECT_CREATE' | 'SERVICE_ADD'>
  services: ServiceCatalog[]
  otherServices: ServiceCatalog[]
  domainService: ServiceCatalog | null
  domainPackages: ServicePackage[]
  vendors: Vendor[]
  domainChoiceSelected: boolean
  hasExistingDomain: boolean
  domainBaseName: string
  domainDuration: number
  domainKeyword: string
  domainEntry?: CatalogItemDraft
  proposedProjectName: string
  proposedDevFee: number
  catalogItems: CatalogItemDraft[]
  allCatalogPackages: CatalogPackageOption[]
  estimatedCatalogTotal: number
  isDomainPackage: (pkgId: string) => boolean
  onChooseDomainMode: (alreadyHasDomain: boolean) => void
  onDomainNameChange: (value: string) => void
  onDomainDurationChange: (raw: string) => void
  onDomainKeywordChange: (value: string) => void
  onSelectDomainPackage: (pkg: ServicePackage) => void
  onProposedDevFeeChange: (fee: number) => void
  onCatalogItemsChange: (
    updater: CatalogItemDraft[] | ((prev: CatalogItemDraft[]) => CatalogItemDraft[])
  ) => void
  onSyncDomainDuration: (duration: number) => void
}

export function CatalogServiceSection({
  type,
  services,
  otherServices,
  domainService,
  domainPackages,
  vendors,
  domainChoiceSelected,
  hasExistingDomain,
  domainBaseName,
  domainDuration,
  domainKeyword,
  domainEntry,
  proposedProjectName,
  proposedDevFee,
  catalogItems,
  allCatalogPackages,
  estimatedCatalogTotal,
  isDomainPackage,
  onChooseDomainMode,
  onDomainNameChange,
  onDomainDurationChange,
  onDomainKeywordChange,
  onSelectDomainPackage,
  onProposedDevFeeChange,
  onCatalogItemsChange,
  onSyncDomainDuration,
}: Props) {
  return (
    <div className="space-y-4 rounded-xl border border-line bg-subtle/40 p-4">
      <h3 className="text-xs font-semibold tracking-wider text-fg-soft uppercase">
        {type === 'PROJECT_CREATE' ? 'Thông tin dự án & gói dự kiến' : 'Gói dịch vụ đề xuất thêm'}
      </h3>

      {type === 'PROJECT_CREATE' && (
        <div className="space-y-4">
          <fieldset>
            <legend className="mb-2 text-xs font-medium text-fg-soft">
              Khách hàng đã có tên miền chưa? *
            </legend>
            <div className="grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                aria-pressed={domainChoiceSelected && hasExistingDomain}
                onClick={() => onChooseDomainMode(true)}
                className={`rounded-lg border p-3 text-left text-sm transition-colors ${
                  domainChoiceSelected && hasExistingDomain
                    ? 'border-success bg-success/10 font-semibold text-success'
                    : 'border-line bg-surface hover:bg-hover/40'
                }`}
              >
                Có sẵn tên miền
                <span className="mt-1 block text-xs font-normal text-fg-muted">
                  Nhập tên miền đang sử dụng
                </span>
              </button>
              <button
                type="button"
                aria-pressed={domainChoiceSelected && !hasExistingDomain}
                onClick={() => onChooseDomainMode(false)}
                className={`rounded-lg border p-3 text-left text-sm transition-colors ${
                  domainChoiceSelected && !hasExistingDomain
                    ? 'border-success bg-success/10 font-semibold text-success'
                    : 'border-line bg-surface hover:bg-hover/40'
                }`}
              >
                Chưa có tên miền
                <span className="mt-1 block text-xs font-normal text-fg-muted">
                  Chọn tên website và gói tên miền
                </span>
              </button>
            </div>
          </fieldset>

          {domainChoiceSelected && hasExistingDomain && (
            <div className="rounded-xl border border-line bg-surface/70 p-3.5">
              <label className="label" htmlFor="ticket-existing-domain">
                Tên miền hiện có *
              </label>
              <input
                id="ticket-existing-domain"
                value={proposedProjectName}
                onChange={(e) => onDomainNameChange(e.target.value)}
                placeholder="VD: example.com hoặc shop-abc.vn"
                className="field"
              />
              <p className="mt-1 text-xs text-fg-muted">
                Định dạng: tên miền có ít nhất một dấu chấm, không có khoảng trắng.
              </p>
            </div>
          )}

          {domainChoiceSelected && !hasExistingDomain && (
            <div className="space-y-3 rounded-xl border border-line bg-surface/70 p-3.5">
              <div>
                <label className="label" htmlFor="ticket-domain-base">
                  Tên website mong muốn *
                </label>
                <input
                  id="ticket-domain-base"
                  value={domainBaseName}
                  onChange={(e) => onDomainNameChange(e.target.value)}
                  placeholder="VD: shop-abc"
                  className="field"
                />
                <p className="mt-1 text-xs text-fg-muted">
                  Tên website chỉ gồm chữ không dấu, số và dấu gạch ngang ở giữa; không có khoảng
                  trắng hay ký tự đặc biệt.
                </p>
                {proposedProjectName && domainEntry && (
                  <p className="mt-1 text-xs font-medium text-success">
                    Tên miền hoàn chỉnh: {proposedProjectName}
                  </p>
                )}
              </div>

              {!domainService ? (
                <p className="alert-warning py-2 text-xs">
                  Chưa tìm thấy dịch vụ tên miền trong danh mục dịch vụ.
                </p>
              ) : (
                <>
                  <div className="grid gap-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
                    <div>
                      <label htmlFor="ticket-domain-duration" className="label">
                        Thời lượng
                      </label>
                      <input
                        id="ticket-domain-duration"
                        type="number"
                        min={1}
                        max={120}
                        value={domainDuration}
                        onChange={(e) => onDomainDurationChange(e.target.value)}
                        className="field tabular-nums"
                      />
                    </div>
                    <div>
                      <label htmlFor="ticket-domain-search" className="label">
                        Tìm gói tên miền
                      </label>
                      <input
                        id="ticket-domain-search"
                        type="search"
                        value={domainKeyword}
                        onChange={(e) => onDomainKeywordChange(e.target.value)}
                        placeholder="Tìm theo nhà cung cấp hoặc đuôi miền..."
                        className="field"
                      />
                    </div>
                  </div>

                  {domainPackages.length === 0 ? (
                    <p className="py-4 text-center text-xs text-fg-muted">
                      Không có gói tên miền phù hợp.
                    </p>
                  ) : (
                    <div className="grid max-h-64 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
                      {domainPackages.map((pkg, index) => {
                        const selected = Boolean(pkg._id && domainEntry?.packageId === pkg._id)
                        return (
                          <button
                            key={pkg._id || index}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => onSelectDomainPackage(pkg)}
                            className={`rounded-lg border bg-subtle/60 p-3 text-left text-xs transition ${
                              selected
                                ? 'border-success bg-success/10 ring-1 ring-success/40'
                                : 'border-line hover:border-warning/60'
                            }`}
                          >
                            <span className="font-semibold text-success">
                              {resolveVendor(vendors, pkg.vendorId).name}
                            </span>
                            <div className="mt-2 truncate text-sm font-bold text-fg">
                              {buildPreviewDomainName(domainBaseName, pkg.packageName)}
                            </div>
                            <div className="mt-2 flex justify-between text-fg-muted">
                              <span>
                                {formatVND(pkg.sellingPrice)} / {periodLabel(pkg.unitPeriod)}
                              </span>
                              <span>{selected ? 'Đã chọn' : 'Chọn gói'}</span>
                            </div>
                          </button>
                        )
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          <div className="sm:max-w-xs">
            <label className="label" htmlFor="ticket-dev-fee">
              Phí làm web dự kiến (VNĐ)
            </label>
            <input
              id="ticket-dev-fee"
              type="number"
              min={0}
              value={proposedDevFee}
              onChange={(e) => onProposedDevFeeChange(Math.max(0, Number(e.target.value) || 0))}
              className="field tabular-nums"
            />
          </div>
        </div>
      )}

      <div className="space-y-2 border-t border-line pt-3">
        <h4 className="text-xs font-semibold text-fg-soft">
          {type === 'PROJECT_CREATE'
            ? 'Chọn dịch vụ bổ sung từ danh mục (tùy chọn)'
            : 'Chọn gói từ danh mục'}
        </h4>
        <PackagePicker
          services={type === 'PROJECT_CREATE' ? otherServices : services}
          vendorNameOf={(vendorId) => resolveVendor(vendors, vendorId).name}
          isAdded={(_serviceId, pkg) =>
            Boolean(pkg._id && catalogItems.some((item) => item.packageId === pkg._id))
          }
          onAdd={(_service, pkg, options) => {
            const pkgId = pkg._id
            if (!pkgId) return
            onCatalogItemsChange((prev) =>
              prev.some((item) => item.packageId === pkgId)
                ? prev
                : [...prev, { packageId: pkgId, duration: options.duration }]
            )
          }}
        />
      </div>

      {catalogItems.length > 0 && (
        <div className="space-y-2 border-t border-line pt-3">
          <h4 className="text-xs font-semibold text-fg-soft">
            Gói đã chọn ({catalogItems.length})
          </h4>
          {catalogItems.map((entry, idx) => {
            const pkg = allCatalogPackages.find((p) => p.packageId === entry.packageId)
            if (!pkg) return null
            const locked = type === 'PROJECT_CREATE' && isDomainPackage(entry.packageId)
            const displayName = entry.packageName || pkg.packageName
            return (
              <div
                key={`${entry.packageId}-${idx}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-xs"
              >
                <span className="min-w-0 flex-1 font-medium text-fg">
                  {pkg.serviceName} · {displayName}
                </span>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={120}
                    value={entry.duration}
                    onChange={(e) => {
                      const val = Math.min(
                        120,
                        Math.max(1, Math.floor(Number(e.target.value) || 1))
                      )
                      if (locked) onSyncDomainDuration(val)
                      onCatalogItemsChange((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, duration: val } : row))
                      )
                    }}
                    className="field w-16 px-2 py-1 tabular-nums"
                  />
                  <span className="text-fg-muted">{periodLabel(pkg.unitPeriod)}</span>
                  {locked ? (
                    <span className="rounded bg-success/10 px-1.5 py-0.5 text-[11px] font-medium text-success">
                      Bắt buộc
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        onCatalogItemsChange((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="text-danger hover:opacity-80"
                      aria-label="Xóa dòng"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      <div className="flex items-center justify-between border-t border-line pt-2 text-xs">
        <span className="text-fg-muted">
          Giá chỉ là tạm tính; giá chính thức lấy từ danh mục khi thực hiện.
        </span>
        <strong className="text-sm text-success tabular-nums">
          Tạm tính: {formatVND(estimatedCatalogTotal)}
        </strong>
      </div>
    </div>
  )
}
