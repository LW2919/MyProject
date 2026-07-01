const {
  cloud,
  initCloud,
  getDb,
  ensureUser,
  findGroup,
  isGroupLeader,
  findPendingJoinRequest
} = require('./utils')

exports.main = async (event) => {
  initCloud()
  const db = getDb()
  const { OPENID } = cloud.getWXContext()

  const { groupId, applicantOpenid } = event

  if (!groupId || !applicantOpenid) {
    return { success: false, message: '缺少 groupId 或 applicantOpenid' }
  }

  try {
    await ensureUser(db, OPENID)
    const group = await findGroup(db, groupId)
    if (!group) {
      return { success: false, message: '小组不存在' }
    }

    if (!isGroupLeader(group, OPENID)) {
      return { success: false, message: '只有组长可以拒绝加入申请' }
    }

    const request = await findPendingJoinRequest(db, groupId, applicantOpenid)
    if (!request) {
      return { success: false, message: '未找到该用户的待审核申请' }
    }

    const now = new Date().toISOString()
    await db.collection('group_join_requests').doc(request._id).update({
      data: { status: 'rejected', reviewedAt: now, reviewedBy: OPENID }
    })

    await db.collection('messages').add({
      data: {
        toOpenid: applicantOpenid,
        fromOpenid: OPENID,
        groupId,
        type: 'join_rejected',
        title: '加入申请未通过',
        content: `组长未通过你加入「${group.name}」的申请`,
        relatedId: groupId,
        read: false,
        createdAt: now
      }
    })

    return { success: true, message: '已拒绝申请' }
  } catch (err) {
    console.error('rejectJoinRequest error:', err)
    return { success: false, message: err.message || '拒绝申请失败' }
  }
}
