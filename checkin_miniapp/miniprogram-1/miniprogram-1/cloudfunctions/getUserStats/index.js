const {
  cloud,
  initCloud,
  getDb,
  getCommand,
  ensureUser
} = require('./utils')

function calcUserLevel(totalCheckins) {
  const count = Number(totalCheckins) || 0
  return Math.max(1, Math.floor(count / 5) + 1)
}

function buildDefaultBadges(user, maxContinuousDays) {
  const badges = []
  if ((user.totalCheckins || 0) >= 1) {
    badges.push({ id: 'sprout', icon: '🌱', name: '初芽' })
  }
  if (maxContinuousDays >= 7) {
    badges.push({ id: 'iron_week', icon: '🔥', name: '铁人周' })
  }
  if ((user.totalCheckins || 0) >= 20) {
    badges.push({ id: 'pioneer', icon: '⭐', name: '共振先锋' })
  }
  return badges
}

async function getUnlockedTrees(db, openid) {
  const _ = getCommand()
  const memberRes = await db.collection('group_members')
    .where({ openid, status: 'active' })
    .field({ groupId: true })
    .get()

  const groupIds = memberRes.data.map((item) => item.groupId)
  const unlockedTypes = new Set()

  if (groupIds.length > 0) {
    const historyRes = await db.collection('group_tree_history')
      .where({ groupId: _.in(groupIds), withered: false })
      .field({ treeType: true })
      .get()
    historyRes.data.forEach((item) => unlockedTypes.add(item.treeType))
  }

  const catalogRes = await db.collection('tree_catalog').get()
  const list = catalogRes.data.sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0))

  return list.map((tree) => ({
    treeType: tree.treeType,
    icon: tree.icon,
    name: tree.name,
    unlocked: unlockedTypes.has(tree.treeType)
  }))
}

exports.main = async (event) => {
  initCloud()
  const db = getDb()
  const { OPENID } = cloud.getWXContext()

  try {
    const user = await ensureUser(db, OPENID, {
      nickName: event.nickName,
      avatarUrl: event.avatarUrl
    })

    const memberRes = await db.collection('group_members')
      .where({ openid: OPENID, status: 'active' })
      .get()

    let maxContinuousDays = 0
    memberRes.data.forEach((item) => {
      if ((item.continuousDays || 0) > maxContinuousDays) {
        maxContinuousDays = item.continuousDays
      }
    })

    const totalGroups = memberRes.data.length
    const totalCheckins = user.totalCheckins || 0
    const totalEnergy = user.totalEnergy || 0
    const userLevel = calcUserLevel(totalCheckins)
    const userSlogan = user.slogan || (maxContinuousDays > 0
      ? `坚持打卡第${maxContinuousDays}天`
      : totalCheckins > 0
        ? `已累计打卡${totalCheckins}次`
        : '开始你的第一个习惯吧')

    let unlockedTrees = []
    try {
      unlockedTrees = await getUnlockedTrees(db, OPENID)
    } catch (e) {
      unlockedTrees = []
    }

    const badges = (user.badges && user.badges.length > 0)
      ? user.badges.map((item) => ({
        id: item.id,
        icon: item.icon,
        name: item.name
      }))
      : buildDefaultBadges(user, maxContinuousDays)

    return {
      success: true,
      userName: user.nickName || '新用户',
      avatarUrl: user.avatarUrl || '',
      userLevel,
      userSlogan,
      totalGroups,
      totalCheckins,
      totalEnergy,
      maxContinuousDays,
      badges,
      unlockedTrees,
      gender: user.gender || '',
      birthday: user.birthday || ''
    }
  } catch (err) {
    console.error('getUserStats error:', err)
    return { success: false, message: err.message || '获取用户统计失败' }
  }
}
