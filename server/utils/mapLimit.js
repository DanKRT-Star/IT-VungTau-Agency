// Chạy fn cho từng phần tử nhưng tối đa `limit` tác vụ cùng lúc; kết quả giữ đúng thứ tự đầu vào
export const mapLimit = async (items, limit, fn) => {
  const results = new Array(items.length)
  let next = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++
      results[index] = await fn(items[index])
    }
  })
  await Promise.all(workers)
  return results
}
