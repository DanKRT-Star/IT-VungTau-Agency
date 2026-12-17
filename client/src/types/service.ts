import type { Vendor } from "./vendor"

export interface ServicePackage {
  _id?: string
  vendorId: Vendor | string
  packageName: string
  activeProjectCount?: number
  costPrice: number
  sellingPrice: number
  vatRate: number
  unitPeriod: 'MONTH' | 'YEAR'
}

export interface ServicePackageItem extends ServicePackage {
  _id: string
  service: {
    _id: string
    name: string
    code: string
  }
}

export interface ServiceCatalog {
  _id: string
  name: string
  code: string
  description?: string
  packages: ServicePackage[]
}