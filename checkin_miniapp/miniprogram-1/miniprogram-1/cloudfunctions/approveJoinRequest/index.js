const {
  cloud,
  initCloud,
  getDb,
  ensureUser,
  findGroup,
  findGroupMember,
  isGroupLeader,
  isGroupFull,
  findPendingJoinRequest,
  addActiveMemberToGroup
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
      return { success: false, message: '只有组长可以批准加入申请' }
    }

    if (isGroupFull(group)) {
      return { success: false, message: '小组已满员，无法批准新成员' }
    }

    const request = await findPendingJoinRequest(db, groupId, applicantOpenid)
    if (!request) {
      return { success: false, message: '未找到该用户的待审核申请' }
    }

    const existing = await findGroupMember(db, groupId, applicantOpenid)
    if (existing) {
      await db.collection('group_join_requests').doc(request._id).update({
        data: { status: 'approved', reviewedAt: new Date().toISOString(), reviewedBy: OPENID }
      })
      return { success: true, message: '该用户已在小组中' }
    }

    const applicantUser = await ensureUser(db, applicantOpenid, {
      nickName: request.applicantName,
      avatarUrl: request.applicantAvatar
    })

    await addActiveMemberToGroup(db, group, applicantUser, applicantOpenid)

    const now = new Date().toISOString()
    await db.collection('group_join_requests').doc(request._id).update({
      data: { status: 'approved', reviewedAt: now, reviewedBy: OPENID }
    })

    await db.collection('messages').add({
      data: {
        toOpenid: applicantOpenid,
        fromOpenid: OPENID,
        groupId,
        type: 'join_approved',
        title: '加入申请已通过',
        content: `你已成功加入「${group.name}」`,
        relatedId: groupId,
        read: false,
        createdAt: now
      }
    })

    return { success: true, message: '已批准加入' }
  } catch (err) {
    console.error('approveJoinRequest error:', err)
    return { success: false, message: err.message || '批准加入失败' }
  }
}
