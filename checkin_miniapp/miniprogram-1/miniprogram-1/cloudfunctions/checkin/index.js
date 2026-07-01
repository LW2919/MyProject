const {
  cloud,
  initCloud,
  getDb,
  getCommand,
  ensureUser,
  findGroup,
  findGroupMember,
  isCheckedInToday,
  isInCheckinTimeRange,
  getTodayDate,
  getYesterdayDate,
  CHECKIN_TYPE,
  CHECKIN_STATUS,
  assignSupervisionsForCheckin
} = require('./utils')

async function countTodayGroupCheckins(db, groupId, date) {
  const _ = getCommand()
  const res = await db.collection('checkins')
    .where({
      groupId,
      date,
      status: _.in([CHECKIN_STATUS.VALID, CHECKIN_STATUS.PENDING])
    })
    .field({ openid: true })
    .get()
  return new Set((res.data || []).map((item) => item.openid).filter(Boolean)).size
}

exports.main = async (event) => {
  initCloud()
  const db = getDb()
  const { OPENID } = cloud.getWXContext()

  const {
    groupId,
    textContent = '',
    imageFileId = ''
  } = event

  if (!groupId) {
    return { success: false, message: '缺少 groupId' }
  }

  try {
    const user = await ensureUser(db, OPENID, {
      nickName: event.nickName,
      avatarUrl: event.avatarUrl
    })

    const group = await findGroup(db, groupId)
    if (!group) {
      return { success: false, message: '小组不存在' }
    }

    if (group.treeStatus === 'withered') {
      return { success: false, message: '小组树木已枯萎，请联系组长处理' }
    }

    const member = await findGroupMember(db, groupId, OPENID)
    if (!member) {
      return { success: false, message: '你不是该小组成员' }
    }

    const today = getTodayDate()
    const alreadyCheckedIn = await isCheckedInToday(db, groupId, OPENID, today)
    if (alreadyCheckedIn) {
      return { success: false, message: '今天已经打过卡啦' }
    }

    const checkinType = group.checkinType || CHECKIN_TYPE.BUTTON
    let status = CHECKIN_STATUS.VALID
    let needSupervision = false
    const now = new Date().toISOString()

    if (checkinType === CHECKIN_TYPE.BUTTON) {
      if (!isInCheckinTimeRange(group.checkinTimeRange)) {
        const range = group.checkinTimeRange || {}
        return {
          success: false,
          message: `请在 ${range.start || '00:00'} ~ ${range.end || '23:59'} 内打卡`
        }
      }
    } else if (checkinType === CHECKIN_TYPE.TEXT) {
      const minLen = group.textCheckinMinLength || 20
      const content = String(textContent || '').trim()
      if (content.length < minLen) {
        return { success: false, message: `文字打卡至少 ${minLen} 字` }
      }
      status = CHECKIN_STATUS.PENDING
      needSupervision = true
    } else if (checkinType === CHECKIN_TYPE.PHOTO) {
      if (!imageFileId) {
        return { success: false, message: '请先上传打卡图片' }
      }
      status = CHECKIN_STATUS.PENDING
      needSupervision = true
    }

    const addRes = await db.collection('checkins').add({
      data: {
        groupId,
        openid: OPENID,
        date: today,
        type: checkinType,
        textContent: String(textContent || '').trim(),
        imageFileId: imageFileId || '',
        status,
        supervisionCount: 0,
        passCount: 0,
        failCount: 0,
        needSupervision,
        createdAt: now,
        validatedAt: status === CHECKIN_STATUS.VALID ? now : null
      }
    })

    if (needSupervision) {
      const assignResult = await assignSupervisionsForCheckin(db, {
        _id: addRes._id,
        groupId,
        openid: OPENID,
        date: today
      }, group)

      // 【单人小组降级】：若分配数为 0，说明只有 1 人，无需审核，自动通过
      if (assignResult.assigned === 0) {
        const nowIso = new Date().toISOString()
        await db.collection('checkins').doc(addRes._id).update({
          data: {
            status: CHECKIN_STATUS.VALID,
            needSupervision: false,
            validatedAt: nowIso
          }
        })
        // 补上 VALID 状态的连续打卡天数更新（原本只走 needSupervision=false 分支）
        const lastDate = member.lastCheckinDate
        let continuousDays = 1
        if (lastDate === getYesterdayDate()) {
          continuousDays = (member.continuousDays || 0) + 1
        }
        await db.collection('group_members').doc(member._id).update({
          data: {
            continuousDays,
            totalCheckins: (member.totalCheckins || 0) + 1,
            missedDays: 0,
            lastCheckinDate: today,
            nickName: user.nickName,
            avatarUrl: user.avatarUrl
          }
        })
        await db.collection('users').where({ openid: OPENID }).update({
          data: {
            totalCheckins: (user.totalCheckins || 0) + 1,
            updatedAt: nowIso
          }
        })
        const todayCheckedInCount = await countTodayGroupCheckins(db, groupId, today)
        return {
          success: true,
          message: '打卡成功（单人小组，自动通过）',
          status: CHECKIN_STATUS.VALID,
          needSupervision: false,
          checkinId: addRes._id,
          todayCheckedInCount
        }
      }
    }

    if (status === CHECKIN_STATUS.VALID) {
      const lastDate = member.lastCheckinDate
      let continuousDays = 1
      if (lastDate === getYesterdayDate()) {
        continuousDays = (member.continuousDays || 0) + 1
      }

      await db.collection('group_members').doc(member._id).update({
        data: {
          continuousDays,
          totalCheckins: (member.totalCheckins || 0) + 1,
          missedDays: 0,
          lastCheckinDate: today,
          nickName: user.nickName,
          avatarUrl: user.avatarUrl
        }
      })

      await db.collection('users').where({ openid: OPENID }).update({
        data: {
          totalCheckins: (user.totalCheckins || 0) + 1,
          updatedAt: now
        }
      })
    }

    const message = status === CHECKIN_STATUS.VALID
      ? '打卡成功'
      : '打卡已提交，等待组员监督确认'

    const todayCheckedInCount = await countTodayGroupCheckins(db, groupId, today)

    return {
      success: true,
      message,
      status,
      needSupervision,
      checkinId: addRes._id,
      todayCheckedInCount
    }
  } catch (err) {
    console.error('checkin error:', err)
    return { success: false, message: err.message || '打卡失败' }
  }
}
