const {
  cloud, initCloud, getDb, findGroup, findGroupMember, getPunishmentById
} = require('./utils')

exports.main = async (event) => {
  initCloud()
  const db = getDb()
  const { OPENID } = cloud.getWXContext()
  const { punishmentId, action = 'confirm' } = event

  if (!punishmentId) return { success: false, message: '缺少 punishmentId' }

  try {
    const punishment = await getPunishmentById(db, punishmentId)
    if (!punishment) return { success: false, message: '惩罚记录不存在' }

    const group = await findGroup(db, punishment.groupId)
    const now = new Date().toISOString()

    if (action === 'complete') {
      if (punishment.openid !== OPENID) {
        return { success: false, message: '只能标记自己的惩罚' }
      }
      await db.collection('punishments').doc(punishmentId).update({
        data: { status: 'done', completedAt: now }
      })

      const membersRes = await db.collection('group_members')
        .where({ groupId: punishment.groupId, status: 'active' })
        .get()
      for (const m of membersRes.data) {
        if (m.openid === OPENID) continue
        await db.collection('messages').add({
          data: {
            toOpenid: m.openid, fromOpenid: OPENID, groupId: punishment.groupId,
            type: 'punishment_confirm',
            title: '请确认组员已完成惩罚',
            content: `有组员声称已完成大冒险：${punishment.dareContent || '请查看详情'}`,
            relatedId: punishmentId, read: false, createdAt: now
          }
        })
      }
      return { success: true, message: '已标记完成，等待组员确认', status: 'done' }
    }

    if (action === 'confirm') {
      const member = await findGroupMember(db, punishment.groupId, OPENID)
      if (!member) return { success: false, message: '你不是该小组成员' }
      if (punishment.openid === OPENID) {
        return { success: false, message: '不能确认自己的惩罚' }
      }
      if (punishment.status !== 'done' && punishment.status !== 'in_progress') {
        return { success: false, message: '该惩罚尚未完成' }
      }

      const confirmations = punishment.confirmations || []
      if (confirmations.some((c) => c.openid === OPENID)) {
        return { success: false, message: '你已确认过' }
      }

      confirmations.push({ openid: OPENID, confirmedAt: now })
      const required = punishment.requiredConfirmations || 2
      const newStatus = confirmations.length >= required ? 'confirmed' : punishment.status

      await db.collection('punishments').doc(punishmentId).update({
        data: {
          confirmations,
          status: newStatus,
          completedAt: newStatus === 'confirmed' ? now : punishment.completedAt
        }
      })

      if (newStatus === 'confirmed') {
        await db.collection('messages').add({
          data: {
            toOpenid: punishment.openid, fromOpenid: 'system', groupId: punishment.groupId,
            type: 'punishment', title: '惩罚已确认完成',
            content: '组员已确认你完成了惩罚',
            relatedId: punishmentId, read: false, createdAt: now
          }
        })
      }

      return {
        success: true,
        message: newStatus === 'confirmed' ? '惩罚已确认完成' : '确认成功',
        status: newStatus,
        confirmationCount: confirmations.length
      }
    }

    return { success: false, message: 'action 必须是 complete 或 confirm' }
  } catch (err) {
    console.error('confirmPunishment error:', err)
    return { success: false, message: err.message || '惩罚确认失败' }
  }
}
