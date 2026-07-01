const {
  cloud,
  initCloud,
  getDb,
  getCommand,
  ensureUser,
  findGroup,
  findGroupMember,
  isGroupFull,
  findPendingJoinRequest,
  notifyLeaderJoinRequest,
  addActiveMemberToGroup
} = require('./utils')

exports.main = async (event) => {
  initCloud()
  const db = getDb()
  const { OPENID } = cloud.getWXContext()

  const { inviteCode, groupId } = event

  if (!inviteCode && !groupId) {
    return { success: false, message: '请提供 inviteCode 或 groupId' }
  }

  try {
    const user = await ensureUser(db, OPENID, {
      nickName: event.nickName,
      avatarUrl: event.avatarUrl
    })

    let group = null
    if (groupId) {
      group = await findGroup(db, groupId)
    } else {
      const code = String(inviteCode).trim().toUpperCase()
      const res = await db.collection('groups').where({ inviteCode: code }).limit(1).get()
      group = res.data[0]
    }

    if (!group) {
      return { success: false, message: '小组不存在或邀请码无效' }
    }

    const existing = await findGroupMember(db, group.groupId, OPENID)
    if (existing) {
      return {
        success: true,
        message: '你已在该小组中',
        groupId: group.groupId,
        groupName: group.name
      }
    }

    // 通过 groupId 加入公开小组：走申请审核流程
    if (groupId && !inviteCode) {
      if (!group.isPublic) {
        return { success: false, message: '该小组不公开，请使用邀请码加入' }
      }

      if (isGroupFull(group)) {
        return { success: false, message: '小组已满员' }
      }

      const pending = await findPendingJoinRequest(db, group.groupId, OPENID)
      if (pending) {
        return { success: true, message: '申请已发送，等待组长审核' }
      }

      const now = new Date().toISOString()
      await db.collection('group_join_requests').add({
        data: {
          groupId: group.groupId,
          applicantOpenid: OPENID,
          applicantName: user.nickName,
          applicantAvatar: user.avatarUrl || '',
          status: 'pending',
          applyTime: now,
          reviewedAt: null,
          reviewedBy: null
        }
      })

      await notifyLeaderJoinRequest(db, group, user)

      return { success: true, message: '申请已发送，等待组长审核' }
    }

    // 邀请码加入：直接入组
    if (isGroupFull(group)) {
      return { success: false, message: '小组已满员' }
    }

    const result = await addActiveMemberToGroup(db, group, user, OPENID)

    return {
      success: true,
      message: '加入成功',
      groupId: result.groupId,
      groupName: result.groupName,
      inviteCode: result.inviteCode
    }
  } catch (err) {
    console.error('joinGroup error:', err)
    return { success: false, message: err.message || '加入小组失败' }
  }
}
