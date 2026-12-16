// Chuyển giá trị bất kỳ (null, undefined, '', chuỗi số) thành số; rỗng thì là 0
export const num = (value) => Number(value || 0)
