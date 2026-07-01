const {
  cloud,
  initCloud,
  getDb,
  ensureUser,
  findGroup,
  findGroupMember,
  isGroupLeader
} = require('./utils')

exports.main = async (event) => {
  initCloud()
  const db = getDb()
  const { OPENID } = cloud.getWXContext()

  const { groupId, newLeaderOpenid } = event

  if (!groupId || !newLeaderOpenid) {
    return { success: false, message: '缺少 groupId 或 newLeaderOpenid' }
  }

  try {
    await ensureUser(db, OPENID)
    const group = await findGroup(db, groupId)
    if (!group) {
      return { success: false, message: '小组不存在' }
    }

    if (!isGroupLeader(group, OPENID)) {
      return { success: false, message: '只有组长可以转让组长' }
    }

    if (newLeaderOpenid === OPENID) {
      return { success: false, message: '你已经是组长' }
    }

    const newLeader = await findGroupMember(db, groupId, newLeaderOpenid)
    if (!newLeader) {
      return { success: false, message: '新组长必须是小组内的活跃成员' }
    }

    const currentLeader = await findGroupMember(db, groupId, OPENID)
    const now = new Date().toISOString()

    await db.collection('groups').doc(group._id).update({
      data: {
        leaderOpenid: newLeaderOpenid,
        updatedAt: now
      }
    })

    if (currentLeader) {
      await db.collection('group_members').doc(currentLeader._id).update({
        data: { role: 'member' }
      })
    }

    await db.collection('group_members').doc(newLeader._id).update({
      data: { role: 'leader' }
    })

    await db.collection('messages').add({
      data: {
        toOpenid: newLeaderOpenid,
        fromOpenid: OPENID,
        groupId,
        type: 'leader_transferred',
        title: '你已成为新组长',
        content: `「${group.name}」的组长身份已转让给你`,
        relatedId: groupId,
        read: false,
        createdAt: now
      }
    })

    return { success: true, message: '已转让组长' }
  } catch (err) {
    console.error('transferLeader error:', err)
    return { success: false, message: err.message || '转让组长失败' }
  }
}
