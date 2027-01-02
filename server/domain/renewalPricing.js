import { toIdString } from '#utils/ids.js'

// Giá áp dụng cho một lần gia hạn: lấy giá HIỆN TẠI của gói trong danh mục dịch vụ.
// Giá đã lưu trên gói của dự án (item.*) là giá lúc mua, chỉ sửa được qua API cập nhật dự án
// và không bị đổi khi gia hạn. Không tìm được gói phù hợp thì dùng giá của gói trong dự án.
export const pickRenewalPricing = (item, packages = []) => {
  const fallback = {
    costPrice: item.costPrice,
    sellingPrice: item.sellingPrice,
    vatRate: item.vatRate,
    source: 'PROJECT_ITEM',
  }

  const catalogPackage = item.packageId
    ? packages.find((pkg) => String(pkg._id) === String(item.packageId))
    : // Dữ liệu cũ chưa có packageId: đối chiếu theo tên gói và nhà cung cấp
      packages.find(
        (pkg) =>
          pkg.packageName === item.packageName &&
          toIdString(pkg.vendorId) === toIdString(item.vendorId)
      )

  // Giá của gói tính theo kỳ (tháng/năm): khác kỳ với gói trong dự án thì không so sánh được.
  // Danh mục đổi nhà cung cấp của gói thì giá vốn mới không thuộc nhà cung cấp mà gói trong dự án đang ghi
  // (sổ cái và thống kê theo nhà cung cấp sẽ lệch), nên giữ giá của gói trong dự án.
  if (
    !catalogPackage ||
    catalogPackage.unitPeriod !== item.durationUnit ||
    toIdString(catalogPackage.vendorId) !== toIdString(item.vendorId)
  ) {
    return fallback
  }

  return {
    costPrice: catalogPackage.costPrice,
    sellingPrice: catalogPackage.sellingPrice,
    vatRate: catalogPackage.vatRate ?? item.vatRate,
    source: 'CATALOG',
  }
}
