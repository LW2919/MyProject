const {
  cloud, initCloud, getDb, findGroup,
  assignSupervisionsForCheckin, CHECKIN_STATUS
} = require('./utils')

exports.main = async (event) => {
  initCloud()
  const db = getDb()
  const { checkinId, groupId, date } = event

  try {
    if (checkinId) {
      const checkinRes = await db.collection('checkins').doc(checkinId).get()
      const checkin = checkinRes.data
      if (!checkin) return { success: false, message: '打卡记录不存在' }
      if (checkin.status !== CHECKIN_STATUS.PENDING) {
        return { success: false, message: '该打卡不需要监督' }
      }
      const group = await findGroup(db, checkin.groupId)
      if (!group) return { success: false, message: '小组不存在' }
      const result = await assignSupervisionsForCheckin(db, checkin, group)
      return { success: true, ...result }
    }

    if (groupId) {
      const _ = db.command
      const where = { groupId, status: CHECKIN_STATUS.PENDING, needSupervision: true }
      if (date) where.date = date
      const pendingRes = await db.collection('checkins').where(where).limit(50).get()
      const group = await findGroup(db, groupId)
      if (!group) return { success: false, message: '小组不存在' }

      const results = []
      for (const checkin of pendingRes.data) {
        results.push({
          checkinId: checkin._id,
          ...(await assignSupervisionsForCheckin(db, checkin, group))
        })
      }
      return { success: true, assignedTasks: results.length, results }
    }

    return { success: false, message: '请提供 checkinId 或 groupId' }
  } catch (err) {
    console.error('assignSupervisions error:', err)
    return { success: false, message: err.message || '分配监督任务失败' }
  }
}
