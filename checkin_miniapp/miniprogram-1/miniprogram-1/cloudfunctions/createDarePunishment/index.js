// cloudfunctions/createDarePunishment/index.js
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()

exports.main = async (event) => {
  const { groupId, habitId, missDate, dareContent } = event
  const { OPENID } = cloud.getWXContext()

  if (!groupId || !missDate) {
    return { success: false, message: '缺少必要参数 groupId 或 missDate' }
  }

  // 如果没有传入 dareContent，从小组的 adventureList 随机抽取（兜底逻辑）
  let finalContent = dareContent
  if (!finalContent) {
    try {
      const groupRes = await db.collection('groups').doc(groupId).get()
      const list = groupRes.data.adventureList || []
      if (list.length > 0) {
        const randomIndex = Math.floor(Math.random() * list.length)
        finalContent = list[randomIndex].name
      } else {
        return { success: false, message: '小组没有设置冒险内容' }
      }
    } catch (err) {
      return { success: false, message: '获取小组冒险列表失败' }
    }
  }

  // 生成惩罚ID
  const punishmentId = 'punish_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6)

  // 保存到 punishments 集合
  try {
    const now = new Date().toISOString()
    await db.collection('punishments').add({
      data: {
        _id: punishmentId,
        openid: OPENID,
        groupId: groupId,
        habitId: habitId,
        missDate: missDate,
        date: missDate,            // 与 dailySettlement 双写，兼容两套查询
        dareContent: finalContent,
        status: 'pending',          // pending -> submitted -> approved / rejected
        createdAt: now,
        expireTime: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString()
      }
    })

    // 修复问题5：惩罚生成时，通知全组成员
    try {
      // 获取用户昵称
      const userRes = await db.collection('users').where({ openid: OPENID }).get()
      const userName = userRes.data.length > 0 ? (userRes.data[0].nickName || '某成员') : '某成员'

      // 获取全组成员
      const membersRes = await db.collection('group_members')
        .where({ groupId: groupId, status: 'active' })
        .get()

      for (const member of membersRes.data) {
        await db.collection('messages').add({
          data: {
            toOpenid: member.openid,
            fromOpenid: 'system',
            groupId: groupId,
            type: 'punishment_generated',
            title: '惩罚通知',
            content: `【${userName}】因缺卡抽中惩罚：${finalContent}`,
            relatedId: punishmentId,
            read: false,
            createdAt: now
          }
        })
      }
    } catch (notifyErr) {
      console.error('发送惩罚生成通知失败:', notifyErr)
      // 通知失败不影响主流程
    }

    return {
      success: true,
      punishmentId: punishmentId,
      dareContent: finalContent
    }
  } catch (err) {
    console.error('保存失败:', err)
    return { success: false, message: err.message }
  }
}
