// cloudfunctions/getPendingPunishmentReviews/index.js
// 完全自包含，不依赖 common 模块
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

/**
 * 获取待审核的惩罚列表（组长视角）
 * 查询 groupId 下所有 status='submitted' 的惩罚记录
 * 入参：{ groupId }
 */
exports.main = async (event) => {
  const db = cloud.database()
  const { OPENID } = cloud.getWXContext()
  const { groupId } = event || {}

  try {
    if (!groupId) return { success: false, message: '缺少 groupId' }

    // 验证是组长
    const groupRes = await db.collection('groups').where({ groupId }).limit(1).get()
    if (groupRes.data.length === 0) return { success: false, message: '小组不存在' }
    const group = groupRes.data[0]
    if (group.leaderOpenid !== OPENID) {
      return { success: false, message: '只有组长可以查看' }
    }

    // 查询待审核的惩罚（status = submitted）
    const punishRes = await db.collection('punishments')
      .where({ groupId, status: 'submitted' })
      .orderBy('submittedAt', 'desc')
      .limit(50)
      .get()

    const punishments = []

    for (const item of punishRes.data) {
      // 获取提交者信息
      let submitterName = '组员'
      let submitterAvatar = ''
      try {
        const userRes = await db.collection('users')
          .where({ openid: item.openid })
          .limit(1).get()
        if (userRes.data.length > 0) {
          submitterName = userRes.data[0].nickName || '组员'
          submitterAvatar = userRes.data[0].avatarUrl || ''
        }
      } catch (e) {}

      punishments.push({
        id: item._id,
        punishmentId: item._id,
        dareContent: item.dareContent || '完成惩罚任务',
        submitterOpenid: item.openid,
        submitterName,
        submitterAvatar: submitterAvatar || '👤',
        proofImages: item.proofImages || [],
        proofText: item.proofText || '',
        submitTime: item.submittedAt || item.updatedAt || '',
        submitTimeDisplay: formatTime(item.submittedAt || item.updatedAt),
        status: 'submitted'
      })
    }

    return { success: true, data: { punishments } }
  } catch (err) {
    console.error('[getPendingPunishmentReviews] 错误:', err)
    return { success: false, message: err.message || '获取待审核惩罚失败' }
  }
}

function formatTime(isoString) {
  if (!isoString) return ''
  try {
    const d = new Date(isoString)
    return `${d.getMonth() + 1}月${d.getDate()}日 ${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`
  } catch {
    return ''
  }
}
