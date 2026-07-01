const { cloud, initCloud, getDb, ensureUser } = require('./utils')

exports.main = async (event) => {
  initCloud()
  const db = getDb()
  const { OPENID } = cloud.getWXContext()
  const { limit = 20, skip = 0, unreadOnly = false, type = '' } = event

  try {
    await ensureUser(db, OPENID)

    const where = { toOpenid: OPENID }
    if (unreadOnly) where.read = false
    if (type) where.type = type

    const res = await db.collection('messages')
      .where(where)
      .limit(100)
      .get()

    const sorted = res.data
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(Number(skip) || 0, (Number(skip) || 0) + Math.min(Number(limit) || 20, 50))

    const unreadRes = await db.collection('messages')
      .where({ toOpenid: OPENID, read: false })
      .count()

    return {
      success: true,
      messages: sorted,
      count: sorted.length,
      unreadCount: unreadRes.total
    }
  } catch (err) {
    console.error('getMessages error:', err)
    return { success: false, message: err.message || '获取消息失败', messages: [] }
  }
}
