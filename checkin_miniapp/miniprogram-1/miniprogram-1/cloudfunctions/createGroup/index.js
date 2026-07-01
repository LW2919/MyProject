const {
  cloud,
  initCloud,
  getDb,
  ensureUser,
  generateGroupId,
  generateInviteCode,
  CHECKIN_TYPE,
  PUNISH_MODE,
  TREE_STATUS,
  normalizePunishModeInput,
  witherThresholdToRate
} = require('./utils')

const VALID_CHECKIN_TYPES = Object.values(CHECKIN_TYPE)

exports.main = async (event) => {
  initCloud()
  const db = getDb()
  const { OPENID } = cloud.getWXContext()

  const {
    name,
    description = '',
    checkinType = CHECKIN_TYPE.BUTTON,
    checkinTimeRange = { start: '06:00', end: '08:00' },
    textCheckinMinLength = 50,
    punishMode = PUNISH_MODE.MILD,
    checkinRateThreshold = 0.8,
    witherThreshold,
    isPublic = false,
    maxMembers = 8,
    tags = [],
    checkinRequirement = '',
    currentTreeType = 'oak'
  } = event

  if (!name || String(name).trim().length < 2) {
    return { success: false, message: '小组名称至少 2 个字' }
  }

  if (!VALID_CHECKIN_TYPES.includes(checkinType)) {
    return { success: false, message: '无效的打卡方式' }
  }

  const normalizedPunish = normalizePunishModeInput(punishMode)
  if (!normalizedPunish) {
    return { success: false, message: '无效的奖惩模式' }
  }

  let rateThreshold = checkinRateThreshold
  if (witherThreshold !== undefined) {
    const rate = witherThresholdToRate(witherThreshold)
    if (rate === null) {
      return { success: false, message: '无效的枯萎阈值' }
    }
    rateThreshold = rate
  }

  const max = parseInt(maxMembers, 10) || 8
  if (max < 2 || max > 50) {
    return { success: false, message: '最大成员数需在 2～50 之间' }
  }

  try {
    const user = await ensureUser(db, OPENID, {
      nickName: event.nickName,
      avatarUrl: event.avatarUrl
    })

    const groupId = generateGroupId()
    let inviteCode = generateInviteCode()
    const now = new Date().toISOString()

    for (let i = 0; i < 5; i += 1) {
      const exists = await db.collection('groups').where({ inviteCode }).count()
      if (exists.total === 0) break
      inviteCode = generateInviteCode()
    }

    const groupData = {
      groupId,
      name: String(name).trim(),
      description: String(description).trim(),
      icon: '🌳',
      inviteCode,
      checkinType,
      checkinTimeRange: checkinTimeRange && checkinTimeRange.start && checkinTimeRange.end
        ? checkinTimeRange
        : null,
      textCheckinMinLength: checkinType === CHECKIN_TYPE.TEXT ? textCheckinMinLength : 0,
      punishMode: normalizedPunish,
      checkinRateThreshold: rateThreshold,
      isPublic: Boolean(isPublic),
      maxMembers: max,
      tags: Array.isArray(tags) ? tags : [],
      checkinRequirement: String(checkinRequirement || '').trim(),
      leaderOpenid: OPENID,
      memberCount: 1,
      // 旧树木系统字段（兼容）
      currentTreeType,
      treeEnergy: 0,
      treeLevel: 0,
      treeStatus: TREE_STATUS.GROWING,
      // 新树木系统字段
      currentSpecies: currentTreeType || 'oak',
      currentEnergy: 0,
      lifetimeEnergy: 0,
      currentStage: 'seed',
      unlockedSpecies: [{
        species: currentTreeType || 'oak',
        name: '橡树',
        finalStage: 'seed',
        finalEnergy: 0,
        unlockDate: new Date().toISOString()
      }],
      consecutiveFullDays: 0,
      lowRateStreak: 0,
      lastStatDate: '',
      createdAt: now,
      updatedAt: now
    }

    await db.collection('groups').add({ data: groupData })

    await db.collection('group_members').add({
      data: {
        groupId,
        openid: OPENID,
        role: 'leader',
        nickName: user.nickName,
        avatarUrl: user.avatarUrl,
        continuousDays: 0,
        totalCheckins: 0,
        missedDays: 0,
        lastCheckinDate: '',
        status: 'active',
        joinedAt: now,
        leftAt: null
      }
    })

    await db.collection('users').where({ openid: OPENID }).update({
      data: {
        totalGroups: (user.totalGroups || 0) + 1,
        updatedAt: now
      }
    })

    return {
      success: true,
      message: '小组创建成功',
      groupId,
      inviteCode,
      group: groupData
    }
  } catch (err) {
    console.error('createGroup error:', err)
    return { success: false, message: err.message || '创建小组失败' }
  }
}
