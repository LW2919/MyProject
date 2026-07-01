const {
  cloud, initCloud, getDb, findGroup, findGroupMember,
  getUnlockedTreeTypes, TREE_STATUS
} = require('./utils')

exports.main = async (event) => {
  initCloud()
  const db = getDb()
  const { OPENID } = cloud.getWXContext()
  const { groupId } = event

  if (!groupId) return { success: false, message: '缺少 groupId' }

  try {
    const group = await findGroup(db, groupId)
    if (!group) return { success: false, message: '小组不存在' }

    const member = await findGroupMember(db, groupId, OPENID)
    const unlockedTypes = await getUnlockedTreeTypes(db, groupId)
    const isLeader = group.leaderOpenid === OPENID
    const isMature = group.treeStatus === TREE_STATUS.MATURE

    if (isMature) {
      unlockedTypes.add(group.currentTreeType)
    }

    const catalogRes = await db.collection('tree_catalog').get()
    const trees = catalogRes.data
      .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0))
      .map((tree) => ({
        treeType: tree.treeType,
        name: tree.name,
        icon: tree.icon,
        description: tree.description || '',
        unlockEnergy: tree.unlockEnergy || 800,
        unlocked: unlockedTypes.has(tree.treeType),
        isCurrent: tree.treeType === group.currentTreeType,
        isDefault: !!tree.isDefault,
        levels: tree.levels || []
      }))

    return {
      success: true,
      groupId,
      currentTreeType: group.currentTreeType,
      treeStatus: group.treeStatus || TREE_STATUS.GROWING,
      treeEnergy: group.treeEnergy || 0,
      treeLevel: group.treeLevel || 0,
      isLeader,
      canSwitchTree: isLeader && isMature,
      trees
    }
  } catch (err) {
    console.error('getTreeCatalog error:', err)
    return { success: false, message: err.message || '获取图鉴失败' }
  }
}
