const {
  cloud,
  initCloud,
  getDb,
  getCommand,
  ensureUser,
  findGroup,
  findGroupMember,
  isGroupLeader
} = require('./utils')

exports.main = async (event) => {
  initCloud()
  const db = getDb()
  const _ = getCommand()
  const { OPENID } = cloud.getWXContext()

  const { groupId, memberOpenid } = event

  if (!groupId || !memberOpenid) {
    return { success: false, message: '缺少 groupId 或 memberOpenid' }
  }

  try {
    await ensureUser(db, OPENID)
    const group = await findGroup(db, groupId)
    if (!group) {
      return { success: false, message: '小组不存在' }
    }

    if (!isGroupLeader(group, OPENID)) {
      return { success: false, message: '只有组长可以移出成员' }
    }

    if (memberOpenid === OPENID) {
      return { success: false, message: '不能移出自己，请使用转让组长或解散小组' }
    }

    const target = await findGroupMember(db, groupId, memberOpenid)
    if (!target) {
      return { success: false, message: '该成员不在小组中' }
    }

    if (target.role === 'leader') {
      return { success: false, message: '不能移出组长，请先转让组长身份' }
    }

    const now = new Date().toISOString()

    await db.collection('group_members').doc(target._id).update({
      data: {
        status: 'removed',
        leftAt: now
      }
    })

    await db.collection('groups').where({ groupId }).update({
      data: {
        memberCount: _.inc(-1),
        updatedAt: now
      }
    })

    const userRes = await db.collection('users').where({ openid: memberOpenid }).limit(1).get()
    if (userRes.data[0] && (userRes.data[0].totalGroups || 0) > 0) {
      await db.collection('users').where({ openid: memberOpenid }).update({
        data: {
          totalGroups: _.inc(-1),
          updatedAt: now
        }
      })
    }

    await db.collection('messages').add({
      data: {
        toOpenid: memberOpenid,
        fromOpenid: OPENID,
        groupId,
        type: 'member_removed',
        title: '你已被移出小组',
        content: `组长已将你移出「${group.name}」`,
        relatedId: groupId,
        read: false,
        createdAt: now
      }
    })

    return { success: true, message: '已移出成员' }
  } catch (err) {
    console.error('removeMember error:', err)
    return { success: false, message: err.message || '移出成员失败' }
  }
}
