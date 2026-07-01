const {
  cloud,
  initCloud,
  getDb,
  getCommand,
  ensureUser,
  getTodayDate,
  CHECKIN_STATUS,
  toApiPunishMode
} = require('./utils')

const BG_COLORS = ['#E8F5E9', '#E3F2FD', '#FFF3E0', '#F3E5F5', '#E0F7FA']

function pickBgColor(groupId) {
  let hash = 0
  for (let i = 0; i < groupId.length; i += 1) {
    hash = groupId.charCodeAt(i) + ((hash << 5) - hash)
  }
  return BG_COLORS[Math.abs(hash) % BG_COLORS.length]
}

function buildStatusText(group, todayCheckin, memberCount) {
  if (group.treeStatus === 'withered') {
    return { status: 'withered', statusText: '🥀 树木枯萎' }
  }
  if (group.treeStatus === 'mature') {
    return { status: 'mature', statusText: '✨ 树木成熟' }
  }
  const rate = memberCount > 0 ? todayCheckin / memberCount : 0
  if (rate >= 0.8) {
    return { status: 'hot', statusText: '🔥 火热进行' }
  }
  if (rate >= 0.5) {
    return { status: 'active', statusText: '🌿 共振中' }
  }
  return { status: 'normal', statusText: '🌱 加油打卡' }
}

async function countTodayCheckins(db, groupId, date) {
  const _ = getCommand()
  const res = await db.collection('checkins')
    .where({
      groupId,
      date,
      status: _.in([CHECKIN_STATUS.VALID, CHECKIN_STATUS.PENDING])
    })
    .count()
  return res.total
}

exports.main = async (event) => {
  initCloud()
  const db = getDb()
  const { OPENID } = cloud.getWXContext()

  try {
    await ensureUser(db, OPENID, {
      nickName: event.nickName,
      avatarUrl: event.avatarUrl
    })

    const memberRes = await db.collection('group_members')
      .where({ openid: OPENID, status: 'active' })
      .limit(50)
      .get()

    if (memberRes.data.length === 0) {
      return { success: true, groups: [] }
    }

    const today = getTodayDate()
    const groups = []

    for (const member of memberRes.data) {
      const groupRes = await db.collection('groups')
        .where({ groupId: member.groupId })
        .limit(1)
        .get()

      if (groupRes.data.length === 0) continue

      const group = groupRes.data[0]
      const todayCheckin = await countTodayCheckins(db, group.groupId, today)
      const memberCount = group.memberCount || 0
      const { status, statusText } = buildStatusText(group, todayCheckin, memberCount)

      groups.push({
        id: group.groupId,
        groupId: group.groupId,
        name: group.name,
        icon: group.icon || '🌳',
        bgColor: pickBgColor(group.groupId),
        todayCheckin,
        memberCount,
        status,
        statusText,
        role: member.role || 'member',
        // 树木相关字段
        treeLevel: group.treeLevel || 0,
        treeStatus: group.treeStatus || 'growing',
        currentTreeType: group.currentTreeType || 'oak',
        currentSpecies: group.currentSpecies || group.currentTreeType || 'oak',
        currentStage: group.currentStage || 'seed',
        currentEnergy: group.currentEnergy || 0,
        lifetimeEnergy: group.lifetimeEnergy || 0,
        consecutiveFullDays: group.consecutiveFullDays || 0,
        unlockedSpecies: group.unlockedSpecies || [],
        // 其他字段
        inviteCode: group.inviteCode,
        checkinType: group.checkinType,
        punishMode: toApiPunishMode(group.punishMode),
        adventureList: group.adventureList || [],
        continuousDays: member.continuousDays || 0
      })
    }

    groups.sort((a, b) => b.todayCheckin - a.todayCheckin)

    return { success: true, groups }
  } catch (err) {
    console.error('getMyGroups error:', err)
    return { success: false, message: err.message || '获取小组列表失败', groups: [] }
  }
}

