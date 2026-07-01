const {
  initCloud,
  getDb,
  getCommand,
  getTodayDate,
  getYesterdayDate,
  calcTreeLevel,
  calcTreeStage,
  CHECKIN_STATUS,
  PUNISH_MODE,
  TREE_STATUS,
  ENERGY_PERFECT_RATE,
  ENERGY_PERFECT_BONUS,
  TREE_MATURE_THRESHOLD
} = require('./utils')

async function hasDailyStat(db, groupId, date) {
  const res = await db.collection('daily_stats')
    .where({ groupId, date })
    .count()
  return res.total > 0
}

async function getValidCheckinOpenids(db, groupId, date) {
  const res = await db.collection('checkins')
    .where({ groupId, date, status: CHECKIN_STATUS.VALID })
    .field({ openid: true })
    .get()
  return new Set(res.data.map((item) => item.openid))
}

async function createPunishment(db, group, member, date) {
  if (group.punishMode === PUNISH_MODE.MILD) return null

  // 兼容 date 和 missDate 两个字段名进行查重
  const _ = getCommand()
  const exists = await db.collection('punishments')
    .where(_.and([
      { groupId: group.groupId },
      { openid: member.openid },
      _.or([{ date }, { missDate: date }])
    ]))
    .count()
  if (exists.total > 0) return null

  const now = new Date().toISOString()
  const data = {
    groupId: group.groupId,
    openid: member.openid,
    date,
    missDate: date,
    mode: group.punishMode,
    status: 'pending',
    confirmations: [],
    requiredConfirmations: 2,
    createdAt: now,
    completedAt: null
  }

  if (group.punishMode === PUNISH_MODE.FUN) {
    // 优先从小组 adventureList 抽取；兜底：全局 dare_templates
    let list = (group.adventureList && group.adventureList.length > 0) ? group.adventureList : null
    if (!list) {
      const dares = await db.collection('dare_templates').where({ isActive: true }).get()
      list = dares.data
    }

    const picked = list.length > 0
      ? list[Math.floor(Math.random() * list.length)]
      : { dareId: 'default', name: '在群里分享一件今日趣事', content: '在群里分享一件今日趣事' }

    data.type = 'dare'
    data.dareContent = picked.name || picked.content
    data.dareTemplateId = picked.dareId || picked.name || ''
  } else if (group.punishMode === PUNISH_MODE.HARD) {
    data.type = 'donation'
    data.donationProofFileId = ''
    data.donationAmount = 0
  }

  await db.collection('punishments').add({ data })

  await db.collection('messages').add({
    data: {
      toOpenid: member.openid,
      fromOpenid: 'system',
      groupId: group.groupId,
      type: 'punishment',
      title: '你有一条待完成的惩罚',
      content: group.punishMode === PUNISH_MODE.FUN
        ? `大冒险：${data.dareContent}`
        : '请上传公益捐款证明',
      relatedId: '',
      read: false,
      createdAt: now
    }
  })

  return data
}

