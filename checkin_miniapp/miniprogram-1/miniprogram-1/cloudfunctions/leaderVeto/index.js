const {
  cloud, initCloud, getDb, getCommand, findGroup, findGroupMember,
  applyValidCheckinStats, CHECKIN_STATUS
} = require('./utils')

exports.main = async (event) => {
  initCloud()
  const db = getDb()
  const _ = getCommand()
  const { OPENID } = cloud.getWXContext()
  const { action = 'veto', checkinId, approve, groupId = '' } = event

  try {
    if (action === 'list') {
      const groupsRes = await db.collection('groups')
        .where(groupId ? { groupId, leaderOpenid: OPENID } : { leaderOpenid: OPENID })
        .get()
      const groupIds = groupsRes.data.map((g) => g.groupId)
      if (groupIds.length === 0) {
        return { success: true, checkins: [] }
      }

      const checkinsRes = await db.collection('checkins')
        .where({
          groupId: _.in(groupIds),
          status: CHECKIN_STATUS.INVALID
        })
        .limit(50)
        .get()

      const checkins = []
      for (const c of checkinsRes.data) {
        const member = await findGroupMember(db, c.groupId, c.openid)
        checkins.push({
          checkinId: c._id,
          groupId: c.groupId,
          date: c.date,
          openid: c.openid,
          nickName: member?.nickName || '组员',
          type: c.type,
          textContent: c.textContent || '',
          imageFileId: c.imageFileId || '',
          passCount: c.passCount || 0,
          failCount: c.failCount || 0
        })
      }
      return { success: true, checkins }
    }

    if (!checkinId) return { success: false, message: '缺少 checkinId' }
    if (typeof approve !== 'boolean') {
      return { success: false, message: 'approve 必须是 true 或 false' }
    }

    const checkinRes = await db.collection('checkins').doc(checkinId).get()
    const checkin = checkinRes.data
    if (!checkin) return { success: false, message: '打卡记录不存在' }

    const group = await findGroup(db, checkin.groupId)
    if (!group || group.leaderOpenid !== OPENID) {
      return { success: false, message: '仅组长可行使否决权' }
    }

    const now = new Date().toISOString()

    if (approve) {
      if (checkin.status !== CHECKIN_STATUS.VALID) {
        await db.collection('checkins').doc(checkinId).update({
          data: { status: CHECKIN_STATUS.VALID, validatedAt: now }
        })
        await applyValidCheckinStats(db, checkin)
      }
      await db.collection('messages').add({
        data: {
          toOpenid: checkin.openid, fromOpenid: OPENID, groupId: checkin.groupId,
          type: 'supervision_result', title: '组长已裁定：打卡有效',
          content: '组长推翻监督质疑，你的打卡已生效',
          relatedId: checkinId, read: false, createdAt: now
        }
      })
      return { success: true, message: '已裁定打卡有效', status: CHECKIN_STATUS.VALID }
    }

    await db.collection('checkins').doc(checkinId).update({
      data: {
        status: CHECKIN_STATUS.VETOED,
        validatedAt: now
      }
    })
    await db.collection('messages').add({
      data: {
        toOpenid: checkin.openid, fromOpenid: OPENID, groupId: checkin.groupId,
        type: 'supervision_result', title: '组长已裁定：打卡无效',
        content: '组长确认该打卡无效',
        relatedId: checkinId, read: false, createdAt: now
      }
    })
    return { success: true, message: '已裁定打卡无效', status: CHECKIN_STATUS.VETOED }
  } catch (err) {
    console.error('leaderVeto error:', err)
    return { success: false, message: err.message || '组长裁定失败' }
  }
}
