const {
  cloud,
  initCloud,
  getDb,
  ensureUser,
  toApiPunishMode,
  getTreeStageLabel
} = require('./utils')

exports.main = async (event) => {
  initCloud()
  const db = getDb()
  const { OPENID } = cloud.getWXContext()

  const page = Math.max(1, parseInt(event.page, 10) || 1)
  const limit = Math.min(50, Math.max(1, parseInt(event.limit, 10) || 20))
  const skip = (page - 1) * limit

  try {
    await ensureUser(db, OPENID, {
      nickName: event.nickName,
      avatarUrl: event.avatarUrl
    })

    const where = { isPublic: true }
    const countRes = await db.collection('groups').where(where).count()
    const total = countRes.total

    const res = await db.collection('groups')
      .where(where)
      .orderBy('createdAt', 'desc')
      .skip(skip)
      .limit(limit)
      .get()

    const groups = res.data.map((g) => ({
      groupId: g.groupId,
      groupName: g.name,
      icon: g.icon || '🌳',
      tags: g.tags || [],
      memberCount: g.memberCount || 0,
      maxMembers: g.maxMembers || 8,
      punishMode: toApiPunishMode(g.punishMode || 'mild'),
      treeLevel: g.treeLevel || 0,
      treeStatus: getTreeStageLabel(g.treeLevel || 0),
      createdAt: g.createdAt || ''
    }))

    return {
      success: true,
      data: {
        groups,
        total,
        hasMore: skip + groups.length < total
      }
    }
  } catch (err) {
    console.error('getPublicGroups error:', err)
    return { success: false, message: err.message || '获取公开小组失败' }
  }
}