async function settleGroup(db, group, statDate) {
  if (await hasDailyStat(db, group.groupId, statDate)) {
    return { groupId: group.groupId, skipped: true, reason: 'already_settled' }
  }

  const _ = getCommand()
  const membersRes = await db.collection('group_members')
    .where({ groupId: group.groupId, status: 'active' })
    .get()

  const members = membersRes.data
  const totalMembers = members.length
  if (totalMembers === 0) {
    return { groupId: group.groupId, skipped: true, reason: 'no_members' }
  }

  const checkedOpenids = await getValidCheckinOpenids(db, group.groupId, statDate)
  const checkedInCount = members.filter((m) => checkedOpenids.has(m.openid)).length
  const checkinRate = checkedInCount / totalMembers
  // 基础能量 = 打卡率 × 100；全员打卡额外 +20 奖励
  let energyAdded = Number((checkinRate * ENERGY_PERFECT_RATE).toFixed(1))
  const isPerfectRate = checkedInCount === totalMembers && totalMembers > 0
  if (isPerfectRate) {
    energyAdded = Number((energyAdded + ENERGY_PERFECT_BONUS).toFixed(1))
  }
  const threshold = group.checkinRateThreshold || 0.8
  const isLowRate = checkinRate < threshold
  const now = new Date().toISOString()

  await db.collection('daily_stats').add({
    data: {
      groupId: group.groupId,
      date: statDate,
      totalMembers,
      checkedInCount,
      checkinRate,
      energyAdded,
      isPerfectRate,
      isLowRate,
      createdAt: now
    }
  })

  let treeEnergy = Number(group.treeEnergy || 0) + energyAdded
  let treeStatus = group.treeStatus || TREE_STATUS.GROWING
  let lowRateStreak = group.lowRateStreak || 0
  let consecutiveFullDays = Number(group.consecutiveFullDays || 0)

  if (isLowRate) {
    lowRateStreak += 1
  } else {
    lowRateStreak = 0
  }

  // 更新连续全员打卡天数
  if (isPerfectRate) {
    consecutiveFullDays += 1
  } else {
    consecutiveFullDays = 0
  }

  if (lowRateStreak >= 7 && treeStatus === TREE_STATUS.GROWING) {
    treeStatus = TREE_STATUS.WITHERED
    treeEnergy = 0
  }

  const treeLevel = calcTreeLevel(treeEnergy)
  let treeMatured = false
  if (treeEnergy >= TREE_MATURE_THRESHOLD && treeStatus === TREE_STATUS.GROWING) {
    treeStatus = TREE_STATUS.MATURE
    treeMatured = true
  }

  // 计算新树木系统的能量
  // currentEnergy: 当前能量（随打卡增加，切换树种会扣除）
  // lifetimeEnergy: 累计总能量（只增不减，用于解锁条件判定）
  const currentEnergy = Number(group.currentEnergy || 0) + energyAdded
  const lifetimeEnergy = Number(group.lifetimeEnergy || 0) + energyAdded

  await db.collection('groups').doc(group._id).update({
    data: {
      treeEnergy,
      treeLevel,
      treeStatus,
      lowRateStreak,
      lastStatDate: statDate,
      updatedAt: now,
      // 新增树木系统字段
      currentEnergy,
      lifetimeEnergy,
      consecutiveFullDays,
      currentStage: calcTreeStage(currentEnergy)
    }
  })

  if (treeMatured) {
    for (const m of members) {
      await db.collection('messages').add({
        data: {
          toOpenid: m.openid, fromOpenid: 'system', groupId: group.groupId,
          type: 'tree_mature',
          title: '共振之树已成熟 ✨',
          content: `「${group.name}」的树木已成熟，组长可在图鉴中切换新树种`,
          relatedId: group.groupId, read: false, createdAt: now
        }
      })
    }
  }

  let kickedCount = 0
  let punishmentCount = 0

  for (const member of members) {
    const checked = checkedOpenids.has(member.openid)
    let missedDays = member.missedDays || 0

    if (checked) {
      missedDays = 0
      await db.collection('group_members').doc(member._id).update({
        data: { missedDays }
      })
      continue
    }

    missedDays += 1

    if (missedDays >= 3) {
      await db.collection('group_members').doc(member._id).update({
        data: {
          missedDays,
          status: 'kicked',
          leftAt: now
        }
      })
      await db.collection('groups').where({ groupId: group.groupId }).update({
        data: { memberCount: _.inc(-1), updatedAt: now }
      })
      kickedCount += 1

      await db.collection('messages').add({
        data: {
          toOpenid: member.openid,
          fromOpenid: 'system',
          groupId: group.groupId,
          type: 'member_kicked',
          title: '你已被移出小组',
          content: `因连续 3 天未打卡，你已被移出「${group.name}」`,
          relatedId: member._id,
          read: false,
          createdAt: now
        }
      })
    } else {
      await db.collection('group_members').doc(member._id).update({
        data: { missedDays }
      })
      const punishment = await createPunishment(db, group, member, statDate)
      if (punishment) punishmentCount += 1
    }
  }

  return {
    groupId: group.groupId,
    skipped: false,
    statDate,
    totalMembers,
    checkedInCount,
    checkinRate,
    energyAdded,
    isLowRate,
    lowRateStreak,
    treeStatus,
    kickedCount,
    punishmentCount
  }
}

exports.main = async (event) => {
  initCloud()
  const db = getDb()

  const statDate = event.date || getYesterdayDate()
  const targetGroupId = event.groupId || ''

  try {
    let groups = []
    if (targetGroupId) {
      const res = await db.collection('groups').where({ groupId: targetGroupId }).get()
      groups = res.data
    } else {
      const res = await db.collection('groups').limit(100).get()
      groups = res.data
    }

    const results = []
    for (const group of groups) {
      results.push(await settleGroup(db, group, statDate))
    }

    return {
      success: true,
      statDate,
      settledGroups: results.length,
      results
    }
  } catch (err) {
    console.error('dailySettlement error:', err)
    return { success: false, message: err.message || '日结算失败' }
  }
}
