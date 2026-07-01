const {
  cloud,
  initCloud,
  getDb,
  getCommand,
  ensureUser,
  CHECKIN_STATUS
} = require('./utils')

function isPendingCheckin(checkin) {
  if (!checkin) return false
  return String(checkin.status || '').toLowerCase() === CHECKIN_STATUS.PENDING
}

async function safeGetDoc(db, collection, docId) {
  if (!docId) return null
  try {
    const res = await db.collection(collection).doc(docId).get()
    return res.data || null
  } catch (err) {
    console.warn(`[getPendingSupervisions] ${collection} 不存在:`, docId, err.message)
    return null
  }
}

async function buildTask(db, sup, checkin) {
  const targetRes = await db.collection('group_members')
    .where({ groupId: sup.groupId, openid: sup.targetOpenid, status: 'active' })
    .limit(1)
    .get()
  const target = targetRes.data[0] || {}

  return {
    supervisionId: sup._id,
    checkinId: sup.checkinId,
    groupId: sup.groupId,
    date: sup.date,
    targetOpenid: sup.targetOpenid,
    targetNickName: target.nickName || '组员',
    checkinType: checkin.type,
    textContent: checkin.textContent || '',
    imageFileId: checkin.imageFileId || '',
    createdAt: checkin.createdAt
  }
}

async function tryAddTask(db, tasks, addedCheckinIds, sup) {
  if (!sup || sup.judgment != null) return

  const checkin = await safeGetDoc(db, 'checkins', sup.checkinId)
  if (!isPendingCheckin(checkin)) return
  if (addedCheckinIds.has(checkin._id)) return

  tasks.push(await buildTask(db, sup, checkin))
  addedCheckinIds.add(checkin._id)
}

async function tryAddTaskByCheckinId(db, tasks, addedCheckinIds, checkinId, leaderOpenid) {
  const checkin = await safeGetDoc(db, 'checkins', checkinId)
  if (!isPendingCheckin(checkin)) return
  if (addedCheckinIds.has(checkin._id)) return
  const sup = await ensureLeaderSupervision(db, checkin, leaderOpenid)
  await tryAddTask(db, tasks, addedCheckinIds, sup)
}

async function ensureLeaderSupervision(db, checkin, leaderOpenid) {
  const _ = getCommand()
  const existing = await db.collection('supervisions')
    .where({
      checkinId: checkin._id,
      supervisorOpenid: leaderOpenid,
      judgment: _.eq(null)
    })
    .limit(1)
    .get()

  if (existing.data.length > 0) {
    return existing.data[0]
  }

  const now = new Date().toISOString()
  const addRes = await db.collection('supervisions').add({
    data: {
      groupId: checkin.groupId,
      checkinId: checkin._id,
      targetOpenid: checkin.openid,
      supervisorOpenid: leaderOpenid,
      judgment: null,
      comment: '',
      date: checkin.date,
      createdAt: now,
      judgedAt: null,
      expiredAt: `${checkin.date}T23:59:59.000Z`
    }
  })

  return {
    _id: addRes._id,
    groupId: checkin.groupId,
    checkinId: checkin._id,
    targetOpenid: checkin.openid,
    date: checkin.date,
    judgment: null
  }
}

exports.main = async (event) => {
  initCloud()
  const db = getDb()
  const _ = getCommand()
  const { OPENID } = cloud.getWXContext()
  const { groupId = '', supervisionId = '' } = event

  try {
    await ensureUser(db, OPENID)

    const tasks = []
    const addedCheckinIds = new Set()

    // 1) 从消息跳转：先按 supervisionId 查，找不到则尝试当作 checkinId
    if (supervisionId) {
      const supervision = await safeGetDoc(db, 'supervisions', supervisionId)
      if (supervision) {
        await tryAddTask(db, tasks, addedCheckinIds, supervision)
      } else {
        await tryAddTaskByCheckinId(db, tasks, addedCheckinIds, supervisionId, OPENID)
      }
    }

    // 2) 当前用户作为监督员的待办（不按 groupId 过滤，避免消息里的 groupId 不一致导致查不到）
    const supRes = await db.collection('supervisions')
      .where({
        supervisorOpenid: OPENID,
        judgment: _.eq(null)
      })
      .limit(50)
      .get()

    for (const sup of supRes.data) {
      await tryAddTask(db, tasks, addedCheckinIds, sup)
    }

    // 3) 组长：补充本组所有 pending 打卡
    const leaderGroupQuery = groupId
      ? { groupId, leaderOpenid: OPENID }
      : { leaderOpenid: OPENID }
    const leaderGroups = await db.collection('groups').where(leaderGroupQuery).get()

    for (const group of leaderGroups.data) {
      const pendingRes = await db.collection('checkins')
        .where({
          groupId: group.groupId,
          status: CHECKIN_STATUS.PENDING
        })
        .limit(50)
        .get()

      for (const checkin of pendingRes.data) {
        if (addedCheckinIds.has(checkin._id)) continue
        const sup = await ensureLeaderSupervision(db, checkin, OPENID)
        await tryAddTask(db, tasks, addedCheckinIds, sup)
      }
    }

    // 4) 若传了 groupId，仅在最后做客户端式过滤（过滤后为空则返回全部，避免空白页）
    let result = tasks
    if (groupId) {
      const scoped = tasks.filter((t) => t.groupId === groupId)
      if (scoped.length > 0) result = scoped
    }

    return { success: true, tasks: result, count: result.length }
  } catch (err) {
    console.error('getPendingSupervisions error:', err)
    return { success: false, message: err.message || '获取监督任务失败', tasks: [] }
  }
}
