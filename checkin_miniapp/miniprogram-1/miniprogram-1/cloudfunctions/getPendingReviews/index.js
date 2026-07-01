const {
  cloud,
  initCloud,
  getDb,
  ensureUser,
  findGroup,
  isGroupLeader,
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

    if (!isGroupLeader(group, OPENID)) {
      return { success: false, message: '只有组长可以查看待审核申请' }
    }

    const res = await db.collection('group_join_requests')
      .where({ groupId, status: 'pending' })
      .orderBy('applyTime', 'desc')
      .limit(50)
      .get()

    const applications = res.data.map((item) => ({
      applicantOpenid: item.applicantOpenid,
      applicantName: item.applicantName || '新用户',
      applicantAvatar: formatMemberAvatar(item.applicantAvatar),
      applyTime: item.applyTime
    }))

    return {
      success: true,
      data: { applications }
    }
  } catch (err) {
    console.error('getPendingReviews error:', err)
    return { success: false, message: err.message || '获取待审核列表失败' }
  }
}
