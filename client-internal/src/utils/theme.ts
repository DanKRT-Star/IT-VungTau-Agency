export type Theme = 'dark' | 'light'

const THEME_STORAGE_KEY = 'it-vungtau-theme'

// localStorage có thể ném lỗi (chế độ riêng tư, người dùng chặn dữ liệu trang web).
// getSavedTheme chạy ngay lúc khởi động nên nếu không bắt lỗi thì cả ứng dụng sẽ không hiển thị được.
export function getSavedTheme(): Theme {
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) === 'light' ? 'light' : 'dark'
  } catch {
    return 'dark'
  }
}

export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme)
  } catch {
    // Không lưu được lựa chọn giao diện: vẫn áp dụng cho phiên hiện tại
  }
}