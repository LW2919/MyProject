// cloudfunctions/submitPunishmentProof/index.js
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()

exports.main = async (event) => {
  const { punishmentId, proofImages, proofText } = event
  const { OPENID } = cloud.getWXContext()

  if (!punishmentId) {
    return { success: false, message: '缺少 punishmentId' }
  }

  try {
    // 查找惩罚记录
    const punishRes = await db.collection('punishments').doc(punishmentId).get()
    const punishment = punishRes.data

    if (!punishment) {
      return { success: false, message: '惩罚记录不存在' }
    }

    if (punishment.openid !== OPENID) {
      return { success: false, message: '只能提交自己的惩罚证明' }
    }

    if (punishment.status !== 'pending' && punishment.status !== 'rejected') {
      return { success: false, message: '当前状态不允许提交证明' }
    }

    const now = new Date().toISOString()

    // 更新惩罚记录
    await db.collection('punishments').doc(punishmentId).update({
      data: {
        status: 'submitted',
        proofImages: proofImages || [],
        proofText: proofText || '',
        submittedAt: now,
        updatedAt: now
      }
    })

    // 修复问题5：提交证明时通知队长
    try {
      // 获取用户昵称
      const userRes = await db.collection('users').where({ openid: OPENID }).get()
      const userName = userRes.data.length > 0 ? (userRes.data[0].nickName || '某成员') : '某成员'

      // 获取队长（role 为 leader 的成员）
      const leaderRes = await db.collection('group_members')
        .where({ groupId: punishment.groupId, role: 'leader', status: 'active' })
        .get()

      for (const leader of leaderRes.data) {
        await db.collection('messages').add({
          data: {
            toOpenid: leader.openid,
            fromOpenid: 'system',
            groupId: punishment.groupId,
            type: 'punishment_submitted',
            title: '惩罚待审核',
            content: `【${userName}】已完成惩罚，等待审核`,
            relatedId: punishmentId,
            read: false,
            createdAt: now
          }
        })
      }
    } catch (notifyErr) {
      console.error('发送提交通知失败:', notifyErr)
    }

    return {
      success: true,
      message: '提交成功，等待审核'
    }
  } catch (err) {
    console.error('提交证明失败:', err)
    return { success: false, message: err.message || '提交失败' }
  }
}