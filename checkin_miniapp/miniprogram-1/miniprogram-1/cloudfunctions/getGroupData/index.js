const {
  cloud,
  initCloud,
  getDb,
  getCommand,
  ensureUser,
  findGroup,
  findGroupMember,
  toApiPunishMode,
  rateToWitherThreshold,
  getTodayDate,
  CHECKIN_STATUS
} = require('./utils')

exports.main = async (event) => {
  initCloud()
  const db = getDb()
  const { OPENID } = cloud.getWXContext()

  const { groupId } = event
  if (!groupId) {
    return { success: false, message: '缺少 groupId' }
  }

  try {
    await ensureUser(db, OPENID)

    const group = await findGroup(db, groupId)
    if (!group) {
      return { success: false, message: '小组不存在' }
    }

    const member = await findGroupMember(db, groupId, OPENID)
    const _ = getCommand()
    const today = getTodayDate()
    const todayCheckinRes = await db.collection('checkins')
      .where({
        groupId,
        date: today,
        status: _.in([CHECKIN_STATUS.VALID, CHECKIN_STATUS.PENDING])
      })
      .field({ openid: true })
      .get()
    const todayCheckedInCount = new Set(
      (todayCheckinRes.data || []).map((item) => item.openid).filter(Boolean)
    ).size

    return {
      success: true,
      groupName: group.name,
      description: group.description || '',
      currentEnergy: group.currentEnergy || 0,
      totalEnergy: group.treeEnergy || 0,
      lifetimeEnergy: group.lifetimeEnergy || 0,
      treeLevel: group.treeLevel || 0,
      memberCount: group.memberCount || 0,
      todayCheckedInCount,
      treeStatus: group.treeStatus || 'growing',
      currentTreeType: group.currentTreeType || 'oak',
      currentSpecies: group.currentSpecies || group.currentTreeType || 'oak',
      currentStage: group.currentStage || 'seed',
      unlockedSpecies: group.unlockedSpecies || [],
      consecutiveFullDays: group.consecutiveFullDays || 0,
      checkinType: group.checkinType || 'button',
      checkinTimeRange: group.checkinTimeRange || null,
      textCheckinMinLength: group.textCheckinMinLength || 20,
      checkinRequirement: group.checkinRequirement || '',
      punishMode: toApiPunishMode(group.punishMode),
      maxMembers: group.maxMembers || 8,
      isPublic: Boolean(group.isPublic),
      witherThreshold: rateToWitherThreshold(group.checkinRateThreshold),
      createdAt: group.createdAt || '',
      isLeader: group.leaderOpenid === OPENID,
      canSwitchTree: group.leaderOpenid === OPENID && (group.currentEnergy || 0) >= 2400,
      adventureList: group.adventureList || []
    }
  } catch (err) {
    console.error('getGroupData error:', err)
    return { success: false, message: err.message || '获取小组数据失败' }
  }
}
