const {
  cloud,
  initCloud,
  getDb,
  ensureUser,
  findGroup,
  formatMemberAvatar
} = require('./utils')

exports.main = async (event) => {
  initCloud()
  const db = getDb()
  const { OPENID } = cloud.getWXContext()

  const { groupId } = event
  if (!groupId) {
    return { success: false, message: '缺少 groupId' }
  }

  try {
    await ensureUser(db, OPENID)

    const group = await findGroup(db, groupId)
    if (!group) {
      return { success: false, message: '小组不存在' }
    }

    const res = await db.collection('group_members')
      .where({ groupId, status: 'active' })
      .limit(50)
      .get()

    const members = res.data
      .sort((a, b) => (b.continuousDays || 0) - (a.continuousDays || 0))
      .map((item) => ({
      openid: item.openid,
      nickName: item.nickName || '队友',
      continuousDays: item.continuousDays || 0,
      avatar: formatMemberAvatar(item.avatarUrl),
      role: item.role || 'member'
    }))

    return { success: true, members }
  } catch (err) {
    console.error('getMembers error:', err)
    return { success: false, message: err.message || '获取成员失败', members: [] }
  }
}
