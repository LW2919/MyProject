const { cloud, initCloud, getDb, ensureUser } = require('./utils')

exports.main = async (event) => {
  initCloud()
  const db = getDb()
  const { OPENID } = cloud.getWXContext()
  const { groupId = '', status = '' } = event

  try {
    await ensureUser(db, OPENID)

    const where = { openid: OPENID }
    if (groupId) where.groupId = groupId
    if (status) where.status = status

    const res = await db.collection('punishments')
      .where(where)
      .limit(50)
      .get()

    // 归一化：确保每条记录都有 missDate 字段（兼容 date 字段的老记录）
    const punishments = res.data
      .map((item) => ({
        ...item,
        missDate: item.missDate || item.date || ''
      }))
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))

    return { success: true, punishments, count: punishments.length }
  } catch (err) {
    console.error('getMyPunishments error:', err)
    return { success: false, message: err.message || '获取惩罚列表失败', punishments: [] }
  }
}
