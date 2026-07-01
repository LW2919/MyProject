const {
  cloud, initCloud, getDb, getCommand, finalizeCheckinStatus, CHECKIN_STATUS
} = require('./utils')

exports.main = async (event) => {
  initCloud()
  const db = getDb()
  const _ = getCommand()
  const { OPENID } = cloud.getWXContext()
  const { supervisionId, judgment, comment = '' } = event

  if (!supervisionId) return { success: false, message: '缺少 supervisionId' }
  if (!['pass', 'fail'].includes(judgment)) {
    return { success: false, message: 'judgment 必须是 pass 或 fail' }
  }

  try {
    let supervision = null
    try {
      const supRes = await db.collection('supervisions').doc(supervisionId).get()
      supervision = supRes.data || null
    } catch (err) {
      console.warn('supervisions doc 不存在', supervisionId, err.message)
    }
    if (!supervision) return { success: false, message: '监督任务不存在或已失效，请返回消息页重新进入' }
    if (supervision.supervisorOpenid !== OPENID) {
      return { success: false, message: '无权提交该监督任务' }
    }
    if (supervision.judgment !== null) {
      return { success: false, message: '该任务已判定' }
    }

    const now = new Date().toISOString()
    await db.collection('supervisions').doc(supervisionId).update({
      data: { judgment, comment: String(comment).trim(), judgedAt: now }
    })

    let checkin = null
    try {
      const checkinRes = await db.collection('checkins').doc(supervision.checkinId).get()
      checkin = checkinRes.data || null
    } catch (err) {
      console.warn('checkins doc 不存在', supervision.checkinId, err.message)
    }
    if (!checkin || checkin.status !== CHECKIN_STATUS.PENDING) {
      return { success: true, message: '判定已提交', finalized: false }
    }

    const allSup = await db.collection('supervisions').where({ checkinId: supervision.checkinId }).get()
    const passCount = allSup.data.filter((s) => s.judgment === 'pass').length
    const failCount = allSup.data.filter((s) => s.judgment === 'fail').length

    await db.collection('checkins').doc(supervision.checkinId).update({
      data: {
        passCount,
        failCount,
        supervisionCount: allSup.data.length
      }
    })

    const finalizeResult = await finalizeCheckinStatus(db, supervision.checkinId)

    return {
      success: true,
      message: judgment === 'pass' ? '已判定通过' : '已判定不通过',
      judgment,
      finalizeResult
    }
  } catch (err) {
    console.error('submitSupervision error:', err)
    return { success: false, message: err.message || '提交监督判定失败' }
  }
}
