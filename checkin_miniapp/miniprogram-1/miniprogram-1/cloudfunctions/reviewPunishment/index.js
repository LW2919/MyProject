// cloudfunctions/reviewPunishment/index.js
// 完全自包含，不依赖 common 模块
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

/**
 * 审核惩罚证明（通过/拒绝）
 * 入参：{ punishmentId, judgment: 'pass'|'reject', rejectReason }
 */
exports.main = async (event) => {
  const db = cloud.database()
  const { OPENID } = cloud.getWXContext()
  const { punishmentId, judgment, rejectReason } = event || {}

  if (!punishmentId) return { success: false, message: '缺少 punishmentId' }
  if (!judgment) return { success: false, message: '缺少审核结果' }

  try {
    // 查找惩罚记录
    const punishRes = await db.collection('punishments').doc(punishmentId).get()
    if (!punishRes.data) return { success: false, message: '惩罚记录不存在' }
    const punishment = punishRes.data

    // 验证是组长
    const groupRes = await db.collection('groups').where({ groupId: punishment.groupId }).limit(1).get()
    if (groupRes.data.length === 0) return { success: false, message: '小组不存在' }
    const group = groupRes.data[0]
    if (group.leaderOpenid !== OPENID) {
      return { success: false, message: '只有组长可以审核' }
    }

    const now = new Date().toISOString()
    const newStatus = judgment === 'pass' ? 'completed' : 'rejected'

    // 更新惩罚状态
    await db.collection('punishments').doc(punishmentId).update({
      data: {
        status: newStatus,
        reviewedAt: now,
        reviewerOpenid: OPENID,
        rejectReason: judgment === 'reject' ? (rejectReason || '') : '',
        updatedAt: now
      }
    })

    // 通知提交者
    const messageContent = judgment === 'pass'
      ? `你的惩罚证明已通过审核 ✅`
      : `你的惩罚证明未通过：${rejectReason || '请重新提交'}`

    await db.collection('messages').add({
      data: {
        toOpenid: punishment.openid,
        fromOpenid: OPENID,
        groupId: punishment.groupId,
        type: judgment === 'pass' ? 'punishment_approved' : 'punishment_rejected',
        title: judgment === 'pass' ? '惩罚审核通过' : '惩罚审核未通过',
        content: messageContent,
        relatedId: punishmentId,
        read: false,
        createdAt: now
      }
    })

    return {
      success: true,
      message: judgment === 'pass' ? '已通过审核' : '已拒绝',
      status: newStatus
    }
  } catch (err) {
    console.error('[reviewPunishment] 错误:', err)
    return { success: false, message: err.message || '审核失败' }
  }
}
