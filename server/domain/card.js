export const calculateCardProgress = (tasks = []) => {
  const total = tasks.length
  const completed = tasks.filter((t) => t.isDone).length
  const percentage = total === 0 ? 0 : Math.round((completed / total) * 100)
  return { total, completed, percentage }
}

export const serializeCard = (card, commentCount = undefined) => {
  const data = typeof card.toObject === 'function' ? card.toObject() : card
  const tasks = (data.tasks || []).map((task) => ({
    _id: task._id,
    title: task.title,
    isDone: task.isDone,
    assignee: task.assigneeId || null,
    createdBy: task.createdBy || null,
    completedAt: task.completedAt || null,
    completedBy: task.completedBy || null,
    createdAt: task.createdAt,
  }))

  return {
    _id: data._id,
    workspaceId: data.workspaceId,
    boardId: data.boardId,
    columnId: data.columnId,
    title: data.title,
    description: data.description || '',
    deadline: data.deadline || null,
    estimate: data.estimate ?? null,
    completedAt: data.completedAt || null,
    hasPreviousCompletion: Boolean(data.previousCompletion?.completedAt),
    order: data.order,
    assignees: data.assignees || [],
    tasks,
    progress: calculateCardProgress(tasks),
    ...(commentCount !== undefined ? { commentCount } : {}),
    createdBy: data.createdBy || null,
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
  }
}

export const serializeComment = (comment) => {
  const data = typeof comment.toObject === 'function' ? comment.toObject() : comment
  return {
    _id: data._id,
    cardId: data.cardId,
    author: data.authorId || null,
    authorProjectRole: data.authorProjectRole,
    content: data.content,
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
  }
}