// cloudfunctions/leaveGroup/index.js
// 完全自包含，不依赖 common 模块
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

/**
 * 成员主动退出小组
 * 入参：{ groupId }
 * 组长不能退出，必须先转让组长身份
 */
exports.main = async (event) => {
  const db = cloud.database()
  const _ = db.command
  const { OPENID } = cloud.getWXContext()
  const { groupId } = event || {}

  if (!groupId) return { success: false, message: '缺少 groupId' }

  try {
    // 1. 查找小组
    const groupRes = await db.collection('groups').where({ groupId }).limit(1).get()
    if (groupRes.data.length === 0) return { success: false, message: '小组不存在' }
    const group = groupRes.data[0]

    // 2. 查找当前用户在小组中的记录
    const memberRes = await db.collection('group_members')
      .where({ groupId, openid: OPENID, status: 'active' })
      .limit(1).get()
    if (memberRes.data.length === 0) return { success: false, message: '你不是该小组成员' }
    const member = memberRes.data[0]

    // 3. 组长不能退出
    if (member.role === 'leader') {
      return { success: false, message: '组长不能退出，请先「转让组长」或「解散小组」' }
    }

    const now = new Date().toISOString()

    // 4. 将成员状态改为离开
    await db.collection('group_members').doc(member._id).update({
      data: { status: 'left', leftAt: now }
    })

    // 5. 减少小组人数
    await db.collection('groups').where({ groupId }).update({
      data: { memberCount: _.inc(-1), updatedAt: now }
    })

    // 6. 减少用户的 totalGroups
    const userRes = await db.collection('users').where({ openid: OPENID }).limit(1).get()
    if (userRes.data[0] && (userRes.data[0].totalGroups || 0) > 0) {
      await db.collection('users').where({ openid: OPENID }).update({
        data: { totalGroups: _.inc(-1), updatedAt: now }
      })
    }

    // 7. 通知组长（如果有）
    if (group.leaderOpenid) {
      await db.collection('messages').add({
        data: {
          toOpenid: group.leaderOpenid,
          fromOpenid: OPENID,
          groupId,
          type: 'member_left',
          title: '成员退出小组',
          content: `「${member.nickName || '组员'}」退出了「${group.name}」`,
          relatedId: groupId,
          read: false,
          createdAt: now
        }
      })
    }

    // 8. 清理全局缓存
    getApp().clearGroupCache(groupId)
    getApp().emit('groupDataChanged', { groupId, source: 'leaveGroup' })

    return { success: true, message: '已退出小组' }
  } catch (err) {
    console.error('[leaveGroup] 错误:', err)
    return { success: false, message: err.message || '退出失败' }
  }
}
