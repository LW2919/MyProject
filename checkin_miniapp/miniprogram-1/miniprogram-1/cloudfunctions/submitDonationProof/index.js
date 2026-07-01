const {
  cloud, initCloud, getDb, findGroup, getPunishmentById
} = require('./utils')

exports.main = async (event) => {
  initCloud()
  const db = getDb()
  const { OPENID } = cloud.getWXContext()
  const { punishmentId, donationProofFileId, donationAmount = 0 } = event

  if (!punishmentId) return { success: false, message: '缺少 punishmentId' }
  if (!donationProofFileId) return { success: false, message: '请上传捐款证明图片' }

  try {
    const punishment = await getPunishmentById(db, punishmentId)
    if (!punishment) return { success: false, message: '惩罚记录不存在' }
    if (punishment.openid !== OPENID) return { success: false, message: '只能提交自己的证明' }
    if (punishment.type !== 'donation') return { success: false, message: '该惩罚不是捐款类型' }
    if (punishment.status === 'confirmed') {
      return { success: false, message: '惩罚已确认完成' }
    }

    const group = await findGroup(db, punishment.groupId)
    const now = new Date().toISOString()

    await db.collection('punishments').doc(punishmentId).update({
      data: {
        donationProofFileId,
        donationAmount: Number(donationAmount) || 0,
        status: 'done',
        completedAt: now
      }
    })

    if (group) {
      await db.collection('messages').add({
        data: {
          toOpenid: group.leaderOpenid, fromOpenid: OPENID, groupId: punishment.groupId,
          type: 'punishment_confirm',
          title: '有组员提交了捐款证明',
          content: '请确认该捐款惩罚是否有效',
          relatedId: punishmentId, read: false, createdAt: now
        }
      })
    }

    return {
      success: true,
      message: '捐款证明已提交，等待组长确认',
      status: 'done'
    }
  } catch (err) {
    console.error('submitDonationProof error:', err)
    return { success: false, message: err.message || '提交捐款证明失败' }
  }
}
