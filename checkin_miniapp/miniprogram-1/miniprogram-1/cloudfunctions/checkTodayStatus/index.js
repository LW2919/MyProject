const {
  cloud,
  initCloud,
  getDb,
  getCommand,
  ensureUser,
  findGroup,
  findGroupMember,
  isCheckedInToday,
  getTodayDate,
  CHECKIN_STATUS
} = require('./utils')

exports.main = async (event) => {
  initCloud()
  const db = getDb()
  const _ = getCommand()
  const { OPENID } = cloud.getWXContext()

  const { groupId } = event
  if (!groupId) {
    return { success: false, message: '缺少 groupId', hasCheckedIn: false }
  }

  try {
    await ensureUser(db, OPENID)

    const group = await findGroup(db, groupId)
    if (!group) {
      return { success: false, message: '小组不存在', hasCheckedIn: false }
    }

    const member = await findGroupMember(db, groupId, OPENID)
    if (!member) {
      return { success: false, message: '你不是该小组成员', hasCheckedIn: false }
    }

    const targetDate = event.date || getTodayDate()
    const res = await db.collection('checkins')
      .where({
        groupId,
        openid: OPENID,
        date: targetDate,
        status: _.in([CHECKIN_STATUS.VALID, CHECKIN_STATUS.PENDING])
      })
      .limit(1)
      .get()

    const record = res.data[0]
    const hasCheckedIn = !!record
    let checkinStatus = record?.status || null
    let statusText = ''

    if (checkinStatus === CHECKIN_STATUS.VALID) {
      statusText = '已打卡'
    } else if (checkinStatus === CHECKIN_STATUS.PENDING) {
      statusText = '已提交，等待监督确认'
    }

    return {
      success: true,
      hasCheckedIn,
      checkinStatus,
      statusText,
      date: targetDate
    }
  } catch (err) {
    console.error('checkTodayStatus error:', err)
    return { success: false, message: err.message || '查询失败', hasCheckedIn: false }
  }
}
