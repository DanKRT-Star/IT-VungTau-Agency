import type { ServiceCatalog } from '../../types/service'
import { formatVND } from '../../utils/format'
import { Reveal } from '../Animation/Reveal'
import { DataTable, Td, Tr } from '../ui/DataTable'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs'

interface Props {
  vendorName: string
  vendorServices: ServiceCatalog[]
  activeTab: string
  onTabChange: (value: string) => void
}

export function VendorServicesSection({
  vendorName,
  vendorServices,
  activeTab,
  onTabChange,
}: Props) {
  const totalPackages = vendorServices.reduce((acc, s) => acc + s.packages.length, 0)

  return (
    <div className="surface p-6">
      <div className="mb-4 border-b border-ink-700 pb-3">
        <h2 className="text-base font-semibold text-mist-100">
          Gói Dịch Vụ Của Nhà Cung Cấp ({totalPackages})
        </h2>
        <p className="mt-0.5 text-xs text-mist-400">
          Danh sách các loại dịch vụ và bảng giá do {vendorName} cung cấp.
        </p>
      </div>

      {vendorServices.length === 0 ? (
        <div className="py-8 text-center text-sm text-mist-400">
          Nhà cung cấp này chưa có gói dịch vụ nào trong hệ thống.
        </div>
      ) : (
        <Tabs value={activeTab} onValueChange={onTabChange} className="w-full">
          <TabsList
            variant="line"
            className="mb-4 h-fit! w-full justify-start overflow-x-auto overflow-y-hidden rounded-none border-b border-ink-700 bg-transparent p-0"
          >
            {vendorServices.map((service) => (
              <TabsTrigger
                key={service._id}
                value={service._id}
                className="h-auto! shrink-0 gap-2 whitespace-nowrap px-3.5 py-2 text-sm font-medium text-mist-400 hover:text-mist-100 data-[state=active]:text-rev data-active:text-rev after:bottom-0!"
              >
                {service.name} ({service.packages.length})
              </TabsTrigger>
            ))}
          </TabsList>

          {vendorServices.map((service) => (
            <TabsContent key={service._id} value={service._id} className="pt-2">
              <Reveal>
                <DataTable
                  columns={[
                    { label: 'Tên gói' },
                    { label: 'Thời hạn' },
                    { label: 'Giá vốn (Cost)', align: 'right' },
                    { label: 'Giá bán (Selling)', align: 'right' },
                    { label: 'Thuế VAT', align: 'right' },
                  ]}
                >
                  {service.packages.map((pkg, i) => (
                    <Tr key={pkg._id || i} index={i}>
                      <Td className="font-medium text-mist-100">{pkg.packageName}</Td>
                      <Td className="text-mist-300">
                        1 {pkg.unitPeriod === 'YEAR' ? 'Năm' : 'Tháng'}
                      </Td>
                      <Td align="right" className="text-mist-300 tabular-nums">
                        {formatVND(pkg.costPrice)}
                      </Td>
                      <Td align="right" className="font-semibold text-rev tabular-nums">
                        {formatVND(pkg.sellingPrice)}
                      </Td>
                      <Td align="right" className="text-mist-400 tabular-nums">
                        {pkg.vatRate || 0}%
                      </Td>
                    </Tr>
                  ))}
                </DataTable>
              </Reveal>
            </TabsContent>
          ))}
        </Tabs>
      )}
    </div>
  )
}